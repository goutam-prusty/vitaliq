import { z } from 'zod';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import {
  uuidv7Schema,
  utcTimestampSchema,
  tzOffsetMinutesSchema,
  tzIdSchema,
  localDateSchema,
  smallintSchema,
  sourceReferenceSchema,
  recordStatusSchema,
} from '../common/primitives.ts';
import { paginationQuerySchema, createPaginatedResponseSchema } from '../common/pagination.ts';
import { validateLocalDateConsistency } from '../helpers/timeValidation.ts';

extendZodWithOpenApi(z);

export const BP_WARNING_MESSAGES = {
  systolic_below_plausible: 'Systolic blood pressure is below plausible threshold (50 mmHg).',
  systolic_above_plausible: 'Systolic blood pressure is above plausible threshold (300 mmHg).',
  diastolic_below_plausible: 'Diastolic blood pressure is below plausible threshold (30 mmHg).',
  diastolic_above_plausible: 'Diastolic blood pressure is above plausible threshold (200 mmHg).',
  pulse_above_plausible: 'Pulse rate is above plausible threshold (250 bpm).',
} as const;

/**
 * Evaluates FR-BP-3 soft plausible warnings for blood pressure readings.
 * Does not embed measurement values in messages.
 */
export function evaluateBloodPressureWarnings(params: {
  systolic_mmhg: number;
  diastolic_mmhg: number;
  pulse_bpm?: number | null;
}): string[] {
  const warnings: string[] = [];
  if (params.systolic_mmhg < 50) {
    warnings.push(BP_WARNING_MESSAGES.systolic_below_plausible);
  } else if (params.systolic_mmhg > 300) {
    warnings.push(BP_WARNING_MESSAGES.systolic_above_plausible);
  }

  if (params.diastolic_mmhg < 30) {
    warnings.push(BP_WARNING_MESSAGES.diastolic_below_plausible);
  } else if (params.diastolic_mmhg > 200) {
    warnings.push(BP_WARNING_MESSAGES.diastolic_above_plausible);
  }

  if (params.pulse_bpm !== undefined && params.pulse_bpm !== null && params.pulse_bpm > 250) {
    warnings.push(BP_WARNING_MESSAGES.pulse_above_plausible);
  }

  return warnings;
}

export const bloodPressureArmSchema = z.enum(['left', 'right', 'unknown']).openapi({
  description: 'Arm used for measurement',
  example: 'left',
});

export type BloodPressureArm = z.infer<typeof bloodPressureArmSchema>;

export const bloodPressurePositionSchema = z
  .enum(['sitting', 'standing', 'lying', 'unknown'])
  .openapi({
    description: 'Body position during measurement',
    example: 'sitting',
  });

export type BloodPressurePosition = z.infer<typeof bloodPressurePositionSchema>;

/**
 * Request body schema for PUT /api/v1/blood-pressure-readings/{id}.
 * Strict on writes (rejects unknown fields).
 */
export const bloodPressureCreateRequestSchema = z
  .object({
    systolic_mmhg: z
      .number()
      .int('systolic_mmhg must be an integer')
      .min(40, 'systolic_mmhg must be >= 40')
      .max(350, 'systolic_mmhg must be <= 350')
      .openapi({
        description: 'Systolic blood pressure in mmHg (40-350)',
        example: 120,
      }),
    diastolic_mmhg: z
      .number()
      .int('diastolic_mmhg must be an integer')
      .min(20, 'diastolic_mmhg must be >= 20')
      .max(250, 'diastolic_mmhg must be <= 250')
      .openapi({
        description: 'Diastolic blood pressure in mmHg (20-250)',
        example: 80,
      }),
    pulse_bpm: z
      .number()
      .int('pulse_bpm must be an integer')
      .min(20, 'pulse_bpm must be >= 20')
      .max(300, 'pulse_bpm must be <= 300')
      .nullable()
      .optional()
      .openapi({
        description: 'Optional pulse rate in beats per minute (20-300)',
        example: 72,
      }),
    measured_at: utcTimestampSchema,
    tz_offset_minutes: tzOffsetMinutesSchema,
    tz_id: tzIdSchema,
    local_date: localDateSchema,
    arm: bloodPressureArmSchema.default('unknown').optional(),
    body_position: bloodPressurePositionSchema.default('unknown').optional(),
    device_id: uuidv7Schema.nullable().optional(),
    session_id: uuidv7Schema.nullable().optional(),
    session_index: smallintSchema.nullable().optional(),
    notes: z.string().nullable().optional().openapi({
      description: 'Optional notes text',
      example: 'Measured after resting 5 minutes',
    }),
  })
  .strict()
  .refine((data) => data.systolic_mmhg > data.diastolic_mmhg, {
    message: 'Systolic must be greater than diastolic.',
    path: ['systolic_mmhg'],
  })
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
  .openapi({
    description: 'Create/idempotent update request body for blood pressure reading',
  });

export type BloodPressureCreateRequest = z.infer<typeof bloodPressureCreateRequestSchema>;

/**
 * Request body schema for PATCH /api/v1/blood-pressure-readings/{id}.
 * Requires base_version for optimistic concurrency control.
 * Strictly rejects unknown fields, empty patches, and partial time-field groups.
 */
export const bloodPressureUpdateRequestSchema = z
  .object({
    base_version: z
      .number()
      .int('base_version must be an integer')
      .min(1, 'base_version must be >= 1')
      .openapi({
        description: 'Expected current record version for optimistic concurrency control',
        example: 1,
      }),
    systolic_mmhg: z
      .number()
      .int('systolic_mmhg must be an integer')
      .min(40, 'systolic_mmhg must be >= 40')
      .max(350, 'systolic_mmhg must be <= 350')
      .optional()
      .openapi({
        description: 'Updated systolic blood pressure in mmHg (40-350)',
        example: 120,
      }),
    diastolic_mmhg: z
      .number()
      .int('diastolic_mmhg must be an integer')
      .min(20, 'diastolic_mmhg must be >= 20')
      .max(250, 'diastolic_mmhg must be <= 250')
      .optional()
      .openapi({
        description: 'Updated diastolic blood pressure in mmHg (20-250)',
        example: 80,
      }),
    pulse_bpm: z
      .number()
      .int('pulse_bpm must be an integer')
      .min(20, 'pulse_bpm must be >= 20')
      .max(300, 'pulse_bpm must be <= 300')
      .nullable()
      .optional()
      .openapi({
        description: 'Updated pulse rate in beats per minute (20-300)',
        example: 72,
      }),
    measured_at: utcTimestampSchema.optional(),
    tz_offset_minutes: tzOffsetMinutesSchema.optional(),
    tz_id: tzIdSchema,
    local_date: localDateSchema.optional(),
    arm: bloodPressureArmSchema.optional(),
    body_position: bloodPressurePositionSchema.optional(),
    device_id: uuidv7Schema.nullable().optional(),
    session_id: uuidv7Schema.nullable().optional(),
    session_index: smallintSchema.nullable().optional(),
    notes: z.string().nullable().optional().openapi({
      description: 'Updated notes text or null to clear',
      example: 'Updated measurement notes',
    }),
  })
  .strict()
  .refine(
    (data) => {
      const { base_version, ...rest } = data;
      return Object.keys(rest).length > 0;
    },
    {
      message: 'At least one field to update must be provided alongside base_version.',
    },
  )
  .refine(
    (data) => {
      const hasMeasuredAt = data.measured_at !== undefined;
      const hasOffset = data.tz_offset_minutes !== undefined;
      const hasLocalDate = data.local_date !== undefined;
      const count = (hasMeasuredAt ? 1 : 0) + (hasOffset ? 1 : 0) + (hasLocalDate ? 1 : 0);
      return count === 0 || count === 3;
    },
    {
      message: 'measured_at, tz_offset_minutes, and local_date must be updated together.',
      path: ['local_date'],
    },
  )
  .refine(
    (data) => {
      if (data.measured_at && data.tz_offset_minutes !== undefined && data.local_date) {
        return validateLocalDateConsistency({
          measured_at: data.measured_at,
          tz_offset_minutes: data.tz_offset_minutes,
          local_date: data.local_date,
        });
      }
      return true;
    },
    {
      message: 'local_date does not match measured_at shifted by tz_offset_minutes.',
      path: ['local_date'],
    },
  )
  .refine(
    (data) => {
      if (data.systolic_mmhg !== undefined && data.diastolic_mmhg !== undefined) {
        return data.systolic_mmhg > data.diastolic_mmhg;
      }
      return true;
    },
    {
      message: 'Systolic must be greater than diastolic.',
      path: ['systolic_mmhg'],
    },
  )
  .openapi({
    description:
      'Update request body for blood pressure reading (optimistic concurrency via base_version)',
  });

export type BloodPressureUpdateRequest = z.infer<typeof bloodPressureUpdateRequestSchema>;

/**
 * Stored representation schema for blood pressure reading.
 */
export const bloodPressureResponseSchema = z
  .object({
    id: uuidv7Schema,
    version: z.number().int().min(1).openapi({
      description: 'Record version for optimistic concurrency control (>= 1)',
      example: 1,
    }),
    source: sourceReferenceSchema,
    device: z.record(z.string(), z.unknown()).nullable().openapi({
      description: 'Associated physical device information (always present, nullable)',
    }),
    is_manual: z.boolean().openapi({
      description: 'True if reading was entered manually',
      example: true,
    }),
    status: recordStatusSchema,
    systolic_mmhg: z.number().int().min(40).max(350).openapi({
      description: 'Systolic blood pressure in mmHg',
      example: 120,
    }),
    diastolic_mmhg: z.number().int().min(20).max(250).openapi({
      description: 'Diastolic blood pressure in mmHg',
      example: 80,
    }),
    pulse_bpm: z.number().int().min(20).max(300).nullable().openapi({
      description: 'Pulse rate in bpm, or null if unrecorded',
      example: 72,
    }),
    measured_at: utcTimestampSchema,
    tz_offset_minutes: tzOffsetMinutesSchema,
    tz_id: z.string().nullable().openapi({
      description: 'IANA timezone identifier, or null if unknown',
      example: 'Asia/Kolkata',
    }),
    local_date: localDateSchema,
    arm: bloodPressureArmSchema,
    body_position: bloodPressurePositionSchema,
    session_id: uuidv7Schema.nullable().openapi({
      format: 'uuid',
      description: 'Session UUID if part of repeat readings',
    }),
    session_index: smallintSchema.nullable().openapi({
      description: 'Measurement index within session',
    }),
    notes: z.string().nullable().openapi({
      description: 'User notes or null',
    }),
    warnings: z.array(z.string()).default([]).openapi({
      description: 'Non-blocking soft warnings',
      example: [],
    }),
    created_at: utcTimestampSchema,
    updated_at: utcTimestampSchema,
    deleted_at: utcTimestampSchema.nullable().optional().openapi({
      format: 'date-time',
      description: 'Soft deletion timestamp for sync tombstones',
    }),
  })
  .openapi({
    description: 'Stored blood pressure reading resource',
  });

export type BloodPressureResponse = z.infer<typeof bloodPressureResponseSchema>;

/**
 * Query parameters for GET /api/v1/blood-pressure-readings.
 */
export const bloodPressureListQuerySchema = paginationQuerySchema.extend({
  from: utcTimestampSchema.optional(),
  to: utcTimestampSchema.optional(),
  session_id: uuidv7Schema.optional(),
  include_deleted: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((val) => val === true || val === 'true')
    .default(false)
    .optional()
    .openapi({
      description: 'Include soft-deleted records (tombstones)',
      default: false,
    }),
});

export type BloodPressureListQuery = z.infer<typeof bloodPressureListQuerySchema>;

/**
 * Paginated collection envelope for blood pressure readings.
 */
export const bloodPressureCollectionResponseSchema = createPaginatedResponseSchema(
  bloodPressureResponseSchema,
).openapi({
  description: 'Paginated collection of workspace blood pressure readings',
});

export type BloodPressureCollectionResponse = z.infer<typeof bloodPressureCollectionResponseSchema>;

/**
 * Query parameters for GET /api/v1/blood-pressure-readings/summary.
 */
export const bloodPressureSummaryQuerySchema = z
  .object({
    from: utcTimestampSchema.openapi({
      description: 'Start of measurement window (inclusive ISO 8601 UTC timestamp)',
      example: '2026-11-01T00:00:00Z',
    }),
    to: utcTimestampSchema.openapi({
      description: 'End of measurement window (exclusive ISO 8601 UTC timestamp)',
      example: '2026-11-29T00:00:00Z',
    }),
    group: z.enum(['day', 'session']).openapi({
      description: 'Grouping dimension: calendar day (local_date) or session_id',
      example: 'day',
    }),
  })
  .strict()
  .openapi({
    description: 'Query parameters for blood pressure summary aggregations',
  });

export type BloodPressureSummaryQuery = z.infer<typeof bloodPressureSummaryQuerySchema>;

/**
 * Single aggregated blood pressure summary data point.
 */
export const bloodPressureSummaryItemSchema = z
  .object({
    key: z.string().min(1).openapi({
      description:
        'Grouping identifier: local_date string (YYYY-MM-DD) for day grouping, or session UUID for session grouping',
      example: '2026-11-28',
    }),
    reading_count: z.number().int().min(1).openapi({
      description: 'Total number of readings aggregated into this group',
      example: 3,
    }),
    average_systolic_mmhg: z.number().openapi({
      description: 'Arithmetic mean of systolic blood pressure (mmHg)',
      example: 122.3,
    }),
    average_diastolic_mmhg: z.number().openapi({
      description: 'Arithmetic mean of diastolic blood pressure (mmHg)',
      example: 81.0,
    }),
    average_pulse_bpm: z.number().nullable().openapi({
      description:
        'Arithmetic mean of pulse rate (bpm), or null if no readings in the group recorded pulse',
      example: 70.5,
    }),
  })
  .openapi({
    description: 'Aggregated blood pressure summary data point',
  });

export type BloodPressureSummaryItem = z.infer<typeof bloodPressureSummaryItemSchema>;

/**
 * Response envelope for GET /api/v1/blood-pressure-readings/summary.
 */
export const bloodPressureSummaryResponseSchema = z
  .object({
    group: z.enum(['day', 'session']).openapi({
      description: 'Grouping dimension used for the summary',
      example: 'day',
    }),
    data: z.array(bloodPressureSummaryItemSchema).openapi({
      description: 'Aggregated blood pressure summary items',
    }),
  })
  .openapi({
    description: 'Blood pressure summary response payload',
  });

export type BloodPressureSummaryResponse = z.infer<typeof bloodPressureSummaryResponseSchema>;
