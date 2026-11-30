import {
  pgTable,
  uuid,
  text,
  timestamp,
  bigint,
  bigserial,
  smallint,
  integer,
  jsonb,
  primaryKey,
  index,
  uniqueIndex,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { workspaces } from './workspaces';

export const syncClients = pgTable(
  'sync_clients',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    platform: text('platform').notNull(),
    label: text('label').notNull(),
    appVersion: text('app_version').notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    lastPushAt: timestamp('last_push_at', { withTimezone: true, mode: 'string' }),
    lastPullCursor: bigint('last_pull_cursor', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  (table) => [check('sync_clients_platform_enum', sql`${table.platform} IN ('android', 'web')`)],
);

export const syncChanges = pgTable(
  'sync_changes',
  {
    seq: bigserial('seq', { mode: 'bigint' }).primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    op: text('op').notNull(),
    entityVersion: integer('entity_version').notNull(),
    changedAt: timestamp('changed_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    originClientId: uuid('origin_client_id').references(() => syncClients.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [
    check('sync_changes_op_enum', sql`${table.op} IN ('upsert', 'delete')`),
    index('sync_changes_workspace_seq_idx').on(table.workspaceId, table.seq),
  ],
);

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => syncClients.id, { onDelete: 'cascade' }),
    clientOpId: uuid('client_op_id').notNull(),
    requestHash: text('request_hash').notNull(),
    responseStatus: smallint('response_status').notNull(),
    responseBody: jsonb('response_body'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [table.workspaceId, table.clientId, table.clientOpId],
      name: 'idempotency_keys_pk',
    }),
  ],
);

export const sourceSyncState = pgTable(
  'source_sync_state',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => syncClients.id, { onDelete: 'cascade' }),
    source: text('source').notNull(),
    dataType: text('data_type').notNull(),
    permissionState: text('permission_state').notNull(),
    changeToken: text('change_token'),
    lastSuccessAt: timestamp('last_success_at', { withTimezone: true, mode: 'string' }),
    lastErrorCode: text('last_error_code'),
    lastErrorAt: timestamp('last_error_at', { withTimezone: true, mode: 'string' }),
    coverageStart: timestamp('coverage_start', { withTimezone: true, mode: 'string' }),
    coverageEnd: timestamp('coverage_end', { withTimezone: true, mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'source_sync_state_source_enum',
      sql`${table.source} IN ('samsung_health', 'health_connect')`,
    ),
    uniqueIndex('source_sync_state_unique_idx').on(
      table.workspaceId,
      table.clientId,
      table.source,
      table.dataType,
    ),
  ],
);

export const syncCompactionHorizons = pgTable('sync_compaction_horizons', {
  workspaceId: uuid('workspace_id')
    .primaryKey()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  horizonSeq: bigint('horizon_seq', { mode: 'bigint' })
    .notNull()
    .default(sql`0`),
  compactedAt: timestamp('compacted_at', { withTimezone: true, mode: 'string' })
    .notNull()
    .defaultNow(),
  lastPrunedCount: integer('last_pruned_count')
    .notNull()
    .default(0),
});

