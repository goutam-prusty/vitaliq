import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '@/server/db/schema';
import { sessions } from '@/server/db/schema';
import { runMigrations } from '@/server/db/migrate';
import { bootstrapOwner } from '@/server/auth/bootstrap';
import { GET as sessionsGet } from './sessions/route';
import { POST as sessionsRevokePost } from './sessions/revoke/route';
import { POST as passwordPost } from './password/route';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test';

describe('Me Sessions and Password Route Handlers', () => {
  let pool: pg.Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let ownerUser: { userId: string; workspaceId: string };
  const currentToken = `token-me-curr-${Date.now()}`;
  const otherToken = `token-me-other-${Date.now()}`;
  let currentSessionId: string;
  let otherSessionId: string;

  beforeAll(async () => {
    // Wake up Docker container if local container is used
    try {
      const { execSync } = await import('child_process');
      try {
        execSync('docker exec vitaliq-postgres-test pg_isready -U postgres', {
          stdio: 'ignore',
          timeout: 5000,
        });
      } catch {
        execSync(
          'wsl.exe -d Ubuntu-24.04 -- docker exec vitaliq-postgres-test pg_isready -U postgres',
          { stdio: 'ignore', timeout: 5000 },
        );
      }
    } catch {
      // Container check is optional if TEST_DATABASE_URL points elsewhere
    }

    process.env.DATABASE_URL = TEST_DATABASE_URL;
    process.env.BETTER_AUTH_SECRET =
      'test_super_secret_signing_key_at_least_32_characters_long_1234';
    await runMigrations({ connectionString: TEST_DATABASE_URL });

    pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
    db = drizzle(pool, { schema });

    await pool.query(`
      TRUNCATE TABLE 
        audit_log,
        rate_limits,
        android_refresh_tokens,
        sessions,
        accounts,
        workspace_members,
        data_sources,
        profiles,
        workspaces,
        users
      CASCADE;
    `);

    // Bootstrap test owner
    const boot = await bootstrapOwner({
      email: 'me-owner@vitaliq.test',
      password: 'StrongMePassword123!',
      name: 'Me Owner',
      dbInstance: db,
    });

    ownerUser = { userId: boot.userId!, workspaceId: boot.workspaceId! };

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const [curr] = await db
      .insert(sessions)
      .values({
        id: `sess-curr-${Date.now()}`,
        userId: ownerUser.userId,
        token: currentToken,
        expiresAt,
        userAgent: 'Browser-Chrome',
        ipAddress: '192.0.2.1',
      })
      .returning();

    const [other] = await db
      .insert(sessions)
      .values({
        id: `sess-other-${Date.now()}`,
        userId: ownerUser.userId,
        token: otherToken,
        expiresAt,
        userAgent: 'Browser-Firefox',
        ipAddress: '192.0.2.2',
      })
      .returning();

    currentSessionId = curr!.id;
    otherSessionId = other!.id;
  });

  afterAll(async () => {
    await pool.end();
  });

  it('GET /api/v1/me/sessions: returns session list with is_current flag', async () => {
    const req = new Request('http://localhost:3000/api/v1/me/sessions', {
      headers: {
        Authorization: `Bearer ${currentToken}`,
      },
    });

    const res = await sessionsGet(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(2);

    const curr = body.data.find((s: any) => s.id === currentSessionId);
    expect(curr).toBeDefined();
    expect(curr.is_current).toBe(true);

    const other = body.data.find((s: any) => s.id === otherSessionId);
    expect(other).toBeDefined();
    expect(other.is_current).toBe(false);
  });

  it('POST /api/v1/me/sessions/revoke: revokes specific session', async () => {
    const req = new Request('http://localhost:3000/api/v1/me/sessions/revoke', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${currentToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        session_id: otherSessionId,
      }),
    });

    const res = await sessionsRevokePost(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.revoked_id).toBe(otherSessionId);

    // Verify it is gone from sessions
    const checkReq = new Request('http://localhost:3000/api/v1/me/sessions', {
      headers: {
        Authorization: `Bearer ${currentToken}`,
      },
    });
    const checkRes = await sessionsGet(checkReq);
    const checkBody = await checkRes.json();
    expect(checkBody.data).toHaveLength(1);
    expect(checkBody.data[0].id).toBe(currentSessionId);
  });

  it('POST /api/v1/me/password: rejects invalid current password', async () => {
    const req = new Request('http://localhost:3000/api/v1/me/password', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${currentToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        current_password: 'WrongCurrentPassword!',
        new_password: 'NewStrongPassword123!',
      }),
    });

    const res = await passwordPost(req);
    expect(res.status).toBe(401);
  });

  it('POST /api/v1/me/password: updates password and revokes other sessions', async () => {
    const req = new Request('http://localhost:3000/api/v1/me/password', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${currentToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        current_password: 'StrongMePassword123!',
        new_password: 'NewStrongPassword123!',
        revoke_other_sessions: true,
      }),
    });

    const res = await passwordPost(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });
});
