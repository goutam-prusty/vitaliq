import {
  pgTable,
  uuid,
  text,
  timestamp,
  smallint,
  date,
  boolean,
  integer,
  index,
  uniqueIndex,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { workspaces } from './workspaces';
import { dataSources, devices } from './devices';
import { syncClients } from './sync';

export const bloodPressureReadings = pgTable(
  'blood_pressure_readings',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    systolicMmhg: smallint('systolic_mmhg').notNull(),
    diastolicMmhg: smallint('diastolic_mmhg').notNull(),
    pulseBpm: smallint('pulse_bpm'),
    measuredAt: timestamp('measured_at', { withTimezone: true, mode: 'string' }).notNull(),
    tzOffsetMinutes: smallint('tz_offset_minutes').notNull(),
    tzId: text('tz_id'),
    localDate: date('local_date', { mode: 'string' }).notNull(),
    arm: text('arm').notNull().default('unknown'),
    bodyPosition: text('body_position').notNull().default('unknown'),
    sessionId: uuid('session_id'),
    sessionIndex: smallint('session_index'),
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
    isManual: boolean('is_manual').notNull().default(true),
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
    check('bp_systolic_gt_diastolic', sql`${table.systolicMmhg} > ${table.diastolicMmhg}`),
    check(
      'bp_hard_sanity_systolic',
      sql`${table.systolicMmhg} >= 40 AND ${table.systolicMmhg} <= 350`,
    ),
    check(
      'bp_hard_sanity_diastolic',
      sql`${table.diastolicMmhg} >= 20 AND ${table.diastolicMmhg} <= 250`,
    ),
    check(
      'bp_hard_sanity_pulse',
      sql`${table.pulseBpm} IS NULL OR (${table.pulseBpm} >= 20 AND ${table.pulseBpm} <= 300)`,
    ),
    check('bp_arm_enum', sql`${table.arm} IN ('left', 'right', 'unknown')`),
    check(
      'bp_body_position_enum',
      sql`${table.bodyPosition} IN ('sitting', 'standing', 'lying', 'unknown')`,
    ),
    check(
      'bp_recording_method_enum',
      sql`${table.recordingMethod} IS NULL OR ${table.recordingMethod} IN ('manual', 'automatic', 'actively_recorded', 'unknown')`,
    ),
    check('bp_status_enum', sql`${table.status} IN ('active', 'source_deleted', 'superseded')`),
    index('bp_workspace_measured_at_idx').on(table.workspaceId, table.measuredAt.desc()),
    index('bp_workspace_session_idx').on(table.workspaceId, table.sessionId),
    uniqueIndex('bp_workspace_dedupe_idx')
      .on(table.workspaceId, table.dedupeKey)
      .where(sql`${table.dedupeKey} IS NOT NULL AND ${table.deletedAt} IS NULL`),
  ],
);
