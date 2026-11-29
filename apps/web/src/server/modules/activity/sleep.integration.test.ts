import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import crypto from 'node:crypto';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { eq, and } from 'drizzle-orm';
import * as schema from '@/server/db/schema';
import {
  workspaces,
  workspaceMembers,
  users,
  devices,
  sleepSessions,
  sleepStages,
  syncChanges,
} from '@/server/db/schema';
import { runMigrations } from '@/server/db/migrate';
import { seedGlobalMetrics, seedWorkspaceDataSources } from '@/server/db/seed';
import { issueAndroidTokenPair } from '@/server/auth/android-token';
import { GET as getSleepCollection } from '@/app/api/v1/sleep-sessions/route';
import {
  GET as getSleepById,
  PUT as putSleepById,
  DELETE as deleteSleepById,
} from '@/app/api/v1/sleep-sessions/[id]/route';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test';

let v7Counter = 400;
function nextUuidV7(): string {
  const hex = (v7Counter++).toString(16).padStart(12, '0');
  return `0193f0c2-7b1e-7cc0-9a1e-${hex}`;
}

describe('Sleep Sessions API Integration Tests', () => {
  let pool: pg.Pool;
  let db: NodePgDatabase<typeof schema>;

  // Workspace A
  let workspaceAId: string;
  let userAId: string;
  let authHeadersA: Record<string, string>;
  let watchAId: string;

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
      'TRUNCATE TABLE sleep_stages, sleep_sessions, sync_changes, revisions, devices, data_sources, http_idempotency_keys, android_refresh_tokens, sessions, workspace_members, workspaces, users CASCADE',
    );

    await seedGlobalMetrics(db);

    // Setup Workspace A
    userAId = crypto.randomUUID();
    workspaceAId = crypto.randomUUID();

    await db.insert(users).values({
      id: userAId,
      name: 'User A Sleep',
      email: 'userA.sleep@vitaliq.test',
      emailVerified: true,
    });
    await db.insert(workspaces).values({
      id: workspaceAId,
      name: 'Workspace A Sleep',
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
      userAgent: 'Sleep Test Agent A',
      dbInstance: db,
    });
    authHeadersA = {
      Authorization: `Bearer ${tokenPairA.accessToken}`,
      'Content-Type': 'application/json',
    };

    watchAId = nextUuidV7();
    await db.insert(devices).values({
      id: watchAId,
      workspaceId: workspaceAId,
      kind: 'watch',
      manufacturer: 'Garmin',
      model: 'Forerunner 965',
    });

    // Setup Workspace B
    userBId = crypto.randomUUID();
    workspaceBId = crypto.randomUUID();

    await db.insert(users).values({
      id: userBId,
      name: 'User B Sleep',
      email: 'userB.sleep@vitaliq.test',
      emailVerified: true,
    });
    await db.insert(workspaces).values({
      id: workspaceBId,
      name: 'Workspace B Sleep',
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
      userAgent: 'Sleep Test Agent B',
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

  describe('PUT /api/v1/sleep-sessions/{id}', () => {
    it('returns 401 when unauthenticated', async () => {
      const id = nextUuidV7();
      const req = new Request(`http://localhost:3000/api/v1/sleep-sessions/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const res = await putSleepById(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(401);
    });

    it('rejects sleep session when end_at is before start_at', async () => {
      const id = nextUuidV7();
      const payload = {
        start_at: '2026-11-29T07:00:00.000Z',
        end_at: '2026-11-29T06:00:00.000Z', // invalid: end before start
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-29',
        total_sleep_minutes: 420,
        awake_minutes: 30,
        source: 'health_connect',
      };

      const req = new Request(`http://localhost:3000/api/v1/sleep-sessions/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });
      const res = await putSleepById(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(422);
    });

    it('rejects sleep session when stage interval lies outside parent session', async () => {
      const id = nextUuidV7();
      const payload = {
        start_at: '2026-11-28T23:00:00.000Z',
        end_at: '2026-11-29T07:00:00.000Z',
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-29', // wake-up calendar date
        total_sleep_minutes: 420,
        awake_minutes: 60,
        source: 'health_connect',
        stages: [
          {
            stage: 'light',
            start_at: '2026-11-28T22:30:00.000Z', // starts BEFORE session start!
            end_at: '2026-11-29T00:00:00.000Z',
          },
        ],
      };

      const req = new Request(`http://localhost:3000/api/v1/sleep-sessions/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });
      const res = await putSleepById(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(422);
      const data = await res.json();
      expect(data.errors.some((e: any) => e.path.includes('stages'))).toBe(true);
    });

    it('creates sleep session with embedded stages returning 201 and sync change log', async () => {
      const id = nextUuidV7();
      const payload = {
        start_at: '2026-11-28T23:00:00.000Z',
        end_at: '2026-11-29T07:00:00.000Z',
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-29', // Wake-up date per DATABASE_DESIGN.md
        total_sleep_minutes: 420,
        awake_minutes: 60,
        source: 'health_connect',
        data_origin: 'com.garmin.android.apps.connectmobile',
        device_id: watchAId,
        stages: [
          {
            stage: 'light',
            start_at: '2026-11-28T23:00:00.000Z',
            end_at: '2026-11-29T01:00:00.000Z',
          },
          {
            stage: 'deep',
            start_at: '2026-11-29T01:00:00.000Z',
            end_at: '2026-11-29T03:00:00.000Z',
          },
          {
            stage: 'rem',
            start_at: '2026-11-29T03:00:00.000Z',
            end_at: '2026-11-29T05:00:00.000Z',
          },
          {
            stage: 'light',
            start_at: '2026-11-29T05:00:00.000Z',
            end_at: '2026-11-29T06:45:00.000Z',
          },
          {
            stage: 'awake',
            start_at: '2026-11-29T06:45:00.000Z',
            end_at: '2026-11-29T07:00:00.000Z',
          },
        ],
      };

      const req = new Request(`http://localhost:3000/api/v1/sleep-sessions/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });
      const res = await putSleepById(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(201);
      expect(res.headers.get('Cache-Control')).toBe('no-store');

      const data = await res.json();
      expect(data.id).toBe(id);
      expect(data.version).toBe(1);
      expect(data.local_date).toBe('2026-11-29');
      expect(data.stages.length).toBe(5);
      expect(data.device.id).toBe(watchAId);

      // Verify PostgreSQL rows
      const [sessionRow] = await db.select().from(sleepSessions).where(eq(sleepSessions.id, id));
      expect(sessionRow).toBeDefined();
      expect(sessionRow!.workspaceId).toBe(workspaceAId);

      const stageRows = await db.select().from(sleepStages).where(eq(sleepStages.sessionId, id));
      expect(stageRows.length).toBe(5);

      // Verify sync change log
      const changes = await db
        .select()
        .from(syncChanges)
        .where(
          and(
            eq(syncChanges.workspaceId, workspaceAId),
            eq(syncChanges.entityId, id),
            eq(syncChanges.entityType, 'sleep_session'),
          ),
        );
      expect(changes.length).toBe(1);
      expect(changes[0]!.op).toBe('upsert');
    });

    it('returns 200 on identical PUT replay without creating extra sync changes or duplicate stages', async () => {
      const id = nextUuidV7();
      const payload = {
        start_at: '2026-11-27T23:30:00.000Z',
        end_at: '2026-11-28T07:30:00.000Z',
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-28',
        total_sleep_minutes: 420,
        awake_minutes: 60,
        source: 'manual_entry',
        stages: [
          {
            stage: 'light',
            start_at: '2026-11-27T23:30:00.000Z',
            end_at: '2026-11-28T04:00:00.000Z',
          },
          {
            stage: 'deep',
            start_at: '2026-11-28T04:00:00.000Z',
            end_at: '2026-11-28T07:30:00.000Z',
          },
        ],
      };

      // 1. Initial PUT
      const res1 = await putSleepById(
        new Request(`http://localhost:3000/api/v1/sleep-sessions/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify(payload),
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(res1.status).toBe(201);
      const data1 = await res1.json();
      expect(data1.version).toBe(1);

      // 2. Replay PUT
      const res2 = await putSleepById(
        new Request(`http://localhost:3000/api/v1/sleep-sessions/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify(payload),
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(res2.status).toBe(200);
      const data2 = await res2.json();
      expect(data2.version).toBe(1);

      // Verify stage count did not double
      const stageRows = await db.select().from(sleepStages).where(eq(sleepStages.sessionId, id));
      expect(stageRows.length).toBe(2);

      // Verify only 1 change log entry
      const changes = await db
        .select()
        .from(syncChanges)
        .where(
          and(
            eq(syncChanges.workspaceId, workspaceAId),
            eq(syncChanges.entityId, id),
            eq(syncChanges.entityType, 'sleep_session'),
          ),
        );
      expect(changes.length).toBe(1);
    });

    it('returns 409 Conflict when PUT replay has differing payload', async () => {
      const id = nextUuidV7();
      const payloadOriginal = {
        start_at: '2026-11-26T23:00:00.000Z',
        end_at: '2026-11-27T06:00:00.000Z',
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-27',
        total_sleep_minutes: 380,
        awake_minutes: 40,
        source: 'manual_entry',
      };

      const res1 = await putSleepById(
        new Request(`http://localhost:3000/api/v1/sleep-sessions/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify(payloadOriginal),
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(res1.status).toBe(201);

      // Differing payload with different end_at
      const payloadDiffering = {
        ...payloadOriginal,
        end_at: '2026-11-27T07:00:00.000Z',
      };

      const res2 = await putSleepById(
        new Request(`http://localhost:3000/api/v1/sleep-sessions/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify(payloadDiffering),
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(res2.status).toBe(409);
    });
  });

  describe('GET /api/v1/sleep-sessions/{id}', () => {
    it('returns 200 with embedded stages sorted deterministically by start_at asc', async () => {
      const id = nextUuidV7();
      const payload = {
        start_at: '2026-11-25T22:00:00.000Z',
        end_at: '2026-11-26T06:00:00.000Z',
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-26',
        total_sleep_minutes: 420,
        awake_minutes: 60,
        source: 'manual_entry',
        stages: [
          {
            stage: 'deep',
            start_at: '2026-11-25T23:00:00.000Z',
            end_at: '2026-11-26T01:00:00.000Z',
          },
          {
            stage: 'light',
            start_at: '2026-11-25T22:00:00.000Z',
            end_at: '2026-11-25T23:00:00.000Z',
          },
        ],
      };

      await putSleepById(
        new Request(`http://localhost:3000/api/v1/sleep-sessions/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify(payload),
        }),
        { params: Promise.resolve({ id }) },
      );

      const res = await getSleepById(
        new Request(`http://localhost:3000/api/v1/sleep-sessions/${id}`, {
          method: 'GET',
          headers: authHeadersA,
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.id).toBe(id);
      expect(data.stages.length).toBe(2);
      // Deterministically sorted: stage 0 starts at 22:00, stage 1 starts at 23:00
      expect(data.stages[0].start_at).toBe('2026-11-25T22:00:00.000Z');
      expect(data.stages[1].start_at).toBe('2026-11-25T23:00:00.000Z');
    });

    it('returns 404 for foreign workspace without disclosing existence', async () => {
      const id = nextUuidV7();
      await putSleepById(
        new Request(`http://localhost:3000/api/v1/sleep-sessions/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify({
            start_at: '2026-11-24T22:00:00.000Z',
            end_at: '2026-11-25T06:00:00.000Z',
            tz_offset_minutes: 0,
            tz_id: 'UTC',
            local_date: '2026-11-25',
            total_sleep_minutes: 420,
            awake_minutes: 60,
            source: 'manual_entry',
          }),
        }),
        { params: Promise.resolve({ id }) },
      );

      const resB = await getSleepById(
        new Request(`http://localhost:3000/api/v1/sleep-sessions/${id}`, {
          method: 'GET',
          headers: authHeadersB,
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(resB.status).toBe(404);
    });
  });

  describe('GET /api/v1/sleep-sessions (collection)', () => {
    it('returns keyset-paginated results and enforces workspace isolation', async () => {
      const resA = await getSleepCollection(
        new Request('http://localhost:3000/api/v1/sleep-sessions?limit=2', {
          method: 'GET',
          headers: authHeadersA,
        }),
      );
      expect(resA.status).toBe(200);
      const dataA = await resA.json();
      expect(dataA.data.length).toBeGreaterThan(0);
      expect(dataA.page).toBeDefined();

      const resB = await getSleepCollection(
        new Request('http://localhost:3000/api/v1/sleep-sessions', {
          method: 'GET',
          headers: authHeadersB,
        }),
      );
      expect(resB.status).toBe(200);
      const dataB = await resB.json();
      expect(dataB.data.length).toBe(0);
    });
  });

  describe('DELETE /api/v1/sleep-sessions/{id}', () => {
    it('soft deletes resource returning 204 and tombstone change log; subsequent GET returns 404', async () => {
      const id = nextUuidV7();
      await putSleepById(
        new Request(`http://localhost:3000/api/v1/sleep-sessions/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify({
            start_at: '2026-11-23T22:00:00.000Z',
            end_at: '2026-11-24T06:00:00.000Z',
            tz_offset_minutes: 0,
            tz_id: 'UTC',
            local_date: '2026-11-24',
            total_sleep_minutes: 420,
            awake_minutes: 60,
            source: 'manual_entry',
          }),
        }),
        { params: Promise.resolve({ id }) },
      );

      // DELETE
      const delRes = await deleteSleepById(
        new Request(`http://localhost:3000/api/v1/sleep-sessions/${id}`, {
          method: 'DELETE',
          headers: authHeadersA,
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(delRes.status).toBe(204);

      // Verify soft delete marker
      const [row] = await db.select().from(sleepSessions).where(eq(sleepSessions.id, id));
      expect(row).toBeDefined();
      expect(row!.deletedAt).not.toBeNull();

      // Verify tombstone sync change
      const changes = await db
        .select()
        .from(syncChanges)
        .where(
          and(
            eq(syncChanges.workspaceId, workspaceAId),
            eq(syncChanges.entityId, id),
            eq(syncChanges.op, 'delete'),
          ),
        );
      expect(changes.length).toBe(1);

      // GET returns 404
      const getRes = await getSleepById(
        new Request(`http://localhost:3000/api/v1/sleep-sessions/${id}`, {
          method: 'GET',
          headers: authHeadersA,
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(getRes.status).toBe(404);

      // Repeated DELETE returns 204
      const repeatDel = await deleteSleepById(
        new Request(`http://localhost:3000/api/v1/sleep-sessions/${id}`, {
          method: 'DELETE',
          headers: authHeadersA,
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(repeatDel.status).toBe(204);
    });

    it('returns 404 when deleting from foreign workspace without disclosing existence', async () => {
      const id = nextUuidV7();
      await putSleepById(
        new Request(`http://localhost:3000/api/v1/sleep-sessions/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify({
            start_at: '2026-11-22T22:00:00.000Z',
            end_at: '2026-11-23T06:00:00.000Z',
            tz_offset_minutes: 0,
            tz_id: 'UTC',
            local_date: '2026-11-23',
            total_sleep_minutes: 420,
            awake_minutes: 60,
            source: 'manual_entry',
          }),
        }),
        { params: Promise.resolve({ id }) },
      );

      const delResB = await deleteSleepById(
        new Request(`http://localhost:3000/api/v1/sleep-sessions/${id}`, {
          method: 'DELETE',
          headers: authHeadersB,
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(delResB.status).toBe(404);
    });
  });
});
