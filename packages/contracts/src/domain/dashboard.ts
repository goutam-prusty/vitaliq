import { z } from 'zod';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import {
  utcTimestampSchema,
  localDateSchema,
  sourceReferenceSchema,
  dataSourceTypeSchema,
  uuidv7Schema,
} from '../common/primitives.ts';
import { glucoseContextSchema } from './glucose.ts';

extendZodWithOpenApi(z);

/**
 * Metric availability states per API Specification §6.9:
 * - available: supported metric with data in the relevant period
 * - no_data: supported metric, but no records in the relevant period
 * - permission_revoked: relevant connected source reports revoked permission
 * - unsupported: the metric is not supported by available sources or implementation
 */
export const dashboardMetricAvailabilitySchema = z
  .enum(['available', 'no_data', 'permission_revoked', 'unsupported'])
  .openapi({
    description: 'Metric availability status per API specification §6.9',
    example: 'available',
  });

export type DashboardMetricAvailability = z.infer<typeof dashboardMetricAvailabilitySchema>;

/**
 * Query schema for GET /api/v1/dashboard/overview?from&to&range&compare
 */
export const dashboardOverviewQuerySchema = z
  .object({
    from: z.string().optional().openapi({
      description: 'Start of window (inclusive ISO 8601 UTC timestamp or YYYY-MM-DD local date)',
      example: '2026-11-01T00:00:00Z',
    }),
    to: z.string().optional().openapi({
      description: 'End of window (inclusive ISO 8601 UTC timestamp or YYYY-MM-DD local date)',
      example: '2026-11-30T23:59:59Z',
    }),
    range: z.enum(['7D', '30D', '90D', '1Y', 'custom']).optional().openapi({
      description: 'Documented date range preset',
      example: '30D',
    }),
    compare: z
      .preprocess((val) => val === 'true' || val === true, z.boolean())
      .optional()
      .openapi({
        description:
          'Whether to compute comparison with immediately preceding period of equal duration',
        example: true,
      }),
  })
  .refine(
    (data) => {
      if (data.from && data.to) {
        return data.from <= data.to;
      }
      return true;
    },
    {
      message: 'from parameter cannot be greater than to parameter',
      path: ['from'],
    },
  )
  .openapi({
    description: 'Query parameters for the dashboard overview read model',
  });

export type DashboardOverviewQuery = z.infer<typeof dashboardOverviewQuerySchema>;

/**
 * Comparison delta between current and immediately preceding period of equal duration.
 */
export const metricComparisonSchema = z
  .object({
    state: z.enum(['available', 'no_baseline', 'not_requested']),
    previous_value: z.number().nullable(),
    change: z.number().nullable(),
    percentage_change: z.number().nullable(),
  })
  .openapi({
    description: 'Period-over-period comparison metrics',
  });

export type MetricComparison = z.infer<typeof metricComparisonSchema>;

/**
 * 1. Weight and BMI Card
 */
export const weightAndBmiCardSchema = z
  .object({
    availability: dashboardMetricAvailabilitySchema,
    latest_weight: z
      .object({
        value: z.number(),
        unit: z.literal('kg'),
        measured_at: utcTimestampSchema,
        local_date: localDateSchema,
        source: sourceReferenceSchema,
        is_estimate: z.boolean().default(false),
      })
      .nullable(),
    bmi: z
      .object({
        value: z.number().nullable(),
        unit: z.literal('kg/m²'),
        is_calculated: z.literal(true),
        height_cm_used: z.number().nullable(),
        profile_version_id: z.string().nullable(),
      })
      .nullable(),
    comparison: metricComparisonSchema.nullable(),
  })
  .openapi({
    description: 'Weight and historically correct calculated BMI card',
  });

export type WeightAndBmiCard = z.infer<typeof weightAndBmiCardSchema>;

/**
 * 2. Body Fat & Body Composition Card
 */
export const bodyCompositionCardSchema = z
  .object({
    availability: dashboardMetricAvailabilitySchema,
    latest: z
      .object({
        measured_at: utcTimestampSchema,
        local_date: localDateSchema,
        source: sourceReferenceSchema,
        is_estimate: z.boolean(),
        body_fat_pct: z.number().nullable(),
        muscle_mass_kg: z.number().nullable(),
        skeletal_muscle_pct: z.number().nullable(),
        body_water_pct: z.number().nullable(),
        bone_mass_kg: z.number().nullable(),
        visceral_fat_level: z.number().nullable(),
        bmr_kcal: z.number().nullable(),
        protein_pct: z.number().nullable(),
      })
      .nullable(),
    comparison: metricComparisonSchema.nullable(),
  })
  .openapi({
    description: 'Body fat and available body-composition metrics card',
  });

export type BodyCompositionCard = z.infer<typeof bodyCompositionCardSchema>;

/**
 * 3. Blood Pressure Card
 */
export const bloodPressureCardSchema = z
  .object({
    availability: dashboardMetricAvailabilitySchema,
    latest: z
      .object({
        systolic_mmhg: z.number(),
        diastolic_mmhg: z.number(),
        pulse_bpm: z.number().nullable(),
        measured_at: utcTimestampSchema,
        local_date: localDateSchema,
        source: sourceReferenceSchema,
        is_estimate: z.boolean().default(false),
      })
      .nullable(),
    seven_day_average: z
      .object({
        average_systolic_mmhg: z.number().nullable(),
        average_diastolic_mmhg: z.number().nullable(),
        average_pulse_bpm: z.number().nullable(),
        reading_count: z.number().int().min(0),
        is_calculated: z.literal(true),
      })
      .nullable(),
    comparison: metricComparisonSchema.nullable(),
  })
  .openapi({
    description: 'Blood pressure latest reading and 7-day average card',
  });

export type BloodPressureCard = z.infer<typeof bloodPressureCardSchema>;

/**
 * 4. Glucose Card
 */
export const glucoseCardSchema = z
  .object({
    availability: dashboardMetricAvailabilitySchema,
    latest: z
      .object({
        value_mg_dl: z.number(),
        original_value: z.number(),
        original_unit: z.enum(['mg_dl', 'mmol_l']),
        context: glucoseContextSchema,
        measured_at: utcTimestampSchema,
        local_date: localDateSchema,
        source: sourceReferenceSchema,
        is_estimate: z.boolean().default(false),
      })
      .nullable(),
    comparison: metricComparisonSchema.nullable(),
  })
  .openapi({
    description: 'Glucose latest reading and context card',
  });

export type GlucoseCard = z.infer<typeof glucoseCardSchema>;

/**
 * 5. Resting Heart Rate Card
 */
export const restingHeartRateCardSchema = z
  .object({
    availability: dashboardMetricAvailabilitySchema,
    latest: z
      .object({
        value: z.number(),
        unit: z.literal('bpm'),
        measured_at: utcTimestampSchema,
        local_date: localDateSchema,
        source: sourceReferenceSchema,
        is_estimate: z.boolean().default(false),
      })
      .nullable(),
    comparison: metricComparisonSchema.nullable(),
  })
  .openapi({
    description: 'Resting heart rate card',
  });

export type RestingHeartRateCard = z.infer<typeof restingHeartRateCardSchema>;

/**
 * 6. Steps Card
 */
export const stepsCardSchema = z
  .object({
    availability: dashboardMetricAvailabilitySchema,
    today: z
      .object({
        local_date: localDateSchema,
        total_steps: z.number().int().min(0).nullable(),
        goal: z.number().int().positive().nullable(),
        measured_at: utcTimestampSchema.nullable(),
        source: sourceReferenceSchema.nullable(),
      })
      .nullable(),
    comparison: metricComparisonSchema.nullable(),
  })
  .openapi({
    description: 'Steps today versus goal card',
  });

export type StepsCard = z.infer<typeof stepsCardSchema>;

/**
 * 7. Sleep Card
 */
export const sleepCardSchema = z
  .object({
    availability: dashboardMetricAvailabilitySchema,
    last_night: z
      .object({
        local_date: localDateSchema,
        start_at: utcTimestampSchema,
        end_at: utcTimestampSchema,
        total_sleep_minutes: z.number().int().min(0),
        awake_minutes: z.number().int().min(0),
        sleep_score: z.number().int().nullable(),
        source: sourceReferenceSchema,
        is_estimate: z.boolean(),
      })
      .nullable(),
    comparison: metricComparisonSchema.nullable(),
  })
  .openapi({
    description: 'Last night sleep card',
  });

export type SleepCard = z.infer<typeof sleepCardSchema>;

/**
 * 8. Exercise Card
 */
export const exerciseCardSchema = z
  .object({
    availability: dashboardMetricAvailabilitySchema,
    latest: z
      .object({
        id: uuidv7Schema,
        title: z.string().nullable(),
        exercise_type: z.string(),
        start_at: utcTimestampSchema,
        end_at: utcTimestampSchema,
        local_date: localDateSchema,
        duration_seconds: z.number().int().min(0),
        active_energy_kcal: z.number().nullable(),
        distance_m: z.number().nullable(),
        source: sourceReferenceSchema,
      })
      .nullable(),
    active_days_count: z.number().int().min(0),
    total_duration_minutes: z.number().int().min(0),
  })
  .openapi({
    description: 'Exercise activity card',
  });

export type ExerciseCard = z.infer<typeof exerciseCardSchema>;

/**
 * 9. SpO2 Card
 */
export const spo2CardSchema = z
  .object({
    availability: dashboardMetricAvailabilitySchema,
    latest: z
      .object({
        value: z.number(),
        unit: z.literal('%'),
        measured_at: utcTimestampSchema,
        local_date: localDateSchema,
        source: sourceReferenceSchema,
        is_estimate: z.boolean().default(false),
      })
      .nullable(),
  })
  .openapi({
    description: 'SpO2 blood oxygen saturation card',
  });

export type SpO2Card = z.infer<typeof spo2CardSchema>;

/**
 * 10. Nutrition Card (Scheduled for T-016/T-017; always unsupported in T-012)
 */
export const nutritionCardSchema = z
  .object({
    availability: z.literal('unsupported'),
    status_message: z.string(),
  })
  .openapi({
    description:
      'Nutrition placeholder card clearly identifying functionality is not yet available',
  });

export type NutritionCard = z.infer<typeof nutritionCardSchema>;

/**
 * Trend Points - preserve missing days as null, never zero-filled
 */
export const singleValueTrendPointSchema = z
  .object({
    date: localDateSchema,
    value: z.number().nullable(),
  })
  .openapi({
    description: 'Single metric trend observation where missing days remain null',
  });

export type SingleValueTrendPoint = z.infer<typeof singleValueTrendPointSchema>;

export const bpTrendPointSchema = z
  .object({
    date: localDateSchema,
    systolic_mmhg: z.number().nullable(),
    diastolic_mmhg: z.number().nullable(),
    pulse_bpm: z.number().nullable(),
  })
  .openapi({
    description: 'Paired blood pressure trend point where missing days remain null',
  });

export type BpTrendPoint = z.infer<typeof bpTrendPointSchema>;

export const weightTrendPointSchema = z
  .object({
    date: localDateSchema,
    weight_kg: z.number().nullable(),
    bmi: z.number().nullable(),
  })
  .openapi({
    description: 'Weight and historical BMI trend point where missing days remain null',
  });

export type WeightTrendPoint = z.infer<typeof weightTrendPointSchema>;

export const sleepStageTrendPointSchema = z
  .object({
    date: localDateSchema,
    awake_minutes: z.number().int().min(0).nullable(),
    light_minutes: z.number().int().min(0).nullable(),
    deep_minutes: z.number().int().min(0).nullable(),
    rem_minutes: z.number().int().min(0).nullable(),
    unknown_minutes: z.number().int().min(0).nullable(),
  })
  .openapi({
    description: 'Daily sleep stage duration breakdown where missing days remain null (FR-DASH-3)',
  });

export type SleepStageTrendPoint = z.infer<typeof sleepStageTrendPointSchema>;

export const exerciseTrendPointSchema = z
  .object({
    date: localDateSchema,
    duration_minutes: z.number().int().min(0).nullable(),
    calories_kcal: z.number().min(0).nullable(),
  })
  .openapi({
    description:
      'Daily exercise duration and calories trend point where missing days remain null (FR-DASH-3)',
  });

export type ExerciseTrendPoint = z.infer<typeof exerciseTrendPointSchema>;

export const dashboardTrendsSchema = z
  .object({
    weight: z.array(weightTrendPointSchema),
    blood_pressure: z.array(bpTrendPointSchema),
    glucose: z.array(singleValueTrendPointSchema),
    resting_heart_rate: z.array(singleValueTrendPointSchema),
    heart_rate: z.array(singleValueTrendPointSchema),
    steps: z.array(singleValueTrendPointSchema),
    sleep: z.array(singleValueTrendPointSchema),
    hrv: z.array(singleValueTrendPointSchema),
    distance: z.array(singleValueTrendPointSchema),
    floors: z.array(singleValueTrendPointSchema),
    sleep_stages: z.array(sleepStageTrendPointSchema),
    exercise: z.array(exerciseTrendPointSchema),
    spo2: z.array(singleValueTrendPointSchema),
  })
  .openapi({
    description: 'Daily trend series over requested window with explicit gaps for absent days',
  });

export type DashboardTrends = z.infer<typeof dashboardTrendsSchema>;

/**
 * 11. Recent Entries Item
 */
export const recentEntryItemSchema = z
  .object({
    id: z.string(),
    type: z.enum([
      'blood_pressure',
      'glucose',
      'body_composition',
      'resting_heart_rate',
      'steps',
      'spo2',
      'sleep',
      'exercise',
    ]),
    title: z.string(),
    value_display: z.string(),
    measured_at: utcTimestampSchema,
    local_date: localDateSchema,
    source: sourceReferenceSchema,
    is_estimate: z.boolean(),
  })
  .openapi({
    description: 'Chronological health record entry across all domains',
  });

export type RecentEntryItem = z.infer<typeof recentEntryItemSchema>;

/**
 * 12. Data Freshness Item
 */
export const sourceFreshnessItemSchema = z
  .object({
    source: dataSourceTypeSchema,
    display_name: z.string(),
    status: z.enum([
      'synced',
      'connected_no_sync',
      'never_connected',
      'permission_revoked',
      'active',
    ]),
    last_sync_at: utcTimestampSchema.nullable(),
    client_label: z.string().nullable(),
  })
  .openapi({
    description: 'Source sync freshness and permission telemetry',
  });

export type SourceFreshnessItem = z.infer<typeof sourceFreshnessItemSchema>;

/**
 * Full Dashboard Overview Response Contract
 */
export const dashboardOverviewResponseSchema = z
  .object({
    time_window: z.object({
      from: utcTimestampSchema,
      to: utcTimestampSchema,
      from_date: localDateSchema,
      to_date: localDateSchema,
      timezone: z.string(),
      range_preset: z.enum(['7D', '30D', '90D', '1Y', 'custom']),
      comparison_enabled: z.boolean(),
      previous_from: utcTimestampSchema.nullable(),
      previous_to: utcTimestampSchema.nullable(),
      previous_from_date: localDateSchema.nullable(),
      previous_to_date: localDateSchema.nullable(),
    }),
    cards: z.object({
      weight_and_bmi: weightAndBmiCardSchema,
      body_composition: bodyCompositionCardSchema,
      blood_pressure: bloodPressureCardSchema,
      glucose: glucoseCardSchema,
      resting_heart_rate: restingHeartRateCardSchema,
      steps: stepsCardSchema,
      sleep: sleepCardSchema,
      exercise: exerciseCardSchema,
      spo2: spo2CardSchema,
      nutrition: nutritionCardSchema,
    }),
    trends: dashboardTrendsSchema,
    recent_entries: z.array(recentEntryItemSchema),
    data_freshness: z.array(sourceFreshnessItemSchema),
  })
  .openapi({
    description: 'Complete dashboard overview response payload (API §6.9, UI §4.1)',
  });

export type DashboardOverviewResponse = z.infer<typeof dashboardOverviewResponseSchema>;
