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

export const GLUCOSE_CONVERSION_FACTOR = 18.0156;

/**
 * Converts blood glucose from mmol/L to canonical mg/dL using the documented factor 18.0156
 * and standard half-up rounding to 2 decimal places.
 */
export function convertMmolToMgDl(mmol: number): number {
  return Math.round(mmol * GLUCOSE_CONVERSION_FACTOR * 100) / 100;
}

export const glucoseUnitSchema = z.enum(['mg_dl', 'mmol_l']).openapi({
  description: 'Unit of blood glucose measurement',
  example: 'mg_dl',
});

export type GlucoseUnit = z.infer<typeof glucoseUnitSchema>;

export const glucoseContextSchema = z
  .enum(['fasting', 'before_meal', 'after_meal', 'random', 'bedtime', 'other'])
  .openapi({
    description: 'Physiological context of glucose measurement',
    example: 'fasting',
  });

export type GlucoseContext = z.infer<typeof glucoseContextSchema>;

/**
 * Checks whether a number conforms to PostgreSQL numeric(6,2):
 * positive, <= 9999.99, and at most two decimal digits.
 */
function isValidNumeric62(val: number): boolean {
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0 || val > 9999.99) {
    return false;
  }
  return Math.abs(val * 100 - Math.round(val * 100)) < 1e-6;
}

/**
 * Request body schema for PUT /api/v1/glucose-readings/{id}.
 * Strict on writes (rejects unknown fields).
 */
export const glucoseCreateRequestSchema = z
  .object({
    original_value: z
      .number()
      .refine(
        (val) => isValidNumeric62(val),
        'original_value must be positive, <= 9999.99, with at most 2 decimal places (numeric(6,2))',
      )
      .openapi({
        description: 'Original entered value at entered precision (numeric(6,2))',
        example: 95.0,
      }),
    original_unit: glucoseUnitSchema,
    value_mg_dl: z
      .number()
      .refine(
        (val) => isValidNumeric62(val),
        'value_mg_dl must be positive, <= 9999.99, with at most 2 decimal places',
      )
      .nullable()
      .optional()
      .openapi({
        description:
          'Optional client-supplied canonical value in mg/dL (validated against server conversion within 0.05 mg/dL)',
        example: 95.0,
      }),
    measured_at: utcTimestampSchema,
    tz_offset_minutes: tzOffsetMinutesSchema,
    tz_id: tzIdSchema,
    local_date: localDateSchema,
    context: glucoseContextSchema,
    minutes_after_meal: smallintSchema.nullable().optional().openapi({
      description: 'Minutes elapsed after meal (only permitted when context is after_meal)',
      example: 120,
    }),
    device_id: uuidv7Schema.nullable().optional(),
    notes: z.string().nullable().optional().openapi({
      description: 'Optional notes text',
      example: 'Fasting 10 hours',
    }),
  })
  .strict()
  .refine(
    (data) => {
      if (data.context !== 'after_meal') {
        return data.minutes_after_meal === undefined || data.minutes_after_meal === null;
      }
      return true;
    },
    {
      message: "minutes_after_meal is only permitted when context is 'after_meal'.",
      path: ['minutes_after_meal'],
    },
  )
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
    description: 'Create/idempotent update request body for glucose reading',
  });

export type GlucoseCreateRequest = z.infer<typeof glucoseCreateRequestSchema>;

/**
 * Request body schema for PATCH /api/v1/glucose-readings/{id}.
 * Requires base_version for optimistic concurrency control.
 * Strictly rejects unknown fields, empty patches, and partial time-field groups.
 */
export const glucoseUpdateRequestSchema = z
  .object({
    base_version: z
      .number()
      .int('base_version must be an integer')
      .min(1, 'base_version must be >= 1')
      .openapi({
        description: 'Expected current record version for optimistic concurrency control',
        example: 1,
      }),
    original_value: z
      .number()
      .refine(
        (val) => isValidNumeric62(val),
        'original_value must be positive, <= 9999.99, with at most 2 decimal places (numeric(6,2))',
      )
      .optional()
      .openapi({
        description: 'Updated original entered value at entered precision',
        example: 95.0,
      }),
    original_unit: glucoseUnitSchema.optional(),
    value_mg_dl: z
      .number()
      .refine(
        (val) => isValidNumeric62(val),
        'value_mg_dl must be positive, <= 9999.99, with at most 2 decimal places',
      )
      .nullable()
      .optional()
      .openapi({
        description:
          'Optional client-supplied canonical value in mg/dL (validated against server conversion within 0.05 mg/dL)',
        example: 95.0,
      }),
    measured_at: utcTimestampSchema.optional(),
    tz_offset_minutes: tzOffsetMinutesSchema.optional(),
    tz_id: tzIdSchema,
    local_date: localDateSchema.optional(),
    context: glucoseContextSchema.optional(),
    minutes_after_meal: smallintSchema.nullable().optional().openapi({
      description: 'Minutes elapsed after meal (only permitted when context is after_meal)',
      example: 120,
    }),
    device_id: uuidv7Schema.nullable().optional(),
    notes: z.string().nullable().optional().openapi({
      description: 'Updated notes text or null to clear',
      example: 'Updated notes',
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
      if (data.context !== undefined && data.context !== 'after_meal') {
        return data.minutes_after_meal === undefined || data.minutes_after_meal === null;
      }
      return true;
    },
    {
      message: "minutes_after_meal is only permitted when context is 'after_meal'.",
      path: ['minutes_after_meal'],
    },
  )
  .openapi({
    description:
      'Update request body for glucose reading (optimistic concurrency via base_version)',
  });

export type GlucoseUpdateRequest = z.infer<typeof glucoseUpdateRequestSchema>;

/**
 * Stored representation schema for glucose reading.
 */
export const glucoseResponseSchema = z
  .object({
    id: uuidv7Schema,
    version: z.number().int().min(1).openapi({
      description: 'Record version for optimistic concurrency control (>= 1)',
      example: 1,
    }),
    original_value: z.number().positive().openapi({
      description: 'Original entered measurement value',
      example: 95.0,
    }),
    original_unit: glucoseUnitSchema,
    value_mg_dl: z.number().min(10).max(1500).openapi({
      description: 'Server-computed canonical value in mg/dL (10-1500)',
      example: 95.0,
    }),
    conversion_factor: z.number().openapi({
      description:
        'Conversion factor stored (18.0156 when converted from mmol/L, 1.00000 otherwise)',
      example: 1.0,
    }),
    source: sourceReferenceSchema,
    device: z.record(z.string(), z.unknown()).nullable().openapi({
      description: 'Associated physical device information (always present, nullable)',
    }),
    status: recordStatusSchema,
    measured_at: utcTimestampSchema,
    tz_offset_minutes: tzOffsetMinutesSchema,
    tz_id: z.string().nullable().openapi({
      description: 'IANA timezone identifier, or null if unknown',
      example: 'Asia/Kolkata',
    }),
    local_date: localDateSchema,
    context: glucoseContextSchema,
    minutes_after_meal: smallintSchema.nullable().openapi({
      description: 'Minutes after meal, or null',
      example: 120,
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
    description: 'Stored glucose reading resource',
  });

export type GlucoseResponse = z.infer<typeof glucoseResponseSchema>;

/**
 * Query parameters for GET /api/v1/glucose-readings.
 */
export const glucoseListQuerySchema = paginationQuerySchema.extend({
  from: utcTimestampSchema.optional(),
  to: utcTimestampSchema.optional(),
  context: glucoseContextSchema.optional(),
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

export type GlucoseListQuery = z.infer<typeof glucoseListQuerySchema>;

/**
 * Paginated collection envelope for glucose readings.
 */
export const glucoseCollectionResponseSchema = createPaginatedResponseSchema(
  glucoseResponseSchema,
).openapi({
  description: 'Paginated collection of workspace glucose readings',
});

export type GlucoseCollectionResponse = z.infer<typeof glucoseCollectionResponseSchema>;
