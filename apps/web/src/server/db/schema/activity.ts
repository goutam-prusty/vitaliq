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

export const sleepSessions = pgTable(
  'sleep_sessions',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    startAt: timestamp('start_at', { withTimezone: true, mode: 'string' }).notNull(),
    endAt: timestamp('end_at', { withTimezone: true, mode: 'string' }).notNull(),
    tzOffsetMinutes: smallint('tz_offset_minutes').notNull(),
    tzId: text('tz_id'),
    localDate: date('local_date', { mode: 'string' }).notNull(),
    totalSleepMinutes: smallint('total_sleep_minutes').notNull(),
    awakeMinutes: smallint('awake_minutes').notNull(),
    sleepScore: smallint('sleep_score'),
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
    check('sleep_sessions_end_gt_start', sql`${table.endAt} > ${table.startAt}`),
    check(
      'sleep_sessions_status_enum',
      sql`${table.status} IN ('active', 'source_deleted', 'superseded')`,
    ),
    check(
      'sleep_sessions_recording_method_enum',
      sql`${table.recordingMethod} IS NULL OR ${table.recordingMethod} IN ('manual', 'automatic', 'actively_recorded', 'unknown')`,
    ),
    index('sleep_sessions_workspace_start_idx').on(table.workspaceId, table.startAt.desc()),
    uniqueIndex('sleep_sessions_dedupe_idx')
      .on(table.workspaceId, table.dedupeKey)
      .where(sql`${table.dedupeKey} IS NOT NULL AND ${table.deletedAt} IS NULL`),
  ],
);

export const sleepStages = pgTable(
  'sleep_stages',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sleepSessions.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    stage: text('stage').notNull(),
    startAt: timestamp('start_at', { withTimezone: true, mode: 'string' }).notNull(),
    endAt: timestamp('end_at', { withTimezone: true, mode: 'string' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check('sleep_stages_end_gt_start', sql`${table.endAt} > ${table.startAt}`),
    check(
      'sleep_stages_stage_enum',
      sql`${table.stage} IN ('awake', 'light', 'deep', 'rem', 'unknown')`,
    ),
    index('sleep_stages_session_start_idx').on(table.sessionId, table.startAt),
  ],
);

export const exerciseSessions = pgTable(
  'exercise_sessions',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    exerciseType: text('exercise_type').notNull(),
    title: text('title'),
    startAt: timestamp('start_at', { withTimezone: true, mode: 'string' }).notNull(),
    endAt: timestamp('end_at', { withTimezone: true, mode: 'string' }).notNull(),
    tzOffsetMinutes: smallint('tz_offset_minutes').notNull(),
    tzId: text('tz_id'),
    localDate: date('local_date', { mode: 'string' }).notNull(),
    durationSeconds: integer('duration_seconds').notNull(),
    activeEnergyKcal: numeric('active_energy_kcal', { precision: 8, scale: 2 }),
    distanceM: numeric('distance_m', { precision: 10, scale: 2 }),
    avgHeartRateBpm: smallint('avg_heart_rate_bpm'),
    maxHeartRateBpm: smallint('max_heart_rate_bpm'),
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
    check('exercise_sessions_end_gte_start', sql`${table.endAt} >= ${table.startAt}`),
    check(
      'exercise_sessions_status_enum',
      sql`${table.status} IN ('active', 'source_deleted', 'superseded')`,
    ),
    check(
      'exercise_sessions_recording_method_enum',
      sql`${table.recordingMethod} IS NULL OR ${table.recordingMethod} IN ('manual', 'automatic', 'actively_recorded', 'unknown')`,
    ),
    index('exercise_sessions_workspace_start_idx').on(table.workspaceId, table.startAt.desc()),
    uniqueIndex('exercise_sessions_dedupe_idx')
      .on(table.workspaceId, table.dedupeKey)
      .where(sql`${table.dedupeKey} IS NOT NULL AND ${table.deletedAt} IS NULL`),
  ],
);
