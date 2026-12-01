import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import crypto from 'node:crypto';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { eq } from 'drizzle-orm';
import * as schema from '@/server/db/schema';
import {
  workspaces,
  workspaceMembers,
  users,
  devices,
  dataSources,
  profiles,
  profileVersions,
  bodyCompositionMeasurements,
  bodyCompositionValues,
  bloodPressureReadings,
  glucoseReadings,
  observations,
  sleepSessions,
  sleepStages,
  exerciseSessions,
  sourceSyncState,
  syncClients,
} from '@/server/db/schema';
import { runMigrations } from '@/server/db/migrate';
import { seedWorkspaceDataSources, seedGlobalMetrics } from '@/server/db/seed';

import { issueAndroidTokenPair } from '@/server/auth/android-token';
import { getDashboardOverview, calculateHistoricalBmi } from './dashboard.service';
import { GET as getDashboardOverviewRoute } from '@/app/api/v1/dashboard/overview/route';
import { getNowInTimezone } from '@/lib/timezone';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test';

let v7Counter = 200;
function nextUuidV7(): string {
  const hex = (v7Counter++).toString(16).padStart(12, '0');
  return `0193f0c2-7b1e-7cc0-9a1e-${hex}`;
}

describe('Dashboard Read Model Integration Tests', () => {
  let pool: pg.Pool;
  let db: NodePgDatabase<typeof schema>;

  // Workspace A (primary)
  let workspaceAId: string;
  let userAId: string;
  let authHeadersA: Record<string, string>;
  let scaleAId: string;

  // Workspace B (foreign)
  let workspaceBId: string;
  let userBId: string;
  let authHeadersB: Record<string, string>;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    process.env.BETTER_AUTH_SECRET =
      'test_super_secret_signing_key_at_least_32_characters_long_1234';

    // Wait for postgres ready if needed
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

    await seedGlobalMetrics(db);

    await pool.query(
      'TRUNCATE TABLE source_sync_state, sync_clients, exercise_sessions, sleep_sessions, observations, blood_pressure_readings, glucose_readings, body_composition_values, body_composition_measurements, profile_versions, profiles, devices, data_sources, workspace_members, workspaces, users CASCADE',
    );

    // Setup Workspace A
    userAId = crypto.randomUUID();
    workspaceAId = crypto.randomUUID();

    await db.insert(users).values({
      id: userAId,
      name: 'User A',
      email: 'userA.dash@vitaliq.test',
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

    // Setup Workspace B (foreign)
    userBId = crypto.randomUUID();
    workspaceBId = crypto.randomUUID();

    await db.insert(users).values({
      id: userBId,
      name: 'User B',
      email: 'userB.dash@vitaliq.test',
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

    // Scale device for Workspace A
    scaleAId = nextUuidV7();
    await db.insert(devices).values({
      id: scaleAId,
      workspaceId: workspaceAId,
      kind: 'scale',
      manufacturer: 'Doctor 360',
      model: 'SmartScale v1',
    });
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  describe('Historical BMI Calculation and Profile Versioning', () => {
    let version1Id: string;
    let version2Id: string;

    beforeAll(async () => {
      // Profile version 1: effective 2026-01-01, height 170 cm
      version1Id = nextUuidV7();
      await db.insert(profileVersions).values({
        id: version1Id,
        workspaceId: workspaceAId,
        effectiveFrom: '2026-01-01',
        dateOfBirth: '1990-01-01',
        sex: 'male',
        heightCm: '170.0',
      });

      // Profile version 2: effective 2026-06-01, height 180 cm
      version2Id = nextUuidV7();
      await db.insert(profileVersions).values({
        id: version2Id,
        workspaceId: workspaceAId,
        effectiveFrom: '2026-06-01',
        dateOfBirth: '1990-01-01',
        sex: 'male',
        heightCm: '180.0',
      });
    });

    it('calculates BMI using version 1 height (170cm) for measurement before version 2', async () => {
      // 70 kg at 170 cm = 70 / (1.7^2) = 24.221 -> 24.2
      const result = await calculateHistoricalBmi(db, workspaceAId, 70.0, '2026-05-15');
      expect(result.value).toBe(24.2);
      expect(result.unit).toBe('kg/m²');
      expect(result.is_calculated).toBe(true);
      expect(result.height_cm_used).toBe(170);
      expect(result.profile_version_id).toBe(version1Id);
    });

    it('calculates BMI using version 2 height (180cm) on exact effective date of version 2', async () => {
      // 70 kg at 180 cm = 70 / (1.8^2) = 21.604 -> 21.6
      const result = await calculateHistoricalBmi(db, workspaceAId, 70.0, '2026-06-01');
      expect(result.value).toBe(21.6);
      expect(result.height_cm_used).toBe(180);
      expect(result.profile_version_id).toBe(version2Id);
    });

    it('calculates BMI using version 2 height (180cm) after version 2 effective date', async () => {
      // 74.5 kg at 180 cm = 74.5 / (1.8^2) = 22.993 -> 23.0
      const result = await calculateHistoricalBmi(db, workspaceAId, 74.5, '2026-08-10');
      expect(result.value).toBe(23.0);
      expect(result.height_cm_used).toBe(180);
      expect(result.profile_version_id).toBe(version2Id);
    });

    it('returns null BMI for measurement preceding earliest profile version without backfilling', async () => {
      const result = await calculateHistoricalBmi(db, workspaceAId, 68.0, '2025-12-15');
      expect(result.value).toBeNull();
      expect(result.height_cm_used).toBeNull();
      expect(result.profile_version_id).toBeNull();
      expect(result.is_calculated).toBe(true);
    });

    it('returns null BMI when weight is null or non-positive', async () => {
      const resultNull = await calculateHistoricalBmi(db, workspaceAId, null, '2026-06-15');
      expect(resultNull.value).toBeNull();

      const resultZero = await calculateHistoricalBmi(db, workspaceAId, 0, '2026-06-15');
      expect(resultZero.value).toBeNull();
    });
  });

  describe('Dashboard Read Model Assembly and Domain Aggregations', () => {
    let manualSourceA: typeof dataSources.$inferSelect;
    let scaleSourceA: typeof dataSources.$inferSelect;
    let samsungSourceA: typeof dataSources.$inferSelect;

    beforeAll(async () => {
      // Get sources for Workspace A
      const sources = await db
        .select()
        .from(dataSources)
        .where(eq(dataSources.workspaceId, workspaceAId));

      manualSourceA = sources.find((s) => s.sourceType === 'manual_entry')!;
      scaleSourceA = sources.find((s) => s.sourceType === 'doctor360_scale')!;
      samsungSourceA = sources.find((s) => s.sourceType === 'samsung_health')!;

      // Set profile preferences for Workspace A
      await db
        .insert(profiles)
        .values({
          workspaceId: workspaceAId,
          timezone: 'Asia/Kolkata',
          displayGlucoseUnit: 'mg_dl',
          goals: { steps_daily: 10000, sleep_hours_daily: 8 },
        })
        .onConflictDoUpdate({
          target: profiles.workspaceId,
          set: {
            timezone: 'Asia/Kolkata',
            goals: { steps_daily: 10000, sleep_hours_daily: 8 },
          },
        });

      // 1. Insert Body Composition Measurement (weight: 75 kg, body_fat_pct: 18.5%)
      const bcId = nextUuidV7();
      await db.insert(bodyCompositionMeasurements).values({
        id: bcId,
        workspaceId: workspaceAId,
        measuredAt: '2026-11-28T08:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
        method: 'bia_scale',
        isEstimate: true,
        sourceId: scaleSourceA.id,
        deviceId: scaleAId,
        inputSnapshot: { height_cm: 180, age: 35 },
      });

      await db.insert(bodyCompositionValues).values([
        {
          measurementId: bcId,
          workspaceId: workspaceAId,
          metricCode: 'weight_kg',
          valueNumeric: '75.0',
          unit: 'kg',
        },
        {
          measurementId: bcId,
          workspaceId: workspaceAId,
          metricCode: 'body_fat_pct',
          valueNumeric: '18.5',
          unit: 'percent',
        },
        {
          measurementId: bcId,
          workspaceId: workspaceAId,
          metricCode: 'muscle_mass_kg',
          valueNumeric: '58.2',
          unit: 'kg',
        },
      ]);

      // 2. Insert Blood Pressure Readings (latest + historical for 7-day average)
      await db.insert(bloodPressureReadings).values([
        {
          id: nextUuidV7(),
          workspaceId: workspaceAId,
          measuredAt: '2026-11-28T07:30:00Z',
          tzOffsetMinutes: 330,
          localDate: '2026-11-28',
          systolicMmhg: 118,
          diastolicMmhg: 78,
          pulseBpm: 68,
          sourceId: manualSourceA.id,
        },
        {
          id: nextUuidV7(),
          workspaceId: workspaceAId,
          measuredAt: '2026-11-27T07:30:00Z',
          tzOffsetMinutes: 330,
          localDate: '2026-11-27',
          systolicMmhg: 122,
          diastolicMmhg: 80,
          pulseBpm: 72,
          sourceId: manualSourceA.id,
        },
        {
          id: nextUuidV7(),
          workspaceId: workspaceAId,
          measuredAt: '2026-11-25T07:30:00Z',
          tzOffsetMinutes: 330,
          localDate: '2026-11-25',
          systolicMmhg: 120,
          diastolicMmhg: 82,
          pulseBpm: 70,
          sourceId: manualSourceA.id,
        },
      ]);

      // 3. Insert Glucose Readings
      await db.insert(glucoseReadings).values([
        {
          id: nextUuidV7(),
          workspaceId: workspaceAId,
          measuredAt: '2026-11-28T07:00:00Z',
          tzOffsetMinutes: 330,
          localDate: '2026-11-28',
          originalValue: '95.0',
          originalUnit: 'mg_dl',
          valueMgDl: '95.0',
          conversionFactor: '1.0',
          context: 'fasting',
          sourceId: manualSourceA.id,
        },
      ]);

      // 4. Insert Observations (Resting HR, Steps, SpO2)
      await db.insert(observations).values([
        {
          id: nextUuidV7(),
          workspaceId: workspaceAId,
          metricCode: 'resting_heart_rate_bpm',
          startAt: '2026-11-28T06:00:00Z',
          endAt: '2026-11-28T06:00:00Z',
          tzOffsetMinutes: 330,
          localDate: '2026-11-28',
          valueNumeric: '64.0',
          sourceId: samsungSourceA.id,
        },
        {
          id: nextUuidV7(),
          workspaceId: workspaceAId,
          metricCode: 'heart_rate_bpm',
          startAt: '2026-11-28T10:00:00Z',
          endAt: '2026-11-28T10:00:00Z',
          tzOffsetMinutes: 330,
          localDate: '2026-11-28',
          valueNumeric: '78.0',
          sourceId: samsungSourceA.id,
        },
        {
          id: nextUuidV7(),
          workspaceId: workspaceAId,
          metricCode: 'steps',
          startAt: '2026-11-28T18:00:00Z',
          endAt: '2026-11-28T18:00:00Z',
          tzOffsetMinutes: 330,
          localDate: '2026-11-28',
          valueNumeric: '8500.0',
          sourceId: samsungSourceA.id,
        },
        {
          id: nextUuidV7(),
          workspaceId: workspaceAId,
          metricCode: 'steps',
          startAt: `${getNowInTimezone('Asia/Kolkata').localDate}T12:00:00Z`,
          endAt: `${getNowInTimezone('Asia/Kolkata').localDate}T12:00:00Z`,
          tzOffsetMinutes: 330,
          localDate: getNowInTimezone('Asia/Kolkata').localDate,
          valueNumeric: '8500.0',
          sourceId: samsungSourceA.id,
        },
        {
          id: nextUuidV7(),
          workspaceId: workspaceAId,
          metricCode: 'spo2_pct',
          startAt: '2026-11-28T06:05:00Z',
          endAt: '2026-11-28T06:05:00Z',
          tzOffsetMinutes: 330,
          localDate: '2026-11-28',
          valueNumeric: '98.0',
          sourceId: samsungSourceA.id,
        },
      ]);

      // 5. Insert Completed Sleep Session waking today in Asia/Kolkata
      const todayKolkata = getNowInTimezone('Asia/Kolkata').localDate;
      const yesterdayDate = new Date(`${todayKolkata}T12:00:00Z`);
      yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1);
      const yesterdayKolkata = yesterdayDate.toISOString().split('T')[0]!;
      await db.insert(sleepSessions).values([
        {
          id: nextUuidV7(),
          workspaceId: workspaceAId,
          startAt: `${yesterdayKolkata}T17:30:00Z`,
          endAt: `${todayKolkata}T01:00:00Z`,
          tzOffsetMinutes: 330,
          localDate: todayKolkata, // wake-up date in Asia/Kolkata
          totalSleepMinutes: 420,
          awakeMinutes: 30,
          sleepScore: 88,
          sourceId: samsungSourceA.id,
        },
      ]);

      // 6. Insert Exercise Session
      await db.insert(exerciseSessions).values([
        {
          id: nextUuidV7(),
          workspaceId: workspaceAId,
          exerciseType: 'running',
          title: 'Morning Park Run',
          startAt: '2026-11-28T06:45:00Z',
          endAt: '2026-11-28T07:15:00Z',
          tzOffsetMinutes: 330,
          localDate: '2026-11-28',
          durationSeconds: 1800,
          activeEnergyKcal: '240.5',
          distanceM: '4200.0',
          sourceId: samsungSourceA.id,
        },
      ]);

      // 7. Insert Sync Client and Source Sync State for Samsung Health
      const clientId = nextUuidV7();
      await db.insert(syncClients).values({
        id: clientId,
        workspaceId: workspaceAId,
        platform: 'android',
        label: 'Samsung Galaxy S24',
        appVersion: '1.0.0',
      });

      await db.insert(sourceSyncState).values({
        id: nextUuidV7(),
        workspaceId: workspaceAId,
        clientId,
        source: 'samsung_health',
        dataType: 'steps',
        permissionState: 'granted',
        lastSuccessAt: '2026-11-28T18:05:00Z',
      });
    });

    it('returns latest metric values with accurate units and sources for Workspace A', async () => {
      const overview = await getDashboardOverview(db, workspaceAId, {
        from: '2026-11-22T00:00:00Z',
        to: '2026-11-28T23:59:59Z',
        range: '7D',
      });

      // 1. Weight & BMI
      expect(overview.cards.weight_and_bmi.availability).toBe('available');
      expect(overview.cards.weight_and_bmi.latest_weight?.value).toBe(75.0);
      expect(overview.cards.weight_and_bmi.latest_weight?.unit).toBe('kg');
      expect(overview.cards.weight_and_bmi.latest_weight?.is_estimate).toBe(true);
      expect(overview.cards.weight_and_bmi.latest_weight?.source.type).toBe('doctor360_scale');
      // 75 kg at 180 cm (version 2 in effect) = 23.148 -> 23.1
      expect(overview.cards.weight_and_bmi.bmi?.value).toBe(23.1);
      expect(overview.cards.weight_and_bmi.bmi?.is_calculated).toBe(true);

      // 2. Body Composition
      expect(overview.cards.body_composition.availability).toBe('available');
      expect(overview.cards.body_composition.latest?.body_fat_pct).toBe(18.5);
      expect(overview.cards.body_composition.latest?.muscle_mass_kg).toBe(58.2);

      // 3. Blood Pressure
      expect(overview.cards.blood_pressure.availability).toBe('available');
      expect(overview.cards.blood_pressure.latest?.systolic_mmhg).toBe(118);
      expect(overview.cards.blood_pressure.latest?.diastolic_mmhg).toBe(78);
      expect(overview.cards.blood_pressure.latest?.pulse_bpm).toBe(68);
      expect(overview.cards.blood_pressure.latest?.source.type).toBe('manual_entry');

      // 4. Seven-day BP average: 3 readings (118, 122, 120 -> avg 120.0; dia 78, 80, 82 -> avg 80.0)
      expect(overview.cards.blood_pressure.seven_day_average).not.toBeNull();
      expect(overview.cards.blood_pressure.seven_day_average?.average_systolic_mmhg).toBe(120.0);
      expect(overview.cards.blood_pressure.seven_day_average?.average_diastolic_mmhg).toBe(80.0);
      expect(overview.cards.blood_pressure.seven_day_average?.reading_count).toBe(3);

      // 5. Glucose
      expect(overview.cards.glucose.availability).toBe('available');
      expect(overview.cards.glucose.latest?.value_mg_dl).toBe(95.0);
      expect(overview.cards.glucose.latest?.context).toBe('fasting');

      // 6. Resting HR
      expect(overview.cards.resting_heart_rate.availability).toBe('available');
      expect(overview.cards.resting_heart_rate.latest?.value).toBe(64);

      // 7. Steps today (includes source and measured_at provenance)
      expect(overview.cards.steps.availability).toBe('available');
      expect(overview.cards.steps.today?.total_steps).toBe(8500);
      expect(overview.cards.steps.today?.goal).toBe(10000);
      expect(overview.cards.steps.today?.source?.type).toBe('samsung_health');
      expect(overview.cards.steps.today?.measured_at).toBeTruthy();

      // 8. Sleep last night
      expect(overview.cards.sleep.availability).toBe('available');
      expect(overview.cards.sleep.last_night?.total_sleep_minutes).toBe(420);
      expect(overview.cards.sleep.last_night?.sleep_score).toBe(88);

      // 9. Exercise
      expect(overview.cards.exercise.availability).toBe('available');
      expect(overview.cards.exercise.latest?.title).toBe('Morning Park Run');
      expect(overview.cards.exercise.latest?.duration_seconds).toBe(1800);
      expect(overview.cards.exercise.active_days_count).toBe(1);

      // 10. SpO2
      expect(overview.cards.spo2.availability).toBe('available');
      expect(overview.cards.spo2.latest?.value).toBe(98);

      // 11. Nutrition: strictly unsupported
      expect(overview.cards.nutrition.availability).toBe('unsupported');
    });

    it('strictly preserves absent days as null in trend series without zero-filling', async () => {
      const overview = await getDashboardOverview(db, workspaceAId, {
        from: '2026-11-22T00:00:00Z',
        to: '2026-11-28T23:59:59Z',
        range: '7D',
      });

      const { trends } = overview;
      expect(trends.weight.length).toBe(7);

      // 2026-11-28 has weight
      const ptNov28 = trends.weight.find((p) => p.date === '2026-11-28');
      expect(ptNov28?.weight_kg).toBe(75.0);
      expect(ptNov28?.bmi).toBe(23.1);

      // 2026-11-26 has no weight -> strictly null, NOT zero
      const ptNov26 = trends.weight.find((p) => p.date === '2026-11-26');
      expect(ptNov26?.weight_kg).toBeNull();
      expect(ptNov26?.bmi).toBeNull();
      expect(ptNov26?.weight_kg).not.toBe(0);

      // Glucose on 2026-11-26 has no readings -> null, not zero
      const ptGluc26 = trends.glucose.find((p) => p.date === '2026-11-26');
      expect(ptGluc26?.value).toBeNull();
      expect(ptGluc26?.value).not.toBe(0);

      // Heart rate on 2026-11-28 has 78 bpm; 2026-11-26 has no readings -> null
      expect(trends.heart_rate.length).toBe(7);
      const ptHr28 = trends.heart_rate.find((p) => p.date === '2026-11-28');
      expect(ptHr28?.value).toBe(78);
      const ptHr26 = trends.heart_rate.find((p) => p.date === '2026-11-26');
      expect(ptHr26?.value).toBeNull();
      expect(ptHr26?.value).not.toBe(0);

      // Steps on 2026-11-26 has no readings -> null, not zero
      const ptSteps26 = trends.steps.find((p) => p.date === '2026-11-26');
      expect(ptSteps26?.value).toBeNull();
      expect(ptSteps26?.value).not.toBe(0);
    });

    it('orders recent entries chronologically across multiple domains', async () => {
      const overview = await getDashboardOverview(db, workspaceAId, {
        from: '2026-11-22T00:00:00Z',
        to: '2026-11-28T23:59:59Z',
      });

      expect(overview.recent_entries.length).toBeGreaterThan(0);
      for (let i = 0; i < overview.recent_entries.length - 1; i++) {
        const curr = new Date(overview.recent_entries[i]!.measured_at).getTime();
        const next = new Date(overview.recent_entries[i + 1]!.measured_at).getTime();
        expect(curr).toBeGreaterThanOrEqual(next);
      }
    });

    it('returns data freshness distinguishing connected sources from never connected', async () => {
      const overview = await getDashboardOverview(db, workspaceAId);
      const freshness = overview.data_freshness;

      // Samsung Health was registered and synced
      const sh = freshness.find((f) => f.source === 'samsung_health');
      expect(sh?.status).toBe('synced');
      expect(sh?.last_sync_at).toBe('2026-11-28T18:05:00.000Z');
      expect(sh?.client_label).toBe('Samsung Galaxy S24');

      // Health Connect was never connected
      const hc = freshness.find((f) => f.source === 'health_connect');
      expect(hc?.status).toBe('connected_no_sync'); // client registered in workspace, but no HC sync yet

      // Doctor 360 Scale has a weigh-in
      const scale = freshness.find((f) => f.source === 'doctor360_scale');
      expect(scale?.status).toBe('synced');

      // Manual entry has active records
      const manual = freshness.find((f) => f.source === 'manual_entry');
      expect(manual?.status).toBe('active');
    });

    it('correctly reports permission_revoked when telemetry reports revocation', async () => {
      // Add a revoked sync state for sleep in Workspace A
      const client = (
        await db.select().from(syncClients).where(eq(syncClients.workspaceId, workspaceAId))
      )[0]!;
      await db.insert(sourceSyncState).values({
        id: nextUuidV7(),
        workspaceId: workspaceAId,
        clientId: client.id,
        source: 'samsung_health',
        dataType: 'sleep',
        permissionState: 'revoked',
      });

      // Clear sleep sessions for a fresh check
      await db.delete(sleepSessions).where(eq(sleepSessions.workspaceId, workspaceAId));

      const overview = await getDashboardOverview(db, workspaceAId);
      expect(overview.cards.sleep.availability).toBe('permission_revoked');
    });
  });

  describe('Workspace Isolation', () => {
    it('ensures Workspace B cannot read any data from Workspace A', async () => {
      const overviewB = await getDashboardOverview(db, workspaceBId);

      // In Workspace B, no data was inserted
      expect(overviewB.cards.weight_and_bmi.availability).toBe('no_data');
      expect(overviewB.cards.weight_and_bmi.latest_weight).toBeNull();
      expect(overviewB.cards.blood_pressure.availability).toBe('no_data');
      expect(overviewB.cards.blood_pressure.latest).toBeNull();
      expect(overviewB.cards.glucose.availability).toBe('no_data');
      expect(overviewB.cards.glucose.latest).toBeNull();
      expect(overviewB.recent_entries).toEqual([]);
      expect(overviewB.data_freshness.find((f) => f.source === 'samsung_health')?.status).toBe(
        'never_connected',
      );
    });
  });

  describe('API Route Handler GET /api/v1/dashboard/overview', () => {
    it('returns 200 with matching contract and private no-store headers', async () => {
      const request = new Request(
        'http://localhost/api/v1/dashboard/overview?range=7D&compare=true',
        {
          method: 'GET',
          headers: authHeadersA,
        },
      );

      const response = await getDashboardOverviewRoute(request);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toContain('no-store');

      const json = await response.json();
      expect(json.time_window.range_preset).toBe('7D');
      expect(json.time_window.comparison_enabled).toBe(true);
      expect(json.cards.weight_and_bmi.availability).toBe('available');
    });

    it('returns 401 when unauthenticated', async () => {
      const request = new Request('http://localhost/api/v1/dashboard/overview', {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      });

      const response = await getDashboardOverviewRoute(request);
      expect(response.status).toBe(401);
    });

    it('returns 422 problem details when from > to', async () => {
      const request = new Request(
        'http://localhost/api/v1/dashboard/overview?from=2026-11-30T00:00:00Z&to=2026-11-01T00:00:00Z',
        {
          method: 'GET',
          headers: authHeadersA,
        },
      );

      const response = await getDashboardOverviewRoute(request);
      expect(response.status).toBe(422);
      const json = await response.json();
      expect(json.type).toContain('validation-error');
    });
  });

  describe('Last-night sleep semantics (workspace-local wake-up date)', () => {
    let sleepTestWsId: string;
    let sleepSourceId: string;

    beforeAll(async () => {
      sleepTestWsId = crypto.randomUUID();
      await db.insert(workspaces).values({ id: sleepTestWsId, name: 'Sleep Semantics WS' });
      await seedWorkspaceDataSources(db, sleepTestWsId);
      await db.insert(profiles).values({
        workspaceId: sleepTestWsId,
        timezone: 'Asia/Kolkata',
        displayGlucoseUnit: 'mg_dl',
        goals: {},
      });
      const sources = await db
        .select()
        .from(dataSources)
        .where(eq(dataSources.workspaceId, sleepTestWsId));
      sleepSourceId = sources.find((s) => s.sourceType === 'health_connect')!.id;
    });

    it('displays a completed session waking on the current workspace-local date', async () => {
      await db.delete(sleepSessions).where(eq(sleepSessions.workspaceId, sleepTestWsId));
      const fixedNow = new Date('2026-12-01T04:00:00Z'); // 09:30 IST on 2026-12-01
      await db.insert(sleepSessions).values({
        id: nextUuidV7(),
        workspaceId: sleepTestWsId,
        startAt: '2026-11-30T17:30:00Z',
        endAt: '2026-12-01T01:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-12-01',
        totalSleepMinutes: 430,
        awakeMinutes: 20,
        sleepScore: 90,
        sourceId: sleepSourceId,
      });

      const overview = await getDashboardOverview(db, sleepTestWsId, {}, { now: fixedNow });
      expect(overview.cards.sleep.availability).toBe('available');
      expect(overview.cards.sleep.last_night?.local_date).toBe('2026-12-01');
      expect(overview.cards.sleep.last_night?.total_sleep_minutes).toBe(430);
    });

    it('never substitutes an older completed session as last night sleep when no current-date session exists', async () => {
      await db.delete(sleepSessions).where(eq(sleepSessions.workspaceId, sleepTestWsId));
      const fixedNow = new Date('2026-12-01T04:00:00Z'); // 2026-12-01 IST
      await db.insert(sleepSessions).values({
        id: nextUuidV7(),
        workspaceId: sleepTestWsId,
        startAt: '2026-11-27T17:30:00Z',
        endAt: '2026-11-28T01:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28', // 3 days old
        totalSleepMinutes: 450,
        awakeMinutes: 15,
        sleepScore: 91,
        sourceId: sleepSourceId,
      });

      const overview = await getDashboardOverview(db, sleepTestWsId, {}, { now: fixedNow });
      expect(overview.cards.sleep.availability).toBe('no_data');
      expect(overview.cards.sleep.last_night).toBeNull();
    });

    it('excludes incomplete sessions (in-progress future end_at or superseded status) waking on current local date', async () => {
      await db.delete(sleepSessions).where(eq(sleepSessions.workspaceId, sleepTestWsId));
      const fixedNow = new Date('2026-12-01T04:00:00Z');
      await db.insert(sleepSessions).values([
        {
          id: nextUuidV7(),
          workspaceId: sleepTestWsId,
          startAt: '2026-11-30T18:00:00Z',
          endAt: '2026-12-01T05:00:00Z', // end_at > fixedNow -> not yet completed
          tzOffsetMinutes: 330,
          localDate: '2026-12-01',
          totalSleepMinutes: 400,
          awakeMinutes: 10,
          status: 'active',
          sourceId: sleepSourceId,
        },
        {
          id: nextUuidV7(),
          workspaceId: sleepTestWsId,
          startAt: '2026-11-30T17:00:00Z',
          endAt: '2026-12-01T01:00:00Z',
          tzOffsetMinutes: 330,
          localDate: '2026-12-01',
          totalSleepMinutes: 410,
          awakeMinutes: 15,
          status: 'superseded',
          sourceId: sleepSourceId,
        },
      ]);

      const overview = await getDashboardOverview(db, sleepTestWsId, {}, { now: fixedNow });
      expect(overview.cards.sleep.availability).toBe('no_data');
      expect(overview.cards.sleep.last_night).toBeNull();
    });

    it('deterministically selects the latest completed session when multiple completed sessions wake on current local date', async () => {
      await db.delete(sleepSessions).where(eq(sleepSessions.workspaceId, sleepTestWsId));
      const fixedNow = new Date('2026-12-01T09:00:00Z'); // 14:30 IST on 2026-12-01
      const earlierSessionId = nextUuidV7();
      const laterSessionId = nextUuidV7();
      await db.insert(sleepSessions).values([
        {
          id: earlierSessionId,
          workspaceId: sleepTestWsId,
          startAt: '2026-11-30T17:00:00Z',
          endAt: '2026-12-01T00:30:00Z',
          tzOffsetMinutes: 330,
          localDate: '2026-12-01',
          totalSleepMinutes: 420,
          awakeMinutes: 15,
          sleepScore: 84,
          sourceId: sleepSourceId,
        },
        {
          id: laterSessionId,
          workspaceId: sleepTestWsId,
          startAt: '2026-12-01T07:00:00Z',
          endAt: '2026-12-01T08:00:00Z', // later end_at on same wake-up date
          tzOffsetMinutes: 330,
          localDate: '2026-12-01',
          totalSleepMinutes: 60,
          awakeMinutes: 0,
          sleepScore: 70,
          sourceId: sleepSourceId,
        },
      ]);

      const overview = await getDashboardOverview(db, sleepTestWsId, {}, { now: fixedNow });
      expect(overview.cards.sleep.availability).toBe('available');
      expect(overview.cards.sleep.last_night?.total_sleep_minutes).toBe(60);
      expect(overview.cards.sleep.last_night?.end_at).toBe('2026-12-01T08:00:00.000Z');
    });
  });

  describe('Workspace timezone and UTC default handling', () => {
    it('resolves configured non-UTC timezone accurately across UTC day boundary', async () => {
      const tzWsId = crypto.randomUUID();
      await db.insert(workspaces).values({ id: tzWsId, name: 'NY Timezone WS' });
      await seedWorkspaceDataSources(db, tzWsId);
      await db.insert(profiles).values({
        workspaceId: tzWsId,
        timezone: 'America/New_York', // UTC-5 in Dec
        displayGlucoseUnit: 'mg_dl',
        goals: {},
      });
      const sources = await db
        .select()
        .from(dataSources)
        .where(eq(dataSources.workspaceId, tzWsId));
      const hcSourceId = sources.find((s) => s.sourceType === 'health_connect')!.id;

      // At 2026-12-01T02:00:00Z, NY local date is still 2026-11-30!
      const fixedNow = new Date('2026-12-01T02:00:00Z');
      await db.insert(sleepSessions).values({
        id: nextUuidV7(),
        workspaceId: tzWsId,
        startAt: '2026-11-30T04:00:00Z',
        endAt: '2026-11-30T12:00:00Z',
        tzOffsetMinutes: -300,
        localDate: '2026-11-30',
        totalSleepMinutes: 460,
        awakeMinutes: 20,
        sourceId: hcSourceId,
      });

      const overview = await getDashboardOverview(db, tzWsId, {}, { now: fixedNow });
      expect(overview.time_window.timezone).toBe('America/New_York');
      expect(overview.time_window.to_date).toBe('2026-11-30');
      expect(overview.cards.sleep.availability).toBe('available');
      expect(overview.cards.sleep.last_night?.local_date).toBe('2026-11-30');
    });

    it('uses explicit UTC default from profiles schema/service when profile row is newly provisioned', async () => {
      const defaultTzWsId = crypto.randomUUID();
      await db.insert(workspaces).values({ id: defaultTzWsId, name: 'Default UTC WS' });
      await seedWorkspaceDataSources(db, defaultTzWsId);

      // No profile row inserted beforehand -> getProfileWithLatestVersion inserts timezone='UTC'
      const overview = await getDashboardOverview(
        db,
        defaultTzWsId,
        {},
        { now: new Date('2026-12-01T02:00:00Z') },
      );
      expect(overview.time_window.timezone).toBe('UTC');
      expect(overview.time_window.to_date).toBe('2026-12-01');
    });

    it('returns honest unavailable state for local-date cards if profile timezone is invalid/corrupted without silently assuming UTC', async () => {
      const badTzWsId = crypto.randomUUID();
      await db.insert(workspaces).values({ id: badTzWsId, name: 'Invalid TZ WS' });
      await seedWorkspaceDataSources(db, badTzWsId);
      await db.insert(profiles).values({
        workspaceId: badTzWsId,
        timezone: 'Invalid/Timezone_Value',
        displayGlucoseUnit: 'mg_dl',
        goals: {},
      });
      const sources = await db
        .select()
        .from(dataSources)
        .where(eq(dataSources.workspaceId, badTzWsId));
      const hcSourceId = sources.find((s) => s.sourceType === 'health_connect')!.id;

      const fixedNow = new Date('2026-12-01T04:00:00Z');
      await db.insert(sleepSessions).values({
        id: nextUuidV7(),
        workspaceId: badTzWsId,
        startAt: '2026-11-30T22:00:00Z',
        endAt: '2026-12-01T03:00:00Z',
        tzOffsetMinutes: 0,
        localDate: '2026-12-01',
        totalSleepMinutes: 300,
        awakeMinutes: 0,
        sourceId: hcSourceId,
      });
      await db.insert(observations).values({
        id: nextUuidV7(),
        workspaceId: badTzWsId,
        metricCode: 'steps',
        startAt: '2026-12-01T01:00:00Z',
        endAt: '2026-12-01T02:00:00Z',
        tzOffsetMinutes: 0,
        localDate: '2026-12-01',
        valueNumeric: '5000',
        sourceId: hcSourceId,
      });

      const overview = await getDashboardOverview(db, badTzWsId, {}, { now: fixedNow });
      expect(overview.time_window.timezone).toBe('unavailable');
      expect(overview.cards.sleep.availability).toBe('no_data');
      expect(overview.cards.sleep.last_night).toBeNull();
      expect(overview.cards.steps.availability).toBe('no_data');
      expect(overview.cards.steps.today).toBeNull();
    });
  });

  describe('FR-DASH-3 Optional Trends (HRV, Distance, Floors, Sleep Stages, Exercise, SpO2)', () => {
    it('populates all six FR-DASH-3 trend series when source data exists and keeps missing days null', async () => {
      const dash3WsId = crypto.randomUUID();
      await db.insert(workspaces).values({ id: dash3WsId, name: 'FR-DASH-3 WS' });
      await seedWorkspaceDataSources(db, dash3WsId);
      await db.insert(profiles).values({
        workspaceId: dash3WsId,
        timezone: 'UTC',
        displayGlucoseUnit: 'mg_dl',
        goals: {},
      });
      const sources = await db
        .select()
        .from(dataSources)
        .where(eq(dataSources.workspaceId, dash3WsId));
      const hcSourceId = sources.find((s) => s.sourceType === 'health_connect')!.id;

      // Seed observations on 2026-11-28 (leaving 2026-11-27 empty gap)
      await db.insert(observations).values([
        {
          id: nextUuidV7(),
          workspaceId: dash3WsId,
          metricCode: 'hrv_rmssd_ms',
          startAt: '2026-11-28T06:00:00Z',
          endAt: '2026-11-28T06:00:00Z',
          tzOffsetMinutes: 0,
          localDate: '2026-11-28',
          valueNumeric: '52.4',
          sourceId: hcSourceId,
        },
        {
          id: nextUuidV7(),
          workspaceId: dash3WsId,
          metricCode: 'distance_m',
          startAt: '2026-11-28T10:00:00Z',
          endAt: '2026-11-28T11:00:00Z',
          tzOffsetMinutes: 0,
          localDate: '2026-11-28',
          valueNumeric: '6400',
          sourceId: hcSourceId,
        },
        {
          id: nextUuidV7(),
          workspaceId: dash3WsId,
          metricCode: 'floors',
          startAt: '2026-11-28T10:00:00Z',
          endAt: '2026-11-28T11:00:00Z',
          tzOffsetMinutes: 0,
          localDate: '2026-11-28',
          valueNumeric: '14',
          sourceId: hcSourceId,
        },
        {
          id: nextUuidV7(),
          workspaceId: dash3WsId,
          metricCode: 'spo2_pct',
          startAt: '2026-11-28T06:00:00Z',
          endAt: '2026-11-28T06:00:00Z',
          tzOffsetMinutes: 0,
          localDate: '2026-11-28',
          valueNumeric: '98.5',
          sourceId: hcSourceId,
        },
      ]);

      // Seed sleep session with stages on 2026-11-28
      const sleepId = nextUuidV7();
      await db.insert(sleepSessions).values({
        id: sleepId,
        workspaceId: dash3WsId,
        startAt: '2026-11-27T23:00:00Z',
        endAt: '2026-11-28T06:00:00Z',
        tzOffsetMinutes: 0,
        localDate: '2026-11-28',
        totalSleepMinutes: 400,
        awakeMinutes: 20,
        sourceId: hcSourceId,
      });
      await db.insert(sleepStages).values([
        {
          id: nextUuidV7(),
          sessionId: sleepId,
          workspaceId: dash3WsId,
          stage: 'deep',
          startAt: '2026-11-27T23:00:00Z',
          endAt: '2026-11-28T00:30:00Z', // 90 min
        },
        {
          id: nextUuidV7(),
          sessionId: sleepId,
          workspaceId: dash3WsId,
          stage: 'rem',
          startAt: '2026-11-28T00:30:00Z',
          endAt: '2026-11-28T02:00:00Z', // 90 min
        },
        {
          id: nextUuidV7(),
          sessionId: sleepId,
          workspaceId: dash3WsId,
          stage: 'light',
          startAt: '2026-11-28T02:00:00Z',
          endAt: '2026-11-28T05:40:00Z', // 220 min
        },
        {
          id: nextUuidV7(),
          sessionId: sleepId,
          workspaceId: dash3WsId,
          stage: 'awake',
          startAt: '2026-11-28T05:40:00Z',
          endAt: '2026-11-28T06:00:00Z', // 20 min
        },
      ]);

      // Seed exercise session on 2026-11-28
      await db.insert(exerciseSessions).values({
        id: nextUuidV7(),
        workspaceId: dash3WsId,
        exerciseType: 'cycling',
        title: 'Evening Ride',
        startAt: '2026-11-28T17:00:00Z',
        endAt: '2026-11-28T17:45:00Z',
        tzOffsetMinutes: 0,
        localDate: '2026-11-28',
        durationSeconds: 2700,
        activeEnergyKcal: '360.0',
        sourceId: hcSourceId,
      });

      const overview = await getDashboardOverview(
        db,
        dash3WsId,
        { from: '2026-11-27T00:00:00Z', to: '2026-11-28T23:59:59Z' },
        { now: new Date('2026-11-29T12:00:00Z') },
      );

      // Recorded day (2026-11-28)
      expect(overview.trends.hrv.find((p) => p.date === '2026-11-28')?.value).toBe(52.4);
      expect(overview.trends.distance.find((p) => p.date === '2026-11-28')?.value).toBe(6400);
      expect(overview.trends.floors.find((p) => p.date === '2026-11-28')?.value).toBe(14);
      expect(overview.trends.spo2.find((p) => p.date === '2026-11-28')?.value).toBe(98.5);
      expect(overview.trends.sleep_stages.find((p) => p.date === '2026-11-28')).toEqual({
        date: '2026-11-28',
        awake_minutes: 20,
        light_minutes: 220,
        deep_minutes: 90,
        rem_minutes: 90,
        unknown_minutes: 0,
      });
      expect(overview.trends.exercise.find((p) => p.date === '2026-11-28')).toEqual({
        date: '2026-11-28',
        duration_minutes: 45,
        calories_kcal: 360,
      });

      // Gap day (2026-11-27) -> strictly null, never 0
      expect(overview.trends.hrv.find((p) => p.date === '2026-11-27')?.value).toBeNull();
      expect(overview.trends.distance.find((p) => p.date === '2026-11-27')?.value).toBeNull();
      expect(overview.trends.floors.find((p) => p.date === '2026-11-27')?.value).toBeNull();
      expect(overview.trends.spo2.find((p) => p.date === '2026-11-27')?.value).toBeNull();
      expect(overview.trends.sleep_stages.find((p) => p.date === '2026-11-27')).toEqual({
        date: '2026-11-27',
        awake_minutes: null,
        light_minutes: null,
        deep_minutes: null,
        rem_minutes: null,
        unknown_minutes: null,
      });
      expect(overview.trends.exercise.find((p) => p.date === '2026-11-27')).toEqual({
        date: '2026-11-27',
        duration_minutes: null,
        calories_kcal: null,
      });
    });
  });
});
