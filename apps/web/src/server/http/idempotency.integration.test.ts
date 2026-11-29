import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import crypto from 'node:crypto';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { eq, and } from 'drizzle-orm';
import { z } from 'zod';
import * as schema from '@/server/db/schema';
import {
  workspaces,
  workspaceMembers,
  users,
  sessions,
  httpIdempotencyKeys,
  observations,
} from '@/server/db/schema';
import { runMigrations } from '@/server/db/migrate';
import { withIdempotency } from './idempotency';
import { createRoute } from './route-wrapper';
import { IdempotencyMismatchError } from './errors';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test';

describe('HTTP Idempotency and Route Wrapper Integration Tests', () => {
  let pool: pg.Pool;
  let db: NodePgDatabase<typeof schema>;
  let testWorkspaceId: string;
  let testUserId: string;
  let testSessionToken: string;

  beforeAll(async () => {
    // Wake up Docker if local container is used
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
      // Optional check
    }

    process.env.DATABASE_URL = TEST_DATABASE_URL;
    process.env.BETTER_AUTH_SECRET =
      'test_super_secret_signing_key_at_least_32_characters_long_1234';
    await runMigrations({ connectionString: TEST_DATABASE_URL });

    pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
    db = drizzle(pool, { schema });

    await pool.query(
      'TRUNCATE TABLE http_idempotency_keys, observations, sessions, workspace_members, workspaces, users CASCADE',
    );

    // Setup user, workspace, membership, and session for route testing
    testUserId = crypto.randomUUID();
    testWorkspaceId = crypto.randomUUID();
    testSessionToken = `token_${Date.now()}`;

    await db.insert(users).values({
      id: testUserId,
      name: 'Idempotency Tester',
      email: 'idempotency@vitaliq.test',
      emailVerified: true,
    });

    await db.insert(workspaces).values({
      id: testWorkspaceId,
      name: 'Idempotency Workspace',
    });

    await db.insert(workspaceMembers).values({
      workspaceId: testWorkspaceId,
      userId: testUserId,
      role: 'owner',
    });

    await db.insert(sessions).values({
      id: crypto.randomUUID(),
      userId: testUserId,
      token: testSessionToken,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });
  });

  afterAll(async () => {
    await pool.end();
  });

  it('1. replays identical original response status and body on same key and same body without duplicate creation', async () => {
    let executionCount = 0;
    const key = `test-key-${Date.now()}`;
    const payload = { title: 'Batch Import', count: 42 };

    const action = async () => {
      executionCount++;
      return {
        status: 201,
        body: { id: 'created-item-1', title: payload.title, count: payload.count },
      };
    };

    // First call: executes action and returns 201
    const res1 = await withIdempotency({
      dbInstance: db,
      workspaceId: testWorkspaceId,
      key,
      method: 'POST',
      path: '/api/v1/lab-imports',
      body: payload,
      action,
    });

    expect(executionCount).toBe(1);
    expect(res1.status).toBe(201);
    expect(res1.cached).toBe(false);
    expect(res1.body).toEqual({ id: 'created-item-1', title: payload.title, count: payload.count });

    // Second call: replays original response, does NOT execute action again
    const res2 = await withIdempotency({
      dbInstance: db,
      workspaceId: testWorkspaceId,
      key,
      method: 'POST',
      path: '/api/v1/lab-imports',
      body: payload,
      action,
    });

    expect(executionCount).toBe(1); // Action was NOT re-run
    expect(res2.status).toBe(201);
    expect(res2.cached).toBe(true);
    expect(res2.body).toEqual(res1.body);
  });

  it('2. throws IdempotencyMismatchError (HTTP 422) when same key is sent with a different body', async () => {
    const key = `mismatch-key-${Date.now()}`;
    const initialPayload = { name: 'Initial Payload' };
    const changedPayload = { name: 'Altered Payload' };

    await withIdempotency({
      dbInstance: db,
      workspaceId: testWorkspaceId,
      key,
      method: 'POST',
      path: '/api/v1/exports',
      body: initialPayload,
      action: async () => ({ status: 200, body: { exported: true } }),
    });

    // Replay with different body throws IdempotencyMismatchError
    await expect(
      withIdempotency({
        dbInstance: db,
        workspaceId: testWorkspaceId,
        key,
        method: 'POST',
        path: '/api/v1/exports',
        body: changedPayload,
        action: async () => ({ status: 200, body: { exported: true } }),
      }),
    ).rejects.toThrow(IdempotencyMismatchError);
  });

  it('3. isolates idempotency keys by workspace: same key in different workspace does not collide', async () => {
    const [secondWs] = await db
      .insert(workspaces)
      .values({ name: 'Second Isolated Workspace' })
      .returning();

    const sharedKey = `shared-key-${Date.now()}`;
    const payload = { action: 'export' };

    // Workspace 1 execution
    const res1 = await withIdempotency({
      dbInstance: db,
      workspaceId: testWorkspaceId,
      key: sharedKey,
      method: 'POST',
      path: '/api/v1/exports',
      body: payload,
      action: async () => ({ status: 200, body: { ws: 'ws1' } }),
    });

    // Workspace 2 execution with same key executes independently
    const res2 = await withIdempotency({
      dbInstance: db,
      workspaceId: secondWs!.id,
      key: sharedKey,
      method: 'POST',
      path: '/api/v1/exports',
      body: payload,
      action: async () => ({ status: 200, body: { ws: 'ws2' } }),
    });

    expect(res1.body).toEqual({ ws: 'ws1' });
    expect(res2.body).toEqual({ ws: 'ws2' });
  });

  it('4. serializes concurrent requests with the same key so exactly one executes creation', async () => {
    let executions = 0;
    const concurrentKey = `concurrent-key-${Date.now()}`;
    const payload = { operation: 'heavy-create' };

    const action = async () => {
      executions++;
      return { status: 201, body: { success: true, count: executions } };
    };

    // Run 2 concurrent calls in parallel
    const [call1, call2] = await Promise.all([
      withIdempotency({
        dbInstance: db,
        workspaceId: testWorkspaceId,
        key: concurrentKey,
        method: 'POST',
        path: '/api/v1/heavy',
        body: payload,
        action,
      }),
      withIdempotency({
        dbInstance: db,
        workspaceId: testWorkspaceId,
        key: concurrentKey,
        method: 'POST',
        path: '/api/v1/heavy',
        body: payload,
        action,
      }),
    ]);

    expect(executions).toBe(1); // Action ran only once
    expect(call1.status).toBe(201);
    expect(call2.status).toBe(201);
    expect(call1.body).toEqual({ success: true, count: 1 });
    expect(call2.body).toEqual({ success: true, count: 1 });
  });

  it('5. rolls back and leaves no incomplete idempotency record when the action throws an error', async () => {
    const rollbackKey = `rollback-key-${Date.now()}`;

    await expect(
      withIdempotency({
        dbInstance: db,
        workspaceId: testWorkspaceId,
        key: rollbackKey,
        method: 'POST',
        path: '/api/v1/fail',
        body: { fail: true },
        action: async () => {
          throw new Error('Database write constraint failed');
        },
      }),
    ).rejects.toThrow('Database write constraint failed');

    // Verify no row remains in http_idempotency_keys
    const rows = await db
      .select()
      .from(httpIdempotencyKeys)
      .where(
        and(
          eq(httpIdempotencyKeys.workspaceId, testWorkspaceId),
          eq(httpIdempotencyKeys.key, rollbackKey),
        ),
      );

    expect(rows).toHaveLength(0);
  });

  it('6. permits reuse of an expired key', async () => {
    const expiredKey = `expired-key-${Date.now()}`;
    const now = new Date();
    const pastExpiry = new Date(now.getTime() - 1000); // Expired 1 second ago

    // Insert an expired key record directly
    await db.insert(httpIdempotencyKeys).values({
      workspaceId: testWorkspaceId,
      key: expiredKey,
      requestHash: 'old_hash',
      responseStatus: 200,
      responseBody: { old: true },
      createdAt: new Date(now.getTime() - 40 * 24 * 60 * 60 * 1000).toISOString(),
      expiresAt: pastExpiry.toISOString(),
    });

    // Reusing the expired key succeeds and replaces it
    let executed = false;
    const res = await withIdempotency({
      dbInstance: db,
      workspaceId: testWorkspaceId,
      key: expiredKey,
      method: 'POST',
      path: '/api/v1/test',
      body: { newPayload: true },
      action: async () => {
        executed = true;
        return { status: 201, body: { fresh: true } };
      },
    });

    expect(executed).toBe(true);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ fresh: true });
  });

  it('7. route wrapper executes complete lifecycle with auth, parsing, idempotency, and error handling', async () => {
    const sampleBodySchema = z.object({
      label: z.string().min(2),
      metric: z.string().default('steps'),
    });

    const route = createRoute({
      dbInstance: db,
      bodySchema: sampleBodySchema,
      idempotent: true,
      handler: async (ctx) => {
        expect(ctx.workspaceId).toBe(testWorkspaceId);
        expect(ctx.user.id).toBe(testUserId);
        expect(ctx.requestId).toBeDefined();

        return {
          status: 201,
          data: {
            created: true,
            label: ctx.body.label,
            metric: ctx.body.metric,
          },
        };
      },
    });

    // Request with valid session cookie and idempotency key
    const req = new Request('http://localhost:3000/api/v1/items', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${testSessionToken}`,
        'Idempotency-Key': 'route-key-1',
      },
      body: JSON.stringify({ label: 'Daily Steps' }),
    });

    const res = await route(req);
    expect(res.status).toBe(201);
    expect(res.headers.get('X-Request-Id')).toBeDefined();

    const data = await res.json();
    expect(data.created).toBe(true);
    expect(data.label).toBe('Daily Steps');
    expect(data.metric).toBe('steps');

    // Replaying the route with the same idempotency key returns cached response
    const replayReq = new Request('http://localhost:3000/api/v1/items', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${testSessionToken}`,
        'Idempotency-Key': 'route-key-1',
      },
      body: JSON.stringify({ label: 'Daily Steps' }),
    });

    const replayRes = await route(replayReq);
    expect(replayRes.status).toBe(201);
    expect(replayRes.headers.get('X-Idempotent-Replay')).toBe('true');
  });

  it('8. route wrapper rejects unauthenticated requests with HTTP 401 Problem Details', async () => {
    const route = createRoute({
      dbInstance: db,
      handler: async () => ({ status: 200, data: { ok: true } }),
    });

    const req = new Request('http://localhost:3000/api/v1/protected', {
      headers: { 'Content-Type': 'application/json' },
    });

    const res = await route(req);
    expect(res.status).toBe(401);
    expect(res.headers.get('Content-Type')).toContain('application/problem+json');
    const problem = await res.json();
    expect(problem.type).toBe('https://health.goutamprusty.com/problems/unauthenticated');
    expect(problem.status).toBe(401);
  });
});
