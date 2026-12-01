import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

import crypto from 'node:crypto';
import { db } from '../src/server/db';
import { eq } from 'drizzle-orm';
import {
  users,
  workspaces,
  workspaceMembers,
  profiles,
  profileVersions,
  dataSources,
  bodyCompositionMeasurements,
  bodyCompositionValues,
  bloodPressureReadings,
  glucoseReadings,
  observations,
  sleepSessions,
  sleepStages,
  exerciseSessions,
  syncClients,
  sourceSyncState,
} from '../src/server/db/schema';
import { seedGlobalMetrics, seedWorkspaceDataSources } from '../src/server/db/seed';
import { getNowInTimezone } from '../src/lib/timezone';

let v7Counter = 500;
function nextUuidV7(): string {
  const hex = (v7Counter++).toString(16).padStart(12, '0');
  return `0193f0c2-7b1e-7cc0-9a1e-${hex}`;
}

export async function seedDashboardE2EData() {
  const email = 'owner@vitaliq.test';
  const existingUser = await db.select().from(users).where(eq(users.email, email)).limit(1);

  if (!existingUser[0]) {
    throw new Error(`Owner user ${email} not found in test database. Run setup-test-user first.`);
  }

  const userId = existingUser[0].id;
  const member = await db
    .select()
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, userId))
    .limit(1);

  if (!member[0]) {
    throw new Error(`Owner user ${email} is not associated with any workspace.`);
  }

  const workspaceId = member[0].workspaceId;

  // 1. Seed global metric definitions & workspace data sources
  await seedGlobalMetrics(db);
  await seedWorkspaceDataSources(db, workspaceId);

  // 2. Clean previous test readings in workspace
  await db.delete(sourceSyncState).where(eq(sourceSyncState.workspaceId, workspaceId));
  await db.delete(syncClients).where(eq(syncClients.workspaceId, workspaceId));
  await db.delete(exerciseSessions).where(eq(exerciseSessions.workspaceId, workspaceId));
  await db.delete(sleepStages).where(eq(sleepStages.workspaceId, workspaceId));
  await db.delete(sleepSessions).where(eq(sleepSessions.workspaceId, workspaceId));
  await db.delete(observations).where(eq(observations.workspaceId, workspaceId));
  await db.delete(glucoseReadings).where(eq(glucoseReadings.workspaceId, workspaceId));
  await db.delete(bloodPressureReadings).where(eq(bloodPressureReadings.workspaceId, workspaceId));
  await db.delete(bodyCompositionValues).where(eq(bodyCompositionValues.workspaceId, workspaceId));
  await db
    .delete(bodyCompositionMeasurements)
    .where(eq(bodyCompositionMeasurements.workspaceId, workspaceId));
  await db.delete(profileVersions).where(eq(profileVersions.workspaceId, workspaceId));

  // 3. Configure profile (timezone, display unit, goals)
  await db
    .insert(profiles)
    .values({
      workspaceId,
      timezone: 'UTC',
      displayGlucoseUnit: 'mg_dl',
      goals: { steps_daily: 10000, sleep_hours_daily: 8 },
    })
    .onConflictDoUpdate({
      target: profiles.workspaceId,
      set: {
        timezone: 'UTC',
        displayGlucoseUnit: 'mg_dl',
        goals: { steps_daily: 10000, sleep_hours_daily: 8 },
      },
    });

  // 4. Retrieve data sources
  const sources = await db
    .select()
    .from(dataSources)
    .where(eq(dataSources.workspaceId, workspaceId));

  const manualSource = sources.find((s) => s.sourceType === 'manual_entry') ?? sources[0]!;
  const scaleSource = sources.find((s) => s.sourceType === 'doctor360_scale') ?? manualSource;
  const healthConnectSource =
    sources.find((s) => s.sourceType === 'health_connect') ?? manualSource;

  // Helper for relative UTC dates (today = 0, yesterday = 1, ..., 89 days ago)
  const { localDate: todayLocalDate } = getNowInTimezone('UTC');
  const daysAgoDate = (daysAgo: number): string => {
    const d = new Date(`${todayLocalDate}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - daysAgo);
    return d.toISOString().split('T')[0]!;
  };
  const d0 = daysAgoDate(0);
  const d1 = daysAgoDate(1);
  const d35 = daysAgoDate(35);

  // 5. Profile versions: Height 180 cm effective from 2026-06-01
  const version1Id = nextUuidV7();
  await db.insert(profileVersions).values({
    id: version1Id,
    workspaceId,
    effectiveFrom: '2026-06-01',
    dateOfBirth: '1990-01-01',
    sex: 'male',
    heightCm: '180.0',
  });

  // 6. Body Composition Measurements:
  // a) Current period with active profile version: d1, weight 81.0 kg -> BMI = 81 / (1.8^2) = 25.0
  const bcRecentId = nextUuidV7();
  await db.insert(bodyCompositionMeasurements).values({
    id: bcRecentId,
    workspaceId,
    measuredAt: `${d1}T07:30:00Z`,
    tzOffsetMinutes: 0,
    localDate: d1,
    method: 'bia_scale',
    isEstimate: true,
    sourceId: scaleSource.id,
    inputSnapshot: { height_cm: 180, age: 35 },
  });

  await db.insert(bodyCompositionValues).values([
    {
      measurementId: bcRecentId,
      workspaceId,
      metricCode: 'weight_kg',
      valueNumeric: '81.0',
      unit: 'kg',
    },
    {
      measurementId: bcRecentId,
      workspaceId,
      metricCode: 'body_fat_pct',
      valueNumeric: '18.5',
      unit: 'percent',
    },
    {
      measurementId: bcRecentId,
      workspaceId,
      metricCode: 'muscle_mass_kg',
      valueNumeric: '62.4',
      unit: 'kg',
    },
  ]);

  // b) Measurement preceding earliest profile version (2026-01-15 < 2026-06-01): weight 85.0 kg -> BMI null
  const bcHistoricalId = nextUuidV7();
  await db.insert(bodyCompositionMeasurements).values({
    id: bcHistoricalId,
    workspaceId,
    measuredAt: '2026-01-15T07:30:00Z',
    tzOffsetMinutes: 0,
    localDate: '2026-01-15',
    method: 'manual',
    isEstimate: false,
    sourceId: manualSource.id,
    inputSnapshot: { age: 34 },
  });

  await db.insert(bodyCompositionValues).values([
    {
      measurementId: bcHistoricalId,
      workspaceId,
      metricCode: 'weight_kg',
      valueNumeric: '85.0',
      unit: 'kg',
    },
  ]);

  // c) Measurement in previous 30D comparison period (d35): weight 83.0 kg
  const bcPrevId = nextUuidV7();
  await db.insert(bodyCompositionMeasurements).values({
    id: bcPrevId,
    workspaceId,
    measuredAt: `${d35}T07:30:00Z`,
    tzOffsetMinutes: 0,
    localDate: d35,
    method: 'bia_scale',
    isEstimate: true,
    sourceId: scaleSource.id,
    inputSnapshot: { height_cm: 180 },
  });

  await db.insert(bodyCompositionValues).values([
    {
      measurementId: bcPrevId,
      workspaceId,
      metricCode: 'weight_kg',
      valueNumeric: '83.0',
      unit: 'kg',
    },
  ]);

  // 7. Blood Pressure readings:
  // a) Current period readings (d0 and d1)
  await db.insert(bloodPressureReadings).values([
    {
      id: nextUuidV7(),
      workspaceId,
      measuredAt: `${d0}T00:30:00Z`,
      tzOffsetMinutes: 0,
      localDate: d0,
      systolicMmhg: 120,
      diastolicMmhg: 78,
      pulseBpm: 68,
      sourceId: manualSource.id,
    },
    {
      id: nextUuidV7(),
      workspaceId,
      measuredAt: `${d1}T08:00:00Z`,
      tzOffsetMinutes: 0,
      localDate: d1,
      systolicMmhg: 124,
      diastolicMmhg: 82,
      pulseBpm: 72,
      sourceId: manualSource.id,
    },
    // b) Previous comparison period reading (d35)
    {
      id: nextUuidV7(),
      workspaceId,
      measuredAt: `${d35}T08:00:00Z`,
      tzOffsetMinutes: 0,
      localDate: d35,
      systolicMmhg: 128,
      diastolicMmhg: 84,
      pulseBpm: 74,
      sourceId: manualSource.id,
    },
  ]);

  // 8. Glucose readings:
  await db.insert(glucoseReadings).values([
    // Current period
    {
      id: nextUuidV7(),
      workspaceId,
      measuredAt: `${d0}T00:15:00Z`,
      tzOffsetMinutes: 0,
      localDate: d0,
      originalValue: '96.0',
      originalUnit: 'mg_dl',
      valueMgDl: '96.0',
      context: 'fasting',
      sourceId: manualSource.id,
    },
    // Previous comparison period
    {
      id: nextUuidV7(),
      workspaceId,
      measuredAt: `${d35}T07:15:00Z`,
      tzOffsetMinutes: 0,
      localDate: d35,
      originalValue: '104.0',
      originalUnit: 'mg_dl',
      valueMgDl: '104.0',
      context: 'fasting',
      sourceId: manualSource.id,
    },
  ]);

  // 9. Sleep session waking on todayLocalDate (completed):
  const sleepId = nextUuidV7();
  await db.insert(sleepSessions).values({
    id: sleepId,
    workspaceId,
    startAt: `${d1}T22:30:00Z`,
    endAt: `${d0}T00:30:00Z`,
    tzOffsetMinutes: 0,
    localDate: d0,
    totalSleepMinutes: 480,
    awakeMinutes: 20,
    sleepScore: 88,
    sourceId: healthConnectSource.id,
  });

  // 10. Exercise session:
  await db.insert(exerciseSessions).values({
    id: nextUuidV7(),
    workspaceId,
    exerciseType: 'running',
    title: 'Morning 5k Run',
    startAt: `${d1}T17:00:00Z`,
    endAt: `${d1}T17:45:00Z`,
    tzOffsetMinutes: 0,
    localDate: d1,
    durationSeconds: 2700,
    activeEnergyKcal: '420.0',
    distanceM: '5000.0',
    avgHeartRateBpm: 145,
    maxHeartRateBpm: 168,
    sourceId: healthConnectSource.id,
  });

  // 11. 90 days of mixed health observations (with explicit gap days where daysAgo % 3 === 2):
  const obsValues: Array<typeof observations.$inferInsert> = [
    // Today's steps
    {
      id: nextUuidV7(),
      workspaceId,
      metricCode: 'steps',
      valueNumeric: '8540',
      startAt: `${d0}T00:00:00Z`,
      endAt: `${d0}T00:30:00Z`,
      localDate: d0,
      tzOffsetMinutes: 0,
      sourceId: healthConnectSource.id,
    },
    // Today's resting heart rate
    {
      id: nextUuidV7(),
      workspaceId,
      metricCode: 'resting_heart_rate_bpm',
      valueNumeric: '62',
      startAt: `${d0}T00:10:00Z`,
      endAt: `${d0}T00:20:00Z`,
      localDate: d0,
      tzOffsetMinutes: 0,
      sourceId: healthConnectSource.id,
    },
    // Today's standalone heart rate
    {
      id: nextUuidV7(),
      workspaceId,
      metricCode: 'heart_rate_bpm',
      valueNumeric: '74',
      startAt: `${d0}T00:30:00Z`,
      endAt: `${d0}T00:40:00Z`,
      localDate: d0,
      tzOffsetMinutes: 0,
      sourceId: healthConnectSource.id,
    },
  ];

  // Seed 90 days of mixed observations (daysAgo 1..89), skipping daysAgo % 3 === 2 as explicit gaps
  for (let daysAgo = 1; daysAgo < 90; daysAgo++) {
    if (daysAgo % 3 === 2) {
      continue; // Intentional missing-data gap day
    }
    const dayStr = daysAgoDate(daysAgo);
    obsValues.push(
      {
        id: nextUuidV7(),
        workspaceId,
        metricCode: 'steps',
        valueNumeric: String(7000 + (daysAgo % 10) * 250),
        startAt: `${dayStr}T08:00:00Z`,
        endAt: `${dayStr}T20:00:00Z`,
        localDate: dayStr,
        tzOffsetMinutes: 0,
        sourceId: healthConnectSource.id,
      },
      {
        id: nextUuidV7(),
        workspaceId,
        metricCode: 'resting_heart_rate_bpm',
        valueNumeric: String(60 + (daysAgo % 6)),
        startAt: `${dayStr}T06:00:00Z`,
        endAt: `${dayStr}T06:15:00Z`,
        localDate: dayStr,
        tzOffsetMinutes: 0,
        sourceId: healthConnectSource.id,
      },
      {
        id: nextUuidV7(),
        workspaceId,
        metricCode: 'heart_rate_bpm',
        valueNumeric: String(70 + (daysAgo % 12)),
        startAt: `${dayStr}T12:00:00Z`,
        endAt: `${dayStr}T12:15:00Z`,
        localDate: dayStr,
        tzOffsetMinutes: 0,
        sourceId: healthConnectSource.id,
      },
    );
  }

  await db.insert(observations).values(obsValues);

  // 12. Sync Clients and Source Sync State
  const clientId = nextUuidV7();
  await db.insert(syncClients).values({
    id: clientId,
    workspaceId,
    platform: 'android',
    label: 'Pixel 9 Pro',
    appVersion: '1.0.0',
  });

  await db.insert(sourceSyncState).values([
    {
      id: nextUuidV7(),
      workspaceId,
      clientId,
      source: 'health_connect',
      dataType: 'steps',
      permissionState: 'granted',
      lastSuccessAt: `${d0}T00:35:00Z`,
    },
    {
      id: nextUuidV7(),
      workspaceId,
      clientId,
      source: 'samsung_health',
      dataType: 'body_composition',
      permissionState: 'granted',
      lastSuccessAt: `${d1}T07:35:00Z`,
    },
  ]);

  console.log('[E2E DASHBOARD SETUP] Synthetic dashboard data seeded successfully.');
}

if (process.argv[1]?.endsWith('setup-dashboard-data.ts')) {
  seedDashboardE2EData()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[E2E DASHBOARD SETUP ERROR]', err);
      process.exit(1);
    });
}
