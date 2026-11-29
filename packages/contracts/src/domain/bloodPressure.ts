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
import { validateLocalDateConsistency } from '../helpers/timeValidation.ts';

extendZodWithOpenApi(z);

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
