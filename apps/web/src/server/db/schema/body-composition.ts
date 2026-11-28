import {
  pgTable,
  uuid,
  text,
  numeric,
  timestamp,
  smallint,
  date,
  boolean,
  integer,
  jsonb,
  primaryKey,
  index,
  uniqueIndex,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { workspaces } from './workspaces';
import { dataSources, devices } from './devices';
import { syncClients } from './sync';

export const bodyCompositionMeasurements = pgTable(
  'body_composition_measurements',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    measuredAt: timestamp('measured_at', { withTimezone: true, mode: 'string' }).notNull(),
    tzOffsetMinutes: smallint('tz_offset_minutes').notNull(),
    tzId: text('tz_id'),
    localDate: date('local_date', { mode: 'string' }).notNull(),
    deviceId: uuid('device_id').references(() => devices.id, { onDelete: 'set null' }),
    sourceId: uuid('source_id')
      .notNull()
      .references(() => dataSources.id, { onDelete: 'restrict' }),
    method: text('method').notNull(),
    isEstimate: boolean('is_estimate').notNull().default(true),
    algorithmId: text('algorithm_id'),
    algorithmVersion: text('algorithm_version'),
    protocolVersion: text('protocol_version'),
    inputSnapshot: jsonb('input_snapshot').notNull(),
    recalculatedFrom: uuid('recalculated_from'),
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
      'body_composition_method_enum',
      sql`${table.method} IN ('bia_scale', 'manual', 'imported')`,
    ),
    check(
      'body_composition_status_enum',
      sql`${table.status} IN ('active', 'source_deleted', 'superseded')`,
    ),
    check(
      'body_composition_recording_method_enum',
      sql`${table.recordingMethod} IS NULL OR ${table.recordingMethod} IN ('manual', 'automatic', 'actively_recorded', 'unknown')`,
    ),
    index('body_composition_workspace_measured_at_idx').on(
      table.workspaceId,
      table.measuredAt.desc(),
    ),
    uniqueIndex('body_composition_dedupe_idx')
      .on(table.workspaceId, table.dedupeKey)
      .where(sql`${table.dedupeKey} IS NOT NULL AND ${table.deletedAt} IS NULL`),
  ],
);

export const bodyCompositionValues = pgTable(
  'body_composition_values',
  {
    measurementId: uuid('measurement_id')
      .notNull()
      .references(() => bodyCompositionMeasurements.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    metricCode: text('metric_code').notNull(),
    valueNumeric: numeric('value_numeric', { precision: 8, scale: 3 }).notNull(),
    unit: text('unit').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [table.measurementId, table.metricCode],
      name: 'body_composition_values_pk',
    }),
    check(
      'body_composition_values_metric_code_enum',
      sql`${table.metricCode} IN ('weight_kg', 'bmi', 'body_fat_pct', 'muscle_mass_kg', 'skeletal_muscle_pct', 'body_water_pct', 'bone_mass_kg', 'visceral_fat_level', 'bmr_kcal', 'protein_pct')`,
    ),
    index('body_composition_values_workspace_metric_idx').on(table.workspaceId, table.metricCode),
  ],
);
