import { z } from 'zod';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import {
  uuidv7Schema,
  smallintSchema,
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

export const exerciseSessionCreateRequestSchema = z
  .object({
    exercise_type: z.string().min(1, 'exercise_type cannot be empty').openapi({
      description: 'Normalized exercise activity identifier (e.g. running, cycling, walking)',
      example: 'running',
    }),
    title: z.string().nullable().optional().openapi({
      description: 'User-specified or device-recorded session title',
      example: 'Morning Jog in Park',
    }),
    start_at: utcTimestampSchema.openapi({
      description: 'Session start instant in UTC ISO 8601',
      example: '2026-11-28T06:00:00Z',
    }),
    end_at: utcTimestampSchema.openapi({
      description: 'Session end instant in UTC ISO 8601 (end_at >= start_at)',
      example: '2026-11-28T06:45:00Z',
    }),
    tz_offset_minutes: tzOffsetMinutesSchema,
    tz_id: tzIdSchema,
    local_date: localDateSchema,
    duration_seconds: z
      .number()
      .int('duration_seconds must be an integer')
      .min(0, 'duration_seconds must be >= 0')
      .openapi({
        description: 'Active workout duration in seconds',
        example: 2700,
      }),
    active_energy_kcal: z.number().min(0).nullable().optional().openapi({
      description: 'Active energy burned in kilocalories (null if not tracked)',
      example: 320.5,
    }),
    distance_m: z.number().min(0).nullable().optional().openapi({
      description: 'Distance covered in meters (null if not tracked)',
      example: 5200.0,
    }),
    avg_heart_rate_bpm: smallintSchema
      .min(20, 'avg_heart_rate_bpm must be >= 20')
      .max(300, 'avg_heart_rate_bpm must be <= 300')
      .nullable()
      .optional()
      .openapi({
        description: 'Average heart rate during session (null if not tracked)',
        example: 142,
      }),
    max_heart_rate_bpm: smallintSchema
      .min(20, 'max_heart_rate_bpm must be >= 20')
      .max(300, 'max_heart_rate_bpm must be <= 300')
      .nullable()
      .optional()
      .openapi({
        description: 'Maximum heart rate reached during session (null if not tracked)',
        example: 168,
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
  .refine((data) => new Date(data.end_at).getTime() >= new Date(data.start_at).getTime(), {
    message: 'end_at must be greater than or equal to start_at.',
    path: ['end_at'],
  })
  .refine(
    (data) =>
      validateLocalDateConsistency({
        measured_at: data.start_at,
        tz_offset_minutes: data.tz_offset_minutes,
        local_date: data.local_date,
      }),
    {
      message: 'local_date does not match start_at shifted by tz_offset_minutes.',
      path: ['local_date'],
    },
  )
  .refine(
    (data) => {
      if (
        data.avg_heart_rate_bpm !== undefined &&
        data.avg_heart_rate_bpm !== null &&
        data.max_heart_rate_bpm !== undefined &&
        data.max_heart_rate_bpm !== null
      ) {
        return data.max_heart_rate_bpm >= data.avg_heart_rate_bpm;
      }
      return true;
    },
    {
      message: 'max_heart_rate_bpm must be greater than or equal to avg_heart_rate_bpm.',
      path: ['max_heart_rate_bpm'],
    },
  )
  .openapi({
    description: 'Create/idempotent update request body for exercise session',
  });

export type ExerciseSessionCreateRequest = z.infer<typeof exerciseSessionCreateRequestSchema>;

export const exerciseSessionResponseSchema = z
  .object({
    id: uuidv7Schema,
    version: z.number().int().min(1),
    exercise_type: z.string(),
    title: z.string().nullable(),
    start_at: utcTimestampSchema,
    end_at: utcTimestampSchema,
    tz_offset_minutes: tzOffsetMinutesSchema,
    tz_id: z.string().nullable(),
    local_date: localDateSchema,
    duration_seconds: z.number().int(),
    active_energy_kcal: z.number().nullable(),
    distance_m: z.number().nullable(),
    avg_heart_rate_bpm: z.number().nullable(),
    max_heart_rate_bpm: z.number().nullable(),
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
    description: 'Stored exercise session representation',
  });

export type ExerciseSessionResponse = z.infer<typeof exerciseSessionResponseSchema>;

export const exerciseSessionListQuerySchema = z
  .object({
    from: utcTimestampSchema.optional(),
    to: utcTimestampSchema.optional(),
    exercise_type: z.string().optional(),
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50).optional(),
    include_deleted: z.coerce.boolean().default(false).optional(),
  })
  .openapi({
    description: 'Query parameters for listing exercise sessions',
  });

export type ExerciseSessionListQuery = z.infer<typeof exerciseSessionListQuerySchema>;

export const exerciseSessionCollectionResponseSchema = z
  .object({
    data: z.array(exerciseSessionResponseSchema),
    page: pageEnvelopeSchema,
  })
  .openapi({
    description: 'Paginated exercise session collection envelope',
  });

export type ExerciseSessionCollectionResponse = z.infer<
  typeof exerciseSessionCollectionResponseSchema
>;
