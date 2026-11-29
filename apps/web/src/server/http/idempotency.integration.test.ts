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

  it('9. route wrapper handles idempotent 204 No Content correctly on fresh and replay', async () => {
    let executionCount = 0;
    const key = `route-204-key-${Date.now()}`;

    const route = createRoute({
      dbInstance: db,
      idempotent: true,
      handler: async (ctx) => {
        executionCount++;
        expect(ctx.workspaceId).toBe(testWorkspaceId);
        return {
          status: 204,
        };
      },
    });

    // 1. First request returns 204 without throwing
    const req1 = new Request('http://localhost:3000/api/v1/delete-action', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${testSessionToken}`,
        'Idempotency-Key': key,
      },
    });

    const res1 = await route(req1);
    expect(res1.status).toBe(204);
    // 2. Response body is empty
    const text1 = await res1.text();
    expect(text1).toBe('');
    // 3. No JSON Content-Type header is emitted
    expect(res1.headers.get('content-type')).toBeNull();
    // 4. Request-ID header is present
    expect(res1.headers.get('x-request-id')).toBeDefined();
    expect(executionCount).toBe(1);

    // 5. Repeated request replays 204 without executing the handler again
    const req2 = new Request('http://localhost:3000/api/v1/delete-action', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${testSessionToken}`,
        'Idempotency-Key': key,
      },
    });

    const res2 = await route(req2);
    expect(res2.status).toBe(204);
    const text2 = await res2.text();
    expect(text2).toBe('');
    expect(res2.headers.get('content-type')).toBeNull();
    expect(res2.headers.get('x-request-id')).toBeDefined();
    // 6. Replay header is present on the repeated response
    expect(res2.headers.get('x-idempotent-replay')).toBe('true');
    expect(executionCount).toBe(1); // handler was not re-executed
  });

  it('10. handles JSON null body with status 200 and bodyless status 205', async () => {
    // A. status 200 with JSON null value retains application/json and returns null
    let exec200 = 0;
    const jsonNullRoute = createRoute({
      dbInstance: db,
      idempotent: true,
      handler: async () => {
        exec200++;
        return {
          status: 200,
          data: null,
        };
      },
    });

    const key200 = `key-json-null-${Date.now()}`;
    const reqJsonNull = new Request('http://localhost:3000/api/v1/json-null', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${testSessionToken}`,
        'Idempotency-Key': key200,
      },
    });

    const resJsonNull1 = await jsonNullRoute(reqJsonNull);
    expect(resJsonNull1.status).toBe(200);
    expect(resJsonNull1.headers.get('content-type')).toContain('application/json');
    const jsonVal1 = await resJsonNull1.json();
    expect(jsonVal1).toBeNull();
    expect(exec200).toBe(1);

    // Replay of JSON null 200 response
    const resJsonNull2 = await jsonNullRoute(reqJsonNull);
    expect(resJsonNull2.status).toBe(200);
    expect(resJsonNull2.headers.get('content-type')).toContain('application/json');
    expect(resJsonNull2.headers.get('x-idempotent-replay')).toBe('true');
    const jsonVal2 = await resJsonNull2.json();
    expect(jsonVal2).toBeNull();
    expect(exec200).toBe(1);

    // B. status 205 Reset Content has null body and no content-type
    const route205 = createRoute({
      dbInstance: db,
      idempotent: true,
      handler: async () => ({ status: 205 }),
    });

    const req205 = new Request('http://localhost:3000/api/v1/reset', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${testSessionToken}`,
        'Idempotency-Key': `key-205-${Date.now()}`,
      },
    });

    const res205 = await route205(req205);
    expect(res205.status).toBe(205);
    expect(await res205.text()).toBe('');
    expect(res205.headers.get('content-type')).toBeNull();
  });

  it('11. serializes concurrent requests with same key and different bodies: one succeeds, one receives IdempotencyMismatchError', async () => {
    const key = `concurrent-mismatch-${Date.now()}`;
    const payloadA = { action: 'create-a', val: 100 };
    const payloadB = { action: 'create-b', val: 200 };

    let executionCount = 0;
    let winningPayload: typeof payloadA | typeof payloadB | null = null;

    const waitForBlockedAdvisoryLock = async (timeoutMs = 5000): Promise<void> => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        const res = await pool.query(
          "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND granted = false",
        );
        if (Number(res.rows[0].count) > 0) {
          return;
        }
        await new Promise((r) => setTimeout(r, 10));
      }
    };

    const actionA = async () => {
      executionCount++;
      winningPayload = payloadA;
      await waitForBlockedAdvisoryLock();
      return { status: 201, body: { winner: 'A', val: payloadA.val } };
    };

    const actionB = async () => {
      executionCount++;
      winningPayload = payloadB;
      await waitForBlockedAdvisoryLock();
      return { status: 201, body: { winner: 'B', val: payloadB.val } };
    };

    const pA = withIdempotency({
      dbInstance: db,
      workspaceId: testWorkspaceId,
      key,
      method: 'POST',
      path: '/api/v1/concurrent-test',
      body: payloadA,
      action: actionA,
    });

    const pB = withIdempotency({
      dbInstance: db,
      workspaceId: testWorkspaceId,
      key,
      method: 'POST',
      path: '/api/v1/concurrent-test',
      body: payloadB,
      action: actionB,
    });

    const results = await Promise.allSettled([pA, pB]);

    // 1. Assert exactly one succeeded and one rejected
    const fulfilled = results.filter((r) => r.status === 'fulfilled') as PromiseFulfilledResult<{
      status: number;
      body: { winner: string; val: number };
      cached: boolean;
    }>[];
    const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    // 2. Assert the losing request received IdempotencyMismatchError
    expect(rejected[0]!.reason).toBeInstanceOf(IdempotencyMismatchError);

    // 3. Assert the winning action executed exactly once
    expect(executionCount).toBe(1);
    expect(fulfilled[0]!.value.status).toBe(201);
    expect(fulfilled[0]!.value.cached).toBe(false);

    // 4. Assert exactly one completed idempotency record exists in the database
    const rows = await db
      .select()
      .from(httpIdempotencyKeys)
      .where(
        and(eq(httpIdempotencyKeys.workspaceId, testWorkspaceId), eq(httpIdempotencyKeys.key, key)),
      );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.responseStatus).toBe(201);
    expect(rows[0]!.responseBody).toEqual(fulfilled[0]!.value.body);

    // 5. Assert the successful result is replayable
    const replayRes = await withIdempotency({
      dbInstance: db,
      workspaceId: testWorkspaceId,
      key,
      method: 'POST',
      path: '/api/v1/concurrent-test',
      body: winningPayload,
      action: async () => {
        throw new Error('Should not execute on replay');
      },
    });
    expect(replayRes.status).toBe(201);
    expect(replayRes.cached).toBe(true);
    expect(replayRes.body).toEqual(fulfilled[0]!.value.body);

    // 6. Assert replay with the losing payload continues to reject with IdempotencyMismatchError
    const losingPayload = winningPayload === payloadA ? payloadB : payloadA;
    await expect(
      withIdempotency({
        dbInstance: db,
        workspaceId: testWorkspaceId,
        key,
        method: 'POST',
        path: '/api/v1/concurrent-test',
        body: losingPayload,
        action: async () => {
          throw new Error('Should not execute on replay mismatch');
        },
      }),
    ).rejects.toThrow(IdempotencyMismatchError);

    // 7. Cleanup test record
    await db
      .delete(httpIdempotencyKeys)
      .where(
        and(eq(httpIdempotencyKeys.workspaceId, testWorkspaceId), eq(httpIdempotencyKeys.key, key)),
      );
  });
});
