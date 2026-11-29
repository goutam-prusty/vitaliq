import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import crypto from 'node:crypto';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { eq, and, count } from 'drizzle-orm';
import * as schema from '@/server/db/schema';
import { workspaces, workspaceMembers, users, devices, observations } from '@/server/db/schema';
import { runMigrations } from '@/server/db/migrate';
import { seedGlobalMetrics, seedWorkspaceDataSources } from '@/server/db/seed';
import { issueAndroidTokenPair } from '@/server/auth/android-token';
import { POST as postBatchObservations } from '@/app/api/v1/observations/batch/route';
import { GET as getObservations } from '@/app/api/v1/observations/route';
import { buildObservationDedupeKey } from '@vitaliq/contracts';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test';

let v7Counter = 200;
function nextUuidV7(): string {
  const hex = (v7Counter++).toString(16).padStart(12, '0');
  return `0193f0c2-7b1e-7cc0-9a1e-${hex}`;
}

describe('Observations API Integration Tests', () => {
  let pool: pg.Pool;
  let db: NodePgDatabase<typeof schema>;

  // Workspace A
  let workspaceAId: string;
  let userAId: string;
  let authHeadersA: Record<string, string>;
  let deviceAId: string;

  // Workspace B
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
      'TRUNCATE TABLE observations, sync_changes, revisions, devices, data_sources, http_idempotency_keys, android_refresh_tokens, sessions, workspace_members, workspaces, users CASCADE',
    );

    await seedGlobalMetrics(db);

    // Setup Workspace A
    userAId = crypto.randomUUID();
    workspaceAId = crypto.randomUUID();

    await db.insert(users).values({
      id: userAId,
      name: 'User A Observations',
      email: 'userA.obs@vitaliq.test',
      emailVerified: true,
    });
    await db.insert(workspaces).values({
      id: workspaceAId,
      name: 'Workspace A Obs',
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
      userAgent: 'Obs Test Agent A',
      dbInstance: db,
    });
    authHeadersA = {
      Authorization: `Bearer ${tokenPairA.accessToken}`,
      'Content-Type': 'application/json',
    };

    deviceAId = nextUuidV7();
    await db.insert(devices).values({
      id: deviceAId,
      workspaceId: workspaceAId,
      kind: 'watch',
      manufacturer: 'Garmin',
      model: 'Forerunner 265',
    });

    // Setup Workspace B
    userBId = crypto.randomUUID();
    workspaceBId = crypto.randomUUID();

    await db.insert(users).values({
      id: userBId,
      name: 'User B Observations',
      email: 'userB.obs@vitaliq.test',
      emailVerified: true,
    });
    await db.insert(workspaces).values({
      id: workspaceBId,
      name: 'Workspace B Obs',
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
      userAgent: 'Obs Test Agent B',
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

  describe('POST /api/v1/observations/batch', () => {
    it('returns 401 when unauthenticated', async () => {
      const req = new Request('http://localhost:3000/api/v1/observations/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [] }),
      });
      const res = await postBatchObservations(req);
      expect(res.status).toBe(401);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
    });

    it('rejects batch over 500 items with 422', async () => {
      const items = Array.from({ length: 501 }, (_, i) => ({
        metric_code: 'steps',
        value_numeric: 100,
        unit: 'count',
        start_at: '2026-11-29T10:00:00.000Z',
        end_at: '2026-11-29T10:15:00.000Z',
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-29',
        source: 'manual_entry',
        data_origin: 'manual_entry',
      }));

      const req = new Request('http://localhost:3000/api/v1/observations/batch', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({ items }),
      });
      const res = await postBatchObservations(req);
      expect(res.status).toBe(422);
      const data = await res.json();
      expect(data.title).toBe('Validation failed');
    });

    it('rejects unknown metric code with 422', async () => {
      const req = new Request('http://localhost:3000/api/v1/observations/batch', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({
          items: [
            {
              metric_code: 'invalid_metric_xyz',
              value_numeric: 100,
              unit: 'count',
              start_at: '2026-11-29T10:00:00.000Z',
              end_at: '2026-11-29T10:15:00.000Z',
              tz_offset_minutes: 0,
              tz_id: 'UTC',
              local_date: '2026-11-29',
              source: 'manual_entry',
              data_origin: 'manual_entry',
            },
          ],
        }),
      });
      const res = await postBatchObservations(req);
      expect(res.status).toBe(422);
      const data = await res.json();
      expect(data.detail).toContain('Unknown metric code');
    });

    it('rejects non-canonical unit with 422', async () => {
      const req = new Request('http://localhost:3000/api/v1/observations/batch', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({
          items: [
            {
              metric_code: 'steps',
              value_numeric: 100,
              unit: 'miles', // Canonical unit for steps is count
              start_at: '2026-11-29T10:00:00.000Z',
              end_at: '2026-11-29T10:15:00.000Z',
              tz_offset_minutes: 0,
              tz_id: 'UTC',
              local_date: '2026-11-29',
              source: 'manual_entry',
              data_origin: 'manual_entry',
            },
          ],
        }),
      });
      const res = await postBatchObservations(req);
      expect(res.status).toBe(422);
      const data = await res.json();
      expect(data.detail).toContain('Invalid unit');
    });

    it('rejects invalid local_date consistency with 422', async () => {
      const req = new Request('http://localhost:3000/api/v1/observations/batch', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({
          items: [
            {
              metric_code: 'steps',
              value_numeric: 100,
              unit: 'count',
              start_at: '2026-11-29T10:00:00.000Z',
              end_at: '2026-11-29T10:15:00.000Z',
              tz_offset_minutes: 0,
              tz_id: 'UTC',
              local_date: '2026-11-28', // inconsistent with start_at 2026-11-29
              source: 'manual_entry',
              data_origin: 'manual_entry',
            },
          ],
        }),
      });
      const res = await postBatchObservations(req);
      expect(res.status).toBe(422);
    });

    it('successfully ingests valid observation batch with external_id dedupe key', async () => {
      const externalId = 'ext-health-connect-step-001';
      const req = new Request('http://localhost:3000/api/v1/observations/batch', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({
          items: [
            {
              metric_code: 'steps',
              value_numeric: 250,
              unit: 'count',
              start_at: '2026-11-29T08:00:00.000Z',
              end_at: '2026-11-29T08:15:00.000Z',
              tz_offset_minutes: 0,
              tz_id: 'UTC',
              local_date: '2026-11-29',
              source: 'health_connect',
              data_origin: 'device',
              external_id: externalId,
              device_id: deviceAId,
            },
          ],
        }),
      });
      const res = await postBatchObservations(req);
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('no-store');

      const data = await res.json();
      expect(data.inserted_count).toBe(1);
      expect(data.duplicate_count).toBe(0);
      expect(data.results.length).toBe(1);
      expect(data.results[0].status).toBe('applied');
      expect(data.results[0].dedupe_key).toBe(`health_connect:device:${externalId}`);

      // Verify row stored in PostgreSQL
      const row = await db
        .select()
        .from(observations)
        .where(eq(observations.id, data.results[0].id));
      expect(row.length).toBe(1);
      expect(row[0]!.workspaceId).toBe(workspaceAId);
      expect(Number(row[0]!.valueNumeric)).toBe(250);
      expect(row[0]!.dedupeKey).toBe(`health_connect:device:${externalId}`);
      expect(row[0]!.deviceId).toBe(deviceAId);
    });

    it('returns duplicate status and does not insert second row on duplicate external_id submission', async () => {
      const externalId = 'ext-health-connect-step-001';
      const initialCount = await db
        .select({ count: count() })
        .from(observations)
        .where(eq(observations.workspaceId, workspaceAId));

      const req = new Request('http://localhost:3000/api/v1/observations/batch', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({
          items: [
            {
              metric_code: 'steps',
              value_numeric: 250,
              unit: 'count',
              start_at: '2026-11-29T08:00:00.000Z',
              end_at: '2026-11-29T08:15:00.000Z',
              tz_offset_minutes: 0,
              tz_id: 'UTC',
              local_date: '2026-11-29',
              source: 'health_connect',
              data_origin: 'device',
              external_id: externalId,
            },
          ],
        }),
      });
      const res = await postBatchObservations(req);
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.inserted_count).toBe(0);
      expect(data.duplicate_count).toBe(1);
      expect(data.results[0].status).toBe('duplicate');
      expect(data.results[0].dedupe_key).toBe(`health_connect:device:${externalId}`);

      const finalCount = await db
        .select({ count: count() })
        .from(observations)
        .where(eq(observations.workspaceId, workspaceAId));
      expect(finalCount[0]!.count).toBe(initialCount[0]!.count);
    });

    it('generates deterministic hash-based dedupe key and handles deduplication when external_id is omitted', async () => {
      const expectedKey = buildObservationDedupeKey({
        workspace_id: workspaceAId,
        metric: 'heart_rate_bpm',
        start: '2026-11-29T09:00:00.000Z',
        end: '2026-11-29T09:00:00.000Z',
        value: 72.0,
        source: 'manual_entry',
        data_origin: 'manual_entry',
      });
      expect(expectedKey).toMatch(/^h1:[a-f0-9]{32}$/);

      // First submission: inserted
      const req1 = new Request('http://localhost:3000/api/v1/observations/batch', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({
          items: [
            {
              metric_code: 'heart_rate_bpm',
              value_numeric: 72,
              unit: 'bpm',
              start_at: '2026-11-29T09:00:00.000Z',
              end_at: '2026-11-29T09:00:00.000Z',
              tz_offset_minutes: 0,
              tz_id: 'UTC',
              local_date: '2026-11-29',
              source: 'manual_entry',
              data_origin: 'manual_entry',
            },
          ],
        }),
      });
      const res1 = await postBatchObservations(req1);
      const data1 = await res1.json();
      expect(data1.inserted_count).toBe(1);
      expect(data1.results[0].status).toBe('applied');
      expect(data1.results[0].dedupe_key).toBe(expectedKey);

      // Re-submission: duplicate
      const req2 = new Request('http://localhost:3000/api/v1/observations/batch', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({
          items: [
            {
              metric_code: 'heart_rate_bpm',
              value_numeric: 72,
              unit: 'bpm',
              start_at: '2026-11-29T09:00:00.000Z',
              end_at: '2026-11-29T09:00:00.000Z',
              tz_offset_minutes: 0,
              tz_id: 'UTC',
              local_date: '2026-11-29',
              source: 'manual_entry',
              data_origin: 'manual_entry',
            },
          ],
        }),
      });
      const res2 = await postBatchObservations(req2);
      const data2 = await res2.json();
      expect(data2.inserted_count).toBe(0);
      expect(data2.duplicate_count).toBe(1);
      expect(data2.results[0].status).toBe('duplicate');
      expect(data2.results[0].id).toBe(data1.results[0].id);
    });

    it('safely handles concurrent duplicate submissions creating exactly one row', async () => {
      const concurrentItem = {
        metric_code: 'spo2_pct',
        value_numeric: 98,
        unit: 'percent',
        start_at: '2026-11-29T11:00:00.000Z',
        end_at: '2026-11-29T11:00:00.000Z',
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-29',
        source: 'health_connect',
        data_origin: 'device',
        external_id: 'ext-health-connect-spo2-concurrent-1',
      };

      const requests = Array.from({ length: 5 }, () =>
        postBatchObservations(
          new Request('http://localhost:3000/api/v1/observations/batch', {
            method: 'POST',
            headers: authHeadersA,
            body: JSON.stringify({ items: [concurrentItem] }),
          }),
        ),
      );

      const responses = await Promise.all(requests);
      for (const res of responses) {
        expect(res.status).toBe(200);
      }

      const bodies = await Promise.all(responses.map((r) => r.json()));
      const totalInserted = bodies.reduce((sum, b) => sum + b.inserted_count, 0);
      const totalDuplicates = bodies.reduce((sum, b) => sum + b.duplicate_count, 0);

      expect(totalInserted).toBe(1);
      expect(totalDuplicates).toBe(4);

      // Verify exactly one observation exists in the database
      const rows = await db
        .select()
        .from(observations)
        .where(
          and(
            eq(observations.workspaceId, workspaceAId),
            eq(
              observations.dedupeKey,
              'health_connect:device:ext-health-connect-spo2-concurrent-1',
            ),
          ),
        );
      expect(rows.length).toBe(1);
    });
  });

  describe('GET /api/v1/observations', () => {
    beforeAll(async () => {
      // Ingest test dataset for aggregation in Workspace A:
      // Hour 12: 12:00 (value 60 bpm), 12:30 (value 80 bpm) -> avg = 70
      // Hour 13: 13:15 (value 90 bpm) -> avg = 90
      // Hour 14: absent / no data
      // Hour 15: 15:00 (value 100 bpm) -> avg = 100
      // Steps for day aggregation:
      // 2026-11-28: 5000 steps
      // 2026-11-29: 3000 + 4000 = 7000 steps
      const batchPayload = {
        items: [
          {
            metric_code: 'heart_rate_bpm',
            value_numeric: 60,
            unit: 'bpm',
            start_at: '2026-11-29T12:00:00.000Z',
            end_at: '2026-11-29T12:00:00.000Z',
            tz_offset_minutes: 0,
            tz_id: 'UTC',
            local_date: '2026-11-29',
            source: 'manual_entry',
            data_origin: 'manual_entry',
            external_id: 'hr-1200',
          },
          {
            metric_code: 'heart_rate_bpm',
            value_numeric: 80,
            unit: 'bpm',
            start_at: '2026-11-29T12:30:00.000Z',
            end_at: '2026-11-29T12:30:00.000Z',
            tz_offset_minutes: 0,
            tz_id: 'UTC',
            local_date: '2026-11-29',
            source: 'manual_entry',
            data_origin: 'manual_entry',
            external_id: 'hr-1230',
          },
          {
            metric_code: 'heart_rate_bpm',
            value_numeric: 90,
            unit: 'bpm',
            start_at: '2026-11-29T13:15:00.000Z',
            end_at: '2026-11-29T13:15:00.000Z',
            tz_offset_minutes: 0,
            tz_id: 'UTC',
            local_date: '2026-11-29',
            source: 'manual_entry',
            data_origin: 'manual_entry',
            external_id: 'hr-1315',
          },
          {
            metric_code: 'heart_rate_bpm',
            value_numeric: 100,
            unit: 'bpm',
            start_at: '2026-11-29T15:00:00.000Z',
            end_at: '2026-11-29T15:00:00.000Z',
            tz_offset_minutes: 0,
            tz_id: 'UTC',
            local_date: '2026-11-29',
            source: 'manual_entry',
            data_origin: 'manual_entry',
            external_id: 'hr-1500',
          },
          {
            metric_code: 'steps',
            value_numeric: 5000,
            unit: 'count',
            start_at: '2026-11-28T09:00:00.000Z',
            end_at: '2026-11-28T18:00:00.000Z',
            tz_offset_minutes: 0,
            tz_id: 'UTC',
            local_date: '2026-11-28',
            source: 'manual_entry',
            data_origin: 'manual_entry',
            external_id: 'steps-nov28',
          },
          {
            metric_code: 'steps',
            value_numeric: 3000,
            unit: 'count',
            start_at: '2026-11-29T09:00:00.000Z',
            end_at: '2026-11-29T12:00:00.000Z',
            tz_offset_minutes: 0,
            tz_id: 'UTC',
            local_date: '2026-11-29',
            source: 'manual_entry',
            data_origin: 'manual_entry',
            external_id: 'steps-nov29-am',
          },
          {
            metric_code: 'steps',
            value_numeric: 4000,
            unit: 'count',
            start_at: '2026-11-29T14:00:00.000Z',
            end_at: '2026-11-29T18:00:00.000Z',
            tz_offset_minutes: 0,
            tz_id: 'UTC',
            local_date: '2026-11-29',
            source: 'manual_entry',
            data_origin: 'manual_entry',
            external_id: 'steps-nov29-pm',
          },
        ],
      };

      const res = await postBatchObservations(
        new Request('http://localhost:3000/api/v1/observations/batch', {
          method: 'POST',
          headers: authHeadersA,
          body: JSON.stringify(batchPayload),
        }),
      );
      expect(res.status).toBe(200);
    });

    it('returns raw observations with keyset pagination when group=none', async () => {
      const req = new Request(
        'http://localhost:3000/api/v1/observations?metric=heart_rate_bpm&limit=2',
        {
          method: 'GET',
          headers: authHeadersA,
        },
      );
      const res = await getObservations(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.data.length).toBe(2);
      expect(data.page.has_more).toBe(true);
      expect(data.page.next_cursor).toBeDefined();

      // Page 2
      const req2 = new Request(
        `http://localhost:3000/api/v1/observations?metric=heart_rate_bpm&limit=2&cursor=${data.page.next_cursor}`,
        {
          method: 'GET',
          headers: authHeadersA,
        },
      );
      const res2 = await getObservations(req2);
      const data2 = await res2.json();
      expect(data2.data.length).toBeGreaterThan(0);
      expect(data2.data[0].id).not.toBe(data.data[0].id);
    });

    it('enforces workspace isolation: Workspace B cannot see Workspace A observations', async () => {
      const reqB = new Request('http://localhost:3000/api/v1/observations?metric=heart_rate_bpm', {
        method: 'GET',
        headers: authHeadersB,
      });
      const resB = await getObservations(reqB);
      expect(resB.status).toBe(200);
      const dataB = await resB.json();
      expect(dataB.data.length).toBe(0);
    });

    it('aggregates heart_rate_bpm with group=hour and avg rule; missing buckets absent', async () => {
      const req = new Request(
        'http://localhost:3000/api/v1/observations?metric=heart_rate_bpm&group=hour&from=2026-11-29T12:00:00.000Z&to=2026-11-29T16:00:00.000Z',
        {
          method: 'GET',
          headers: authHeadersA,
        },
      );
      const res = await getObservations(req);
      expect(res.status).toBe(200);
      const data = await res.json();

      expect(data.metric).toBe('heart_rate_bpm');
      expect(data.unit).toBe('bpm');
      expect(data.aggregation).toBe('avg');
      expect(data.group).toBe('hour');

      // 3 buckets present: 12:00, 13:00, 15:00. Bucket 14:00 is absent (never zero-filled)!
      expect(data.data.length).toBe(3);

      // Bucket 1: 12:00 avg of 60 and 80 = 70
      expect(data.data[0].bucket).toBe('2026-11-29T12:00:00Z');
      expect(data.data[0].value).toBe(70);

      // Bucket 2: 13:00 avg of 90 = 90
      expect(data.data[1].bucket).toBe('2026-11-29T13:00:00Z');
      expect(data.data[1].value).toBe(90);

      // Bucket 3: 15:00 avg of 100 = 100
      expect(data.data[2].bucket).toBe('2026-11-29T15:00:00Z');
      expect(data.data[2].value).toBe(100);
    });

    it('aggregates steps with group=day and sum rule', async () => {
      const req = new Request(
        'http://localhost:3000/api/v1/observations?metric=steps&group=day&from=2026-11-28T00:00:00.000Z&to=2026-11-30T00:00:00.000Z',
        {
          method: 'GET',
          headers: authHeadersA,
        },
      );
      const res = await getObservations(req);
      expect(res.status).toBe(200);
      const data = await res.json();

      expect(data.metric).toBe('steps');
      expect(data.unit).toBe('count');
      expect(data.aggregation).toBe('sum');
      expect(data.group).toBe('day');

      // Nov 28: 5000, Nov 29: 250 + 3000 + 4000 = 7250
      expect(data.data.length).toBe(2);
      expect(data.data[0].bucket).toBe('2026-11-28');
      expect(data.data[0].value).toBe(5000);
      expect(data.data[1].bucket).toBe('2026-11-29');
      expect(data.data[1].value).toBe(7250);
    });
  });
});
