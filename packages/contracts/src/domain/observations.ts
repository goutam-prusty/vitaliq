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

export const observationRecordingMethodSchema = z
  .enum(['manual', 'automatic', 'actively_recorded', 'unknown'])
  .openapi({
    description: 'Method by which the observation was recorded',
    example: 'automatic',
  });

export type ObservationRecordingMethod = z.infer<typeof observationRecordingMethodSchema>;

export const observationItemSchema = z
  .object({
    id: uuidv7Schema.optional(),
    metric_code: z.string().min(1).openapi({
      description: 'Canonical metric definition code',
      example: 'steps',
    }),
    value_numeric: z.number().openapi({
      description: 'Metric value expressed in canonical unit',
      example: 1250,
    }),
    unit: z.string().optional().openapi({
      description: 'Optional unit; if provided, must match metric canonical unit',
      example: 'count',
    }),
    original_value: z.number().nullable().optional().openapi({
      description: 'Original recorded value before conversion, if applicable',
      example: 1250,
    }),
    original_unit: z.string().nullable().optional().openapi({
      description: 'Original unit of measurement before canonical conversion',
      example: 'count',
    }),
    start_at: utcTimestampSchema.openapi({
      description: 'Start instant in UTC ISO 8601 (for point samples, start_at == end_at)',
      example: '2026-11-28T08:00:00Z',
    }),
    end_at: utcTimestampSchema.openapi({
      description: 'End instant in UTC ISO 8601 (end_at >= start_at)',
      example: '2026-11-28T09:00:00Z',
    }),
    tz_offset_minutes: tzOffsetMinutesSchema,
    tz_id: tzIdSchema,
    local_date: localDateSchema,
    source_id: uuidv7Schema.optional(),
    source: dataSourceTypeSchema.optional(),
    device_id: uuidv7Schema.nullable().optional(),
    data_origin: z.string().nullable().optional().openapi({
      description: 'Originating application package or device identifier',
      example: 'com.sec.android.app.shealth',
    }),
    external_id: z.string().nullable().optional().openapi({
      description: 'External identifier from source system (Health Connect / Samsung Health)',
      example: 'hc-step-9982',
    }),
    external_updated_at: utcTimestampSchema.nullable().optional(),
    recording_method: observationRecordingMethodSchema.nullable().optional(),
    dedupe_key: z.string().nullable().optional(),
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
  .openapi({
    description: 'Single observation item for batch submission',
  });

export type ObservationItem = z.infer<typeof observationItemSchema>;

export const observationBatchRequestSchema = z
  .object({
    items: z
      .array(observationItemSchema)
      .min(1, 'Batch must contain at least 1 item')
      .max(500, 'Batch exceeds maximum limit of 500 items')
      .openapi({
        description: 'List of observation items to ingest (1 to 500 items)',
      }),
  })
  .strict()
  .openapi({
    description: 'Observation batch ingestion request body',
  });

export type ObservationBatchRequest = z.infer<typeof observationBatchRequestSchema>;

export const observationBatchResultItemSchema = z
  .object({
    id: uuidv7Schema,
    metric_code: z.string().openapi({ description: 'Metric definition code' }),
    status: z.enum(['applied', 'duplicate']).openapi({
      description: 'Ingestion outcome: applied for new rows, duplicate for dedupe hits',
    }),
    dedupe_key: z.string().openapi({
      description: 'Deterministic deduplication key evaluated for this item',
    }),
  })
  .openapi({
    description: 'Per-item result of observation batch ingestion',
  });

export type ObservationBatchResultItem = z.infer<typeof observationBatchResultItemSchema>;

export const observationBatchResponseSchema = z
  .object({
    inserted_count: z.number().int().min(0).openapi({
      description: 'Number of newly created observations',
    }),
    duplicate_count: z.number().int().min(0).openapi({
      description: 'Number of observations identified as duplicate and skipped',
    }),
    results: z.array(observationBatchResultItemSchema).openapi({
      description: 'Individual per-item processing outcomes',
    }),
  })
  .openapi({
    description: 'Observation batch ingestion response summary',
  });

export type ObservationBatchResponse = z.infer<typeof observationBatchResponseSchema>;

export const observationResponseSchema = z
  .object({
    id: uuidv7Schema,
    version: z.number().int().min(1).openapi({
      description: 'Record version for optimistic concurrency control',
    }),
    metric_code: z.string().openapi({ description: 'Canonical metric code' }),
    value_numeric: z.number().openapi({ description: 'Canonical numeric value' }),
    original_value: z.number().nullable().openapi({ description: 'Original value if converted' }),
    original_unit: z.string().nullable().openapi({ description: 'Original unit if converted' }),
    start_at: utcTimestampSchema,
    end_at: utcTimestampSchema,
    tz_offset_minutes: tzOffsetMinutesSchema,
    tz_id: z.string().nullable(),
    local_date: localDateSchema,
    source: sourceReferenceSchema,
    device: z.record(z.string(), z.unknown()).nullable(),
    data_origin: z.string().nullable(),
    external_id: z.string().nullable(),
    recording_method: z.string().nullable(),
    status: recordStatusSchema,
    created_at: utcTimestampSchema,
    updated_at: utcTimestampSchema,
  })
  .openapi({
    description: 'Stored observation representation',
  });

export type ObservationResponse = z.infer<typeof observationResponseSchema>;

export const observationGroupIntervalSchema = z
  .enum(['none', 'hour', 'day', 'week', 'month'])
  .openapi({
    description: 'Aggregation interval dimension',
    example: 'day',
  });

export type ObservationGroupInterval = z.infer<typeof observationGroupIntervalSchema>;

export const observationListQuerySchema = z
  .object({
    metric: z.string().min(1).openapi({
      description: 'Canonical metric code to query',
      example: 'steps',
    }),
    from: utcTimestampSchema.optional().openapi({
      description: 'Start of query time window (inclusive)',
    }),
    to: utcTimestampSchema.optional().openapi({
      description: 'End of query time window (exclusive)',
    }),
    group: observationGroupIntervalSchema.default('none').optional(),
    cursor: z.string().optional().openapi({
      description: 'Pagination cursor for keyset pagination (when group=none)',
    }),
    limit: z.coerce.number().int().min(1).max(200).default(50).optional(),
  })
  .openapi({
    description: 'Query parameters for observations collection or aggregation',
  });

export type ObservationListQuery = z.infer<typeof observationListQuerySchema>;

export const observationAggregateItemSchema = z
  .object({
    bucket: z.string().min(1).openapi({
      description: 'Bucket identifier (hour ISO timestamp or local date)',
      example: '2026-11-28',
    }),
    value: z.number().openapi({
      description: 'Aggregated numeric metric value',
      example: 8450,
    }),
    count: z.number().int().min(1).openapi({
      description: 'Count of contributing observation rows',
      example: 12,
    }),
  })
  .openapi({
    description: 'Aggregated time-series bucket data point',
  });

export type ObservationAggregateItem = z.infer<typeof observationAggregateItemSchema>;

export const observationAggregateResponseSchema = z
  .object({
    metric: z.string().openapi({ description: 'Metric code' }),
    unit: z.string().openapi({ description: 'Canonical unit' }),
    aggregation: z
      .enum(['sum', 'avg', 'latest'])
      .openapi({ description: 'Aggregation rule applied' }),
    group: z.enum(['hour', 'day', 'week', 'month']).openapi({ description: 'Grouping interval' }),
    data: z.array(observationAggregateItemSchema).openapi({
      description:
        'Aggregated data points (missing intervals are strictly absent, never zero-filled)',
    }),
  })
  .openapi({
    description: 'Time-series aggregation response envelope for observations',
  });

export type ObservationAggregateResponse = z.infer<typeof observationAggregateResponseSchema>;

export const observationCollectionResponseSchema = z
  .object({
    data: z.array(observationResponseSchema).openapi({
      description: 'List of stored observations matching query criteria',
    }),
    page: pageEnvelopeSchema.optional(),
  })
  .openapi({
    description: 'Observation collection response envelope',
  });

export type ObservationCollectionResponse = z.infer<typeof observationCollectionResponseSchema>;
