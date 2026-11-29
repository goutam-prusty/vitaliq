import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { NeonDatabase } from 'drizzle-orm/neon-serverless';
import pg from 'pg';
import * as schema from './schema';
import { metricDefinitions, dataSources, workspaces } from './schema';
import { DEFAULT_METRIC_DEFINITIONS } from './seeds/metrics';
import { DEFAULT_WORKSPACE_DATA_SOURCES } from './seeds/sources';

export type SeedDatabase = NodePgDatabase<typeof schema> | NeonDatabase<typeof schema>;

export async function seedGlobalMetrics(db: SeedDatabase): Promise<number> {
  if (DEFAULT_METRIC_DEFINITIONS.length === 0) return 0;

  await db
    .insert(metricDefinitions)
    .values(DEFAULT_METRIC_DEFINITIONS)
    .onConflictDoUpdate({
      target: metricDefinitions.code,
      set: {
        canonicalUnit: sql`EXCLUDED.canonical_unit`,
        kind: sql`EXCLUDED.kind`,
        minPlausible: sql`EXCLUDED.min_plausible`,
        maxPlausible: sql`EXCLUDED.max_plausible`,
        aggregation: sql`EXCLUDED.aggregation`,
      },
    });

  return DEFAULT_METRIC_DEFINITIONS.length;
}

export async function seedWorkspaceDataSources(
  db: SeedDatabase,
  workspaceId: string,
): Promise<number> {
  if (DEFAULT_WORKSPACE_DATA_SOURCES.length === 0) return 0;

  const rows = DEFAULT_WORKSPACE_DATA_SOURCES.map((source) => ({
    workspaceId,
    sourceType: source.sourceType,
    displayName: source.displayName,
  }));

  await db
    .insert(dataSources)
    .values(rows)
    .onConflictDoUpdate({
      target: [dataSources.workspaceId, dataSources.sourceType],
      set: {
        displayName: sql`EXCLUDED.display_name`,
        updatedAt: sql`now()`,
      },
    });

  return rows.length;
}

export async function seedDatabase(db: SeedDatabase): Promise<{
  metricsCount: number;
  workspacesSeeded: number;
  sourcesCount: number;
}> {
  const metricsCount = await seedGlobalMetrics(db);

  const existingWorkspaces = await db.select({ id: workspaces.id }).from(workspaces);
  let totalSources = 0;

  for (const ws of existingWorkspaces) {
    const count = await seedWorkspaceDataSources(db, ws.id);
    totalSources += count;
  }

  return {
    metricsCount,
    workspacesSeeded: existingWorkspaces.length,
    sourcesCount: totalSources,
  };
}

// Standalone execution entrypoint
if (process.argv[1]?.endsWith('seed.ts') || process.argv[1]?.endsWith('seed.js')) {
  (async () => {
    try {
      const dotenv = await import('dotenv');
      dotenv.config({ path: '.env.local' });
      dotenv.config({ path: '.env' });

      const connectionString = process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED;
      if (!connectionString) {
        console.error(
          '[SEED ERROR] DATABASE_URL or DATABASE_URL_UNPOOLED is required for seed execution.\n' +
            'Configure DATABASE_URL in your environment or apps/web/.env.local.',
        );
        process.exit(1);
      }

      const pool = new pg.Pool({
        connectionString,
        ssl: connectionString.includes('.neon.tech') ? { rejectUnauthorized: false } : undefined,
      });

      const db = drizzle(pool, { schema });
      const result = await seedDatabase(db);
      console.log(
        `[SEED SUCCESS] Idempotent seed complete: ` +
          `${result.metricsCount} metric definitions verified, ` +
          `${result.sourcesCount} data sources verified across ${result.workspacesSeeded} workspace(s).`,
      );
      await pool.end();
      process.exit(0);
    } catch (err: unknown) {
      console.error(
        '[SEED FAILED] An error occurred during seed execution:',
        err instanceof Error ? err.message : err,
      );
      process.exit(1);
    }
  })();
}
