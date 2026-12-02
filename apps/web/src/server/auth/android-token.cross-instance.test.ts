import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { createRuntimeDb, type AppDatabase } from '../db/client';
import { runMigrations } from '../db/migrate';
import { androidRefreshTokens, users, workspaces, workspaceMembers } from '../db/schema';
import { hashAuditIdentifier } from './audit';
import {
  issueAndroidTokenPair,
  isAndroidTokenActive,
  rotateAndroidRefreshToken,
  verifyAndroidAccessToken,
} from './android-token';

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test';

function runWorkerRotation(refreshToken: string): Promise<{
  success: boolean;
  accessToken?: string;
  refreshToken?: string;
}> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(
      'pnpm',
      ['exec', 'tsx', '--conditions', 'react-server', 'src/server/auth/cross-instance-worker.ts'],
      {
        cwd: resolve(process.cwd()),
        env: {
          ...process.env,
          TEST_DATABASE_URL: TEST_DB_URL,
          TARGET_REFRESH_TOKEN: refreshToken,
        },
        shell: process.platform === 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', rejectPromise);
    child.on('close', (code) => {
      if (code !== 0) {
        rejectPromise(new Error(`Worker exited with code ${code}: ${stderr}`));
        return;
      }
      const lines = stdout.trim().split(/\r?\n/);
      const lastLine = lines[lines.length - 1]!;
      resolvePromise(JSON.parse(lastLine));
    });
  });
}

describe('Cross-instance Android refresh token concurrency', () => {
  let db: AppDatabase;
  let closeDb: () => Promise<void>;
  let testUserId: string;
  let testWorkspaceId: string;

  beforeAll(async () => {
    await runMigrations({ connectionString: TEST_DB_URL });
    db = createRuntimeDb(TEST_DB_URL);
    closeDb = async () => {};

    const [user] = await db
      .insert(users)
      .values({
        id: randomUUID(),
        email: `cross-instance-${Date.now()}@vitaliq.test`,
        name: 'Cross Instance Test User',
        emailVerified: true,
      })
      .returning({ id: users.id });
    testUserId = user!.id;

    const [workspace] = await db
      .insert(workspaces)
      .values({
        id: randomUUID(),
        name: 'Cross Instance Test Workspace',
      })
      .returning({ id: workspaces.id });
    testWorkspaceId = workspace!.id;

    await db.insert(workspaceMembers).values({
      workspaceId: testWorkspaceId,
      userId: testUserId,
      role: 'owner',
    });
  });

  afterAll(async () => {
    if (testUserId) {
      await db.execute(
        sql`DELETE FROM ${androidRefreshTokens} WHERE ${androidRefreshTokens.userId} = ${testUserId}`,
      );
      await db.execute(
        sql`DELETE FROM ${workspaceMembers} WHERE ${workspaceMembers.userId} = ${testUserId}`,
      );
      if (testWorkspaceId) {
        await db.execute(
          sql`DELETE FROM ${workspaces} WHERE ${workspaces.id} = ${testWorkspaceId}`,
        );
      }
      await db.execute(sql`DELETE FROM ${users} WHERE ${users.id} = ${testUserId}`);
    }
    await closeDb();
  });

  it('1. two separate processes racing on the same refresh token: exactly one succeeds and family stays active (repeated 10x)', async () => {
    for (let i = 0; i < 10; i++) {
      const pair = await issueAndroidTokenPair({
        userId: testUserId,
        workspaceId: testWorkspaceId,
        dbInstance: db,
      });

      const [r1, r2] = await Promise.all([
        runWorkerRotation(pair.refreshToken),
        runWorkerRotation(pair.refreshToken),
      ]);

      const successes = [r1, r2].filter((r) => r.success);
      const failures = [r1, r2].filter((r) => !r.success);

      expect(successes).toHaveLength(1);
      expect(failures).toHaveLength(1);

      const winner = successes[0]!;
      const payload = verifyAndroidAccessToken(winner.accessToken!);
      expect(payload).not.toBeNull();

      const active = await isAndroidTokenActive(payload!.familyId, db);
      expect(active).toBe(true);
    }
  }, 60000);

  it('2. genuine replay after winning transaction completes revokes the family', async () => {
    const pair = await issueAndroidTokenPair({
      userId: testUserId,
      workspaceId: testWorkspaceId,
      dbInstance: db,
    });

    const winner = await runWorkerRotation(pair.refreshToken);
    expect(winner.success).toBe(true);

    const payload = verifyAndroidAccessToken(winner.accessToken!);
    expect(await isAndroidTokenActive(payload!.familyId, db)).toBe(true);

    // Immediate duplicate within 10s grace period is rejected without revoking the family
    const immediateDuplicate = await runWorkerRotation(pair.refreshToken);
    expect(immediateDuplicate.success).toBe(false);
    expect(await isAndroidTokenActive(payload!.familyId, db)).toBe(true);

    // Genuine replay after the 10s grace period revokes the family
    await db.execute(
      sql`UPDATE ${androidRefreshTokens} SET revoked_at = NOW() - INTERVAL '15 seconds' WHERE ${androidRefreshTokens.familyId} = ${payload!.familyId} AND ${androidRefreshTokens.revokedAt} IS NOT NULL`,
    );
    const replay = await runWorkerRotation(pair.refreshToken);
    expect(replay.success).toBe(false);

    // Family must now be revoked
    expect(await isAndroidTokenActive(payload!.familyId, db)).toBe(false);
  }, 30000);

  it('3. concurrent requests for different tokens in the same family do not deadlock or revoke', async () => {
    const pair1 = await issueAndroidTokenPair({
      userId: testUserId,
      workspaceId: testWorkspaceId,
      dbInstance: db,
    });
    const payload1 = verifyAndroidAccessToken(pair1.accessToken)!;

    // Insert a second active token in the same family
    const rawToken2 = `synthetic-second-token-${Date.now()}`;
    const tokenHash2 = hashAuditIdentifier(rawToken2)!;
    await db.insert(androidRefreshTokens).values({
      userId: testUserId,
      familyId: payload1.familyId,
      tokenHash: tokenHash2,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });

    const [r1, r2] = await Promise.all([
      runWorkerRotation(pair1.refreshToken),
      runWorkerRotation(rawToken2),
    ]);

    expect(r1.success).toBe(true);
    expect(r2.success).toBe(true);
    expect(await isAndroidTokenActive(payload1.familyId, db)).toBe(true);
  }, 30000);
});
