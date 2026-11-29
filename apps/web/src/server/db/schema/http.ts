import {
  pgTable,
  uuid,
  text,
  timestamp,
  smallint,
  jsonb,
  primaryKey,
  index,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { workspaces } from './workspaces';

/**
 * Dedicated idempotency storage for non-sync HTTP creation requests (API_SPECIFICATION.md §5.6).
 * Scoped by workspace and arbitrary client-supplied Idempotency-Key header string.
 */
export const httpIdempotencyKeys = pgTable(
  'http_idempotency_keys',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    responseStatus: smallint('response_status'),
    responseBody: jsonb('response_body'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'string' }).notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.workspaceId, table.key],
      name: 'http_idempotency_keys_pk',
    }),
    index('http_idempotency_keys_expires_at_idx').on(table.expiresAt),
    check(
      'http_idempotency_keys_state_check',
      sql`(${table.responseStatus} IS NULL AND ${table.responseBody} IS NULL) OR (${table.responseStatus} IS NOT NULL)`,
    ),
  ],
);
