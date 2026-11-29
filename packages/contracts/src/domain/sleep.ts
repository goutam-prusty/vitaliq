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

export const sleepStageEnumSchema = z.enum(['awake', 'light', 'deep', 'rem', 'unknown']).openapi({
  description: 'Hypnogram sleep stage classification',
  example: 'deep',
});

export type SleepStageEnum = z.infer<typeof sleepStageEnumSchema>;

export const sleepStageItemSchema = z
  .object({
    id: uuidv7Schema.optional(),
    stage: sleepStageEnumSchema,
    start_at: utcTimestampSchema.openapi({
      description: 'Start instant of the stage in UTC ISO 8601',
      example: '2026-11-28T22:30:00Z',
    }),
    end_at: utcTimestampSchema.openapi({
      description: 'End instant of the stage in UTC ISO 8601 (end_at > start_at)',
      example: '2026-11-28T23:15:00Z',
    }),
  })
  .strict()
  .refine((stage) => new Date(stage.end_at).getTime() > new Date(stage.start_at).getTime(), {
    message: 'Stage end_at must be strictly greater than start_at.',
    path: ['end_at'],
  })
  .openapi({
    description: 'Single hypnogram sleep stage interval',
  });

export type SleepStageItem = z.infer<typeof sleepStageItemSchema>;

export const sleepSessionCreateRequestSchema = z
  .object({
    start_at: utcTimestampSchema.openapi({
      description: 'Sleep onset instant in UTC ISO 8601',
      example: '2026-11-28T22:00:00Z',
    }),
    end_at: utcTimestampSchema.openapi({
      description: 'Wake-up instant in UTC ISO 8601 (end_at > start_at)',
      example: '2026-11-29T06:30:00Z',
    }),
    tz_offset_minutes: tzOffsetMinutesSchema,
    tz_id: tzIdSchema,
    local_date: localDateSchema.openapi({
      description: 'Calendar date of wake-up (DATABASE_DESIGN.md §3)',
      example: '2026-11-29',
    }),
    total_sleep_minutes: smallintSchema
      .refine((v) => v >= 0, 'total_sleep_minutes must be >= 0')
      .openapi({
        description: 'Total duration asleep in minutes',
        example: 450,
      }),
    awake_minutes: smallintSchema
      .refine((v) => v >= 0, 'awake_minutes must be >= 0')
      .openapi({
        description: 'Total duration awake during the session in minutes',
        example: 60,
      }),
    sleep_score: smallintSchema
      .min(0, 'sleep_score must be >= 0')
      .max(100, 'sleep_score must be <= 100')
      .nullable()
      .optional()
      .openapi({
        description: 'Optional vendor/device sleep score (0-100)',
        example: 85,
      }),
    stages: z.array(sleepStageItemSchema).default([]).optional().openapi({
      description: 'Optional array of embedded hypnogram stages',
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
  .refine((data) => new Date(data.end_at).getTime() > new Date(data.start_at).getTime(), {
    message: 'Session end_at must be strictly greater than start_at.',
    path: ['end_at'],
  })
  .refine(
    (data) =>
      validateLocalDateConsistency({
        measured_at: data.end_at, // Sleep sessions local_date is defined as wake-up date
        tz_offset_minutes: data.tz_offset_minutes,
        local_date: data.local_date,
      }),
    {
      message: 'local_date does not match wake-up instant (end_at) shifted by tz_offset_minutes.',
      path: ['local_date'],
    },
  )
  .refine(
    (data) => {
      if (!data.stages || data.stages.length === 0) return true;
      const sessionStart = new Date(data.start_at).getTime();
      const sessionEnd = new Date(data.end_at).getTime();
      return data.stages.every((st) => {
        const stageStart = new Date(st.start_at).getTime();
        const stageEnd = new Date(st.end_at).getTime();
        return stageStart >= sessionStart && stageEnd <= sessionEnd;
      });
    },
    {
      message: 'All sleep stages must lie within the parent session time boundaries.',
      path: ['stages'],
    },
  )
  .openapi({
    description: 'Create/idempotent update request body for sleep session',
  });

export type SleepSessionCreateRequest = z.infer<typeof sleepSessionCreateRequestSchema>;

export const sleepSessionResponseSchema = z
  .object({
    id: uuidv7Schema,
    version: z.number().int().min(1),
    start_at: utcTimestampSchema,
    end_at: utcTimestampSchema,
    tz_offset_minutes: tzOffsetMinutesSchema,
    tz_id: z.string().nullable(),
    local_date: localDateSchema,
    total_sleep_minutes: z.number().int().min(0),
    awake_minutes: z.number().int().min(0),
    sleep_score: z.number().int().nullable(),
    stages: z.array(sleepStageItemSchema),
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
    description: 'Stored sleep session representation with embedded stages',
  });

export type SleepSessionResponse = z.infer<typeof sleepSessionResponseSchema>;

export const sleepSessionListQuerySchema = z
  .object({
    from: utcTimestampSchema.optional(),
    to: utcTimestampSchema.optional(),
    local_date_from: localDateSchema.optional(),
    local_date_to: localDateSchema.optional(),
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50).optional(),
    include_deleted: z.coerce.boolean().default(false).optional(),
  })
  .openapi({
    description: 'Query parameters for listing sleep sessions',
  });

export type SleepSessionListQuery = z.infer<typeof sleepSessionListQuerySchema>;

export const sleepSessionCollectionResponseSchema = z
  .object({
    data: z.array(sleepSessionResponseSchema),
    page: pageEnvelopeSchema,
  })
  .openapi({
    description: 'Paginated sleep session collection envelope',
  });

export type SleepSessionCollectionResponse = z.infer<typeof sleepSessionCollectionResponseSchema>;
