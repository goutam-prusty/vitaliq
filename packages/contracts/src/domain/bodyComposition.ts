import { z } from 'zod';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import {
  uuidv7Schema,
  utcTimestampSchema,
  tzOffsetMinutesSchema,
  tzIdSchema,
  localDateSchema,
  dataSourceTypeSchema,
  sourceReferenceSchema,
  recordStatusSchema,
} from '../common/primitives.ts';
import { pageEnvelopeSchema } from '../common/pagination.ts';
import { validateLocalDateConsistency } from '../helpers/timeValidation.ts';

extendZodWithOpenApi(z);

export const BODY_COMPOSITION_METRIC_CODES = [
  'weight_kg',
  'bmi',
  'body_fat_pct',
  'muscle_mass_kg',
  'skeletal_muscle_pct',
  'body_water_pct',
  'bone_mass_kg',
  'visceral_fat_level',
  'bmr_kcal',
  'protein_pct',
] as const;

export const bodyCompositionMetricCodeSchema = z.enum(BODY_COMPOSITION_METRIC_CODES).openapi({
  description: 'Documented body composition metric code',
  example: 'weight_kg',
});

export type BodyCompositionMetricCode = z.infer<typeof bodyCompositionMetricCodeSchema>;

export const BODY_COMPOSITION_CANONICAL_UNITS: Record<BodyCompositionMetricCode, string> = {
  weight_kg: 'kg',
  bmi: 'kg_m2',
  body_fat_pct: 'percent',
  muscle_mass_kg: 'kg',
  skeletal_muscle_pct: 'percent',
  body_water_pct: 'percent',
  bone_mass_kg: 'kg',
  visceral_fat_level: 'level',
  bmr_kcal: 'kcal',
  protein_pct: 'percent',
};

export const bodyCompositionValueItemSchema = z
  .object({
    metric_code: bodyCompositionMetricCodeSchema,
    value: z.number().openapi({
      description: 'Numeric value for the body composition metric',
      example: 74.5,
    }),
    unit: z.string().min(1).openapi({
      description: 'Canonical unit for the specified metric code',
      example: 'kg',
    }),
  })
  .refine((item) => item.unit === BODY_COMPOSITION_CANONICAL_UNITS[item.metric_code], {
    message: 'Unit must match the canonical unit for the specified metric code.',
    path: ['unit'],
  })
  .openapi({
    description: 'Single body composition metric measurement value',
  });

export type BodyCompositionValueItem = z.infer<typeof bodyCompositionValueItemSchema>;

export const bodyCompositionMethodSchema = z.enum(['bia_scale', 'manual', 'imported']).openapi({
  description: 'Method by which the body composition was measured',
  example: 'bia_scale',
});

export type BodyCompositionMethod = z.infer<typeof bodyCompositionMethodSchema>;

export const bodyCompositionCreateRequestSchema = z
  .object({
    measured_at: utcTimestampSchema,
    tz_offset_minutes: tzOffsetMinutesSchema,
    tz_id: tzIdSchema,
    local_date: localDateSchema,
    method: bodyCompositionMethodSchema,
    is_estimate: z.boolean().default(true).optional().openapi({
      description: 'True if values represent algorithm/scale estimates (default true for BIA)',
      example: true,
    }),
    algorithm_id: z.string().nullable().optional().openapi({
      description: 'Scale algorithm identifier (required for bia_scale)',
      example: 'doctor360-calc',
    }),
    algorithm_version: z.string().nullable().optional().openapi({
      description: 'Version string of calculation algorithm (required for bia_scale)',
      example: '1.0.0',
    }),
    protocol_version: z.string().nullable().optional().openapi({
      description: 'Hardware communication protocol version (required for bia_scale)',
      example: '1.0',
    }),
    input_snapshot: z
      .record(z.string(), z.unknown())
      .default({})
      .openapi({
        description: 'Immutable snapshot of user profile and hardware inputs at measurement time',
        example: { height_cm: 175.0, age_years: 32, sex: 'male' },
      }),
    values: z
      .array(bodyCompositionValueItemSchema)
      .min(1, 'At least one metric value must be provided')
      .openapi({
        description: 'Array of metric values measured in this weigh-in event',
      }),
    device_id: uuidv7Schema.nullable().optional(),
    source_id: uuidv7Schema.optional(),
    source: dataSourceTypeSchema.optional(),
    data_origin: z.string().nullable().optional(),
    external_id: z.string().nullable().optional(),
    recording_method: z
      .enum(['manual', 'automatic', 'actively_recorded', 'unknown'])
      .nullable()
      .optional(),
  })
  .strict()
  .refine(
    (data) =>
      validateLocalDateConsistency({
        measured_at: data.measured_at,
        tz_offset_minutes: data.tz_offset_minutes,
        local_date: data.local_date,
      }),
    {
      message: 'local_date does not match measured_at shifted by tz_offset_minutes.',
      path: ['local_date'],
    },
  )
  .refine(
    (data) => {
      if (data.method === 'bia_scale') {
        return (
          typeof data.algorithm_id === 'string' &&
          data.algorithm_id.trim().length > 0 &&
          typeof data.algorithm_version === 'string' &&
          data.algorithm_version.trim().length > 0 &&
          typeof data.protocol_version === 'string' &&
          data.protocol_version.trim().length > 0
        );
      }
      return true;
    },
    {
      message:
        'algorithm_id, algorithm_version, and protocol_version are required when method is bia_scale.',
      path: ['algorithm_id'],
    },
  )
  .refine(
    (data) => {
      if (data.method === 'bia_scale') {
        return (
          typeof data.input_snapshot === 'object' &&
          data.input_snapshot !== null &&
          Object.keys(data.input_snapshot).length > 0
        );
      }
      return true;
    },
    {
      message: 'A non-empty input_snapshot is required when method is bia_scale.',
      path: ['input_snapshot'],
    },
  )
  .openapi({
    description: 'Create request for body composition measurement event',
  });

export type BodyCompositionCreateRequest = z.infer<typeof bodyCompositionCreateRequestSchema>;

export const bodyCompositionResponseSchema = z
  .object({
    id: uuidv7Schema,
    version: z.number().int().min(1),
    measured_at: utcTimestampSchema,
    tz_offset_minutes: tzOffsetMinutesSchema,
    tz_id: z.string().nullable(),
    local_date: localDateSchema,
    method: bodyCompositionMethodSchema,
    is_estimate: z.boolean(),
    algorithm_id: z.string().nullable(),
    algorithm_version: z.string().nullable(),
    protocol_version: z.string().nullable(),
    input_snapshot: z.record(z.string(), z.unknown()),
    recalculated_from: uuidv7Schema.nullable(),
    values: z.array(bodyCompositionValueItemSchema),
    source: sourceReferenceSchema,
    device: z.record(z.string(), z.unknown()).nullable(),
    data_origin: z.string().nullable(),
    external_id: z.string().nullable(),
    recording_method: z.string().nullable(),
    status: recordStatusSchema,
    created_at: utcTimestampSchema,
    updated_at: utcTimestampSchema,
    deleted_at: utcTimestampSchema.nullable(),
  })
  .openapi({
    description: 'Stored body composition measurement representation',
  });

export type BodyCompositionResponse = z.infer<typeof bodyCompositionResponseSchema>;

export const bodyCompositionListQuerySchema = z
  .object({
    from: utcTimestampSchema.optional(),
    to: utcTimestampSchema.optional(),
    local_date_from: localDateSchema.optional(),
    local_date_to: localDateSchema.optional(),
    method: bodyCompositionMethodSchema.optional(),
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50).optional(),
    include_deleted: z.coerce.boolean().default(false).optional(),
  })
  .openapi({
    description: 'Query filters for listing body composition measurements',
  });

export type BodyCompositionListQuery = z.infer<typeof bodyCompositionListQuerySchema>;

export const bodyCompositionCollectionResponseSchema = z
  .object({
    data: z.array(bodyCompositionResponseSchema),
    page: pageEnvelopeSchema,
  })
  .openapi({
    description: 'Paginated body composition collection envelope',
  });

export type BodyCompositionCollectionResponse = z.infer<
  typeof bodyCompositionCollectionResponseSchema
>;
