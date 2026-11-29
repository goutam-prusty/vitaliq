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
  exerciseSessions,
  syncChanges,
} from '@/server/db/schema';
import { runMigrations } from '@/server/db/migrate';
import { seedGlobalMetrics, seedWorkspaceDataSources } from '@/server/db/seed';
import { issueAndroidTokenPair } from '@/server/auth/android-token';
import { GET as getExerciseCollection } from '@/app/api/v1/exercise-sessions/route';
import {
  GET as getExerciseById,
  PUT as putExerciseById,
  DELETE as deleteExerciseById,
} from '@/app/api/v1/exercise-sessions/[id]/route';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test';

let v7Counter = 500;
function nextUuidV7(): string {
  const hex = (v7Counter++).toString(16).padStart(12, '0');
  return `0193f0c2-7b1e-7cc0-9a1e-${hex}`;
}

describe('Exercise Sessions API Integration Tests', () => {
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
      'TRUNCATE TABLE exercise_sessions, sync_changes, revisions, devices, data_sources, http_idempotency_keys, android_refresh_tokens, sessions, workspace_members, workspaces, users CASCADE',
    );

    await seedGlobalMetrics(db);

    // Setup Workspace A
    userAId = crypto.randomUUID();
    workspaceAId = crypto.randomUUID();

    await db.insert(users).values({
      id: userAId,
      name: 'User A Exercise',
      email: 'userA.exercise@vitaliq.test',
      emailVerified: true,
    });
    await db.insert(workspaces).values({
      id: workspaceAId,
      name: 'Workspace A Exercise',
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
      userAgent: 'Exercise Test Agent A',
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
      manufacturer: 'Apple',
      model: 'Watch Series 9',
    });

    // Setup Workspace B
    userBId = crypto.randomUUID();
    workspaceBId = crypto.randomUUID();

    await db.insert(users).values({
      id: userBId,
      name: 'User B Exercise',
      email: 'userB.exercise@vitaliq.test',
      emailVerified: true,
    });
    await db.insert(workspaces).values({
      id: workspaceBId,
      name: 'Workspace B Exercise',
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
      userAgent: 'Exercise Test Agent B',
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

  describe('PUT /api/v1/exercise-sessions/{id}', () => {
    it('returns 401 when unauthenticated', async () => {
      const id = nextUuidV7();
      const req = new Request(`http://localhost:3000/api/v1/exercise-sessions/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const res = await putExerciseById(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(401);
    });

    it('rejects session when end_at is before start_at', async () => {
      const id = nextUuidV7();
      const payload = {
        exercise_type: 'running',
        start_at: '2026-11-29T10:00:00.000Z',
        end_at: '2026-11-29T09:00:00.000Z',
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-29',
        duration_seconds: 3600,
        source: 'health_connect',
      };

      const req = new Request(`http://localhost:3000/api/v1/exercise-sessions/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });
      const res = await putExerciseById(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(422);
    });

    it('creates exercise session preserving null metrics (null must NOT become zero)', async () => {
      const id = nextUuidV7();
      const payload = {
        exercise_type: 'yoga',
        title: 'Morning Yoga Flow',
        start_at: '2026-11-29T07:00:00.000Z',
        end_at: '2026-11-29T07:45:00.000Z',
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-29',
        duration_seconds: 2700,
        active_energy_kcal: null,
        distance_m: null,
        avg_heart_rate_bpm: null,
        max_heart_rate_bpm: null,
        source: 'manual_entry',
        data_origin: 'manual_entry',
      };

      const req = new Request(`http://localhost:3000/api/v1/exercise-sessions/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });
      const res = await putExerciseById(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(201);
      expect(res.headers.get('Cache-Control')).toBe('no-store');

      const data = await res.json();
      expect(data.id).toBe(id);
      expect(data.version).toBe(1);
      expect(data.exercise_type).toBe('yoga');
      expect(data.title).toBe('Morning Yoga Flow');
      expect(data.duration_seconds).toBe(2700);

      // Null preservation assertion: null must not be 0
      expect(data.active_energy_kcal).toBeNull();
      expect(data.distance_m).toBeNull();
      expect(data.avg_heart_rate_bpm).toBeNull();
      expect(data.max_heart_rate_bpm).toBeNull();

      // Check PostgreSQL row directly
      const [row] = await db.select().from(exerciseSessions).where(eq(exerciseSessions.id, id));
      expect(row).toBeDefined();
      expect(row!.activeEnergyKcal).toBeNull();
      expect(row!.distanceM).toBeNull();
      expect(row!.avgHeartRateBpm).toBeNull();
      expect(row!.maxHeartRateBpm).toBeNull();

      // Check sync change log
      const changes = await db
        .select()
        .from(syncChanges)
        .where(
          and(
            eq(syncChanges.workspaceId, workspaceAId),
            eq(syncChanges.entityId, id),
            eq(syncChanges.entityType, 'exercise_session'),
          ),
        );
      expect(changes.length).toBe(1);
      expect(changes[0]!.op).toBe('upsert');
    });

    it('creates exercise session with full non-null metrics and device reference', async () => {
      const id = nextUuidV7();
      const payload = {
        exercise_type: 'running',
        title: '5K Outdoor Run',
        start_at: '2026-11-29T08:00:00.000Z',
        end_at: '2026-11-29T08:30:00.000Z',
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-29',
        duration_seconds: 1800,
        active_energy_kcal: 310.5,
        distance_m: 5040.2,
        avg_heart_rate_bpm: 152,
        max_heart_rate_bpm: 174,
        device_id: watchAId,
        source: 'health_connect',
        data_origin: 'com.apple.health',
      };

      const req = new Request(`http://localhost:3000/api/v1/exercise-sessions/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });
      const res = await putExerciseById(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(201);

      const data = await res.json();
      expect(data.id).toBe(id);
      expect(data.active_energy_kcal).toBe(310.5);
      expect(data.distance_m).toBe(5040.2);
      expect(data.avg_heart_rate_bpm).toBe(152);
      expect(data.max_heart_rate_bpm).toBe(174);
      expect(data.device.id).toBe(watchAId);
      expect(data.device.manufacturer).toBe('Apple');
    });

    it('returns 200 on identical PUT replay without creating extra sync changes', async () => {
      const id = nextUuidV7();
      const payload = {
        exercise_type: 'cycling',
        title: 'Evening Ride',
        start_at: '2026-11-29T18:00:00.000Z',
        end_at: '2026-11-29T19:00:00.000Z',
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-29',
        duration_seconds: 3600,
        active_energy_kcal: 450.0,
        distance_m: 20000.0,
        source: 'manual_entry',
      };

      // 1. Initial PUT
      const res1 = await putExerciseById(
        new Request(`http://localhost:3000/api/v1/exercise-sessions/${id}`, {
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
      const res2 = await putExerciseById(
        new Request(`http://localhost:3000/api/v1/exercise-sessions/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify(payload),
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(res2.status).toBe(200);
      const data2 = await res2.json();
      expect(data2.version).toBe(1);

      const changes = await db
        .select()
        .from(syncChanges)
        .where(
          and(
            eq(syncChanges.workspaceId, workspaceAId),
            eq(syncChanges.entityId, id),
            eq(syncChanges.entityType, 'exercise_session'),
          ),
        );
      expect(changes.length).toBe(1);
    });

    it('returns 409 Conflict when PUT replay has differing payload', async () => {
      const id = nextUuidV7();
      const payloadOriginal = {
        exercise_type: 'walking',
        title: 'Walk',
        start_at: '2026-11-29T12:00:00.000Z',
        end_at: '2026-11-29T12:30:00.000Z',
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-29',
        duration_seconds: 1800,
        source: 'manual_entry',
      };

      const res1 = await putExerciseById(
        new Request(`http://localhost:3000/api/v1/exercise-sessions/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify(payloadOriginal),
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(res1.status).toBe(201);

      const payloadDiffering = {
        ...payloadOriginal,
        duration_seconds: 2400, // Different duration
      };

      const res2 = await putExerciseById(
        new Request(`http://localhost:3000/api/v1/exercise-sessions/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify(payloadDiffering),
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(res2.status).toBe(409);
    });
  });

  describe('GET /api/v1/exercise-sessions/{id}', () => {
    it('returns 200 with representation and null metrics intact', async () => {
      const id = nextUuidV7();
      const payload = {
        exercise_type: 'pilates',
        start_at: '2026-11-29T14:00:00.000Z',
        end_at: '2026-11-29T14:45:00.000Z',
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-29',
        duration_seconds: 2700,
        source: 'manual_entry',
      };

      await putExerciseById(
        new Request(`http://localhost:3000/api/v1/exercise-sessions/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify(payload),
        }),
        { params: Promise.resolve({ id }) },
      );

      const res = await getExerciseById(
        new Request(`http://localhost:3000/api/v1/exercise-sessions/${id}`, {
          method: 'GET',
          headers: authHeadersA,
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.id).toBe(id);
      expect(data.exercise_type).toBe('pilates');
      expect(data.active_energy_kcal).toBeNull();
      expect(data.distance_m).toBeNull();
    });

    it('returns 404 for foreign workspace without disclosing existence', async () => {
      const id = nextUuidV7();
      await putExerciseById(
        new Request(`http://localhost:3000/api/v1/exercise-sessions/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify({
            exercise_type: 'swimming',
            start_at: '2026-11-29T15:00:00.000Z',
            end_at: '2026-11-29T15:45:00.000Z',
            tz_offset_minutes: 0,
            tz_id: 'UTC',
            local_date: '2026-11-29',
            duration_seconds: 2700,
            source: 'manual_entry',
          }),
        }),
        { params: Promise.resolve({ id }) },
      );

      const resB = await getExerciseById(
        new Request(`http://localhost:3000/api/v1/exercise-sessions/${id}`, {
          method: 'GET',
          headers: authHeadersB,
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(resB.status).toBe(404);
    });
  });

  describe('GET /api/v1/exercise-sessions (collection)', () => {
    it('returns keyset-paginated results and enforces workspace isolation', async () => {
      const resA = await getExerciseCollection(
        new Request('http://localhost:3000/api/v1/exercise-sessions?limit=2', {
          method: 'GET',
          headers: authHeadersA,
        }),
      );
      expect(resA.status).toBe(200);
      const dataA = await resA.json();
      expect(dataA.data.length).toBeGreaterThan(0);
      expect(dataA.page).toBeDefined();

      const resB = await getExerciseCollection(
        new Request('http://localhost:3000/api/v1/exercise-sessions', {
          method: 'GET',
          headers: authHeadersB,
        }),
      );
      expect(resB.status).toBe(200);
      const dataB = await resB.json();
      expect(dataB.data.length).toBe(0);
    });

    it('filters collection by exercise_type', async () => {
      const res = await getExerciseCollection(
        new Request('http://localhost:3000/api/v1/exercise-sessions?exercise_type=running', {
          method: 'GET',
          headers: authHeadersA,
        }),
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(
        data.data.every((item: { exercise_type: string }) => item.exercise_type === 'running'),
      ).toBe(true);
    });
  });

  describe('DELETE /api/v1/exercise-sessions/{id}', () => {
    it('soft deletes resource returning 204 and tombstone change log; subsequent GET returns 404', async () => {
      const id = nextUuidV7();
      await putExerciseById(
        new Request(`http://localhost:3000/api/v1/exercise-sessions/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify({
            exercise_type: 'boxing',
            start_at: '2026-11-29T16:00:00.000Z',
            end_at: '2026-11-29T16:45:00.000Z',
            tz_offset_minutes: 0,
            tz_id: 'UTC',
            local_date: '2026-11-29',
            duration_seconds: 2700,
            source: 'manual_entry',
          }),
        }),
        { params: Promise.resolve({ id }) },
      );

      // DELETE
      const delRes = await deleteExerciseById(
        new Request(`http://localhost:3000/api/v1/exercise-sessions/${id}`, {
          method: 'DELETE',
          headers: authHeadersA,
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(delRes.status).toBe(204);

      // Verify soft delete marker
      const [row] = await db.select().from(exerciseSessions).where(eq(exerciseSessions.id, id));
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
      const getRes = await getExerciseById(
        new Request(`http://localhost:3000/api/v1/exercise-sessions/${id}`, {
          method: 'GET',
          headers: authHeadersA,
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(getRes.status).toBe(404);

      // Repeated DELETE returns 204
      const repeatDel = await deleteExerciseById(
        new Request(`http://localhost:3000/api/v1/exercise-sessions/${id}`, {
          method: 'DELETE',
          headers: authHeadersA,
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(repeatDel.status).toBe(204);
    });

    it('returns 404 when deleting from foreign workspace without disclosing existence', async () => {
      const id = nextUuidV7();
      await putExerciseById(
        new Request(`http://localhost:3000/api/v1/exercise-sessions/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify({
            exercise_type: 'stretching',
            start_at: '2026-11-29T17:00:00.000Z',
            end_at: '2026-11-29T17:30:00.000Z',
            tz_offset_minutes: 0,
            tz_id: 'UTC',
            local_date: '2026-11-29',
            duration_seconds: 1800,
            source: 'manual_entry',
          }),
        }),
        { params: Promise.resolve({ id }) },
      );

      const delResB = await deleteExerciseById(
        new Request(`http://localhost:3000/api/v1/exercise-sessions/${id}`, {
          method: 'DELETE',
          headers: authHeadersB,
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(delResB.status).toBe(404);
    });
  });
});
