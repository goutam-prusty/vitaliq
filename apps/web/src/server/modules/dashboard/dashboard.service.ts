import 'server-only';
import { eq, and, desc, gte, lte, isNull, sql, inArray } from 'drizzle-orm';
import type { DatabaseOrTransaction } from '../../db/client';
import {
  sourceSyncState,
  syncClients,
  devices,
  dataSources,
  bodyCompositionMeasurements,
  bloodPressureReadings,
  glucoseReadings,
  observations,
  sleepSessions,
  exerciseSessions,
} from '../../db/schema';
import {
  type DashboardOverviewQuery,
  type DashboardOverviewResponse,
  type DashboardMetricAvailability,
  type MetricComparison,
  type RecentEntryItem,
  type SourceFreshnessItem,
  type WeightTrendPoint,
  type BpTrendPoint,
  type SingleValueTrendPoint,
  type SleepStageTrendPoint,
  type ExerciseTrendPoint,
  type SourceReference,
  type DataSourceType,
} from '@vitaliq/contracts';
import { getProfileWithLatestVersion, getProfileVersionInEffect } from '../profile/profile.service';
import { listBodyCompositionMeasurements } from '../body-composition/body-composition.service';
import {
  listBloodPressureReadings,
  getBloodPressureSummary,
} from '../blood-pressure/blood-pressure.service';
import { listGlucoseReadings } from '../glucose/glucose.service';
import { getObservations } from '../observations/observations.service';
import { listSleepSessions } from '../activity/sleep.service';
import { listExerciseSessions } from '../activity/exercise.service';
import { calculateDateBounds, calculatePreviousDateBounds } from '../../../lib/date-range';
import { getNowInTimezone } from '../../../lib/timezone';

/**
 * Calculates BMI using the profile version in effect for the measurement date.
 * - Resolves profile version where effective_from <= localDate.
 * - Uses that version's height_cm.
 * - Rounds to 1 decimal place.
 * - Returns null if weight or valid historical height is unavailable.
 * - Does not backfill from future profile versions or use current height.
 */
export async function calculateHistoricalBmi(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  weightKg: number | null | undefined,
  localDate: string,
): Promise<{
  value: number | null;
  unit: 'kg/m²';
  is_calculated: true;
  height_cm_used: number | null;
  profile_version_id: string | null;
}> {
  if (weightKg === null || weightKg === undefined || weightKg <= 0) {
    return {
      value: null,
      unit: 'kg/m²',
      is_calculated: true,
      height_cm_used: null,
      profile_version_id: null,
    };
  }

  const version = await getProfileVersionInEffect(dbOrTx, workspaceId, localDate);
  if (!version || !version.height_cm || version.height_cm <= 0) {
    return {
      value: null,
      unit: 'kg/m²',
      is_calculated: true,
      height_cm_used: null,
      profile_version_id: null,
    };
  }

  const heightM = version.height_cm / 100;
  const rawBmi = weightKg / (heightM * heightM);
  const roundedBmi = Math.round(rawBmi * 10) / 10;

  return {
    value: roundedBmi,
    unit: 'kg/m²',
    is_calculated: true,
    height_cm_used: version.height_cm,
    profile_version_id: version.id,
  };
}

/**
 * Helper to compute period-over-period comparison metrics safely without zero division.
 */
function computeComparison(
  currentValue: number | null | undefined,
  previousValue: number | null | undefined,
  comparisonEnabled: boolean,
): MetricComparison | null {
  if (!comparisonEnabled) {
    return null;
  }

  if (
    previousValue === null ||
    previousValue === undefined ||
    currentValue === null ||
    currentValue === undefined
  ) {
    return {
      state: 'no_baseline',
      previous_value: previousValue ?? null,
      change: null,
      percentage_change: null,
    };
  }

  const change = Math.round((currentValue - previousValue) * 10) / 10;
  const percentage_change =
    previousValue !== 0
      ? Math.round(((currentValue - previousValue) / previousValue) * 1000) / 10
      : null;

  return {
    state: 'available',
    previous_value: previousValue,
    change,
    percentage_change,
  };
}

/**
 * Generates an array of contiguous Gregorian calendar dates from startDate to endDate inclusive.
 */
function generateDateSeries(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  const oneDayMs = 86400000;

  for (let currentMs = startMs; currentMs <= endMs; currentMs += oneDayMs) {
    const d = new Date(currentMs);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    dates.push(`${y}-${m}-${day}`);
  }

  return dates;
}

function isValidIanaTimezone(tz: string | null | undefined): tz is string {
  if (!tz || typeof tz !== 'string' || tz.trim() === '') {
    return false;
  }
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export interface DashboardOverviewOptions {
  now?: Date;
}

/**
 * Retrieves the complete Dashboard Overview Read Model.
 */
export async function getDashboardOverview(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  query: DashboardOverviewQuery = {},
  options: DashboardOverviewOptions = {},
): Promise<DashboardOverviewResponse> {
  // 1. Resolve workspace profile and preferences
  // Note: profiles.timezone has DB NOT NULL DEFAULT 'UTC' and profile.service seeds 'UTC' when missing.
  // If timezone is nonetheless absent or invalid, we do not silently assume UTC for local-date cards.
  const profile = await getProfileWithLatestVersion(dbOrTx, workspaceId);
  const hasValidTimezone = isValidIanaTimezone(profile.timezone);
  const timezone = hasValidTimezone ? profile.timezone : 'unavailable';
  const goals = profile.goals || {};

  // 2. Resolve current date in workspace timezone
  const nowDate = options.now ?? new Date();
  const nowMs = nowDate.getTime();
  const todayLocalDate = hasValidTimezone ? getNowInTimezone(timezone, nowDate).localDate : null;

  // 3. Resolve requested date bounds
  let rangePreset: '7D' | '30D' | '90D' | '1Y' | 'custom' = query.range || '30D';
  let fromDate: string;
  let toDate: string;

  if (query.from && query.to) {
    fromDate = query.from.split('T')[0]!;
    toDate = query.to.split('T')[0]!;
    rangePreset = query.range || 'custom';
  } else {
    const fallbackDate = todayLocalDate ?? nowDate.toISOString().split('T')[0]!;
    const refDate = new Date(`${fallbackDate}T12:00:00Z`);
    const bounds = calculateDateBounds({ preset: rangePreset, compare: false }, refDate);
    fromDate = bounds.from;
    toDate = bounds.to;
  }

  const fromUtc = `${fromDate}T00:00:00.000Z`;
  const toUtc = `${toDate}T23:59:59.999Z`;

  // 4. Resolve previous comparison bounds if requested
  const comparisonEnabled = Boolean(query.compare);
  let previousFromDate: string | null = null;
  let previousToDate: string | null = null;
  let previousFromUtc: string | null = null;
  let previousToUtc: string | null = null;

  if (comparisonEnabled) {
    const prevBounds = calculatePreviousDateBounds(fromDate, toDate);
    previousFromDate = prevBounds.from;
    previousToDate = prevBounds.to;
    previousFromUtc = `${prevBounds.from}T00:00:00.000Z`;
    previousToUtc = `${prevBounds.to}T23:59:59.999Z`;
  }

  // 5. Query domain services in parallel
  const [
    latestWeightResult,
    windowWeightResult,
    previousWeightResult,
    latestBpResult,
    windowBpResult,
    sevenDayBpSummary,
    previousBpResult,
    latestGlucoseResult,
    windowGlucoseResult,
    previousGlucoseResult,
    latestRestingHrResult,
    windowRestingHrResult,
    previousRestingHrResult,
    windowHeartRateResult,
    windowStepsResult,
    previousStepsResult,
    todayStepsObs,
    recentSleepResult,
    windowSleepResult,
    previousSleepResult,
    latestExerciseResult,
    windowExerciseResult,
    latestSpo2Result,
    windowHrvResult,
    windowDistanceResult,
    windowFloorsResult,
    windowSpo2Result,
    workspaceSources,
    syncStates,
    clientsList,
    devicesList,
  ] = await Promise.all([
    // Weight & Body composition
    listBodyCompositionMeasurements(dbOrTx, workspaceId, { limit: 1 }).catch(() => ({ data: [] })),
    listBodyCompositionMeasurements(dbOrTx, workspaceId, {
      local_date_from: fromDate,
      local_date_to: toDate,
      limit: 200,
    }).catch(() => ({ data: [] })),
    comparisonEnabled && previousFromDate && previousToDate
      ? listBodyCompositionMeasurements(dbOrTx, workspaceId, {
          local_date_from: previousFromDate,
          local_date_to: previousToDate,
          limit: 200,
        }).catch(() => ({ data: [] }))
      : Promise.resolve({ data: [] }),

    // Blood Pressure
    listBloodPressureReadings(dbOrTx, workspaceId, { limit: 1 }).catch(() => ({ data: [] })),
    listBloodPressureReadings(dbOrTx, workspaceId, { from: fromUtc, to: toUtc, limit: 200 }).catch(
      () => ({ data: [] }),
    ),
    // 7-day BP average (7 calendar days ending on todayLocalDate or toDate)
    (() => {
      const endRef = todayLocalDate && toDate >= todayLocalDate ? todayLocalDate : toDate;
      const startRefDate = new Date(`${endRef}T12:00:00Z`);
      startRefDate.setUTCDate(startRefDate.getUTCDate() - 6);
      const start7d = startRefDate.toISOString().split('T')[0]!;
      return getBloodPressureSummary(dbOrTx, workspaceId, {
        from: `${start7d}T00:00:00.000Z`,
        to: `${endRef}T23:59:59.999Z`,
        group: 'day',
      }).catch(() => ({ group: 'day' as const, data: [] }));
    })(),
    comparisonEnabled && previousFromUtc && previousToUtc
      ? listBloodPressureReadings(dbOrTx, workspaceId, {
          from: previousFromUtc,
          to: previousToUtc,
          limit: 200,
        }).catch(() => ({ data: [] }))
      : Promise.resolve({ data: [] }),

    // Glucose
    listGlucoseReadings(dbOrTx, workspaceId, { limit: 1 }).catch(() => ({ data: [] })),
    listGlucoseReadings(dbOrTx, workspaceId, { from: fromUtc, to: toUtc, limit: 200 }).catch(
      () => ({
        data: [],
      }),
    ),
    comparisonEnabled && previousFromUtc && previousToUtc
      ? listGlucoseReadings(dbOrTx, workspaceId, {
          from: previousFromUtc,
          to: previousToUtc,
          limit: 200,
        }).catch(() => ({ data: [] }))
      : Promise.resolve({ data: [] }),

    // Resting Heart Rate observations
    getObservations(dbOrTx, workspaceId, { metric: 'resting_heart_rate_bpm', limit: 1 }).catch(
      () => ({ data: [] }),
    ),
    getObservations(dbOrTx, workspaceId, {
      metric: 'resting_heart_rate_bpm',
      from: fromUtc,
      to: toUtc,
      group: 'day',
    }).catch(() => ({ data: [] })),
    comparisonEnabled && previousFromUtc && previousToUtc
      ? getObservations(dbOrTx, workspaceId, {
          metric: 'resting_heart_rate_bpm',
          from: previousFromUtc,
          to: previousToUtc,
          group: 'day',
        }).catch(() => ({ data: [] }))
      : Promise.resolve({ data: [] }),

    // Heart Rate observations (FR-DASH-2)
    getObservations(dbOrTx, workspaceId, {
      metric: 'heart_rate_bpm',
      from: fromUtc,
      to: toUtc,
      group: 'day',
    }).catch(() => ({ data: [] })),

    // Steps observations
    getObservations(dbOrTx, workspaceId, {
      metric: 'steps',
      from: fromUtc,
      to: toUtc,
      group: 'day',
    }).catch(() => ({ data: [] })),
    comparisonEnabled && previousFromUtc && previousToUtc
      ? getObservations(dbOrTx, workspaceId, {
          metric: 'steps',
          from: previousFromUtc,
          to: previousToUtc,
          group: 'day',
        }).catch(() => ({ data: [] }))
      : Promise.resolve({ data: [] }),
    todayLocalDate
      ? dbOrTx
          .select()
          .from(observations)
          .where(
            and(
              eq(observations.workspaceId, workspaceId),
              eq(observations.metricCode, 'steps'),
              eq(observations.localDate, todayLocalDate),
              isNull(observations.deletedAt),
            ),
          )
          .catch(() => [])
      : Promise.resolve([]),

    // Sleep
    listSleepSessions(dbOrTx, workspaceId, { limit: 20 }).catch(() => ({ data: [] })),
    listSleepSessions(dbOrTx, workspaceId, {
      local_date_from: fromDate,
      local_date_to: toDate,
      limit: 200,
    }).catch(() => ({ data: [] })),
    comparisonEnabled && previousFromDate && previousToDate
      ? listSleepSessions(dbOrTx, workspaceId, {
          local_date_from: previousFromDate,
          local_date_to: previousToDate,
          limit: 200,
        }).catch(() => ({ data: [] }))
      : Promise.resolve({ data: [] }),

    // Exercise
    listExerciseSessions(dbOrTx, workspaceId, { limit: 1 }).catch(() => ({ data: [] })),
    listExerciseSessions(dbOrTx, workspaceId, {
      from: fromUtc,
      to: toUtc,
      limit: 200,
    }).catch(() => ({ data: [] })),

    // SpO2
    getObservations(dbOrTx, workspaceId, { metric: 'spo2_pct', limit: 1 }).catch(() => ({
      data: [],
    })),

    // FR-DASH-3 Optional Trends (HRV, Distance, Floors, SpO2)
    getObservations(dbOrTx, workspaceId, {
      metric: 'hrv_rmssd_ms',
      from: fromUtc,
      to: toUtc,
      group: 'day',
    }).catch(() => ({ data: [] })),
    getObservations(dbOrTx, workspaceId, {
      metric: 'distance_m',
      from: fromUtc,
      to: toUtc,
      group: 'day',
    }).catch(() => ({ data: [] })),
    getObservations(dbOrTx, workspaceId, {
      metric: 'floors',
      from: fromUtc,
      to: toUtc,
      group: 'day',
    }).catch(() => ({ data: [] })),
    getObservations(dbOrTx, workspaceId, {
      metric: 'spo2_pct',
      from: fromUtc,
      to: toUtc,
      group: 'day',
    }).catch(() => ({ data: [] })),

    // Workspace data sources (for steps provenance)
    dbOrTx
      .select()
      .from(dataSources)
      .where(eq(dataSources.workspaceId, workspaceId))
      .catch(() => []),

    // Sync Telemetry & Sources
    dbOrTx
      .select()
      .from(sourceSyncState)
      .where(eq(sourceSyncState.workspaceId, workspaceId))
      .catch(() => []),
    dbOrTx
      .select()
      .from(syncClients)
      .where(eq(syncClients.workspaceId, workspaceId))
      .catch(() => []),
    dbOrTx
      .select()
      .from(devices)
      .where(and(eq(devices.workspaceId, workspaceId), isNull(devices.retiredAt)))
      .catch(() => []),
  ]);

  // Helper map for permission revocation lookup
  const revokedDataTypes = new Set<string>();
  for (const s of syncStates) {
    if (s.permissionState === 'revoked') {
      revokedDataTypes.add(s.dataType);
    }
  }

  // 6. Assemble Card 1: Weight & BMI
  const latestWeighIn = latestWeightResult.data[0];
  const latestWeightValItem = latestWeighIn?.values.find((v) => v.metric_code === 'weight_kg');
  const latestWeightKg = latestWeightValItem ? Number(latestWeightValItem.value) : null;

  let calculatedBmi: {
    value: number | null;
    unit: 'kg/m²';
    is_calculated: true;
    height_cm_used: number | null;
    profile_version_id: string | null;
  } | null = null;

  if (latestWeighIn && latestWeightKg !== null) {
    calculatedBmi = await calculateHistoricalBmi(
      dbOrTx,
      workspaceId,
      latestWeightKg,
      latestWeighIn.local_date,
    );
  }

  // Previous weight comparison
  let previousAvgWeight: number | null = null;
  if (comparisonEnabled && previousWeightResult.data.length > 0) {
    const weights = previousWeightResult.data
      .map((m) => m.values.find((v) => v.metric_code === 'weight_kg')?.value)
      .filter((w): w is number => w !== undefined && w !== null);
    if (weights.length > 0) {
      const sum = weights.reduce((acc, val) => acc + val, 0);
      previousAvgWeight = Math.round((sum / weights.length) * 10) / 10;
    }
  }

  let weightAvailability: DashboardMetricAvailability = 'no_data';
  if (latestWeightKg !== null) {
    weightAvailability = 'available';
  } else if (revokedDataTypes.has('weight') || revokedDataTypes.has('body_composition')) {
    weightAvailability = 'permission_revoked';
  }

  // 7. Assemble Card 2: Body Fat & Body Composition
  let bodyCompAvailability: DashboardMetricAvailability = 'no_data';
  let latestBodyCompData = null;

  if (latestWeighIn) {
    const findMetric = (code: string) => {
      const item = latestWeighIn.values.find((v) => v.metric_code === code);
      return item ? Number(item.value) : null;
    };

    const bodyFat = findMetric('body_fat_pct');
    const muscleMass = findMetric('muscle_mass_kg');
    const skeletalMuscle = findMetric('skeletal_muscle_pct');
    const bodyWater = findMetric('body_water_pct');
    const boneMass = findMetric('bone_mass_kg');
    const visceralFat = findMetric('visceral_fat_level');
    const bmr = findMetric('bmr_kcal');
    const protein = findMetric('protein_pct');

    const hasAnyComp =
      bodyFat !== null ||
      muscleMass !== null ||
      skeletalMuscle !== null ||
      bodyWater !== null ||
      boneMass !== null ||
      visceralFat !== null ||
      bmr !== null ||
      protein !== null;

    if (hasAnyComp) {
      bodyCompAvailability = 'available';
      latestBodyCompData = {
        measured_at: latestWeighIn.measured_at,
        local_date: latestWeighIn.local_date,
        source: latestWeighIn.source,
        is_estimate: latestWeighIn.is_estimate,
        body_fat_pct: bodyFat,
        muscle_mass_kg: muscleMass,
        skeletal_muscle_pct: skeletalMuscle,
        body_water_pct: bodyWater,
        bone_mass_kg: boneMass,
        visceral_fat_level: visceralFat,
        bmr_kcal: bmr,
        protein_pct: protein,
      };
    }
  }

  if (bodyCompAvailability === 'no_data' && revokedDataTypes.has('body_composition')) {
    bodyCompAvailability = 'permission_revoked';
  }

  // 8. Assemble Card 3: Blood Pressure
  const latestBp = latestBpResult.data[0];
  let bpAvailability: DashboardMetricAvailability = 'no_data';
  if (latestBp) {
    bpAvailability = 'available';
  } else if (revokedDataTypes.has('blood_pressure')) {
    bpAvailability = 'permission_revoked';
  }

  // 7-day BP average from summary
  let sevenDayBpAvgData = null;
  if ('data' in sevenDayBpSummary && sevenDayBpSummary.data.length > 0) {
    let totalSys = 0;
    let totalDia = 0;
    let totalPulse = 0;
    let pulseCount = 0;
    let readingCount = 0;

    for (const item of sevenDayBpSummary.data) {
      const count = item.reading_count;
      readingCount += count;
      totalSys += item.average_systolic_mmhg * count;
      totalDia += item.average_diastolic_mmhg * count;
      if (item.average_pulse_bpm !== null) {
        totalPulse += item.average_pulse_bpm * count;
        pulseCount += count;
      }
    }

    if (readingCount > 0) {
      sevenDayBpAvgData = {
        average_systolic_mmhg: Math.round((totalSys / readingCount) * 10) / 10,
        average_diastolic_mmhg: Math.round((totalDia / readingCount) * 10) / 10,
        average_pulse_bpm: pulseCount > 0 ? Math.round((totalPulse / pulseCount) * 10) / 10 : null,
        reading_count: readingCount,
        is_calculated: true as const,
      };
    }
  }

  // BP previous comparison (systolic)
  let prevAvgSys: number | null = null;
  if (comparisonEnabled && previousBpResult.data.length > 0) {
    const sysVals = previousBpResult.data.map((r) => r.systolic_mmhg);
    const sum = sysVals.reduce((acc, v) => acc + v, 0);
    prevAvgSys = Math.round((sum / sysVals.length) * 10) / 10;
  }

  // 9. Assemble Card 4: Glucose
  const latestGlucose = latestGlucoseResult.data[0];
  let glucoseAvailability: DashboardMetricAvailability = 'no_data';
  if (latestGlucose) {
    glucoseAvailability = 'available';
  } else if (revokedDataTypes.has('glucose')) {
    glucoseAvailability = 'permission_revoked';
  }

  let prevAvgGlucose: number | null = null;
  if (comparisonEnabled && previousGlucoseResult.data.length > 0) {
    const vals = previousGlucoseResult.data.map((r) => r.value_mg_dl);
    const sum = vals.reduce((acc, v) => acc + v, 0);
    prevAvgGlucose = Math.round((sum / vals.length) * 10) / 10;
  }

  // 10. Assemble Card 5: Resting Heart Rate
  let latestRestingHr = null;
  let restingHrAvailability: DashboardMetricAvailability = 'no_data';
  if (
    'data' in latestRestingHrResult &&
    Array.isArray(latestRestingHrResult.data) &&
    latestRestingHrResult.data.length > 0
  ) {
    const obs = latestRestingHrResult.data[0] as unknown as {
      value_numeric: number;
      canonical_unit?: string;
      start_at: string;
      local_date: string;
      source: SourceReference;
    };
    latestRestingHr = {
      value: Number(obs.value_numeric),
      unit: 'bpm' as const,
      measured_at: obs.start_at,
      local_date: obs.local_date,
      source: obs.source,
      is_estimate: false,
    };
    restingHrAvailability = 'available';
  } else if (revokedDataTypes.has('resting_heart_rate') || revokedDataTypes.has('heart_rate')) {
    restingHrAvailability = 'permission_revoked';
  }

  let prevAvgRestingHr: number | null = null;
  if (
    comparisonEnabled &&
    'data' in previousRestingHrResult &&
    Array.isArray(previousRestingHrResult.data) &&
    previousRestingHrResult.data.length > 0
  ) {
    const vals = (previousRestingHrResult.data as Array<{ value: number }>).map((i) => i.value);
    if (vals.length > 0) {
      prevAvgRestingHr = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
    }
  }

  // 11. Assemble Card 6: Steps
  let todayStepsData = null;
  let stepsAvailability: DashboardMetricAvailability = 'no_data';

  if (todayLocalDate && todayStepsObs.length > 0) {
    const totalSteps = todayStepsObs.reduce((acc, r) => acc + Number(r.valueNumeric), 0);
    const sortedStepsObs = [...todayStepsObs].sort((a, b) => {
      const endDiff = new Date(b.endAt).getTime() - new Date(a.endAt).getTime();
      if (endDiff !== 0) return endDiff;
      return b.id.localeCompare(a.id);
    });
    const latestStepObs = sortedStepsObs[0]!;
    const matchedSource = workspaceSources.find((s) => s.id === latestStepObs.sourceId);
    todayStepsData = {
      local_date: todayLocalDate,
      total_steps: totalSteps,
      goal: goals.steps_daily ?? null,
      measured_at: new Date(latestStepObs.endAt).toISOString(),
      source: matchedSource
        ? {
            type: matchedSource.sourceType as DataSourceType,
            display_name: matchedSource.displayName,
          }
        : null,
    };
    stepsAvailability = 'available';
  } else if (revokedDataTypes.has('steps')) {
    stepsAvailability = 'permission_revoked';
  }

  let prevAvgSteps: number | null = null;
  if (
    comparisonEnabled &&
    'data' in previousStepsResult &&
    Array.isArray(previousStepsResult.data) &&
    previousStepsResult.data.length > 0
  ) {
    const vals = (previousStepsResult.data as Array<{ value: number }>).map((i) => i.value);
    if (vals.length > 0) {
      prevAvgSteps = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
    }
  }

  // 12. Assemble Card 7: Sleep (Last night)
  // Completed sessions: status active, not deleted, end_at > start_at, and end_at <= nowMs
  const completedSleepSessions = recentSleepResult.data.filter((s) => {
    const startMs = new Date(s.start_at).getTime();
    const endMs = new Date(s.end_at).getTime();
    const isCompleted = endMs > startMs && endMs <= nowMs;
    return s.status === 'active' && !s.deleted_at && isCompleted;
  });

  // Explicit workspace-local wake-up date rule:
  // Last-night sleep must wake on todayLocalDate; older completed sessions are never substituted.
  // Deterministic selection: latest end_at, then latest start_at, then id descending.
  const qualifyingLastNightSessions = todayLocalDate
    ? completedSleepSessions
        .filter((s) => s.local_date === todayLocalDate)
        .sort((a, b) => {
          const endDiff = new Date(b.end_at).getTime() - new Date(a.end_at).getTime();
          if (endDiff !== 0) return endDiff;
          const startDiff = new Date(b.start_at).getTime() - new Date(a.start_at).getTime();
          if (startDiff !== 0) return startDiff;
          return b.id.localeCompare(a.id);
        })
    : [];

  const lastNightSleep = qualifyingLastNightSessions[0] ?? null;
  let sleepAvailability: DashboardMetricAvailability = 'no_data';
  if (lastNightSleep) {
    sleepAvailability = 'available';
  } else if (revokedDataTypes.has('sleep')) {
    sleepAvailability = 'permission_revoked';
  }

  let prevAvgSleepMinutes: number | null = null;
  if (comparisonEnabled && previousSleepResult.data.length > 0) {
    const completedPrev = previousSleepResult.data.filter(
      (s) => new Date(s.end_at).getTime() > new Date(s.start_at).getTime() && s.status === 'active',
    );
    if (completedPrev.length > 0) {
      const sum = completedPrev.reduce((acc, s) => acc + s.total_sleep_minutes, 0);
      prevAvgSleepMinutes = Math.round(sum / completedPrev.length);
    }
  }

  // 13. Assemble Card 8: Exercise
  const latestExercise = latestExerciseResult.data[0] || null;
  const activeDays = new Set<string>();
  let totalExerciseSeconds = 0;
  for (const ex of windowExerciseResult.data) {
    activeDays.add(ex.local_date);
    totalExerciseSeconds += ex.duration_seconds;
  }

  let exerciseAvailability: DashboardMetricAvailability = 'no_data';
  if (latestExercise) {
    exerciseAvailability = 'available';
  } else if (revokedDataTypes.has('exercise')) {
    exerciseAvailability = 'permission_revoked';
  }

  // 14. Assemble Card 9: SpO2
  let latestSpo2 = null;
  let spo2Availability: DashboardMetricAvailability = 'no_data';
  if (
    'data' in latestSpo2Result &&
    Array.isArray(latestSpo2Result.data) &&
    latestSpo2Result.data.length > 0
  ) {
    const obs = latestSpo2Result.data[0] as unknown as {
      value_numeric: number;
      start_at: string;
      local_date: string;
      source: SourceReference;
    };
    latestSpo2 = {
      value: Number(obs.value_numeric),
      unit: '%' as const,
      measured_at: obs.start_at,
      local_date: obs.local_date,
      source: obs.source,
      is_estimate: false,
    };
    spo2Availability = 'available';
  } else if (revokedDataTypes.has('spo2') || revokedDataTypes.has('blood_oxygen')) {
    spo2Availability = 'permission_revoked';
  }

  // 15. Assemble Trend Series with explicit gaps (null for absent days)
  const calendarDates = generateDateSeries(fromDate, toDate);

  // a) Weight trend
  const weightByDate = new Map<string, number>();
  for (const m of windowWeightResult.data) {
    const wVal = m.values.find((v) => v.metric_code === 'weight_kg');
    if (wVal && !weightByDate.has(m.local_date)) {
      weightByDate.set(m.local_date, Number(wVal.value));
    }
  }

  const weightTrend: WeightTrendPoint[] = [];
  for (const d of calendarDates) {
    const w = weightByDate.get(d) ?? null;
    let bmiVal: number | null = null;
    if (w !== null) {
      const calc = await calculateHistoricalBmi(dbOrTx, workspaceId, w, d);
      bmiVal = calc.value;
    }
    weightTrend.push({
      date: d,
      weight_kg: w,
      bmi: bmiVal,
    });
  }

  // b) BP trend
  const bpByDate = new Map<string, { systolic: number[]; diastolic: number[]; pulse: number[] }>();
  for (const reading of windowBpResult.data) {
    let entry = bpByDate.get(reading.local_date);
    if (!entry) {
      entry = { systolic: [], diastolic: [], pulse: [] };
      bpByDate.set(reading.local_date, entry);
    }
    entry.systolic.push(reading.systolic_mmhg);
    entry.diastolic.push(reading.diastolic_mmhg);
    if (reading.pulse_bpm !== null) {
      entry.pulse.push(reading.pulse_bpm);
    }
  }

  const bpTrend: BpTrendPoint[] = [];
  for (const d of calendarDates) {
    const entry = bpByDate.get(d);
    if (entry && entry.systolic.length > 0) {
      const avgSys =
        Math.round((entry.systolic.reduce((a, b) => a + b, 0) / entry.systolic.length) * 10) / 10;
      const avgDia =
        Math.round((entry.diastolic.reduce((a, b) => a + b, 0) / entry.diastolic.length) * 10) / 10;
      const avgPulse =
        entry.pulse.length > 0
          ? Math.round((entry.pulse.reduce((a, b) => a + b, 0) / entry.pulse.length) * 10) / 10
          : null;
      bpTrend.push({
        date: d,
        systolic_mmhg: avgSys,
        diastolic_mmhg: avgDia,
        pulse_bpm: avgPulse,
      });
    } else {
      bpTrend.push({
        date: d,
        systolic_mmhg: null,
        diastolic_mmhg: null,
        pulse_bpm: null,
      });
    }
  }

  // c) Glucose trend
  const glucoseByDate = new Map<string, number[]>();
  for (const g of windowGlucoseResult.data) {
    let arr = glucoseByDate.get(g.local_date);
    if (!arr) {
      arr = [];
      glucoseByDate.set(g.local_date, arr);
    }
    arr.push(g.value_mg_dl);
  }

  const glucoseTrend: SingleValueTrendPoint[] = [];
  for (const d of calendarDates) {
    const vals = glucoseByDate.get(d);
    if (vals && vals.length > 0) {
      const avg = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
      glucoseTrend.push({ date: d, value: avg });
    } else {
      glucoseTrend.push({ date: d, value: null });
    }
  }

  // d) Resting Heart Rate trend
  const restingHrByDate = new Map<string, number>();
  if ('data' in windowRestingHrResult && Array.isArray(windowRestingHrResult.data)) {
    for (const item of windowRestingHrResult.data as Array<{ bucket: string; value: number }>) {
      restingHrByDate.set(item.bucket, Math.round(Number(item.value) * 10) / 10);
    }
  }

  const restingHrTrend: SingleValueTrendPoint[] = [];
  for (const d of calendarDates) {
    restingHrTrend.push({
      date: d,
      value: restingHrByDate.get(d) ?? null,
    });
  }

  // e) Steps trend
  const stepsByDate = new Map<string, number>();
  if ('data' in windowStepsResult && Array.isArray(windowStepsResult.data)) {
    for (const item of windowStepsResult.data as Array<{ bucket: string; value: number }>) {
      stepsByDate.set(item.bucket, Math.round(Number(item.value)));
    }
  }

  const stepsTrend: SingleValueTrendPoint[] = [];
  for (const d of calendarDates) {
    stepsTrend.push({
      date: d,
      value: stepsByDate.get(d) ?? null,
    });
  }

  // f) Sleep trend
  const sleepByDate = new Map<string, number>();
  for (const s of windowSleepResult.data) {
    if (new Date(s.end_at).getTime() > new Date(s.start_at).getTime() && s.status === 'active') {
      const existing = sleepByDate.get(s.local_date) ?? 0;
      sleepByDate.set(s.local_date, existing + s.total_sleep_minutes);
    }
  }

  const sleepTrend: SingleValueTrendPoint[] = [];
  for (const d of calendarDates) {
    sleepTrend.push({
      date: d,
      value: sleepByDate.get(d) ?? null,
    });
  }

  // g) FR-DASH-3 Optional Trends (HRV, Distance, Floors, Sleep Stages, Exercise, SpO2)
  const buildObsTrend = (obsResult: unknown, roundDigits = 1): SingleValueTrendPoint[] => {
    const byDate = new Map<string, number>();
    if (
      obsResult &&
      typeof obsResult === 'object' &&
      'data' in obsResult &&
      Array.isArray((obsResult as { data: unknown }).data)
    ) {
      const factor = Math.pow(10, roundDigits);
      for (const item of (obsResult as { data: Array<{ bucket: string; value: number }> }).data) {
        const val = Number(item.value);
        byDate.set(
          item.bucket,
          roundDigits === 0 ? Math.round(val) : Math.round(val * factor) / factor,
        );
      }
    }
    return calendarDates.map((d) => ({
      date: d,
      value: byDate.get(d) ?? null,
    }));
  };

  const hrvTrend = buildObsTrend(windowHrvResult, 1);
  const heartRateTrend = buildObsTrend(windowHeartRateResult, 1);
  const distanceTrend = buildObsTrend(windowDistanceResult, 0);
  const floorsTrend = buildObsTrend(windowFloorsResult, 0);
  const spo2Trend = buildObsTrend(windowSpo2Result, 1);

  // h) Sleep stages trend
  const sleepStagesByDate = new Map<
    string,
    { awake: number; light: number; deep: number; rem: number; unknown: number }
  >();
  for (const s of windowSleepResult.data) {
    const startMs = new Date(s.start_at).getTime();
    const endMs = new Date(s.end_at).getTime();
    if (
      s.status === 'active' &&
      !s.deleted_at &&
      endMs > startMs &&
      endMs <= nowMs &&
      s.stages &&
      s.stages.length > 0
    ) {
      let bucket = sleepStagesByDate.get(s.local_date);
      if (!bucket) {
        bucket = { awake: 0, light: 0, deep: 0, rem: 0, unknown: 0 };
        sleepStagesByDate.set(s.local_date, bucket);
      }
      for (const st of s.stages) {
        const mins = Math.round(
          (new Date(st.end_at).getTime() - new Date(st.start_at).getTime()) / 60000,
        );
        if (mins > 0) {
          bucket[st.stage] += mins;
        }
      }
    }
  }

  const sleepStagesTrend: SleepStageTrendPoint[] = calendarDates.map((d) => {
    const b = sleepStagesByDate.get(d);
    if (!b) {
      return {
        date: d,
        awake_minutes: null,
        light_minutes: null,
        deep_minutes: null,
        rem_minutes: null,
        unknown_minutes: null,
      };
    }
    return {
      date: d,
      awake_minutes: b.awake,
      light_minutes: b.light,
      deep_minutes: b.deep,
      rem_minutes: b.rem,
      unknown_minutes: b.unknown,
    };
  });

  // i) Exercise duration & calories trend
  const exerciseByDate = new Map<
    string,
    { durationSeconds: number; caloriesSum: number; hasCalories: boolean }
  >();
  for (const ex of windowExerciseResult.data) {
    if (ex.status === 'active' && !ex.deleted_at) {
      let bucket = exerciseByDate.get(ex.local_date);
      if (!bucket) {
        bucket = { durationSeconds: 0, caloriesSum: 0, hasCalories: false };
        exerciseByDate.set(ex.local_date, bucket);
      }
      bucket.durationSeconds += ex.duration_seconds;
      if (ex.active_energy_kcal !== null && ex.active_energy_kcal !== undefined) {
        bucket.caloriesSum += Number(ex.active_energy_kcal);
        bucket.hasCalories = true;
      }
    }
  }

  const exerciseTrend: ExerciseTrendPoint[] = calendarDates.map((d) => {
    const b = exerciseByDate.get(d);
    if (!b) {
      return {
        date: d,
        duration_minutes: null,
        calories_kcal: null,
      };
    }
    return {
      date: d,
      duration_minutes: Math.round(b.durationSeconds / 60),
      calories_kcal: b.hasCalories ? Math.round(b.caloriesSum * 10) / 10 : null,
    };
  });

  // 16. Assemble Recent Entries (chronologically sorted across all domains)
  const candidateEntries: RecentEntryItem[] = [];

  for (const bp of latestBpResult.data.slice(0, 5)) {
    candidateEntries.push({
      id: bp.id,
      type: 'blood_pressure',
      title: 'Blood Pressure',
      value_display: `${bp.systolic_mmhg}/${bp.diastolic_mmhg} mmHg`,
      measured_at: bp.measured_at,
      local_date: bp.local_date,
      source: bp.source,
      is_estimate: false,
    });
  }

  for (const gluc of latestGlucoseResult.data.slice(0, 5)) {
    candidateEntries.push({
      id: gluc.id,
      type: 'glucose',
      title: 'Blood Glucose',
      value_display: `${gluc.value_mg_dl} mg/dL`,
      measured_at: gluc.measured_at,
      local_date: gluc.local_date,
      source: gluc.source,
      is_estimate: false,
    });
  }

  for (const bc of latestWeightResult.data.slice(0, 5)) {
    const w = bc.values.find((v) => v.metric_code === 'weight_kg');
    if (w) {
      candidateEntries.push({
        id: bc.id,
        type: 'body_composition',
        title: 'Weight',
        value_display: `${w.value} kg`,
        measured_at: bc.measured_at,
        local_date: bc.local_date,
        source: bc.source,
        is_estimate: bc.is_estimate,
      });
    }
  }

  for (const sl of completedSleepSessions.slice(0, 5)) {
    const hours = Math.floor(sl.total_sleep_minutes / 60);
    const mins = sl.total_sleep_minutes % 60;
    candidateEntries.push({
      id: sl.id,
      type: 'sleep',
      title: 'Sleep Session',
      value_display: `${hours}h ${mins}m`,
      measured_at: sl.end_at,
      local_date: sl.local_date,
      source: sl.source,
      is_estimate: false,
    });
  }

  for (const ex of latestExerciseResult.data.slice(0, 5)) {
    const mins = Math.round(ex.duration_seconds / 60);
    candidateEntries.push({
      id: ex.id,
      type: 'exercise',
      title: ex.title || ex.exercise_type,
      value_display: `${mins} min`,
      measured_at: ex.start_at,
      local_date: ex.local_date,
      source: ex.source,
      is_estimate: false,
    });
  }

  candidateEntries.sort(
    (a, b) => new Date(b.measured_at).getTime() - new Date(a.measured_at).getTime(),
  );
  const recentEntries = candidateEntries.slice(0, 10);

  // 17. Assemble Data Freshness per source
  const hasClients = clientsList.length > 0;
  const findSourceState = (src: string) => syncStates.find((s) => s.source === src);

  const formatIsoUtc = (val: string | null | undefined): string | null => {
    if (!val) return null;
    try {
      return new Date(val).toISOString();
    } catch {
      return null;
    }
  };

  const getSourceStatus = (
    src: string,
  ): {
    status: 'synced' | 'connected_no_sync' | 'never_connected' | 'permission_revoked';
    lastSyncAt: string | null;
    clientLabel: string | null;
  } => {
    const state = findSourceState(src);
    if (!state) {
      return {
        status: hasClients ? 'connected_no_sync' : 'never_connected',
        lastSyncAt: null,
        clientLabel: clientsList[0]?.label || null,
      };
    }

    const client = clientsList.find((c) => c.id === state.clientId);
    const label = client?.label || null;

    if (state.permissionState === 'revoked') {
      return {
        status: 'permission_revoked',
        lastSyncAt: formatIsoUtc(state.lastSuccessAt),
        clientLabel: label,
      };
    }

    if (state.lastSuccessAt) {
      return {
        status: 'synced',
        lastSyncAt: formatIsoUtc(state.lastSuccessAt),
        clientLabel: label,
      };
    }

    return { status: 'connected_no_sync', lastSyncAt: null, clientLabel: label };
  };

  const shStatus = getSourceStatus('samsung_health');
  const hcStatus = getSourceStatus('health_connect');

  // Doctor 360 Scale freshness
  const scaleDevice = devicesList.find((d) => d.kind === 'scale');
  let scaleStatus: 'synced' | 'connected_no_sync' | 'never_connected' = 'never_connected';
  let scaleLastSyncAt: string | null = null;
  if (scaleDevice) {
    const scaleWeighIn = latestWeightResult.data.find((m) => m.source.type === 'doctor360_scale');
    if (scaleWeighIn) {
      scaleStatus = 'synced';
      scaleLastSyncAt = formatIsoUtc(scaleWeighIn.measured_at);
    } else {
      scaleStatus = 'connected_no_sync';
    }
  }

  // Manual entry freshness: latest manual entry measured_at
  let latestManualTimestamp: string | null = null;
  const checkManual = (dt: string | null | undefined) => {
    if (dt && (!latestManualTimestamp || dt > latestManualTimestamp)) {
      latestManualTimestamp = formatIsoUtc(dt);
    }
  };

  if (latestBp?.source.type === 'manual_entry') checkManual(latestBp.measured_at);
  if (latestGlucose?.source.type === 'manual_entry') checkManual(latestGlucose.measured_at);
  if (latestWeighIn?.source.type === 'manual_entry') checkManual(latestWeighIn.measured_at);

  const dataFreshness: SourceFreshnessItem[] = [
    {
      source: 'samsung_health',
      display_name: 'Samsung Health',
      status: shStatus.status,
      last_sync_at: shStatus.lastSyncAt,
      client_label: shStatus.clientLabel,
    },
    {
      source: 'health_connect',
      display_name: 'Health Connect',
      status: hcStatus.status,
      last_sync_at: hcStatus.lastSyncAt,
      client_label: hcStatus.clientLabel,
    },
    {
      source: 'doctor360_scale',
      display_name: 'Doctor 360 Smart Scale',
      status: scaleStatus,
      last_sync_at: scaleLastSyncAt,
      client_label: scaleDevice ? `${scaleDevice.manufacturer} ${scaleDevice.model}` : null,
    },
    {
      source: 'manual_entry',
      display_name: 'Manual Entry',
      status: 'active',
      last_sync_at: latestManualTimestamp,
      client_label: null,
    },
  ];

  return {
    time_window: {
      from: fromUtc,
      to: toUtc,
      from_date: fromDate,
      to_date: toDate,
      timezone,
      range_preset: rangePreset,
      comparison_enabled: comparisonEnabled,
      previous_from: previousFromUtc,
      previous_to: previousToUtc,
      previous_from_date: previousFromDate,
      previous_to_date: previousToDate,
    },
    cards: {
      weight_and_bmi: {
        availability: weightAvailability,
        latest_weight:
          latestWeighIn && latestWeightKg !== null
            ? {
                value: latestWeightKg,
                unit: 'kg' as const,
                measured_at: latestWeighIn.measured_at,
                local_date: latestWeighIn.local_date,
                source: latestWeighIn.source,
                is_estimate: latestWeighIn.is_estimate,
              }
            : null,
        bmi: calculatedBmi,
        comparison: computeComparison(latestWeightKg, previousAvgWeight, comparisonEnabled),
      },
      body_composition: {
        availability: bodyCompAvailability,
        latest: latestBodyCompData,
        comparison: null,
      },
      blood_pressure: {
        availability: bpAvailability,
        latest: latestBp
          ? {
              systolic_mmhg: latestBp.systolic_mmhg,
              diastolic_mmhg: latestBp.diastolic_mmhg,
              pulse_bpm: latestBp.pulse_bpm,
              measured_at: latestBp.measured_at,
              local_date: latestBp.local_date,
              source: latestBp.source,
              is_estimate: false,
            }
          : null,
        seven_day_average: sevenDayBpAvgData,
        comparison: computeComparison(
          latestBp ? latestBp.systolic_mmhg : null,
          prevAvgSys,
          comparisonEnabled,
        ),
      },
      glucose: {
        availability: glucoseAvailability,
        latest: latestGlucose
          ? {
              value_mg_dl: latestGlucose.value_mg_dl,
              original_value: latestGlucose.original_value,
              original_unit: latestGlucose.original_unit,
              context: latestGlucose.context,
              measured_at: latestGlucose.measured_at,
              local_date: latestGlucose.local_date,
              source: latestGlucose.source,
              is_estimate: false,
            }
          : null,
        comparison: computeComparison(
          latestGlucose ? latestGlucose.value_mg_dl : null,
          prevAvgGlucose,
          comparisonEnabled,
        ),
      },
      resting_heart_rate: {
        availability: restingHrAvailability,
        latest: latestRestingHr,
        comparison: computeComparison(
          latestRestingHr ? latestRestingHr.value : null,
          prevAvgRestingHr,
          comparisonEnabled,
        ),
      },
      steps: {
        availability: stepsAvailability,
        today: todayStepsData,
        comparison: computeComparison(
          todayStepsData ? todayStepsData.total_steps : null,
          prevAvgSteps,
          comparisonEnabled,
        ),
      },
      sleep: {
        availability: sleepAvailability,
        last_night: lastNightSleep
          ? {
              local_date: lastNightSleep.local_date,
              start_at: lastNightSleep.start_at,
              end_at: lastNightSleep.end_at,
              total_sleep_minutes: lastNightSleep.total_sleep_minutes,
              awake_minutes: lastNightSleep.awake_minutes,
              sleep_score: lastNightSleep.sleep_score,
              source: lastNightSleep.source,
              is_estimate: false,
            }
          : null,
        comparison: computeComparison(
          lastNightSleep ? lastNightSleep.total_sleep_minutes : null,
          prevAvgSleepMinutes,
          comparisonEnabled,
        ),
      },
      exercise: {
        availability: exerciseAvailability,
        latest: latestExercise
          ? {
              id: latestExercise.id,
              title: latestExercise.title,
              exercise_type: latestExercise.exercise_type,
              start_at: latestExercise.start_at,
              end_at: latestExercise.end_at,
              local_date: latestExercise.local_date,
              duration_seconds: latestExercise.duration_seconds,
              active_energy_kcal: latestExercise.active_energy_kcal,
              distance_m: latestExercise.distance_m,
              source: latestExercise.source,
            }
          : null,
        active_days_count: activeDays.size,
        total_duration_minutes: Math.round(totalExerciseSeconds / 60),
      },
      spo2: {
        availability: spo2Availability,
        latest: latestSpo2,
      },
      nutrition: {
        availability: 'unsupported' as const,
        status_message: 'Nutrition tracking is scheduled for a future milestone (T-016/T-017).',
      },
    },
    trends: {
      weight: weightTrend,
      blood_pressure: bpTrend,
      glucose: glucoseTrend,
      resting_heart_rate: restingHrTrend,
      heart_rate: heartRateTrend,
      steps: stepsTrend,
      sleep: sleepTrend,
      hrv: hrvTrend,
      distance: distanceTrend,
      floors: floorsTrend,
      sleep_stages: sleepStagesTrend,
      exercise: exerciseTrend,
      spo2: spo2Trend,
    },
    recent_entries: recentEntries,
    data_freshness: dataFreshness,
  };
}
