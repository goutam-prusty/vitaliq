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
import { dataSources, devices } from './devices';
import { syncClients } from './sync';

export const glucoseReadings = pgTable(
  'glucose_readings',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    originalValue: numeric('original_value', { precision: 6, scale: 2 }).notNull(),
    originalUnit: text('original_unit').notNull(),
    valueMgDl: numeric('value_mg_dl', { precision: 6, scale: 2 }).notNull(),
    conversionFactor: numeric('conversion_factor', { precision: 8, scale: 5 })
      .notNull()
      .default('1.00000'),
    measuredAt: timestamp('measured_at', { withTimezone: true, mode: 'string' }).notNull(),
    tzOffsetMinutes: smallint('tz_offset_minutes').notNull(),
    tzId: text('tz_id'),
    localDate: date('local_date', { mode: 'string' }).notNull(),
    context: text('context').notNull(),
    minutesAfterMeal: smallint('minutes_after_meal'),
    notes: text('notes'),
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
    check(
      'glucose_minutes_after_meal_context',
      sql`(${table.context} = 'after_meal' OR ${table.minutesAfterMeal} IS NULL)`,
    ),
    check(
      'glucose_hard_sanity_canonical',
      sql`${table.valueMgDl} >= 10 AND ${table.valueMgDl} <= 1500`,
    ),
    check('glucose_original_unit_enum', sql`${table.originalUnit} IN ('mg_dl', 'mmol_l')`),
    check(
      'glucose_context_enum',
      sql`${table.context} IN ('fasting', 'before_meal', 'after_meal', 'random', 'bedtime', 'other')`,
    ),
    check(
      'glucose_recording_method_enum',
      sql`${table.recordingMethod} IS NULL OR ${table.recordingMethod} IN ('manual', 'automatic', 'actively_recorded', 'unknown')`,
    ),
    check(
      'glucose_status_enum',
      sql`${table.status} IN ('active', 'source_deleted', 'superseded')`,
    ),
    index('glucose_workspace_measured_at_idx').on(table.workspaceId, table.measuredAt.desc()),
    index('glucose_workspace_context_measured_at_idx').on(
      table.workspaceId,
      table.context,
      table.measuredAt.desc(),
    ),
    uniqueIndex('glucose_dedupe_idx')
      .on(table.workspaceId, table.dedupeKey)
      .where(sql`${table.dedupeKey} IS NOT NULL AND ${table.deletedAt} IS NULL`),
  ],
);
