import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import crypto from 'node:crypto';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from '@/server/db/schema';
import { workspaces, workspaceMembers, users } from '@/server/db/schema';
import { runMigrations } from '@/server/db/migrate';
import { seedGlobalMetrics, seedWorkspaceDataSources } from '@/server/db/seed';
import { issueAndroidTokenPair } from '@/server/auth/android-token';
import { GET as getMetrics } from '@/app/api/v1/metrics/route';
import {
  getMetricCatalogue,
  getMetricDefinitionByCode,
} from '@/server/modules/metrics/metrics.service';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test';

describe('Metrics API Integration Tests', () => {
  let pool: pg.Pool;
  let db: NodePgDatabase<typeof schema>;

  let workspaceAId: string;
  let userAId: string;
  let authHeadersA: Record<string, string>;

  let workspaceBId: string;
  let userBId: string;
  let authHeadersB: Record<string, string>;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    process.env.BETTER_AUTH_SECRET =
      'test_super_secret_signing_key_at_least_32_characters_long_1234';

    for (let i = 0; i < 10; i++) {
      try {
        const client = new pg.Client({ connectionString: TEST_DATABASE_URL });
        await client.connect();
        await client.query('SELECT 1');
        await client.end();
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }

    await runMigrations({ connectionString: TEST_DATABASE_URL });

    pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
    db = drizzle(pool, { schema });

    await pool.query(
      'TRUNCATE TABLE sync_changes, revisions, devices, data_sources, http_idempotency_keys, android_refresh_tokens, sessions, workspace_members, workspaces, users CASCADE',
    );

    // Seed global metrics
    await seedGlobalMetrics(db);

    // Setup Workspace A
    userAId = crypto.randomUUID();
    workspaceAId = crypto.randomUUID();

    await db.insert(users).values({
      id: userAId,
      name: 'User A',
      email: 'userA.metrics@vitaliq.test',
      emailVerified: true,
    });
    await db.insert(workspaces).values({
      id: workspaceAId,
      name: 'Workspace A',
    });
    await db.insert(workspaceMembers).values({
      workspaceId: workspaceAId,
      userId: userAId,
      role: 'owner',
    });
    await seedWorkspaceDataSources(db, workspaceAId);

    const tokenPairA = await issueAndroidTokenPair({
      userId: userAId,
      workspaceId: workspaceAId,
      userAgent: 'Test Agent A',
      dbInstance: db,
    });
    authHeadersA = {
      Authorization: `Bearer ${tokenPairA.accessToken}`,
      'Content-Type': 'application/json',
    };

    // Setup Workspace B
    userBId = crypto.randomUUID();
    workspaceBId = crypto.randomUUID();

    await db.insert(users).values({
      id: userBId,
      name: 'User B',
      email: 'userB.metrics@vitaliq.test',
      emailVerified: true,
    });
    await db.insert(workspaces).values({
      id: workspaceBId,
      name: 'Workspace B',
    });
    await db.insert(workspaceMembers).values({
      workspaceId: workspaceBId,
      userId: userBId,
      role: 'owner',
    });
    await seedWorkspaceDataSources(db, workspaceBId);

    const tokenPairB = await issueAndroidTokenPair({
      userId: userBId,
      workspaceId: workspaceBId,
      userAgent: 'Test Agent B',
      dbInstance: db,
    });
    authHeadersB = {
      Authorization: `Bearer ${tokenPairB.accessToken}`,
      'Content-Type': 'application/json',
    };
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  describe('GET /api/v1/metrics', () => {
    it('returns 401 when unauthenticated', async () => {
      const req = new Request('http://localhost:3000/api/v1/metrics', {
        method: 'GET',
      });
      const res = await getMetrics(req);
      expect(res.status).toBe(401);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
    });

    it('returns the seeded global metric catalogue with metadata and headers', async () => {
      const req = new Request('http://localhost:3000/api/v1/metrics', {
        method: 'GET',
        headers: authHeadersA,
      });
      const res = await getMetrics(req);
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('no-store');

      const data = await res.json();
      expect(data).toHaveProperty('data');
      expect(Array.isArray(data.data)).toBe(true);
      expect(data.data.length).toBeGreaterThan(0);

      // Verify known metric structures
      const steps = data.data.find((m: { code: string }) => m.code === 'steps');
      expect(steps).toBeDefined();
      expect(steps.canonical_unit).toBe('count');
      expect(steps.kind).toBe('daily_total');
      expect(steps.min_plausible).toBe(0);
      expect(steps.max_plausible).toBe(200000);
      expect(steps.aggregation).toBe('sum');

      const hr = data.data.find((m: { code: string }) => m.code === 'heart_rate_bpm');
      expect(hr).toBeDefined();
      expect(hr.canonical_unit).toBe('bpm');
      expect(hr.kind).toBe('interval');
      expect(hr.aggregation).toBe('avg');

      const weight = data.data.find((m: { code: string }) => m.code === 'weight_kg');
      expect(weight).toBeDefined();
      expect(weight.canonical_unit).toBe('kg');
      expect(weight.aggregation).toBe('latest');
    });

    it('returns the same global catalogue for different workspaces (workspace-independent)', async () => {
      const reqA = new Request('http://localhost:3000/api/v1/metrics', {
        method: 'GET',
        headers: authHeadersA,
      });
      const resA = await getMetrics(reqA);
      const dataA = await resA.json();

      const reqB = new Request('http://localhost:3000/api/v1/metrics', {
        method: 'GET',
        headers: authHeadersB,
      });
      const resB = await getMetrics(reqB);
      const dataB = await resB.json();

      expect(dataA.data.length).toBe(dataB.data.length);
      expect(dataA.data).toEqual(dataB.data);
    });
  });

  describe('Service unit lookup: getMetricDefinitionByCode', () => {
    it('returns metric definition for a known metric code', async () => {
      const def = await getMetricDefinitionByCode(db, 'steps');
      expect(def).not.toBeNull();
      expect(def?.code).toBe('steps');
      expect(def?.canonical_unit).toBe('count');
      expect(def?.aggregation).toBe('sum');
    });

    it('returns null for an unknown metric code', async () => {
      const def = await getMetricDefinitionByCode(db, 'non_existent_metric_code');
      expect(def).toBeNull();
    });
  });
});
