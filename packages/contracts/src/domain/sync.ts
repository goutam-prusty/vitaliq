import { z } from 'zod';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import { uuidv7Schema, utcTimestampSchema } from '../common/primitives.ts';
import { problemDetailsSchema } from '../common/errors.ts';

extendZodWithOpenApi(z);

/**
 * Supported client platforms for sync.
 */
export const syncPlatformSchema = z.enum(['android', 'web']).openapi({
  description: 'Sync client platform identifier',
  example: 'android',
});

export type SyncPlatform = z.infer<typeof syncPlatformSchema>;

/**
 * Supported entity types for mobile outbox sync operations.
 */
export const syncEntityTypeSchema = z
  .enum([
    'blood_pressure_reading',
    'glucose_reading',
    'body_composition_measurement',
    'sleep_session',
    'exercise_session',
    'observation',
  ])
  .openapi({
    description: 'Syncable domain entity type identifier',
    example: 'blood_pressure_reading',
  });

export type SyncEntityType = z.infer<typeof syncEntityTypeSchema>;

/**
 * Sync operation action types.
 */
export const syncOpTypeSchema = z.enum(['upsert', 'delete']).openapi({
  description: 'Sync mutation operation type',
  example: 'upsert',
});

export type SyncOpType = z.infer<typeof syncOpTypeSchema>;

// ==========================================
// 1. Client Registration
// ==========================================

export const syncRegisterRequestSchema = z
  .object({
    client_id: z.string().uuid().openapi({
      description: 'Client-generated UUID identifying this app installation',
      example: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001',
    }),
    platform: syncPlatformSchema,
    label: z.string().min(1).max(255).openapi({
      description: 'Human-readable client device label',
      example: 'Pixel 8 Pro',
    }),
    app_version: z.string().min(1).max(50).openapi({
      description: 'Client application semantic version',
      example: '1.0.0',
    }),
  })
  .openapi({
    description: 'Sync client registration payload',
  });

export type SyncRegisterRequest = z.infer<typeof syncRegisterRequestSchema>;

export const syncRegisterResponseSchema = z
  .object({
    server_time: utcTimestampSchema.openapi({
      description: 'Current server time in UTC ISO 8601',
      example: '2026-11-29T21:00:00Z',
    }),
    min_supported_version: z.string().openapi({
      description: 'Minimum supported mobile app version',
      example: '1.0.0',
    }),
  })
  .openapi({
    description: 'Sync client registration confirmation',
  });

export type SyncRegisterResponse = z.infer<typeof syncRegisterResponseSchema>;

// ==========================================
// 2. Sync Push Batch
// ==========================================

export const syncPushOpSchema = z
  .object({
    client_op_id: z.string().uuid().openapi({
      description: 'Client-generated UUIDv7 uniquely identifying this outbox operation',
      example: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0010',
    }),
    entity_type: syncEntityTypeSchema,
    entity_id: z.string().uuid().openapi({
      description: 'Entity UUID being upserted or deleted',
      example: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0020',
    }),
    op: syncOpTypeSchema,
    base_version: z
      .number()
      .int()
      .positive()
      .nullable()
      .optional()
      .openapi({
        description: 'Client base version for concurrency check on updates (null on create)',
        example: 1,
      }),
    client_created_at: z
      .string()
      .optional()
      .openapi({
        description: 'Timestamp when the client outbox queued this operation',
        example: '2026-11-29T20:59:00Z',
      }),
    data: z
      .record(z.string(), z.unknown())
      .nullable()
      .optional()
      .openapi({
        description: 'Entity payload matching the domain REST schema (required for upsert, omitted for delete)',
      }),
  })
  .openapi({
    description: 'Single atomic outbox operation within a push batch',
  });

export type SyncPushOp = z.infer<typeof syncPushOpSchema>;

export const syncPushRequestSchema = z
  .object({
    client_id: z.string().uuid().openapi({
      description: 'Registered client UUID originating this batch',
      example: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001',
    }),
    ops: z
      .array(syncPushOpSchema)
      .max(200, 'Batch size cannot exceed 200 operations')
      .openapi({
        description: 'Ordered sequence of up to 200 outbox operations',
      }),
  })
  .openapi({
    description: 'Batch sync push request payload',
  });

export type SyncPushRequest = z.infer<typeof syncPushRequestSchema>;

export const syncPushResultAppliedSchema = z
  .object({
    client_op_id: z.string().uuid().openapi({
      description: 'Client operation ID that was successfully applied',
      example: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0010',
    }),
    status: z.literal('applied'),
    entity_version: z.number().int().openapi({
      description: 'New server entity version',
      example: 1,
    }),
    seq: z.union([z.number(), z.string()]).openapi({
      description: 'Assigned monotonic sequence number in sync_changes',
      example: 10231,
    }),
  })
  .openapi({
    description: 'Operation applied outcome',
  });

export const syncPushResultDuplicateSchema = z
  .object({
    client_op_id: z.string().uuid().openapi({
      description: 'Client operation ID that was recognized as duplicate replay',
      example: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0010',
    }),
    status: z.literal('duplicate'),
    entity_version: z.number().int().optional().openapi({
      description: 'Existing server entity version',
      example: 1,
    }),
    seq: z.union([z.number(), z.string()]).optional().openapi({
      description: 'Original sequence number in sync_changes',
      example: 10231,
    }),
  })
  .openapi({
    description: 'Operation duplicate outcome',
  });

export const syncPushResultConflictSchema = z
  .object({
    client_op_id: z.string().uuid().openapi({
      description: 'Client operation ID that encountered a version or state conflict',
      example: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0010',
    }),
    status: z.literal('conflict'),
    current: z.record(z.string(), z.unknown()).optional().openapi({
      description: 'Current server representation of the conflicting record',
    }),
  })
  .openapi({
    description: 'Operation conflict outcome',
  });

export const syncPushResultRejectedSchema = z
  .object({
    client_op_id: z.string().uuid().openapi({
      description: 'Client operation ID that was rejected due to validation failure',
      example: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0010',
    }),
    status: z.literal('rejected'),
    problem: problemDetailsSchema.openapi({
      description: 'RFC 9457 Problem Details describing the validation error',
    }),
  })
  .openapi({
    description: 'Operation rejected outcome',
  });

export const syncPushResultItemSchema = z
  .discriminatedUnion('status', [
    syncPushResultAppliedSchema,
    syncPushResultDuplicateSchema,
    syncPushResultConflictSchema,
    syncPushResultRejectedSchema,
  ])
  .openapi({
    description: 'Per-operation result outcome',
  });

export type SyncPushResultItem = z.infer<typeof syncPushResultItemSchema>;

export const syncPushResponseSchema = z
  .object({
    results: z.array(syncPushResultItemSchema).openapi({
      description: 'Ordered array of outcomes corresponding to requested ops',
    }),
    server_time: utcTimestampSchema.openapi({
      description: 'Current server time in UTC ISO 8601',
      example: '2026-11-29T21:00:00Z',
    }),
  })
  .openapi({
    description: 'Batch push execution outcome envelope',
  });

export type SyncPushResponse = z.infer<typeof syncPushResponseSchema>;

// ==========================================
// 3. Sync Pull API
// ==========================================

export const syncPullQuerySchema = z
  .object({
    cursor: z
      .union([z.string(), z.number()])
      .optional()
      .default(0)
      .openapi({
        description: 'Highest sequence number already received by client (default 0)',
        example: 10240,
      }),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(500)
      .optional()
      .default(50)
      .openapi({
        description: 'Maximum changes to return (1-500, default 50)',
        example: 50,
      }),
    entity_types: z
      .string()
      .optional()
      .openapi({
        description:
          'Optional comma-separated entity types (diagnostic-only; mobile sync maintaining unified cursor must omit this)',
        example: 'blood_pressure_reading,glucose_reading',
      }),
  })
  .openapi({
    description: 'Sync pull query parameters',
  });

export type SyncPullQuery = z.infer<typeof syncPullQuerySchema>;

export const syncChangeItemSchema = z
  .object({
    seq: z.union([z.number(), z.string()]).openapi({
      description: 'Monotonic sequence number of the change',
      example: 10240,
    }),
    entity_type: z.string().openapi({
      description: 'Domain entity type',
      example: 'blood_pressure_reading',
    }),
    entity_id: z.string().uuid().openapi({
      description: 'Entity UUID identifier',
      example: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0020',
    }),
    op: syncOpTypeSchema,
    version: z.number().int().openapi({
      description: 'Entity version at time of change',
      example: 1,
    }),
    changed_at: z.string().optional().openapi({
      description: 'UTC ISO timestamp of the change',
      example: '2026-11-29T21:00:00Z',
    }),
    data: z
      .record(z.string(), z.unknown())
      .nullable()
      .optional()
      .openapi({
        description: 'Entity representation for upserts; null or omitted for deletes (tombstones)',
      }),
  })
  .openapi({
    description: 'Single change-log record returned in pull page',
  });

export type SyncChangeItem = z.infer<typeof syncChangeItemSchema>;

export const syncPullResponseSchema = z
  .object({
    changes: z.array(syncChangeItemSchema).openapi({
      description: 'Ordered changes where seq > requested cursor',
    }),
    next_cursor: z.union([z.number(), z.string()]).openapi({
      description: 'Cursor to supply in the subsequent pull request',
      example: 10241,
    }),
    has_more: z.boolean().openapi({
      description: 'True if additional changes remain beyond this page',
      example: false,
    }),
  })
  .openapi({
    description: 'Sync pull response containing delta changes',
  });

export type SyncPullResponse = z.infer<typeof syncPullResponseSchema>;

export const syncPull410ResponseSchema = z
  .object({
    action: z.literal('full_resync').openapi({
      description: 'Action client must take when cursor has been compacted',
      example: 'full_resync',
    }),
  })
  .openapi({
    description: 'HTTP 410 Gone response indicating client cursor is behind compaction horizon',
  });

export type SyncPull410Response = z.infer<typeof syncPull410ResponseSchema>;

// ==========================================
// 4. Source State Telemetry
// ==========================================

export const syncSourceSchema = z
  .enum(['samsung_health', 'health_connect'])
  .openapi({
    description: 'Mobile health data platform source',
    example: 'samsung_health',
  });

export const syncPermissionStateSchema = z
  .enum(['granted', 'denied', 'revoked'])
  .openapi({
    description: 'Permission state for data source',
    example: 'granted',
  });

export const syncSourceStateRequestSchema = z
  .object({
    client_id: z.string().uuid().openapi({
      description: 'Registered client UUID reporting source state',
      example: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001',
    }),
    source: syncSourceSchema,
    data_type: z.string().min(1).max(100).openapi({
      description: 'Data type identifier (e.g. blood_pressure, heart_rate, sleep)',
      example: 'blood_pressure',
    }),
    permission_state: syncPermissionStateSchema,
    change_token: z.string().max(1024).nullable().optional().openapi({
      description: 'Opaque platform changes token for telemetry',
    }),
    last_success_at: utcTimestampSchema.nullable().optional().openapi({
      description: 'Timestamp of last successful ingestion from source',
    }),
    last_error_code: z.string().max(100).nullable().optional().openapi({
      description: 'Error code from last failed read attempt',
    }),
    last_error_at: utcTimestampSchema.nullable().optional().openapi({
      description: 'Timestamp of last failed read attempt',
    }),
    coverage_start: utcTimestampSchema.nullable().optional().openapi({
      description: 'Earliest data boundary synchronized',
    }),
    coverage_end: utcTimestampSchema.nullable().optional().openapi({
      description: 'Latest data boundary synchronized',
    }),
  })
  .openapi({
    description: 'Source state telemetry report payload',
  });

export type SyncSourceStateRequest = z.infer<typeof syncSourceStateRequestSchema>;

export const syncSourceStateResponseSchema = z
  .object({
    success: z.literal(true),
    updated_at: utcTimestampSchema,
  })
  .openapi({
    description: 'Source state update acknowledgment',
  });

export type SyncSourceStateResponse = z.infer<typeof syncSourceStateResponseSchema>;

// ==========================================
// 5. Diagnostics & Status API
// ==========================================

export const syncClientStatusItemSchema = z
  .object({
    client_id: z.string().uuid().openapi({
      description: 'Registered client UUID',
      example: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001',
    }),
    platform: syncPlatformSchema,
    label: z.string().openapi({
      description: 'Client device label',
      example: 'Pixel 8 Pro',
    }),
    app_version: z.string().openapi({
      description: 'Client application version',
      example: '1.0.0',
    }),
    last_seen_at: utcTimestampSchema.openapi({
      description: 'Timestamp when client was last seen by server',
    }),
    last_push_at: utcTimestampSchema.nullable().openapi({
      description: 'Timestamp of latest push from this client',
    }),
    last_pull_cursor: z.union([z.number(), z.string()]).openapi({
      description: 'Latest pull cursor recorded for this client',
      example: 10240,
    }),
    applied_ops_7d: z.number().int().nonnegative().openapi({
      description: 'Count of applied ops in the last 7 days',
      example: 42,
    }),
    duplicate_ops_7d: z.number().int().nonnegative().openapi({
      description: 'Count of duplicate ops in the last 7 days',
      example: 2,
    }),
    rejected_ops_7d: z.number().int().nonnegative().openapi({
      description: 'Count of rejected ops in the last 7 days',
      example: 0,
    }),
    dead_letter_count: z.number().int().nonnegative().openapi({
      description: 'Count of dead-letter operations recorded',
      example: 0,
    }),
  })
  .openapi({
    description: 'Sync status for an individual client installation',
  });

export type SyncClientStatusItem = z.infer<typeof syncClientStatusItemSchema>;

export const syncStatusResponseSchema = z
  .object({
    clients: z.array(syncClientStatusItemSchema).openapi({
      description: 'Registered clients in caller workspace and their sync telemetry',
    }),
    server_time: utcTimestampSchema.openapi({
      description: 'Current server time in UTC ISO 8601',
      example: '2026-11-29T21:00:00Z',
    }),
  })
  .openapi({
    description: 'Workspace sync diagnostics status summary',
  });

export type SyncStatusResponse = z.infer<typeof syncStatusResponseSchema>;
