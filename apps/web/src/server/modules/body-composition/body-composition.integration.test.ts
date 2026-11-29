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
  bodyCompositionMeasurements,
  syncChanges,
} from '@/server/db/schema';
import { runMigrations } from '@/server/db/migrate';
import { seedGlobalMetrics, seedWorkspaceDataSources } from '@/server/db/seed';
import { issueAndroidTokenPair } from '@/server/auth/android-token';
import { GET as getCollection } from '@/app/api/v1/body-composition-measurements/route';
import {
  GET as getById,
  PUT as putById,
  DELETE as deleteById,
} from '@/app/api/v1/body-composition-measurements/[id]/route';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test';

let v7Counter = 300;
function nextUuidV7(): string {
  const hex = (v7Counter++).toString(16).padStart(12, '0');
  return `0193f0c2-7b1e-7cc0-9a1e-${hex}`;
}

describe('Body Composition API Integration Tests', () => {
  let pool: pg.Pool;
  let db: NodePgDatabase<typeof schema>;

  // Workspace A
  let workspaceAId: string;
  let userAId: string;
  let authHeadersA: Record<string, string>;
  let scaleAId: string;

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
      'TRUNCATE TABLE body_composition_measurements, observations, sync_changes, revisions, devices, data_sources, http_idempotency_keys, android_refresh_tokens, sessions, workspace_members, workspaces, users CASCADE',
    );

    await seedGlobalMetrics(db);

    // Setup Workspace A
    userAId = crypto.randomUUID();
    workspaceAId = crypto.randomUUID();

    await db.insert(users).values({
      id: userAId,
      name: 'User A BodyComp',
      email: 'userA.bodycomp@vitaliq.test',
      emailVerified: true,
    });
    await db.insert(workspaces).values({
      id: workspaceAId,
      name: 'Workspace A BodyComp',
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
      userAgent: 'BodyComp Test Agent A',
      dbInstance: db,
    });
    authHeadersA = {
      Authorization: `Bearer ${tokenPairA.accessToken}`,
      'Content-Type': 'application/json',
    };

    scaleAId = nextUuidV7();
    await db.insert(devices).values({
      id: scaleAId,
      workspaceId: workspaceAId,
      kind: 'scale',
      manufacturer: 'Withings',
      model: 'Body Scan',
    });

    // Setup Workspace B
    userBId = crypto.randomUUID();
    workspaceBId = crypto.randomUUID();

    await db.insert(users).values({
      id: userBId,
      name: 'User B BodyComp',
      email: 'userB.bodycomp@vitaliq.test',
      emailVerified: true,
    });
    await db.insert(workspaces).values({
      id: workspaceBId,
      name: 'Workspace B BodyComp',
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
      userAgent: 'BodyComp Test Agent B',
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

  describe('PUT /api/v1/body-composition-measurements/{id}', () => {
    it('returns 401 when unauthenticated', async () => {
      const id = nextUuidV7();
      const req = new Request(`http://localhost:3000/api/v1/body-composition-measurements/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const res = await putById(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(401);
    });

    it('creates manual measurement without BIA algorithm requirements', async () => {
      const id = nextUuidV7();
      const payload = {
        measured_at: '2026-11-29T08:00:00.000Z',
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-29',
        method: 'manual',
        is_estimate: false,
        source: 'manual_entry',
        data_origin: 'manual_entry',
        values: [
          { metric_code: 'weight_kg', value: 75.5, unit: 'kg' },
          { metric_code: 'bmi', value: 23.4, unit: 'kg_m2' },
        ],
      };

      const req = new Request(`http://localhost:3000/api/v1/body-composition-measurements/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });
      const res = await putById(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(201);
      expect(res.headers.get('Cache-Control')).toBe('no-store');

      const data = await res.json();
      expect(data.id).toBe(id);
      expect(data.version).toBe(1);
      expect(data.method).toBe('manual');
      expect(data.values.length).toBe(2);

      // Check change log
      const changes = await db
        .select()
        .from(syncChanges)
        .where(
          and(
            eq(syncChanges.workspaceId, workspaceAId),
            eq(syncChanges.entityId, id),
            eq(syncChanges.entityType, 'body_composition_measurement'),
          ),
        );
      expect(changes.length).toBe(1);
      expect(changes[0]!.op).toBe('upsert');
    });

    it('rejects BIA scale measurement when algorithm fields or input snapshot are missing', async () => {
      const id = nextUuidV7();
      const payload = {
        measured_at: '2026-11-29T08:30:00.000Z',
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-29',
        method: 'bia_scale',
        is_estimate: false,
        source: 'doctor360_scale',
        data_origin: 'scale_bluetooth',
        values: [{ metric_code: 'weight_kg', value: 76.0, unit: 'kg' }],
        // Missing algorithm_id, algorithm_version, protocol_version, input_snapshot
      };

      const req = new Request(`http://localhost:3000/api/v1/body-composition-measurements/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });
      const res = await putById(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(422);
      const data = await res.json();
      expect(data.title).toBe('Validation failed');
    });

    it('successfully creates BIA scale measurement when algorithm fields and snapshot are provided', async () => {
      const id = nextUuidV7();
      const snapshot = {
        impedance_ohms: 520,
        frequency_khz: 50,
        user_height_cm: 180,
        user_gender: 'male',
        user_age: 32,
      };

      const payload = {
        measured_at: '2026-11-29T08:30:00.000Z',
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-29',
        method: 'bia_scale',
        is_estimate: false,
        source: 'doctor360_scale',
        data_origin: 'scale_bluetooth',
        algorithm_id: 'bia-tanita-multi-freq',
        algorithm_version: 'v2.1',
        protocol_version: '1.0',
        input_snapshot: snapshot,
        device_id: scaleAId,
        values: [
          { metric_code: 'weight_kg', value: 76.0, unit: 'kg' },
          { metric_code: 'body_fat_pct', value: 16.5, unit: 'percent' },
          { metric_code: 'muscle_mass_kg', value: 60.2, unit: 'kg' },
          { metric_code: 'body_water_pct', value: 58.0, unit: 'percent' },
          { metric_code: 'visceral_fat_level', value: 5, unit: 'level' },
          { metric_code: 'bmr_kcal', value: 1750, unit: 'kcal' },
        ],
      };

      const req = new Request(`http://localhost:3000/api/v1/body-composition-measurements/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });
      const res = await putById(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(201);

      const data = await res.json();
      expect(data.id).toBe(id);
      expect(data.algorithm_id).toBe('bia-tanita-multi-freq');
      expect(data.input_snapshot).toEqual(snapshot);
      expect(data.device.id).toBe(scaleAId);
      expect(data.values.length).toBe(6);

      // Verify immutable snapshot stored in PostgreSQL
      const row = await db
        .select()
        .from(bodyCompositionMeasurements)
        .where(eq(bodyCompositionMeasurements.id, id));
      expect(row.length).toBe(1);
      expect(row[0]!.inputSnapshot).toEqual(snapshot);
    });

    it('returns 200 on identical PUT replay without creating extra sync changes', async () => {
      const id = nextUuidV7();
      const payload = {
        measured_at: '2026-11-29T09:00:00.000Z',
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-29',
        method: 'manual',
        is_estimate: false,
        source: 'manual_entry',
        data_origin: 'manual_entry',
        values: [{ metric_code: 'weight_kg', value: 74.8, unit: 'kg' }],
      };

      // 1. Initial PUT -> 201
      const req1 = new Request(`http://localhost:3000/api/v1/body-composition-measurements/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });
      const res1 = await putById(req1, { params: Promise.resolve({ id }) });
      expect(res1.status).toBe(201);
      const data1 = await res1.json();
      expect(data1.version).toBe(1);

      // 2. Replay PUT -> 200
      const req2 = new Request(`http://localhost:3000/api/v1/body-composition-measurements/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });
      const res2 = await putById(req2, { params: Promise.resolve({ id }) });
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
            eq(syncChanges.entityType, 'body_composition_measurement'),
          ),
        );
      expect(changes.length).toBe(1);
    });

    it('returns 409 Conflict when PUT replay has differing payload', async () => {
      const id = nextUuidV7();
      const payloadOriginal = {
        measured_at: '2026-11-29T09:30:00.000Z',
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-29',
        method: 'manual',
        is_estimate: false,
        source: 'manual_entry',
        data_origin: 'manual_entry',
        values: [{ metric_code: 'weight_kg', value: 75.0, unit: 'kg' }],
      };

      const req1 = new Request(`http://localhost:3000/api/v1/body-composition-measurements/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payloadOriginal),
      });
      const res1 = await putById(req1, { params: Promise.resolve({ id }) });
      expect(res1.status).toBe(201);

      // Differing payload with different weight value
      const payloadDifferent = {
        ...payloadOriginal,
        values: [{ metric_code: 'weight_kg', value: 80.0, unit: 'kg' }],
      };

      const req2 = new Request(`http://localhost:3000/api/v1/body-composition-measurements/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payloadDifferent),
      });
      const res2 = await putById(req2, { params: Promise.resolve({ id }) });
      expect(res2.status).toBe(409);
      const err = await res2.json();
      expect(err.type).toContain('conflict');
    });
  });

  describe('GET /api/v1/body-composition-measurements/{id}', () => {
    it('returns 200 with full representation for existing resource', async () => {
      const id = nextUuidV7();
      const payload = {
        measured_at: '2026-11-29T10:00:00.000Z',
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-29',
        method: 'manual',
        is_estimate: false,
        source: 'manual_entry',
        data_origin: 'manual_entry',
        values: [{ metric_code: 'weight_kg', value: 74.0, unit: 'kg' }],
      };
      await putById(
        new Request(`http://localhost:3000/api/v1/body-composition-measurements/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify(payload),
        }),
        { params: Promise.resolve({ id }) },
      );

      const res = await getById(
        new Request(`http://localhost:3000/api/v1/body-composition-measurements/${id}`, {
          method: 'GET',
          headers: authHeadersA,
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.id).toBe(id);
      expect(data.values[0].value).toBe(74.0);
    });

    it('returns 404 without disclosing existence when queried from foreign workspace', async () => {
      const id = nextUuidV7();
      await putById(
        new Request(`http://localhost:3000/api/v1/body-composition-measurements/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify({
            measured_at: '2026-11-29T10:15:00.000Z',
            tz_offset_minutes: 0,
            tz_id: 'UTC',
            local_date: '2026-11-29',
            method: 'manual',
            is_estimate: false,
            source: 'manual_entry',
            data_origin: 'manual_entry',
            values: [{ metric_code: 'weight_kg', value: 73.0, unit: 'kg' }],
          }),
        }),
        { params: Promise.resolve({ id }) },
      );

      // Query from Workspace B
      const resB = await getById(
        new Request(`http://localhost:3000/api/v1/body-composition-measurements/${id}`, {
          method: 'GET',
          headers: authHeadersB,
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(resB.status).toBe(404);
    });
  });

  describe('GET /api/v1/body-composition-measurements (collection)', () => {
    it('returns keyset-paginated results and enforces workspace isolation', async () => {
      const resA = await getCollection(
        new Request('http://localhost:3000/api/v1/body-composition-measurements?limit=2', {
          method: 'GET',
          headers: authHeadersA,
        }),
      );
      expect(resA.status).toBe(200);
      const dataA = await resA.json();
      expect(dataA.data.length).toBeGreaterThan(0);
      expect(dataA.page).toBeDefined();

      // Workspace B should see 0
      const resB = await getCollection(
        new Request('http://localhost:3000/api/v1/body-composition-measurements', {
          method: 'GET',
          headers: authHeadersB,
        }),
      );
      expect(resB.status).toBe(200);
      const dataB = await resB.json();
      expect(dataB.data.length).toBe(0);
    });

    it('filters collection by method', async () => {
      const res = await getCollection(
        new Request('http://localhost:3000/api/v1/body-composition-measurements?method=bia_scale', {
          method: 'GET',
          headers: authHeadersA,
        }),
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.data.every((item: { method: string }) => item.method === 'bia_scale')).toBe(true);
    });
  });

  describe('DELETE /api/v1/body-composition-measurements/{id}', () => {
    it('soft deletes resource returning 204 and tombstone change log; subsequent GET returns 404', async () => {
      const id = nextUuidV7();
      await putById(
        new Request(`http://localhost:3000/api/v1/body-composition-measurements/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify({
            measured_at: '2026-11-29T11:00:00.000Z',
            tz_offset_minutes: 0,
            tz_id: 'UTC',
            local_date: '2026-11-29',
            method: 'manual',
            is_estimate: false,
            source: 'manual_entry',
            data_origin: 'manual_entry',
            values: [{ metric_code: 'weight_kg', value: 72.5, unit: 'kg' }],
          }),
        }),
        { params: Promise.resolve({ id }) },
      );

      // DELETE
      const delRes = await deleteById(
        new Request(`http://localhost:3000/api/v1/body-composition-measurements/${id}`, {
          method: 'DELETE',
          headers: authHeadersA,
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(delRes.status).toBe(204);

      // Verify row is soft deleted
      const [row] = await db
        .select()
        .from(bodyCompositionMeasurements)
        .where(eq(bodyCompositionMeasurements.id, id));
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
      const getRes = await getById(
        new Request(`http://localhost:3000/api/v1/body-composition-measurements/${id}`, {
          method: 'GET',
          headers: authHeadersA,
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(getRes.status).toBe(404);

      // Repeated DELETE returns 204 (idempotent)
      const repeatDel = await deleteById(
        new Request(`http://localhost:3000/api/v1/body-composition-measurements/${id}`, {
          method: 'DELETE',
          headers: authHeadersA,
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(repeatDel.status).toBe(204);
    });

    it('returns 404 when deleting from foreign workspace without disclosing existence', async () => {
      const id = nextUuidV7();
      await putById(
        new Request(`http://localhost:3000/api/v1/body-composition-measurements/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify({
            measured_at: '2026-11-29T11:30:00.000Z',
            tz_offset_minutes: 0,
            tz_id: 'UTC',
            local_date: '2026-11-29',
            method: 'manual',
            is_estimate: false,
            source: 'manual_entry',
            data_origin: 'manual_entry',
            values: [{ metric_code: 'weight_kg', value: 71.0, unit: 'kg' }],
          }),
        }),
        { params: Promise.resolve({ id }) },
      );

      const delResB = await deleteById(
        new Request(`http://localhost:3000/api/v1/body-composition-measurements/${id}`, {
          method: 'DELETE',
          headers: authHeadersB,
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(delResB.status).toBe(404);
    });
  });
});
