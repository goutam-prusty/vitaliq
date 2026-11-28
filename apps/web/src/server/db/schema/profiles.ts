import {
  pgTable,
  uuid,
  text,
  timestamp,
  date,
  numeric,
  jsonb,
  index,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { workspaces } from './workspaces';

export const profiles = pgTable(
  'profiles',
  {
    workspaceId: uuid('workspace_id')
      .primaryKey()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    timezone: text('timezone').notNull().default('UTC'),
    displayGlucoseUnit: text('display_glucose_unit').notNull().default('mg_dl'),
    dietaryPreferences: text('dietary_preferences')
      .array()
      .notNull()
      .default(sql`ARRAY[]::text[]`),
    goals: jsonb('goals')
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'profiles_display_glucose_unit_enum',
      sql`${table.displayGlucoseUnit} IN ('mg_dl', 'mmol_l')`,
    ),
  ],
);

export const profileVersions = pgTable(
  'profile_versions',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    effectiveFrom: date('effective_from', { mode: 'string' }).notNull(),
    dateOfBirth: date('date_of_birth', { mode: 'string' }).notNull(),
    sex: text('sex').notNull(),
    heightCm: numeric('height_cm', { precision: 5, scale: 1 }).notNull(),
    supersededBy: uuid('superseded_by'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'profile_versions_sex_enum',
      sql`${table.sex} IN ('female', 'male', 'other', 'unspecified')`,
    ),
    index('profile_versions_workspace_effective_idx').on(
      table.workspaceId,
      table.effectiveFrom.desc(),
    ),
  ],
);
