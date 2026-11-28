import { pgTable, uuid, text, timestamp, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { workspaces } from './workspaces';

export const devices = pgTable(
  'devices',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    manufacturer: text('manufacturer').notNull(),
    model: text('model').notNull(),
    serialHint: text('serial_hint'),
    notes: text('notes'),
    retiredAt: timestamp('retired_at', { withTimezone: true, mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'devices_kind_enum',
      sql`${table.kind} IN ('scale', 'bp_monitor', 'glucometer', 'watch', 'phone', 'other')`,
    ),
  ],
);

export const dataSources = pgTable(
  'data_sources',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    sourceType: text('source_type').notNull(),
    displayName: text('display_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'data_sources_source_type_enum',
      sql`${table.sourceType} IN ('samsung_health', 'health_connect', 'doctor360_scale', 'manual_entry', 'food_database', 'user_food', 'lab_import', 'system')`,
    ),
    uniqueIndex('data_sources_workspace_source_type_idx').on(table.workspaceId, table.sourceType),
  ],
);
