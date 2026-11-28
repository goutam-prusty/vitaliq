import { pgTable, uuid, text, timestamp, integer, jsonb, index, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { workspaces } from './workspaces';
import { syncClients } from './sync';

export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    actorUserId: text('actor_user_id').notNull(),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    ipHash: text('ip_hash'),
    userAgentHash: text('user_agent_hash'),
    at: timestamp('at', { withTimezone: true, mode: 'string' }).notNull().defaultNow(),
    metadata: jsonb('metadata')
      .notNull()
      .default(sql`'{}'::jsonb`),
  },
  (table) => [
    check(
      'audit_log_action_enum',
      sql`${table.action} IN ('sign_in', 'sign_out', 'export', 'purge', 'import_commit', 'password_change', 'session_revoke', 'record_delete_bulk')`,
    ),
  ],
);

export const revisions = pgTable(
  'revisions',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    version: integer('version').notNull(),
    priorValues: jsonb('prior_values').notNull(),
    reason: text('reason').notNull(),
    changedAt: timestamp('changed_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    changedByClientId: uuid('changed_by_client_id').references(() => syncClients.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [
    check('revisions_reason_enum', sql`${table.reason} IN ('source_update', 'user_correction')`),
    index('revisions_workspace_entity_idx').on(table.workspaceId, table.entityType, table.entityId),
  ],
);
