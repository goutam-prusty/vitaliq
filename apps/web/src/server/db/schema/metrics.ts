import { pgTable, text, numeric, timestamp, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const metricDefinitions = pgTable(
  'metric_definitions',
  {
    code: text('code').primaryKey(),
    canonicalUnit: text('canonical_unit').notNull(),
    kind: text('kind').notNull(),
    minPlausible: numeric('min_plausible', { precision: 14, scale: 4 }),
    maxPlausible: numeric('max_plausible', { precision: 14, scale: 4 }),
    aggregation: text('aggregation').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'metric_definitions_kind_enum',
      sql`${table.kind} IN ('point', 'interval', 'daily_total')`,
    ),
    check(
      'metric_definitions_aggregation_enum',
      sql`${table.aggregation} IN ('sum', 'avg', 'latest')`,
    ),
  ],
);
