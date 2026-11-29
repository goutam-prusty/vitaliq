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
  dataSources,
  glucoseReadings,
  revisions,
  syncChanges,
} from '@/server/db/schema';
import { runMigrations } from '@/server/db/migrate';
import { seedWorkspaceDataSources } from '@/server/db/seed';
import { issueAndroidTokenPair } from '@/server/auth/android-token';
import { GET as getGlucoseCollection } from '@/app/api/v1/glucose-readings/route';
import {
  GET as getGlucoseById,
  PUT as putGlucose,
  PATCH as patchGlucose,
  DELETE as deleteGlucose,
} from '@/app/api/v1/glucose-readings/[id]/route';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test';

let v7Counter = 200;
function nextUuidV7(): string {
  const hex = (v7Counter++).toString(16).padStart(12, '0');
  return `0193f0c2-7b1e-7cc0-9a1e-${hex}`;
}

describe('Glucose API Integration Tests', () => {
  let pool: pg.Pool;
  let db: NodePgDatabase<typeof schema>;

  // Workspace A (primary)
  let workspaceAId: string;
  let userAId: string;
  let authHeadersA: Record<string, string>;
  let deviceAId: string;
  let retiredDeviceAId: string;

  // Workspace B (foreign)
  let workspaceBId: string;
  let userBId: string;
  let authHeadersB: Record<string, string>;
  let deviceBId: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    process.env.BETTER_AUTH_SECRET =
      'test_super_secret_signing_key_at_least_32_characters_long_1234';

    // Ensure postgres is ready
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
      'TRUNCATE TABLE sync_changes, revisions, glucose_readings, blood_pressure_readings, devices, data_sources, http_idempotency_keys, android_refresh_tokens, sessions, workspace_members, workspaces, users CASCADE',
    );

    // Setup Workspace A
    userAId = crypto.randomUUID();
    workspaceAId = crypto.randomUUID();

    await db.insert(users).values({
      id: userAId,
      name: 'User A Glucose',
      email: 'userA.glu@vitaliq.test',
      emailVerified: true,
    });

    await db.insert(workspaces).values({
      id: workspaceAId,
      name: 'Workspace A Glucose',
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
      userAgent: 'Phone A',
      dbInstance: db,
    });

    authHeadersA = {
      Authorization: `Bearer ${tokenPairA.accessToken}`,
      'Content-Type': 'application/json',
    };

    // Insert active device and retired device for Workspace A
    deviceAId = nextUuidV7();
    await db.insert(devices).values({
      id: deviceAId,
      workspaceId: workspaceAId,
      kind: 'glucometer',
      manufacturer: 'Accu-Chek',
      model: 'Guide Me',
    });

    retiredDeviceAId = nextUuidV7();
    await db.insert(devices).values({
      id: retiredDeviceAId,
      workspaceId: workspaceAId,
      kind: 'glucometer',
      manufacturer: 'Contour',
      model: 'Next One',
      retiredAt: '2026-01-01T00:00:00.000Z',
    });

    // Setup Workspace B
    userBId = crypto.randomUUID();
    workspaceBId = crypto.randomUUID();

    await db.insert(users).values({
      id: userBId,
      name: 'User B Glucose',
      email: 'userB.glu@vitaliq.test',
      emailVerified: true,
    });

    await db.insert(workspaces).values({
      id: workspaceBId,
      name: 'Workspace B Glucose',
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
      userAgent: 'Phone B',
      dbInstance: db,
    });

    authHeadersB = {
      Authorization: `Bearer ${tokenPairB.accessToken}`,
      'Content-Type': 'application/json',
    };

    deviceBId = nextUuidV7();
    await db.insert(devices).values({
      id: deviceBId,
      workspaceId: workspaceBId,
      kind: 'glucometer',
      manufacturer: 'OneTouch',
      model: 'Verio Reflect',
    });
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  describe('PUT /api/v1/glucose-readings/{id}', () => {
    it('creates a new glucose reading in mmol/L converting to canonical mg/dL (5.6 mmol/L -> 100.89 mg/dL)', async () => {
      const id = nextUuidV7();
      const payload = {
        original_value: 5.6,
        original_unit: 'mmol_l',
        context: 'fasting',
        measured_at: '2026-11-29T07:30:00.000Z',
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-29',
        device_id: deviceAId,
        notes: 'Fasting glucose',
      };

      const req = new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });

      const res = await putGlucose(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(201);
      expect(res.headers.get('Cache-Control')).toBe('no-store');

      const data = await res.json();
      expect(data.id).toBe(id);
      expect(data.version).toBe(1);
      expect(data.original_value).toBe(5.6);
      expect(data.original_unit).toBe('mmol_l');
      // Conversion: 5.6 * 18.0156 = 100.88736 -> 100.89 mg/dL
      expect(data.value_mg_dl).toBe(100.89);
      // Tolerance check: |100.89 - 100.9| = 0.01 <= 0.05
      expect(Math.abs(data.value_mg_dl - 100.9)).toBeLessThanOrEqual(0.05);
      expect(data.conversion_factor).toBe(18.0156);
      expect(data.context).toBe('fasting');
      expect(data.minutes_after_meal).toBeNull();
      expect(data.status).toBe('active');
      expect(data.warnings).toEqual([]); // Always empty array per decision
      expect(data.device).toBeDefined();
      expect(data.device.id).toBe(deviceAId);
      expect(data.device.manufacturer).toBe('Accu-Chek');

      // Verify sync change log
      const [change] = await db
        .select()
        .from(syncChanges)
        .where(and(eq(syncChanges.workspaceId, workspaceAId), eq(syncChanges.entityId, id)));
      expect(change).toBeDefined();
      expect(change!.op).toBe('upsert');
      expect(change!.entityVersion).toBe(1);

      // Verify NO revision on create
      const revs = await db
        .select()
        .from(revisions)
        .where(and(eq(revisions.workspaceId, workspaceAId), eq(revisions.entityId, id)));
      expect(revs.length).toBe(0);
    });

    it('creates a reading in mg/dL with conversion_factor 1.0', async () => {
      const id = nextUuidV7();
      const payload = {
        original_value: 95.5,
        original_unit: 'mg_dl',
        context: 'before_meal',
        measured_at: '2026-11-29T12:00:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };

      const req = new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });

      const res = await putGlucose(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(201);

      const data = await res.json();
      expect(data.value_mg_dl).toBe(95.5);
      expect(data.conversion_factor).toBe(1);
    });

    it('accepts client-supplied value_mg_dl when within 0.05 mg/dL tolerance', async () => {
      const id = nextUuidV7();
      // Server computes 5.6 * 18.0156 = 100.89. Client sends 100.90 (diff = 0.01 <= 0.05)
      const payload = {
        original_value: 5.6,
        original_unit: 'mmol_l',
        value_mg_dl: 100.9,
        context: 'fasting',
        measured_at: '2026-11-29T08:00:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };

      const req = new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });

      const res = await putGlucose(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(201);
    });

    it('rejects client-supplied value_mg_dl differing by more than 0.05 mg/dL with 422', async () => {
      const id = nextUuidV7();
      // Server computes 100.89. Client sends 101.5 (diff = 0.61 > 0.05)
      const payload = {
        original_value: 5.6,
        original_unit: 'mmol_l',
        value_mg_dl: 101.5,
        context: 'fasting',
        measured_at: '2026-11-29T08:00:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };

      const req = new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });

      const res = await putGlucose(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(422);
    });

    it('enforces canonical hard bounds (10-1500 mg/dL): rejects below 10 with 422', async () => {
      const id = nextUuidV7();
      // 0.3 mmol/L * 18.0156 = 5.4 mg/dL < 10
      const payload = {
        original_value: 0.3,
        original_unit: 'mmol_l',
        context: 'fasting',
        measured_at: '2026-11-29T08:15:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };

      const req = new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });

      const res = await putGlucose(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(422);
    });

    it('enforces canonical hard bounds (10-1500 mg/dL): rejects above 1500 with 422', async () => {
      const id = nextUuidV7();
      // 90 mmol/L * 18.0156 = 1621.4 mg/dL > 1500
      const payload = {
        original_value: 90.0,
        original_unit: 'mmol_l',
        context: 'fasting',
        measured_at: '2026-11-29T08:15:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };

      const req = new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });

      const res = await putGlucose(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(422);
    });

    it('enforces context rules: minutes_after_meal on non-after_meal context rejected with 422', async () => {
      const id = nextUuidV7();
      const payload = {
        original_value: 5.5,
        original_unit: 'mmol_l',
        context: 'fasting',
        minutes_after_meal: 60, // Invalid on fasting!
        measured_at: '2026-11-29T08:30:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };

      const req = new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });

      const res = await putGlucose(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(422);
    });

    it('enforces context rules: after_meal allows minutes_after_meal', async () => {
      const id = nextUuidV7();
      const payload = {
        original_value: 7.2,
        original_unit: 'mmol_l',
        context: 'after_meal',
        minutes_after_meal: 120, // Valid!
        measured_at: '2026-11-29T14:00:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };

      const req = new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });

      const res = await putGlucose(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(201);
      const data = await res.json();
      expect(data.minutes_after_meal).toBe(120);
    });

    it('returns 200 OK on idempotent replay with identical payload without duplicate sync log or revision', async () => {
      const id = nextUuidV7();
      const payload = {
        original_value: 5.4,
        original_unit: 'mmol_l',
        context: 'bedtime',
        measured_at: '2026-11-29T22:00:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
        notes: 'Before sleep',
      };

      const req1 = new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });
      const res1 = await putGlucose(req1, { params: Promise.resolve({ id }) });
      expect(res1.status).toBe(201);

      // Replay
      const req2 = new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });
      const res2 = await putGlucose(req2, { params: Promise.resolve({ id }) });
      expect(res2.status).toBe(200);

      // Exactly 1 sync change log
      const changes = await db
        .select()
        .from(syncChanges)
        .where(and(eq(syncChanges.workspaceId, workspaceAId), eq(syncChanges.entityId, id)));
      expect(changes.length).toBe(1);

      // 0 revisions
      const revs = await db
        .select()
        .from(revisions)
        .where(and(eq(revisions.workspaceId, workspaceAId), eq(revisions.entityId, id)));
      expect(revs.length).toBe(0);
    });

    it('returns 409 Conflict with current representation when PUT has differing payload', async () => {
      const id = nextUuidV7();
      const payloadOriginal = {
        original_value: 5.5,
        original_unit: 'mmol_l',
        context: 'fasting',
        measured_at: '2026-11-29T08:00:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };

      const req1 = new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payloadOriginal),
      });
      await putGlucose(req1, { params: Promise.resolve({ id }) });

      // Differing value
      const payloadDifferent = {
        ...payloadOriginal,
        original_value: 6.2,
      };
      const req2 = new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payloadDifferent),
      });
      const res2 = await putGlucose(req2, { params: Promise.resolve({ id }) });
      expect(res2.status).toBe(409);

      const errJson = await res2.json();
      expect(errJson.type).toContain('conflict');
      expect(errJson.current).toBeDefined();
      expect(errJson.current.original_value).toBe(5.5);
    });

    it('returns 409 Conflict when attempting PUT against a soft-deleted reading', async () => {
      const id = nextUuidV7();
      const payload = {
        original_value: 5.5,
        original_unit: 'mmol_l',
        context: 'fasting',
        measured_at: '2026-11-29T08:00:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };

      await putGlucose(
        new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify(payload),
        }),
        { params: Promise.resolve({ id }) },
      );

      // Soft delete
      await deleteGlucose(
        new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
          method: 'DELETE',
          headers: authHeadersA,
        }),
        { params: Promise.resolve({ id }) },
      );

      // Re-PUT
      const putAgainRes = await putGlucose(
        new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify(payload),
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(putAgainRes.status).toBe(409);
    });

    it('returns 404 Not Found when ID collides with a foreign workspace without leaking existence', async () => {
      const id = nextUuidV7();
      const payloadB = {
        original_value: 5.8,
        original_unit: 'mmol_l',
        context: 'fasting',
        measured_at: '2026-11-29T08:00:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };

      // Create in Workspace B
      const resB = await putGlucose(
        new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
          method: 'PUT',
          headers: authHeadersB,
          body: JSON.stringify(payloadB),
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(resB.status).toBe(201);

      // Workspace A attempts PUT with same ID
      const resA = await putGlucose(
        new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify(payloadB),
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(resA.status).toBe(404);
    });

    it('handles concurrent PUTs with identical payload: exactly one 201 and one 200 without conflict', async () => {
      const id = nextUuidV7();
      const payload = {
        original_value: 5.7,
        original_unit: 'mmol_l',
        context: 'fasting',
        measured_at: '2026-11-29T08:00:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };

      const sendReq = () =>
        putGlucose(
          new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
            method: 'PUT',
            headers: authHeadersA,
            body: JSON.stringify(payload),
          }),
          { params: Promise.resolve({ id }) },
        );

      const [res1, res2] = await Promise.all([sendReq(), sendReq()]);
      const statuses = [res1.status, res2.status].sort();
      expect(statuses).toEqual([200, 201]);

      const changes = await db
        .select()
        .from(syncChanges)
        .where(and(eq(syncChanges.workspaceId, workspaceAId), eq(syncChanges.entityId, id)));
      expect(changes.length).toBe(1);
    });

    it('handles concurrent PUTs with different payloads: one 201 and one 409', async () => {
      const id = nextUuidV7();
      const p1 = {
        original_value: 5.6,
        original_unit: 'mmol_l',
        context: 'fasting',
        measured_at: '2026-11-29T08:00:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };
      const p2 = {
        original_value: 6.8,
        original_unit: 'mmol_l',
        context: 'fasting',
        measured_at: '2026-11-29T08:00:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };

      const [res1, res2] = await Promise.all([
        putGlucose(
          new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
            method: 'PUT',
            headers: authHeadersA,
            body: JSON.stringify(p1),
          }),
          { params: Promise.resolve({ id }) },
        ),
        putGlucose(
          new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
            method: 'PUT',
            headers: authHeadersA,
            body: JSON.stringify(p2),
          }),
          { params: Promise.resolve({ id }) },
        ),
      ]);

      const statuses = [res1.status, res2.status].sort();
      expect(statuses).toEqual([201, 409]);
    });
  });

  describe('PATCH /api/v1/glucose-readings/{id}', () => {
    let patchTargetId: string;

    beforeAll(async () => {
      patchTargetId = nextUuidV7();
      const payload = {
        original_value: 5.5,
        original_unit: 'mmol_l',
        context: 'fasting',
        measured_at: '2026-11-29T08:00:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
        notes: 'Initial reading',
      };

      await putGlucose(
        new Request(`http://localhost:3000/api/v1/glucose-readings/${patchTargetId}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify(payload),
        }),
        { params: Promise.resolve({ id: patchTargetId }) },
      );
    });

    it('updates mutable fields, recomputes canonical value, snapshots revision, and increments version', async () => {
      const patchPayload = {
        base_version: 1,
        original_value: 6.0, // Updated value! 6.0 * 18.0156 = 108.09 mg/dL
        notes: 'Re-checked value',
      };

      const req = new Request(`http://localhost:3000/api/v1/glucose-readings/${patchTargetId}`, {
        method: 'PATCH',
        headers: authHeadersA,
        body: JSON.stringify(patchPayload),
      });

      const res = await patchGlucose(req, { params: Promise.resolve({ id: patchTargetId }) });
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.version).toBe(2);
      expect(data.original_value).toBe(6.0);
      expect(data.value_mg_dl).toBe(108.09); // Recomputed!
      expect(data.notes).toBe('Re-checked value');

      // Verify revision record
      const [rev] = await db
        .select()
        .from(revisions)
        .where(and(eq(revisions.workspaceId, workspaceAId), eq(revisions.entityId, patchTargetId)));
      expect(rev).toBeDefined();
      expect(rev!.version).toBe(1); // Prior version
      expect(rev!.reason).toBe('user_correction');
      const prior = rev!.priorValues as Record<string, unknown>;
      expect(prior.original_value).toBe(5.5);
      expect(prior.notes).toBe('Initial reading');

      // Verify sync changes has op 'upsert' and version 2
      const [change] = await db
        .select()
        .from(syncChanges)
        .where(
          and(
            eq(syncChanges.workspaceId, workspaceAId),
            eq(syncChanges.entityId, patchTargetId),
            eq(syncChanges.entityVersion, 2),
          ),
        );
      expect(change).toBeDefined();
      expect(change!.op).toBe('upsert');
    });

    it('rejects stale base_version with 409 Conflict returning current server representation', async () => {
      const stalePatch = {
        base_version: 1, // Stale! Current is 2
        notes: 'Stale attempt',
      };

      const req = new Request(`http://localhost:3000/api/v1/glucose-readings/${patchTargetId}`, {
        method: 'PATCH',
        headers: authHeadersA,
        body: JSON.stringify(stalePatch),
      });

      const res = await patchGlucose(req, { params: Promise.resolve({ id: patchTargetId }) });
      expect(res.status).toBe(409);

      const errJson = await res.json();
      expect(errJson.type).toContain('conflict');
      expect(errJson.current).toBeDefined();
      expect(errJson.current.version).toBe(2);
    });

    it('handles concurrent PATCH requests with same base_version: exactly one succeeds and one gets 409', async () => {
      // Current version is 2. Both try to patch with base_version: 2
      const patch1 = {
        base_version: 2,
        notes: 'Concurrent update 1',
      };
      const patch2 = {
        base_version: 2,
        notes: 'Concurrent update 2',
      };

      const sendPatch = (payload: Record<string, unknown>) =>
        patchGlucose(
          new Request(`http://localhost:3000/api/v1/glucose-readings/${patchTargetId}`, {
            method: 'PATCH',
            headers: authHeadersA,
            body: JSON.stringify(payload),
          }),
          { params: Promise.resolve({ id: patchTargetId }) },
        );

      const [res1, res2] = await Promise.all([sendPatch(patch1), sendPatch(patch2)]);
      const statuses = [res1.status, res2.status].sort();
      expect(statuses).toEqual([200, 409]);

      // Database version should now be 3
      const [row] = await db
        .select()
        .from(glucoseReadings)
        .where(eq(glucoseReadings.id, patchTargetId));
      expect(row!.version).toBe(3);
    });
  });

  describe('DELETE /api/v1/glucose-readings/{id}', () => {
    let deleteTargetId: string;

    beforeAll(async () => {
      deleteTargetId = nextUuidV7();
      const payload = {
        original_value: 5.5,
        original_unit: 'mmol_l',
        context: 'fasting',
        measured_at: '2026-11-29T08:00:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };

      await putGlucose(
        new Request(`http://localhost:3000/api/v1/glucose-readings/${deleteTargetId}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify(payload),
        }),
        { params: Promise.resolve({ id: deleteTargetId }) },
      );
    });

    it('soft-deletes reading returning 204 with deleted_at set, version incremented, op delete in sync_changes, and no revision', async () => {
      const req = new Request(`http://localhost:3000/api/v1/glucose-readings/${deleteTargetId}`, {
        method: 'DELETE',
        headers: authHeadersA,
      });

      const res = await deleteGlucose(req, { params: Promise.resolve({ id: deleteTargetId }) });
      expect(res.status).toBe(204);
      expect(await res.text()).toBe('');

      // Verify row is soft-deleted
      const [row] = await db
        .select()
        .from(glucoseReadings)
        .where(eq(glucoseReadings.id, deleteTargetId));
      expect(row!.deletedAt).not.toBeNull();
      expect(row!.version).toBe(2);
      expect(row!.status).toBe('active');

      // Verify sync_changes has op 'delete'
      const [delChange] = await db
        .select()
        .from(syncChanges)
        .where(
          and(
            eq(syncChanges.workspaceId, workspaceAId),
            eq(syncChanges.entityId, deleteTargetId),
            eq(syncChanges.entityVersion, 2),
          ),
        );
      expect(delChange).toBeDefined();
      expect(delChange!.op).toBe('delete');

      // Verify NO revision created for delete
      const revs = await db
        .select()
        .from(revisions)
        .where(
          and(eq(revisions.workspaceId, workspaceAId), eq(revisions.entityId, deleteTargetId)),
        );
      expect(revs.length).toBe(0);
    });

    it('is idempotent on repeated DELETE returning 204 without further mutations', async () => {
      const req = new Request(`http://localhost:3000/api/v1/glucose-readings/${deleteTargetId}`, {
        method: 'DELETE',
        headers: authHeadersA,
      });

      const res = await deleteGlucose(req, { params: Promise.resolve({ id: deleteTargetId }) });
      expect(res.status).toBe(204);

      const [row] = await db
        .select()
        .from(glucoseReadings)
        .where(eq(glucoseReadings.id, deleteTargetId));
      expect(row!.version).toBe(2);
    });
  });

  describe('GET /api/v1/glucose-readings/{id}', () => {
    it('returns 200 for active reading and 404 for deleted or non-existent reading', async () => {
      const id = nextUuidV7();
      await putGlucose(
        new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify({
            original_value: 5.6,
            original_unit: 'mmol_l',
            context: 'fasting',
            measured_at: '2026-11-29T08:00:00.000Z',
            tz_offset_minutes: 0,
            local_date: '2026-11-29',
          }),
        }),
        { params: Promise.resolve({ id }) },
      );

      const getRes = await getGlucoseById(
        new Request(`http://localhost:3000/api/v1/glucose-readings/${id}`, {
          method: 'GET',
          headers: authHeadersA,
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(getRes.status).toBe(200);

      const fakeId = nextUuidV7();
      const notFoundRes = await getGlucoseById(
        new Request(`http://localhost:3000/api/v1/glucose-readings/${fakeId}`, {
          method: 'GET',
          headers: authHeadersA,
        }),
        { params: Promise.resolve({ id: fakeId }) },
      );
      expect(notFoundRes.status).toBe(404);
    });
  });

  describe('GET /api/v1/glucose-readings (Collection & Filters)', () => {
    beforeAll(async () => {
      // Clear A readings
      await db.delete(glucoseReadings).where(eq(glucoseReadings.workspaceId, workspaceAId));

      const g1Id = nextUuidV7();
      await putGlucose(
        new Request(`http://localhost:3000/api/v1/glucose-readings/${g1Id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify({
            original_value: 5.2,
            original_unit: 'mmol_l',
            context: 'fasting',
            measured_at: '2026-11-28T08:00:00.000Z',
            tz_offset_minutes: 0,
            local_date: '2026-11-28',
          }),
        }),
        { params: Promise.resolve({ id: g1Id }) },
      );

      const g2Id = nextUuidV7();
      await putGlucose(
        new Request(`http://localhost:3000/api/v1/glucose-readings/${g2Id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify({
            original_value: 7.5,
            original_unit: 'mmol_l',
            context: 'after_meal',
            minutes_after_meal: 60,
            measured_at: '2026-11-29T13:00:00.000Z',
            tz_offset_minutes: 0,
            local_date: '2026-11-29',
          }),
        }),
        { params: Promise.resolve({ id: g2Id }) },
      );

      const g3Id = nextUuidV7();
      await putGlucose(
        new Request(`http://localhost:3000/api/v1/glucose-readings/${g3Id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify({
            original_value: 5.5,
            original_unit: 'mmol_l',
            context: 'fasting',
            measured_at: '2026-11-29T08:00:00.000Z',
            tz_offset_minutes: 0,
            local_date: '2026-11-29',
          }),
        }),
        { params: Promise.resolve({ id: g3Id }) },
      );
    });

    it('filters by date range (from inclusive, to exclusive) and context', async () => {
      const req = new Request(
        'http://localhost:3000/api/v1/glucose-readings?from=2026-11-29T00:00:00.000Z&to=2026-11-29T23:59:59.999Z&context=after_meal',
        {
          method: 'GET',
          headers: authHeadersA,
        },
      );
      const res = await getGlucoseCollection(req);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.data.length).toBe(1);
      expect(json.data[0].context).toBe('after_meal');
      expect(json.data[0].original_value).toBe(7.5);
    });

    it('supports keyset pagination with cursor and limit', async () => {
      const req1 = new Request('http://localhost:3000/api/v1/glucose-readings?limit=2', {
        method: 'GET',
        headers: authHeadersA,
      });
      const res1 = await getGlucoseCollection(req1);
      expect(res1.status).toBe(200);

      const json1 = await res1.json();
      expect(json1.data.length).toBe(2);
      expect(json1.page.has_more).toBe(true);
      expect(json1.page.next_cursor).toBeDefined();

      const req2 = new Request(
        `http://localhost:3000/api/v1/glucose-readings?limit=2&cursor=${json1.page.next_cursor}`,
        {
          method: 'GET',
          headers: authHeadersA,
        },
      );
      const res2 = await getGlucoseCollection(req2);
      expect(res2.status).toBe(200);

      const json2 = await res2.json();
      expect(json2.data.length).toBe(1);
      expect(json2.page.has_more).toBe(false);
    });
  });
});
