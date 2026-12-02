import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import crypto from 'node:crypto';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { eq, and, desc, asc, sql } from 'drizzle-orm';
import * as schema from '@/server/db/schema';
import {
  workspaces,
  workspaceMembers,
  users,
  syncClients,
  syncChanges,
  syncCompactionHorizons,
  idempotencyKeys,
  sourceSyncState,
  bloodPressureReadings,
  glucoseReadings,
  bodyCompositionMeasurements,
  sleepSessions,
  exerciseSessions,
  observations,
} from '@/server/db/schema';
import { runMigrations } from '@/server/db/migrate';
import { seedWorkspaceDataSources, seedGlobalMetrics } from '@/server/db/seed';
import { issueAndroidTokenPair } from '@/server/auth/android-token';

import { POST as registerClientRoute } from '@/app/api/v1/sync/clients/register/route';
import { POST as pushRoute } from '@/app/api/v1/sync/push/route';
import { GET as pullRoute } from '@/app/api/v1/sync/pull/route';
import { GET as statusRoute } from '@/app/api/v1/sync/status/route';
import { POST as sourceStateRoute } from '@/app/api/v1/sync/source-state/route';

import { compactWorkspaceChanges } from './sync.service';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test';

let v7Counter = 1000;
function nextUuidV7(): string {
  const hex = (v7Counter++).toString(16).padStart(12, '0');
  return `0193f0c2-7b1e-7cc0-9a1e-${hex}`;
}

describe('T-009 Synchronization API Integration Tests', () => {
  let pool: pg.Pool;
  let db: NodePgDatabase<typeof schema>;

  // Workspace A (Primary)
  let workspaceAId: string;
  let userAId: string;
  let authHeadersA: Record<string, string>;
  let clientAId: string;

  // Workspace B (Foreign)
  let workspaceBId: string;
  let userBId: string;
  let authHeadersB: Record<string, string>;
  let clientBId: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    process.env.BETTER_AUTH_SECRET =
      'test_super_secret_signing_key_at_least_32_characters_long_1234';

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
      // Ignore if not using local docker container or docker cli is unavailable
    }

    // Retry probe to ensure database is accepting connections
    const start = Date.now();
    let ready = false;
    let lastError: unknown;

    while (Date.now() - start < 25000) {
      try {
        const probe = new pg.Client({ connectionString: TEST_DATABASE_URL });
        await probe.connect();
        await probe.query('SELECT 1');
        await probe.end();
        ready = true;
        break;
      } catch (err) {
        lastError = err;
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }

    if (!ready) {
      throw new Error(
        `Failed to connect to test PostgreSQL database at ${TEST_DATABASE_URL} within 25 seconds: ${
          lastError instanceof Error ? lastError.message : String(lastError)
        }`,
      );
    }

    await runMigrations({ connectionString: TEST_DATABASE_URL });
    pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
    db = drizzle(pool, { schema });

    // Seed global metric catalogue
    await seedGlobalMetrics(db);

    // Clean tables
    await pool.query(
      'TRUNCATE TABLE users, workspaces, sync_clients, sync_changes, sync_compaction_horizons, idempotency_keys, source_sync_state CASCADE',
    );

    // Setup Workspace A
    userAId = crypto.randomUUID();
    await db.insert(users).values({
      id: userAId,
      name: 'Owner Alice',
      email: 'alice@vitaliq.test',
      emailVerified: true,
    });

    const [wsA] = await db.insert(workspaces).values({ name: "Alice's Workspace" }).returning();
    workspaceAId = wsA!.id;

    await db.insert(workspaceMembers).values({
      workspaceId: workspaceAId,
      userId: userAId,
      role: 'owner',
    });

    await seedWorkspaceDataSources(db, workspaceAId);
    const tokenA = await issueAndroidTokenPair({
      userId: userAId,
      workspaceId: workspaceAId,
    });
    authHeadersA = {
      Authorization: `Bearer ${tokenA.accessToken}`,
      'Content-Type': 'application/json',
    };
    clientAId = nextUuidV7();

    // Setup Workspace B (Foreign)
    userBId = crypto.randomUUID();
    await db.insert(users).values({
      id: userBId,
      name: 'Owner Bob',
      email: 'bob@vitaliq.test',
      emailVerified: true,
    });

    const [wsB] = await db.insert(workspaces).values({ name: "Bob's Workspace" }).returning();
    workspaceBId = wsB!.id;

    await db.insert(workspaceMembers).values({
      workspaceId: workspaceBId,
      userId: userBId,
      role: 'owner',
    });

    await seedWorkspaceDataSources(db, workspaceBId);
    const tokenB = await issueAndroidTokenPair({
      userId: userBId,
      workspaceId: workspaceBId,
    });
    authHeadersB = {
      Authorization: `Bearer ${tokenB.accessToken}`,
      'Content-Type': 'application/json',
    };
    clientBId = nextUuidV7();
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  // ==========================================
  // Section 1: Registration and Isolation
  // ==========================================
  describe('1. Client Registration and Isolation', () => {
    it('registers a new mobile client in workspace A', async () => {
      const req = new Request('http://localhost/api/v1/sync/clients/register', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({
          client_id: clientAId,
          platform: 'android',
          label: 'Pixel 8 Pro',
          app_version: '1.0.0',
        }),
      });

      const res = await registerClientRoute(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.min_supported_version).toBe('1.0.0');
      expect(json.server_time).toBeDefined();

      const [stored] = await db
        .select()
        .from(syncClients)
        .where(eq(syncClients.id, clientAId))
        .limit(1);
      expect(stored).toBeDefined();
      expect(stored?.workspaceId).toBe(workspaceAId);
      expect(stored?.label).toBe('Pixel 8 Pro');
    });

    it('idempotently updates client on same-workspace re-registration', async () => {
      const req = new Request('http://localhost/api/v1/sync/clients/register', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({
          client_id: clientAId,
          platform: 'android',
          label: 'Pixel 8 Pro (Updated)',
          app_version: '1.0.1',
        }),
      });

      const res = await registerClientRoute(req);
      expect(res.status).toBe(200);

      const [stored] = await db
        .select()
        .from(syncClients)
        .where(eq(syncClients.id, clientAId))
        .limit(1);
      expect(stored?.label).toBe('Pixel 8 Pro (Updated)');
      expect(stored?.appVersion).toBe('1.0.1');
    });

    it('rejects cross-workspace client ID collision with 409 without leaking foreign workspace', async () => {
      // Bob in Workspace B attempts to register using Alice's clientAId
      const req = new Request('http://localhost/api/v1/sync/clients/register', {
        method: 'POST',
        headers: authHeadersB,
        body: JSON.stringify({
          client_id: clientAId,
          platform: 'android',
          label: 'Malicious Clone',
          app_version: '1.0.0',
        }),
      });

      const res = await registerClientRoute(req);
      expect(res.status).toBe(409);
      const json = await res.json();
      expect(json.title).toBeDefined();
      // Ensure foreign workspace ID is NOT leaked
      expect(JSON.stringify(json)).not.toContain(workspaceAId);
    });

    it('rejects push from an unregistered client ID with 404', async () => {
      const unregisteredId = nextUuidV7();
      const req = new Request('http://localhost/api/v1/sync/push', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({
          client_id: unregisteredId,
          ops: [],
        }),
      });

      const res = await pushRoute(req);
      expect(res.status).toBe(404);
    });

    it('registers Bob in Workspace B for subsequent isolation tests', async () => {
      const req = new Request('http://localhost/api/v1/sync/clients/register', {
        method: 'POST',
        headers: authHeadersB,
        body: JSON.stringify({
          client_id: clientBId,
          platform: 'android',
          label: 'Galaxy S24',
          app_version: '1.0.0',
        }),
      });

      const res = await registerClientRoute(req);
      expect(res.status).toBe(200);
    });
  });

  // ==========================================
  // Section 2: Push Engine, Savepoint Isolation & Idempotency
  // ==========================================
  describe('2. Push Engine and Idempotency Semantics', () => {
    it('applies a batch with a new blood pressure reading', async () => {
      const opId = nextUuidV7();
      const bpId = nextUuidV7();

      const req = new Request('http://localhost/api/v1/sync/push', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({
          client_id: clientAId,
          ops: [
            {
              client_op_id: opId,
              entity_type: 'blood_pressure_reading',
              entity_id: bpId,
              op: 'upsert',
              base_version: null,
              data: {
                systolic_mmhg: 120,
                diastolic_mmhg: 80,
                pulse_bpm: 72,
                measured_at: '2026-11-29T10:00:00Z',
                tz_offset_minutes: 330,
                tz_id: 'Asia/Kolkata',
                local_date: '2026-11-29',
              },
            },
          ],
        }),
      });

      const res = await pushRoute(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.results).toHaveLength(1);
      expect(json.results[0].status).toBe('applied');
      expect(json.results[0].entity_version).toBe(1);
      expect(json.results[0].seq).toBeGreaterThan(0);

      // Verify row exists in blood_pressure_readings
      const [stored] = await db
        .select()
        .from(bloodPressureReadings)
        .where(
          and(
            eq(bloodPressureReadings.id, bpId),
            eq(bloodPressureReadings.workspaceId, workspaceAId),
          ),
        )
        .limit(1);
      expect(stored).toBeDefined();
      expect(stored?.systolicMmhg).toBe(120);

      // Verify idempotencyKeys entry was created
      const [key] = await db
        .select()
        .from(idempotencyKeys)
        .where(
          and(
            eq(idempotencyKeys.workspaceId, workspaceAId),
            eq(idempotencyKeys.clientId, clientAId),
            eq(idempotencyKeys.clientOpId, opId),
          ),
        )
        .limit(1);
      expect(key).toBeDefined();
      expect(key?.responseStatus).toBe(200);
    });

    it('replays identical push operation as duplicate with original seq and version', async () => {
      const [key] = await db
        .select()
        .from(idempotencyKeys)
        .where(
          and(
            eq(idempotencyKeys.workspaceId, workspaceAId),
            eq(idempotencyKeys.clientId, clientAId),
          ),
        )
        .limit(1);

      const opId = key!.clientOpId;

      // Re-send identical payload
      const [bp] = await db.select().from(bloodPressureReadings).limit(1);

      const req = new Request('http://localhost/api/v1/sync/push', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({
          client_id: clientAId,
          ops: [
            {
              client_op_id: opId,
              entity_type: 'blood_pressure_reading',
              entity_id: bp!.id,
              op: 'upsert',
              base_version: null,
              data: {
                systolic_mmhg: 120,
                diastolic_mmhg: 80,
                pulse_bpm: 72,
                measured_at: '2026-11-29T10:00:00Z',
                tz_offset_minutes: 330,
                tz_id: 'Asia/Kolkata',
                local_date: '2026-11-29',
              },
            },
          ],
        }),
      });

      const res = await pushRoute(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.results[0].status).toBe('duplicate');
      expect(json.results[0].entity_version).toBe(1);
    });

    it('rejects client_op_id reuse with differing payload as rejected (422 problem details)', async () => {
      const [key] = await db
        .select()
        .from(idempotencyKeys)
        .where(
          and(
            eq(idempotencyKeys.workspaceId, workspaceAId),
            eq(idempotencyKeys.clientId, clientAId),
          ),
        )
        .limit(1);

      const opId = key!.clientOpId;
      const [bp] = await db.select().from(bloodPressureReadings).limit(1);

      // Re-use same client_op_id but with different data
      const req = new Request('http://localhost/api/v1/sync/push', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({
          client_id: clientAId,
          ops: [
            {
              client_op_id: opId,
              entity_type: 'blood_pressure_reading',
              entity_id: bp!.id,
              op: 'upsert',
              base_version: null,
              data: {
                systolic_mmhg: 150, // Differing value!
                diastolic_mmhg: 95,
                measured_at: '2026-11-29T10:00:00Z',
                tz_offset_minutes: 330,
                local_date: '2026-11-29',
              },
            },
          ],
        }),
      });

      const res = await pushRoute(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.results[0].status).toBe('rejected');
      expect(json.results[0].problem.type).toContain('idempotency-key-mismatch');
    });

    it('isolates failures with savepoints: 1 invalid op does not abort subsequent valid ops', async () => {
      const op1Id = nextUuidV7();
      const op2Id = nextUuidV7();
      const op3Id = nextUuidV7();

      const validBpId = nextUuidV7();
      const invalidBpId = nextUuidV7();
      const validGlucoseId = nextUuidV7();

      const req = new Request('http://localhost/api/v1/sync/push', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({
          client_id: clientAId,
          ops: [
            // Op 1: Valid BP
            {
              client_op_id: op1Id,
              entity_type: 'blood_pressure_reading',
              entity_id: validBpId,
              op: 'upsert',
              data: {
                systolic_mmhg: 118,
                diastolic_mmhg: 78,
                measured_at: '2026-11-29T11:00:00Z',
                tz_offset_minutes: 330,
                local_date: '2026-11-29',
              },
            },
            // Op 2: Invalid BP (systolic < diastolic violation)
            {
              client_op_id: op2Id,
              entity_type: 'blood_pressure_reading',
              entity_id: invalidBpId,
              op: 'upsert',
              data: {
                systolic_mmhg: 70,
                diastolic_mmhg: 90, // systolic must exceed diastolic
                measured_at: '2026-11-29T11:05:00Z',
                tz_offset_minutes: 330,
                local_date: '2026-11-29',
              },
            },
            // Op 3: Valid Glucose
            {
              client_op_id: op3Id,
              entity_type: 'glucose_reading',
              entity_id: validGlucoseId,
              op: 'upsert',
              data: {
                original_value: 95,
                original_unit: 'mg_dl',
                context: 'fasting',
                measured_at: '2026-11-29T11:10:00Z',
                tz_offset_minutes: 330,
                local_date: '2026-11-29',
              },
            },
          ],
        }),
      });

      const res = await pushRoute(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.results).toHaveLength(3);

      expect(json.results[0].status).toBe('applied');
      expect(json.results[1].status).toBe('rejected');
      expect(json.results[1].problem.status).toBe(422);
      expect(json.results[2].status).toBe('applied');

      // Verify Op 1 and Op 3 persisted, but Op 2 was rolled back
      const [savedBp] = await db
        .select()
        .from(bloodPressureReadings)
        .where(eq(bloodPressureReadings.id, validBpId));
      expect(savedBp).toBeDefined();

      const [rolledBackBp] = await db
        .select()
        .from(bloodPressureReadings)
        .where(eq(bloodPressureReadings.id, invalidBpId));
      expect(rolledBackBp).toBeUndefined();

      const [savedGlucose] = await db
        .select()
        .from(glucoseReadings)
        .where(eq(glucoseReadings.id, validGlucoseId));
      expect(savedGlucose).toBeDefined();
    });

    it('returns conflict outcome when updating with stale base_version', async () => {
      const [existingBp] = await db
        .select()
        .from(bloodPressureReadings)
        .where(eq(bloodPressureReadings.workspaceId, workspaceAId))
        .limit(1);

      const opId = nextUuidV7();

      // Submit update with stale base_version (0 instead of 1)
      const req = new Request('http://localhost/api/v1/sync/push', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({
          client_id: clientAId,
          ops: [
            {
              client_op_id: opId,
              entity_type: 'blood_pressure_reading',
              entity_id: existingBp!.id,
              op: 'upsert',
              base_version: 99, // Stale version!
              data: {
                systolic_mmhg: 135,
                diastolic_mmhg: 85,
                notes: 'Stale update',
              },
            },
          ],
        }),
      });

      const res = await pushRoute(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.results[0].status).toBe('conflict');
      expect(json.results[0].current).toBeDefined();
    });
  });

  // ==========================================
  // Section 3: Change-Log Coverage Across All Domains
  // ==========================================
  describe('3. Change-Log Coverage Across All Domain Entities', () => {
    it('applies and records change-log entries for body composition, sleep, and exercise', async () => {
      const bodyCompId = nextUuidV7();
      const sleepId = nextUuidV7();
      const exerciseId = nextUuidV7();

      const req = new Request('http://localhost/api/v1/sync/push', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({
          client_id: clientAId,
          ops: [
            {
              client_op_id: nextUuidV7(),
              entity_type: 'body_composition_measurement',
              entity_id: bodyCompId,
              op: 'upsert',
              data: {
                measured_at: '2026-11-29T07:00:00Z',
                tz_offset_minutes: 330,
                local_date: '2026-11-29',
                method: 'manual',
                values: [{ metric_code: 'weight_kg', value: 74.5, unit: 'kg' }],
              },
            },
            {
              client_op_id: nextUuidV7(),
              entity_type: 'sleep_session',
              entity_id: sleepId,
              op: 'upsert',
              data: {
                start_at: '2026-11-28T22:00:00Z',
                end_at: '2026-11-29T06:30:00Z',
                tz_offset_minutes: 330,
                local_date: '2026-11-29',
                total_sleep_minutes: 450,
                awake_minutes: 60,
                stages: [
                  {
                    stage: 'deep',
                    start_at: '2026-11-28T23:30:00Z',
                    end_at: '2026-11-29T01:00:00Z',
                  },
                ],
              },
            },
            {
              client_op_id: nextUuidV7(),
              entity_type: 'exercise_session',
              entity_id: exerciseId,
              op: 'upsert',
              data: {
                exercise_type: 'running',
                start_at: '2026-11-29T06:45:00Z',
                end_at: '2026-11-29T07:30:00Z',
                tz_offset_minutes: 330,
                local_date: '2026-11-29',
                duration_seconds: 2700,
              },
            },
          ],
        }),
      });

      const res = await pushRoute(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.results).toHaveLength(3);
      expect(json.results.every((r: any) => r.status === 'applied')).toBe(true);

      // Verify sync_changes records were created
      const changes = await db
        .select()
        .from(syncChanges)
        .where(
          and(
            eq(syncChanges.workspaceId, workspaceAId),
            sql`${syncChanges.entityId} in (${bodyCompId}, ${sleepId}, ${exerciseId})`,
          ),
        );
      expect(changes).toHaveLength(3);
    });

    it('applies observation sync with deduplication and exactly one change-log entry', async () => {
      const obsId1 = nextUuidV7();
      const dedupeKey = `test_dedupe_${nextUuidV7()}`;

      // 1. First push: observation applied
      const req1 = new Request('http://localhost/api/v1/sync/push', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({
          client_id: clientAId,
          ops: [
            {
              client_op_id: nextUuidV7(),
              entity_type: 'observation',
              entity_id: obsId1,
              op: 'upsert',
              data: {
                metric_code: 'heart_rate_bpm',
                value_numeric: 72,
                unit: 'bpm',
                start_at: '2026-11-29T12:00:00Z',
                end_at: '2026-11-29T12:05:00Z',
                tz_offset_minutes: 330,
                local_date: '2026-11-29',
                dedupe_key: dedupeKey,
              },
            },
          ],
        }),
      });

      const res1 = await pushRoute(req1);
      expect(res1.status).toBe(200);
      const json1 = await res1.json();
      expect(json1.results[0].status).toBe('applied');

      const initialChangesCount = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(syncChanges)
        .where(and(eq(syncChanges.workspaceId, workspaceAId), eq(syncChanges.entityId, obsId1)));
      expect(initialChangesCount[0]!.count).toBe(1);

      // 2. Second push: same dedupe key but different opId and different entityId -> recognized as duplicate
      const obsId2 = nextUuidV7();
      const req2 = new Request('http://localhost/api/v1/sync/push', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({
          client_id: clientAId,
          ops: [
            {
              client_op_id: nextUuidV7(),
              entity_type: 'observation',
              entity_id: obsId2,
              op: 'upsert',
              data: {
                metric_code: 'heart_rate_bpm',
                value_numeric: 72,
                unit: 'bpm',
                start_at: '2026-11-29T12:00:00Z',
                end_at: '2026-11-29T12:05:00Z',
                tz_offset_minutes: 330,
                local_date: '2026-11-29',
                dedupe_key: dedupeKey, // Same dedupe key!
              },
            },
          ],
        }),
      });

      const res2 = await pushRoute(req2);
      expect(res2.status).toBe(200);
      const json2 = await res2.json();
      expect(json2.results[0].status).toBe('duplicate');

      // Verify NO new row or change-log was created for obsId2
      const duplicateChangesCount = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(syncChanges)
        .where(and(eq(syncChanges.workspaceId, workspaceAId), eq(syncChanges.entityId, obsId2)));
      expect(duplicateChangesCount[0]!.count).toBe(0);
    });

    it('records a tombstone on soft-delete and hides deleted payload during pull hydration', async () => {
      const [existingBp] = await db
        .select()
        .from(bloodPressureReadings)
        .where(
          and(
            eq(bloodPressureReadings.workspaceId, workspaceAId),
            eq(bloodPressureReadings.status, 'active'),
          ),
        )
        .limit(1);

      const deleteOpId = nextUuidV7();

      const req = new Request('http://localhost/api/v1/sync/push', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({
          client_id: clientAId,
          ops: [
            {
              client_op_id: deleteOpId,
              entity_type: 'blood_pressure_reading',
              entity_id: existingBp!.id,
              op: 'delete',
            },
          ],
        }),
      });

      const res = await pushRoute(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.results[0].status).toBe('applied');

      // Pull changes and verify tombstone payload is null
      const pullReq = new Request('http://localhost/api/v1/sync/pull?cursor=0', {
        method: 'GET',
        headers: authHeadersA,
      });

      const pullRes = await pullRoute(pullReq);
      expect(pullRes.status).toBe(200);
      const pullJson = await pullRes.json();
      const tombstone = pullJson.changes.find(
        (c: any) => c.entity_id === existingBp!.id && c.op === 'delete',
      );
      expect(tombstone).toBeDefined();
      expect(tombstone.data).toBeNull(); // Payload strictly null
    });
  });

  // ==========================================
  // Section 4: Pull API & ADR-018 Compaction Horizon
  // ==========================================
  describe('4. Pull API and ADR-018 Compaction Horizon Semantics', () => {
    it('S9a: Fresh workspace with first sequence > 0 receives changes without false 410', async () => {
      // Bob in Workspace B has made zero changes so far, but global sequence is now > 10
      const bpId = nextUuidV7();
      const pushReq = new Request('http://localhost/api/v1/sync/push', {
        method: 'POST',
        headers: authHeadersB,
        body: JSON.stringify({
          client_id: clientBId,
          ops: [
            {
              client_op_id: nextUuidV7(),
              entity_type: 'blood_pressure_reading',
              entity_id: bpId,
              op: 'upsert',
              data: {
                systolic_mmhg: 125,
                diastolic_mmhg: 82,
                measured_at: '2026-11-29T13:00:00Z',
                tz_offset_minutes: 330,
                local_date: '2026-11-29',
              },
            },
          ],
        }),
      });

      const pushRes = await pushRoute(pushReq);
      expect(pushRes.status).toBe(200);
      const pushJson = await pushRes.json();
      const firstSeq = pushJson.results[0].seq;
      expect(firstSeq).toBeGreaterThan(5); // Global sequence gap!

      // New client with cursor 0 pulls from Workspace B
      const pullReq = new Request('http://localhost/api/v1/sync/pull?cursor=0', {
        method: 'GET',
        headers: authHeadersB,
      });

      const pullRes = await pullRoute(pullReq);
      expect(pullRes.status).toBe(200); // Must NOT return 410!
      const pullJson = await pullRes.json();
      expect(pullJson.changes).toHaveLength(1);
      expect(pullJson.changes[0].seq).toBe(firstSeq);
    });

    it('S9e: Cursor ahead of workspace latest change returns empty page with original cursor', async () => {
      const pullReq = new Request('http://localhost/api/v1/sync/pull?cursor=9999999', {
        method: 'GET',
        headers: authHeadersB,
      });

      const pullRes = await pullRoute(pullReq);
      expect(pullRes.status).toBe(200);
      const pullJson = await pullRes.json();
      expect(pullJson.changes).toEqual([]);
      expect(pullJson.next_cursor).toBe(9999999);
      expect(pullJson.has_more).toBe(false);
    });

    it('S9: Returns 410 Gone with {"action":"full_resync"} strictly when cursor < horizon_seq', async () => {
      // Create a dedicated workspace to test compaction
      const [testWs] = await db
        .insert(workspaces)
        .values({ name: 'Compaction Test WS' })
        .returning();
      const testUser = crypto.randomUUID();
      await db.insert(users).values({
        id: testUser,
        name: 'Compaction Tester',
        email: 'compact@vitaliq.test',
        emailVerified: true,
      });
      await db.insert(workspaceMembers).values({
        workspaceId: testWs!.id,
        userId: testUser,
        role: 'owner',
      });
      await seedWorkspaceDataSources(db, testWs!.id);

      const token = await issueAndroidTokenPair({
        userId: testUser,
        workspaceId: testWs!.id,
      });
      const headers = {
        Authorization: `Bearer ${token.accessToken}`,
        'Content-Type': 'application/json',
      };
      const clientId = nextUuidV7();

      // Register client
      await registerClientRoute(
        new Request('http://localhost/api/v1/sync/clients/register', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            client_id: clientId,
            platform: 'android',
            label: 'Test Device',
            app_version: '1.0.0',
          }),
        }),
      );

      // Create 5 changes
      let lastSeq = 0;
      for (let i = 0; i < 5; i++) {
        const res = await pushRoute(
          new Request('http://localhost/api/v1/sync/push', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              client_id: clientId,
              ops: [
                {
                  client_op_id: nextUuidV7(),
                  entity_type: 'blood_pressure_reading',
                  entity_id: nextUuidV7(),
                  op: 'upsert',
                  data: {
                    systolic_mmhg: 120 + i,
                    diastolic_mmhg: 80,
                    measured_at: '2026-11-29T10:00:00Z',
                    tz_offset_minutes: 330,
                    local_date: '2026-11-29',
                  },
                },
              ],
            }),
          }),
        );
        const data = await res.json();
        lastSeq = data.results[0].seq;
      }

      // Compact up to second-to-last change
      const changesList = await db
        .select({ seq: syncChanges.seq })
        .from(syncChanges)
        .where(eq(syncChanges.workspaceId, testWs!.id))
        .orderBy(asc(syncChanges.seq));

      const horizonSeq = changesList[2]!.seq; // Compact first 3 changes

      const compactResult = await compactWorkspaceChanges(db, testWs!.id, horizonSeq);
      expect(compactResult.deletedCount).toBe(3);
      expect(compactResult.newHorizon).toBe(horizonSeq);

      // 1. Cursor strictly below horizon -> 410 Gone
      const expiredPullRes = await pullRoute(
        new Request(`http://localhost/api/v1/sync/pull?cursor=0`, {
          method: 'GET',
          headers,
        }),
      );
      expect(expiredPullRes.status).toBe(410);
      const expiredJson = await expiredPullRes.json();
      expect(expiredJson).toEqual({ action: 'full_resync' });

      // 2. Cursor exactly equal to horizon -> 200 OK (S9b)
      const validPullRes = await pullRoute(
        new Request(`http://localhost/api/v1/sync/pull?cursor=${horizonSeq}`, {
          method: 'GET',
          headers,
        }),
      );
      expect(validPullRes.status).toBe(200);
      const validJson = await validPullRes.json();
      expect(validJson.changes.length).toBe(2); // Remaining 2 changes
      expect(validJson.changes[0].seq).toBeGreaterThan(Number(horizonSeq));
    });

    it('S9c & S9d: Handles total compaction and post-compaction arrivals correctly', async () => {
      const [testWs] = await db
        .insert(workspaces)
        .values({ name: 'Total Compaction WS' })
        .returning();
      const testUser = crypto.randomUUID();
      await db.insert(users).values({
        id: testUser,
        name: 'Total Compaction User',
        email: 'totalcompact@vitaliq.test',
        emailVerified: true,
      });
      await db
        .insert(workspaceMembers)
        .values({ workspaceId: testWs!.id, userId: testUser, role: 'owner' });
      await seedWorkspaceDataSources(db, testWs!.id);

      const token = await issueAndroidTokenPair({
        userId: testUser,
        workspaceId: testWs!.id,
      });
      const headers = {
        Authorization: `Bearer ${token.accessToken}`,
        'Content-Type': 'application/json',
      };
      const clientId = nextUuidV7();

      await registerClientRoute(
        new Request('http://localhost/api/v1/sync/clients/register', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            client_id: clientId,
            platform: 'android',
            label: 'Test Device',
            app_version: '1.0.0',
          }),
        }),
      );

      // Add 2 changes
      const pushRes = await pushRoute(
        new Request('http://localhost/api/v1/sync/push', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            client_id: clientId,
            ops: [
              {
                client_op_id: nextUuidV7(),
                entity_type: 'blood_pressure_reading',
                entity_id: nextUuidV7(),
                op: 'upsert',
                data: {
                  systolic_mmhg: 120,
                  diastolic_mmhg: 80,
                  measured_at: '2026-11-29T10:00:00Z',
                  tz_offset_minutes: 330,
                  local_date: '2026-11-29',
                },
              },
            ],
          }),
        }),
      );
      const pushData = await pushRes.json();
      const seq = pushData.results[0].seq;

      // Compact all changes in workspace
      await compactWorkspaceChanges(db, testWs!.id, BigInt(seq));

      // S9c: Verify 0 rows in sync_changes
      const remainingChanges = await db
        .select()
        .from(syncChanges)
        .where(eq(syncChanges.workspaceId, testWs!.id));
      expect(remainingChanges).toHaveLength(0);

      // Client with cursor < horizon -> 410 Gone
      const staleRes = await pullRoute(
        new Request('http://localhost/api/v1/sync/pull?cursor=0', {
          method: 'GET',
          headers,
        }),
      );
      expect(staleRes.status).toBe(410);

      // Client at horizon -> empty page, no 410
      const currentRes = await pullRoute(
        new Request(`http://localhost/api/v1/sync/pull?cursor=${seq}`, {
          method: 'GET',
          headers,
        }),
      );
      expect(currentRes.status).toBe(200);
      const currentJson = await currentRes.json();
      expect(currentJson.changes).toEqual([]);
      expect(currentJson.next_cursor).toBe(seq);

      // S9d: New change arrives after total compaction
      const postCompactionPushRes = await pushRoute(
        new Request('http://localhost/api/v1/sync/push', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            client_id: clientId,
            ops: [
              {
                client_op_id: nextUuidV7(),
                entity_type: 'blood_pressure_reading',
                entity_id: nextUuidV7(),
                op: 'upsert',
                data: {
                  systolic_mmhg: 130,
                  diastolic_mmhg: 85,
                  measured_at: '2026-11-29T15:00:00Z',
                  tz_offset_minutes: 330,
                  local_date: '2026-11-29',
                },
              },
            ],
          }),
        }),
      );
      const postCompactionPushData = await postCompactionPushRes.json();
      const newSeq = postCompactionPushData.results[0].seq;

      // Stale client still gets 410
      const staleAfterNewRes = await pullRoute(
        new Request('http://localhost/api/v1/sync/pull?cursor=0', {
          method: 'GET',
          headers,
        }),
      );
      expect(staleAfterNewRes.status).toBe(410);

      // Up-to-date client at horizon receives new change
      const catchupRes = await pullRoute(
        new Request(`http://localhost/api/v1/sync/pull?cursor=${seq}`, {
          method: 'GET',
          headers,
        }),
      );
      expect(catchupRes.status).toBe(200);
      const catchupJson = await catchupRes.json();
      expect(catchupJson.changes).toHaveLength(1);
      expect(catchupJson.changes[0].seq).toBe(newSeq);
    });

    it('enforces horizon monotonicity and refuses to advance when 0 rows are deleted', async () => {
      const [testWs] = await db
        .insert(workspaces)
        .values({ name: 'Monotonicity Test WS' })
        .returning();
      const testUser = crypto.randomUUID();
      await db.insert(users).values({
        id: testUser,
        name: 'Monotonicity User',
        email: 'monotonic@vitaliq.test',
        emailVerified: true,
      });
      await db
        .insert(workspaceMembers)
        .values({ workspaceId: testWs!.id, userId: testUser, role: 'owner' });

      // Compact on empty workspace (0 rows exist)
      const res1 = await compactWorkspaceChanges(db, testWs!.id, 500n);
      expect(res1.deletedCount).toBe(0);
      expect(res1.newHorizon).toBe(0n); // Did NOT advance!

      // Insert horizon manually at 1000n
      await db.insert(syncCompactionHorizons).values({
        workspaceId: testWs!.id,
        horizonSeq: 1000n,
        lastPrunedCount: 5,
      });

      // Attempt to decrease horizon to 500n
      const res2 = await compactWorkspaceChanges(db, testWs!.id, 500n);
      expect(res2.newHorizon).toBe(1000n); // Never decreases!
    });
  });

  // ==========================================
  // Section 5: Source State & Status Telemetry
  // ==========================================
  describe('5. Source State Telemetry and Status Reporting', () => {
    it('records source state telemetry and updates on permission revocation', async () => {
      // 1. Initial granted state
      const req1 = new Request('http://localhost/api/v1/sync/source-state', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({
          client_id: clientAId,
          source: 'samsung_health',
          data_type: 'heart_rate',
          permission_state: 'granted',
          change_token: 'token_abc123',
          last_success_at: '2026-11-29T18:00:00Z',
        }),
      });

      const res1 = await sourceStateRoute(req1);
      expect(res1.status).toBe(200);
      const json1 = await res1.json();
      expect(json1.success).toBe(true);

      const [stored1] = await db
        .select()
        .from(sourceSyncState)
        .where(
          and(
            eq(sourceSyncState.workspaceId, workspaceAId),
            eq(sourceSyncState.clientId, clientAId),
            eq(sourceSyncState.source, 'samsung_health'),
            eq(sourceSyncState.dataType, 'heart_rate'),
          ),
        );
      expect(stored1?.permissionState).toBe('granted');
      expect(stored1?.changeToken).toBe('token_abc123');

      // 2. Revocation update: updates telemetry without deleting any data
      const req2 = new Request('http://localhost/api/v1/sync/source-state', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify({
          client_id: clientAId,
          source: 'samsung_health',
          data_type: 'heart_rate',
          permission_state: 'revoked',
          last_error_code: 'PERMISSION_REVOKED',
          last_error_at: '2026-11-29T19:00:00Z',
        }),
      });

      const res2 = await sourceStateRoute(req2);
      expect(res2.status).toBe(200);

      const [stored2] = await db
        .select()
        .from(sourceSyncState)
        .where(
          and(
            eq(sourceSyncState.workspaceId, workspaceAId),
            eq(sourceSyncState.clientId, clientAId),
            eq(sourceSyncState.source, 'samsung_health'),
            eq(sourceSyncState.dataType, 'heart_rate'),
          ),
        );
      expect(stored2?.permissionState).toBe('revoked');
      expect(stored2?.lastErrorCode).toBe('PERMISSION_REVOKED');

      // Verify health records still exist
      const bpCount = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(bloodPressureReadings)
        .where(eq(bloodPressureReadings.workspaceId, workspaceAId));
      expect(bpCount[0]!.count).toBeGreaterThan(0);
    });

    it('reports persisted diagnostics in GET /api/v1/sync/status', async () => {
      const req = new Request('http://localhost/api/v1/sync/status', {
        method: 'GET',
        headers: authHeadersA,
      });

      const res = await statusRoute(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.clients).toBeDefined();
      expect(json.clients.length).toBeGreaterThanOrEqual(1);

      const clientTelemetry = json.clients.find((c: any) => c.client_id === clientAId);
      expect(clientTelemetry).toBeDefined();
      expect(clientTelemetry.applied_ops_7d).toBeGreaterThanOrEqual(1);
      expect(clientTelemetry.platform).toBe('android');
      expect(clientTelemetry.last_push_at).toBeDefined();

      // Ensure Bob in Workspace B is not leaked in Alice's status
      expect(json.clients.find((c: any) => c.client_id === clientBId)).toBeUndefined();
    });
  });
});
