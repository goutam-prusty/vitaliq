import {
  pgTable,
  uuid,
  text,
  numeric,
  timestamp,
  smallint,
  date,
  integer,
  index,
  uniqueIndex,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { workspaces } from './workspaces';
import { metricDefinitions } from './metrics';
import { dataSources, devices } from './devices';
import { syncClients } from './sync';

export const observations = pgTable(
  'observations',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    metricCode: text('metric_code')
      .notNull()
      .references(() => metricDefinitions.code, { onDelete: 'restrict' }),
    valueNumeric: numeric('value_numeric', { precision: 14, scale: 4 }).notNull(),
    originalValue: numeric('original_value', { precision: 14, scale: 4 }),
    originalUnit: text('original_unit'),
    startAt: timestamp('start_at', { withTimezone: true, mode: 'string' }).notNull(),
    endAt: timestamp('end_at', { withTimezone: true, mode: 'string' }).notNull(),
    tzOffsetMinutes: smallint('tz_offset_minutes').notNull(),
    tzId: text('tz_id'),
    localDate: date('local_date', { mode: 'string' }).notNull(),
    sourceId: uuid('source_id')
      .notNull()
      .references(() => dataSources.id, { onDelete: 'restrict' }),
    deviceId: uuid('device_id').references(() => devices.id, { onDelete: 'set null' }),
    dataOrigin: text('data_origin'),
    externalId: text('external_id'),
    externalUpdatedAt: timestamp('external_updated_at', { withTimezone: true, mode: 'string' }),
    recordingMethod: text('recording_method'),
    ingestedAt: timestamp('ingested_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    dedupeKey: text('dedupe_key'),
    clientId: uuid('client_id').references(() => syncClients.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('active'),
    supersededBy: uuid('superseded_by'),
    version: integer('version').notNull().default(1),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check('observations_start_end_order', sql`${table.endAt} >= ${table.startAt}`),
    check(
      'observations_status_enum',
      sql`${table.status} IN ('active', 'source_deleted', 'superseded')`,
    ),
    check(
      'observations_recording_method_enum',
      sql`${table.recordingMethod} IS NULL OR ${table.recordingMethod} IN ('manual', 'automatic', 'actively_recorded', 'unknown')`,
    ),
    index('observations_workspace_metric_start_idx').on(
      table.workspaceId,
      table.metricCode,
      table.startAt.desc(),
    ),
    index('observations_workspace_metric_local_date_idx').on(
      table.workspaceId,
      table.metricCode,
      table.localDate,
    ),
    uniqueIndex('observations_dedupe_idx')
      .on(table.workspaceId, table.dedupeKey)
      .where(sql`${table.dedupeKey} IS NOT NULL AND ${table.deletedAt} IS NULL`),
  ],
);
