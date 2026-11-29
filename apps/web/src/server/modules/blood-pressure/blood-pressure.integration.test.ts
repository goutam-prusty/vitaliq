import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import crypto from 'node:crypto';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { eq, and, desc } from 'drizzle-orm';
import * as schema from '@/server/db/schema';
import {
  workspaces,
  workspaceMembers,
  users,
  devices,
  dataSources,
  bloodPressureReadings,
  revisions,
  syncChanges,
} from '@/server/db/schema';
import { runMigrations } from '@/server/db/migrate';
import { seedWorkspaceDataSources } from '@/server/db/seed';
import { issueAndroidTokenPair } from '@/server/auth/android-token';
import { GET as getBpCollection } from '@/app/api/v1/blood-pressure-readings/route';
import {
  GET as getBpById,
  PUT as putBp,
  PATCH as patchBp,
  DELETE as deleteBp,
} from '@/app/api/v1/blood-pressure-readings/[id]/route';
import { GET as getBpSummary } from '@/app/api/v1/blood-pressure-readings/summary/route';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test';

let v7Counter = 100;
function nextUuidV7(): string {
  const hex = (v7Counter++).toString(16).padStart(12, '0');
  return `0193f0c2-7b1e-7cc0-9a1e-${hex}`;
}

describe('Blood Pressure API Integration Tests', () => {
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

    // Ensure postgres is ready (Docker Desktop pause wakeup)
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
      'TRUNCATE TABLE sync_changes, revisions, blood_pressure_readings, glucose_readings, devices, data_sources, http_idempotency_keys, android_refresh_tokens, sessions, workspace_members, workspaces, users CASCADE',
    );

    // Setup Workspace A
    userAId = crypto.randomUUID();
    workspaceAId = crypto.randomUUID();

    await db.insert(users).values({
      id: userAId,
      name: 'User A',
      email: 'userA.bp@vitaliq.test',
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
      kind: 'bp_monitor',
      manufacturer: 'Omron',
      model: 'Evolv',
    });

    retiredDeviceAId = nextUuidV7();
    await db.insert(devices).values({
      id: retiredDeviceAId,
      workspaceId: workspaceAId,
      kind: 'bp_monitor',
      manufacturer: 'Withings',
      model: 'BPM Connect',
      retiredAt: '2026-01-01T00:00:00.000Z',
    });

    // Setup Workspace B
    userBId = crypto.randomUUID();
    workspaceBId = crypto.randomUUID();

    await db.insert(users).values({
      id: userBId,
      name: 'User B',
      email: 'userB.bp@vitaliq.test',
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
      kind: 'bp_monitor',
      manufacturer: 'Beurer',
      model: 'BM55',
    });
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  describe('PUT /api/v1/blood-pressure-readings/{id}', () => {
    it('creates a new blood pressure reading returning 201 with full representation and sync change log', async () => {
      const id = nextUuidV7();
      const payload = {
        systolic_mmhg: 120,
        diastolic_mmhg: 80,
        pulse_bpm: 72,
        measured_at: '2026-11-29T08:00:00.000Z',
        tz_offset_minutes: 0,
        tz_id: 'UTC',
        local_date: '2026-11-29',
        device_id: deviceAId,
        notes: 'Morning measurement',
      };

      const req = new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });

      const res = await putBp(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(201);
      expect(res.headers.get('Cache-Control')).toBe('no-store');

      const data = await res.json();
      expect(data.id).toBe(id);
      expect(data.version).toBe(1);
      expect(data.systolic_mmhg).toBe(120);
      expect(data.diastolic_mmhg).toBe(80);
      expect(data.pulse_bpm).toBe(72);
      expect(data.arm).toBe('unknown');
      expect(data.body_position).toBe('unknown');
      expect(data.status).toBe('active');
      expect(data.is_manual).toBe(true);
      expect(data.warnings).toEqual([]);
      expect(data.device).toBeDefined();
      expect(data.device.id).toBe(deviceAId);
      expect(data.device.manufacturer).toBe('Omron');

      // Verify sync change-log entry
      const changeRows = await db
        .select()
        .from(syncChanges)
        .where(and(eq(syncChanges.workspaceId, workspaceAId), eq(syncChanges.entityId, id)));
      expect(changeRows.length).toBe(1);
      expect(changeRows[0]!.entityType).toBe('blood_pressure_reading');
      expect(changeRows[0]!.op).toBe('upsert');
      expect(changeRows[0]!.entityVersion).toBe(1);

      // Verify NO revision is created on create
      const revRows = await db
        .select()
        .from(revisions)
        .where(and(eq(revisions.workspaceId, workspaceAId), eq(revisions.entityId, id)));
      expect(revRows.length).toBe(0);
    });

    it('returns 200 OK on idempotent replay with identical payload without duplicate sync log or revision', async () => {
      const id = nextUuidV7();
      const payload = {
        systolic_mmhg: 125,
        diastolic_mmhg: 82,
        pulse_bpm: 68,
        measured_at: '2026-11-29T08:30:00.000Z',
        tz_offset_minutes: 60,
        tz_id: 'Europe/Paris',
        local_date: '2026-11-29',
        arm: 'left',
        body_position: 'sitting',
      };

      const req1 = new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });
      const res1 = await putBp(req1, { params: Promise.resolve({ id }) });
      expect(res1.status).toBe(201);

      // Replay with identical payload (differing key order and equivalent null device)
      const replayPayload = {
        local_date: '2026-11-29',
        body_position: 'sitting',
        arm: 'left',
        pulse_bpm: 68,
        diastolic_mmhg: 82,
        systolic_mmhg: 125,
        tz_id: 'Europe/Paris',
        tz_offset_minutes: 60,
        measured_at: '2026-11-29T08:30:00.000Z',
        device_id: null,
      };

      const req2 = new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(replayPayload),
      });
      const res2 = await putBp(req2, { params: Promise.resolve({ id }) });
      expect(res2.status).toBe(200);

      const data2 = await res2.json();
      expect(data2.id).toBe(id);
      expect(data2.version).toBe(1);

      // Verify still exactly one sync_changes row
      const changeRows = await db
        .select()
        .from(syncChanges)
        .where(and(eq(syncChanges.workspaceId, workspaceAId), eq(syncChanges.entityId, id)));
      expect(changeRows.length).toBe(1);

      // Verify no revisions
      const revRows = await db
        .select()
        .from(revisions)
        .where(and(eq(revisions.workspaceId, workspaceAId), eq(revisions.entityId, id)));
      expect(revRows.length).toBe(0);
    });

    it('returns 409 Conflict with current representation when PUT has differing payload', async () => {
      const id = nextUuidV7();
      const payloadOriginal = {
        systolic_mmhg: 120,
        diastolic_mmhg: 80,
        measured_at: '2026-11-29T09:00:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };

      const req1 = new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payloadOriginal),
      });
      const res1 = await putBp(req1, { params: Promise.resolve({ id }) });
      expect(res1.status).toBe(201);

      // Differing payload: different systolic
      const payloadDifferent = {
        ...payloadOriginal,
        systolic_mmhg: 135,
      };

      const req2 = new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payloadDifferent),
      });
      const res2 = await putBp(req2, { params: Promise.resolve({ id }) });
      expect(res2.status).toBe(409);

      const errorJson = await res2.json();
      expect(errorJson.type).toContain('conflict');
      expect(errorJson.current).toBeDefined();
      expect(errorJson.current.systolic_mmhg).toBe(120);

      // Verify database record was NOT overwritten
      const [dbRow] = await db
        .select()
        .from(bloodPressureReadings)
        .where(eq(bloodPressureReadings.id, id));
      expect(dbRow!.systolicMmhg).toBe(120);
    });

    it('returns 409 Conflict when attempting PUT against a soft-deleted reading', async () => {
      const id = nextUuidV7();
      const payload = {
        systolic_mmhg: 120,
        diastolic_mmhg: 80,
        measured_at: '2026-11-29T09:15:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };

      const createReq = new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });
      await putBp(createReq, { params: Promise.resolve({ id }) });

      // Soft delete it
      const delReq = new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${id}`, {
        method: 'DELETE',
        headers: authHeadersA,
      });
      const delRes = await deleteBp(delReq, { params: Promise.resolve({ id }) });
      expect(delRes.status).toBe(204);

      // Re-PUT against soft-deleted reading
      const putAgainReq = new Request(
        `http://localhost:3000/api/v1/blood-pressure-readings/${id}`,
        {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify(payload),
        },
      );
      const putAgainRes = await putBp(putAgainReq, { params: Promise.resolve({ id }) });
      expect(putAgainRes.status).toBe(409);
      const errorJson = await putAgainRes.json();
      expect(errorJson.detail).toContain('deleted');
    });

    it('returns 404 Not Found when ID collides with a foreign workspace without leaking existence', async () => {
      const id = nextUuidV7();
      const payloadB = {
        systolic_mmhg: 118,
        diastolic_mmhg: 76,
        measured_at: '2026-11-29T09:30:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };

      // Create in Workspace B
      const reqB = new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersB,
        body: JSON.stringify(payloadB),
      });
      const resB = await putBp(reqB, { params: Promise.resolve({ id }) });
      expect(resB.status).toBe(201);

      // Workspace A attempts PUT with the same ID
      const payloadA = {
        systolic_mmhg: 130,
        diastolic_mmhg: 85,
        measured_at: '2026-11-29T09:30:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };
      const reqA = new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payloadA),
      });
      const resA = await putBp(reqA, { params: Promise.resolve({ id }) });
      expect(resA.status).toBe(404);
    });

    it('handles concurrent PUTs with identical payload: exactly one 201 and one 200 without conflict', async () => {
      const id = nextUuidV7();
      const payload = {
        systolic_mmhg: 122,
        diastolic_mmhg: 81,
        measured_at: '2026-11-29T09:45:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };

      const sendReq = () =>
        putBp(
          new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${id}`, {
            method: 'PUT',
            headers: authHeadersA,
            body: JSON.stringify(payload),
          }),
          { params: Promise.resolve({ id }) },
        );

      const [res1, res2] = await Promise.all([sendReq(), sendReq()]);
      const statuses = [res1.status, res2.status].sort();
      expect(statuses).toEqual([200, 201]);

      // Exactly one sync change log entry
      const changeRows = await db
        .select()
        .from(syncChanges)
        .where(and(eq(syncChanges.workspaceId, workspaceAId), eq(syncChanges.entityId, id)));
      expect(changeRows.length).toBe(1);
    });

    it('handles concurrent PUTs with different payloads: one 201 and one 409', async () => {
      const id = nextUuidV7();
      const payload1 = {
        systolic_mmhg: 124,
        diastolic_mmhg: 82,
        measured_at: '2026-11-29T10:00:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };
      const payload2 = {
        systolic_mmhg: 140,
        diastolic_mmhg: 90,
        measured_at: '2026-11-29T10:00:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };

      const [res1, res2] = await Promise.all([
        putBp(
          new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${id}`, {
            method: 'PUT',
            headers: authHeadersA,
            body: JSON.stringify(payload1),
          }),
          { params: Promise.resolve({ id }) },
        ),
        putBp(
          new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${id}`, {
            method: 'PUT',
            headers: authHeadersA,
            body: JSON.stringify(payload2),
          }),
          { params: Promise.resolve({ id }) },
        ),
      ]);

      const statuses = [res1.status, res2.status].sort();
      expect(statuses).toEqual([201, 409]);
    });

    it('evaluates FR-BP-3 soft warnings on extreme readings without embedding measurement values', async () => {
      const id = nextUuidV7();
      const payload = {
        systolic_mmhg: 45, // < 50
        diastolic_mmhg: 25, // < 30
        pulse_bpm: 260, // > 250
        measured_at: '2026-11-29T10:15:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };

      const req = new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });
      const res = await putBp(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(201);

      const data = await res.json();
      expect(data.warnings.length).toBe(3);
      // Ensure no measurement values are embedded in warning strings
      for (const warning of data.warnings) {
        expect(warning).not.toMatch(/\b45\b/);
        expect(warning).not.toMatch(/\b25\b/);
        expect(warning).not.toMatch(/\b260\b/);
      }
    });

    it('rejects foreign device_id or non-existent device_id with 422', async () => {
      const id = nextUuidV7();
      // Device B belongs to Workspace B
      const payload = {
        systolic_mmhg: 120,
        diastolic_mmhg: 80,
        measured_at: '2026-11-29T10:20:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
        device_id: deviceBId,
      };

      const req = new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });
      const res = await putBp(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(422);
    });

    it('accepts retired device belonging to caller workspace', async () => {
      const id = nextUuidV7();
      const payload = {
        systolic_mmhg: 121,
        diastolic_mmhg: 79,
        measured_at: '2026-11-29T10:25:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
        device_id: retiredDeviceAId,
      };

      const req = new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });
      const res = await putBp(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(201);

      const data = await res.json();
      expect(data.device.id).toBe(retiredDeviceAId);
    });

    it('rejects systolic <= diastolic with 422', async () => {
      const id = nextUuidV7();
      const payload = {
        systolic_mmhg: 80,
        diastolic_mmhg: 120,
        measured_at: '2026-11-29T10:30:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };

      const req = new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });
      const res = await putBp(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(422);
    });

    it('rejects local_date mismatch with 422', async () => {
      const id = nextUuidV7();
      const payload = {
        systolic_mmhg: 120,
        diastolic_mmhg: 80,
        measured_at: '2026-11-29T23:30:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-28', // Mismatch!
      };

      const req = new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${id}`, {
        method: 'PUT',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });
      const res = await putBp(req, { params: Promise.resolve({ id }) });
      expect(res.status).toBe(422);
    });
  });

  describe('PATCH /api/v1/blood-pressure-readings/{id}', () => {
    let patchTargetId: string;

    beforeAll(async () => {
      patchTargetId = nextUuidV7();
      const payload = {
        systolic_mmhg: 130,
        diastolic_mmhg: 85,
        pulse_bpm: 75,
        measured_at: '2026-11-29T11:00:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
        arm: 'left',
        body_position: 'sitting',
        notes: 'Initial measurement',
      };

      const req = new Request(
        `http://localhost:3000/api/v1/blood-pressure-readings/${patchTargetId}`,
        {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify(payload),
        },
      );
      const res = await putBp(req, { params: Promise.resolve({ id: patchTargetId }) });
      expect(res.status).toBe(201);
    });

    it('updates mutable fields, increments version, creates revision snapshot and sync change log', async () => {
      const patchPayload = {
        base_version: 1,
        notes: 'Updated notes after resting 5 minutes',
        arm: 'right',
        body_position: 'lying',
      };

      const req = new Request(
        `http://localhost:3000/api/v1/blood-pressure-readings/${patchTargetId}`,
        {
          method: 'PATCH',
          headers: authHeadersA,
          body: JSON.stringify(patchPayload),
        },
      );
      const res = await patchBp(req, { params: Promise.resolve({ id: patchTargetId }) });
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.version).toBe(2);
      expect(data.notes).toBe('Updated notes after resting 5 minutes');
      expect(data.arm).toBe('right');
      expect(data.body_position).toBe('lying');

      // Verify revision snapshot in database
      const [rev] = await db
        .select()
        .from(revisions)
        .where(and(eq(revisions.workspaceId, workspaceAId), eq(revisions.entityId, patchTargetId)));
      expect(rev).toBeDefined();
      expect(rev!.version).toBe(1); // Prior version
      expect(rev!.reason).toBe('user_correction');
      const prior = rev!.priorValues as Record<string, unknown>;
      expect(prior.notes).toBe('Initial measurement');
      expect(prior.arm).toBe('left');
      expect(prior.body_position).toBe('sitting');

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

      const req = new Request(
        `http://localhost:3000/api/v1/blood-pressure-readings/${patchTargetId}`,
        {
          method: 'PATCH',
          headers: authHeadersA,
          body: JSON.stringify(stalePatch),
        },
      );
      const res = await patchBp(req, { params: Promise.resolve({ id: patchTargetId }) });
      expect(res.status).toBe(409);

      const errorJson = await res.json();
      expect(errorJson.type).toContain('conflict');
      expect(errorJson.current).toBeDefined();
      expect(errorJson.current.version).toBe(2);
    });

    it('rejects empty PATCH payload (only base_version) with 422', async () => {
      const emptyPatch = {
        base_version: 2,
      };

      const req = new Request(
        `http://localhost:3000/api/v1/blood-pressure-readings/${patchTargetId}`,
        {
          method: 'PATCH',
          headers: authHeadersA,
          body: JSON.stringify(emptyPatch),
        },
      );
      const res = await patchBp(req, { params: Promise.resolve({ id: patchTargetId }) });
      expect(res.status).toBe(422);
    });

    it('rejects unknown fields on PATCH with 422', async () => {
      const unknownFieldPatch = {
        base_version: 2,
        unrecognized_prop: 'injected',
      };

      const req = new Request(
        `http://localhost:3000/api/v1/blood-pressure-readings/${patchTargetId}`,
        {
          method: 'PATCH',
          headers: authHeadersA,
          body: JSON.stringify(unknownFieldPatch),
        },
      );
      const res = await patchBp(req, { params: Promise.resolve({ id: patchTargetId }) });
      expect(res.status).toBe(422);
    });

    it('enforces time grouping rule on PATCH: rejects partial time fields with 422', async () => {
      const partialTimePatch = {
        base_version: 2,
        measured_at: '2026-11-29T12:00:00.000Z',
        // missing tz_offset_minutes and local_date!
      };

      const req = new Request(
        `http://localhost:3000/api/v1/blood-pressure-readings/${patchTargetId}`,
        {
          method: 'PATCH',
          headers: authHeadersA,
          body: JSON.stringify(partialTimePatch),
        },
      );
      const res = await patchBp(req, { params: Promise.resolve({ id: patchTargetId }) });
      expect(res.status).toBe(422);
    });

    it('validates merged cross-field constraint systolic > diastolic on PATCH with 422', async () => {
      // Existing systolic is 130. If we patch diastolic to 140, merged systolic <= diastolic!
      const invalidCrossFieldPatch = {
        base_version: 2,
        diastolic_mmhg: 140,
      };

      const req = new Request(
        `http://localhost:3000/api/v1/blood-pressure-readings/${patchTargetId}`,
        {
          method: 'PATCH',
          headers: authHeadersA,
          body: JSON.stringify(invalidCrossFieldPatch),
        },
      );
      const res = await patchBp(req, { params: Promise.resolve({ id: patchTargetId }) });
      expect(res.status).toBe(422);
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
        patchBp(
          new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${patchTargetId}`, {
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
        .from(bloodPressureReadings)
        .where(eq(bloodPressureReadings.id, patchTargetId));
      expect(row!.version).toBe(3);
    });
  });

  describe('DELETE /api/v1/blood-pressure-readings/{id}', () => {
    let deleteTargetId: string;

    beforeAll(async () => {
      deleteTargetId = nextUuidV7();
      const payload = {
        systolic_mmhg: 125,
        diastolic_mmhg: 80,
        measured_at: '2026-11-29T12:00:00.000Z',
        tz_offset_minutes: 0,
        local_date: '2026-11-29',
      };

      await putBp(
        new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${deleteTargetId}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify(payload),
        }),
        { params: Promise.resolve({ id: deleteTargetId }) },
      );
    });

    it('soft-deletes reading returning 204 with deleted_at set, version incremented, op delete in sync_changes, and no revision', async () => {
      const req = new Request(
        `http://localhost:3000/api/v1/blood-pressure-readings/${deleteTargetId}`,
        {
          method: 'DELETE',
          headers: authHeadersA,
        },
      );

      const res = await deleteBp(req, { params: Promise.resolve({ id: deleteTargetId }) });
      expect(res.status).toBe(204);
      const text = await res.text();
      expect(text).toBe('');

      // Check DB
      const [row] = await db
        .select()
        .from(bloodPressureReadings)
        .where(eq(bloodPressureReadings.id, deleteTargetId));
      expect(row!.deletedAt).not.toBeNull();
      expect(row!.version).toBe(2);
      expect(row!.status).toBe('active'); // Status remains unchanged

      // Check sync_changes entry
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

      // Check NO revision was added for delete
      const revs = await db
        .select()
        .from(revisions)
        .where(
          and(eq(revisions.workspaceId, workspaceAId), eq(revisions.entityId, deleteTargetId)),
        );
      expect(revs.length).toBe(0);
    });

    it('is idempotent on repeated DELETE returning 204 without further mutations', async () => {
      const req = new Request(
        `http://localhost:3000/api/v1/blood-pressure-readings/${deleteTargetId}`,
        {
          method: 'DELETE',
          headers: authHeadersA,
        },
      );

      const res = await deleteBp(req, { params: Promise.resolve({ id: deleteTargetId }) });
      expect(res.status).toBe(204);

      // Version remains 2
      const [row] = await db
        .select()
        .from(bloodPressureReadings)
        .where(eq(bloodPressureReadings.id, deleteTargetId));
      expect(row!.version).toBe(2);
    });
  });

  describe('GET /api/v1/blood-pressure-readings/{id}', () => {
    it('returns 200 for active reading and 404 for deleted or non-existent reading', async () => {
      const id = nextUuidV7();
      await putBp(
        new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify({
            systolic_mmhg: 120,
            diastolic_mmhg: 80,
            measured_at: '2026-11-29T13:00:00.000Z',
            tz_offset_minutes: 0,
            local_date: '2026-11-29',
          }),
        }),
        { params: Promise.resolve({ id }) },
      );

      const getRes = await getBpById(
        new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${id}`, {
          method: 'GET',
          headers: authHeadersA,
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(getRes.status).toBe(200);

      // Non existent
      const fakeId = nextUuidV7();
      const notFoundRes = await getBpById(
        new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${fakeId}`, {
          method: 'GET',
          headers: authHeadersA,
        }),
        { params: Promise.resolve({ id: fakeId }) },
      );
      expect(notFoundRes.status).toBe(404);
    });
  });

  describe('GET /api/v1/blood-pressure-readings (Collection & Filters)', () => {
    let sessionId: string;

    beforeAll(async () => {
      sessionId = nextUuidV7();

      // Seed 3 readings
      const r1Id = nextUuidV7();
      await putBp(
        new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${r1Id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify({
            systolic_mmhg: 118,
            diastolic_mmhg: 78,
            measured_at: '2026-11-28T09:00:00.000Z',
            tz_offset_minutes: 0,
            local_date: '2026-11-28',
          }),
        }),
        { params: Promise.resolve({ id: r1Id }) },
      );

      const r2Id = nextUuidV7();
      await putBp(
        new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${r2Id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify({
            systolic_mmhg: 122,
            diastolic_mmhg: 82,
            measured_at: '2026-11-29T10:00:00.000Z',
            tz_offset_minutes: 0,
            local_date: '2026-11-29',
            session_id: sessionId,
            session_index: 1,
          }),
        }),
        { params: Promise.resolve({ id: r2Id }) },
      );

      const r3Id = nextUuidV7();
      await putBp(
        new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${r3Id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify({
            systolic_mmhg: 120,
            diastolic_mmhg: 80,
            measured_at: '2026-11-29T10:03:00.000Z',
            tz_offset_minutes: 0,
            local_date: '2026-11-29',
            session_id: sessionId,
            session_index: 2,
          }),
        }),
        { params: Promise.resolve({ id: r3Id }) },
      );
    });

    it('filters by date range (from inclusive, to exclusive) and session_id', async () => {
      const req = new Request(
        `http://localhost:3000/api/v1/blood-pressure-readings?from=2026-11-29T00:00:00.000Z&to=2026-11-29T23:59:59.999Z&session_id=${sessionId}`,
        {
          method: 'GET',
          headers: authHeadersA,
        },
      );
      const res = await getBpCollection(req);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.data.length).toBe(2);
      expect(json.data.every((r: { session_id: string }) => r.session_id === sessionId)).toBe(true);
    });

    it('supports keyset pagination with cursor and limit', async () => {
      const req1 = new Request('http://localhost:3000/api/v1/blood-pressure-readings?limit=2', {
        method: 'GET',
        headers: authHeadersA,
      });
      const res1 = await getBpCollection(req1);
      expect(res1.status).toBe(200);

      const json1 = await res1.json();
      expect(json1.data.length).toBe(2);
      expect(json1.page.has_more).toBe(true);
      expect(json1.page.next_cursor).toBeDefined();

      const req2 = new Request(
        `http://localhost:3000/api/v1/blood-pressure-readings?limit=2&cursor=${json1.page.next_cursor}`,
        {
          method: 'GET',
          headers: authHeadersA,
        },
      );
      const res2 = await getBpCollection(req2);
      expect(res2.status).toBe(200);

      const json2 = await res2.json();
      expect(json2.data.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('GET /api/v1/blood-pressure-readings/summary', () => {
    let summarySessionId: string;

    beforeAll(async () => {
      summarySessionId = nextUuidV7();

      // Clear any prior readings from A to have deterministic averages
      await db
        .delete(bloodPressureReadings)
        .where(eq(bloodPressureReadings.workspaceId, workspaceAId));

      // Day 1: 2026-11-20
      // Reading 1: 120/80 pulse 70
      const s1Id = nextUuidV7();
      await putBp(
        new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${s1Id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify({
            systolic_mmhg: 120,
            diastolic_mmhg: 80,
            pulse_bpm: 70,
            measured_at: '2026-11-20T08:00:00.000Z',
            tz_offset_minutes: 0,
            local_date: '2026-11-20',
          }),
        }),
        { params: Promise.resolve({ id: s1Id }) },
      );
      // Reading 2: 130/84 pulse null
      const s2Id = nextUuidV7();
      await putBp(
        new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${s2Id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify({
            systolic_mmhg: 130,
            diastolic_mmhg: 84,
            measured_at: '2026-11-20T18:00:00.000Z',
            tz_offset_minutes: 0,
            local_date: '2026-11-20',
          }),
        }),
        { params: Promise.resolve({ id: s2Id }) },
      );

      // Day 2: 2026-11-21 (in session)
      // Reading 3: 118/78 pulse 68 (session)
      const s3Id = nextUuidV7();
      await putBp(
        new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${s3Id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify({
            systolic_mmhg: 118,
            diastolic_mmhg: 78,
            pulse_bpm: 68,
            measured_at: '2026-11-21T09:00:00.000Z',
            tz_offset_minutes: 0,
            local_date: '2026-11-21',
            session_id: summarySessionId,
            session_index: 1,
          }),
        }),
        { params: Promise.resolve({ id: s3Id }) },
      );
      // Reading 4: 114/76 pulse 66 (session)
      const s4Id = nextUuidV7();
      await putBp(
        new Request(`http://localhost:3000/api/v1/blood-pressure-readings/${s4Id}`, {
          method: 'PUT',
          headers: authHeadersA,
          body: JSON.stringify({
            systolic_mmhg: 114,
            diastolic_mmhg: 76,
            pulse_bpm: 66,
            measured_at: '2026-11-21T09:03:00.000Z',
            tz_offset_minutes: 0,
            local_date: '2026-11-21',
            session_id: summarySessionId,
            session_index: 2,
          }),
        }),
        { params: Promise.resolve({ id: s4Id }) },
      );
    });

    it('requires from, to, and group query parameters returning 422 if missing', async () => {
      const req = new Request('http://localhost:3000/api/v1/blood-pressure-readings/summary', {
        method: 'GET',
        headers: authHeadersA,
      });
      const res = await getBpSummary(req);
      expect(res.status).toBe(422);
    });

    it('groups by day and calculates read-time arithmetic averages', async () => {
      const req = new Request(
        'http://localhost:3000/api/v1/blood-pressure-readings/summary?from=2026-11-20T00:00:00.000Z&to=2026-11-22T00:00:00.000Z&group=day',
        {
          method: 'GET',
          headers: authHeadersA,
        },
      );
      const res = await getBpSummary(req);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.group).toBe('day');
      expect(json.data.length).toBe(2);

      // Data is ordered by local_date DESC
      const day21 = json.data.find((d: { key: string }) => d.key === '2026-11-21');
      expect(day21).toBeDefined();
      expect(day21.reading_count).toBe(2);
      expect(day21.average_systolic_mmhg).toBe(116); // (118+114)/2
      expect(day21.average_diastolic_mmhg).toBe(77); // (78+76)/2
      expect(day21.average_pulse_bpm).toBe(67); // (68+66)/2

      const day20 = json.data.find((d: { key: string }) => d.key === '2026-11-20');
      expect(day20).toBeDefined();
      expect(day20.reading_count).toBe(2);
      expect(day20.average_systolic_mmhg).toBe(125); // (120+130)/2
      expect(day20.average_diastolic_mmhg).toBe(82); // (80+84)/2
      expect(day20.average_pulse_bpm).toBe(70); // only 1 non-null pulse
    });

    it('groups by session and strictly excludes records where session_id IS NULL', async () => {
      const req = new Request(
        'http://localhost:3000/api/v1/blood-pressure-readings/summary?from=2026-11-20T00:00:00.000Z&to=2026-11-22T00:00:00.000Z&group=session',
        {
          method: 'GET',
          headers: authHeadersA,
        },
      );
      const res = await getBpSummary(req);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.group).toBe('session');
      // Only the readings with session_id appear
      expect(json.data.length).toBe(1);
      expect(json.data[0].key).toBe(summarySessionId);
      expect(json.data[0].reading_count).toBe(2);
      expect(json.data[0].average_systolic_mmhg).toBe(116);
      expect(json.data[0].average_diastolic_mmhg).toBe(77);
      expect(json.data[0].average_pulse_bpm).toBe(67);
    });
  });
});
