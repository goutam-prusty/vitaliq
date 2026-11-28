import { sql } from 'drizzle-orm';
import { metricDefinitions, dataSources, workspaces } from './schema';
import { DEFAULT_METRIC_DEFINITIONS } from './seeds/metrics';
import { DEFAULT_WORKSPACE_DATA_SOURCES } from './seeds/sources';
import { createRuntimeDb, getDatabaseUrl } from './client';
import type { AppDatabase } from './client';

export async function seedGlobalMetrics(db: AppDatabase): Promise<number> {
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
  db: AppDatabase,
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

export async function seedDatabase(db: AppDatabase): Promise<{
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

      const url = getDatabaseUrl();
      const db = createRuntimeDb(url);

      const result = await seedDatabase(db);
      console.log(
        `[SEED SUCCESS] Idempotent seed complete: ` +
          `${result.metricsCount} metric definitions verified, ` +
          `${result.sourcesCount} data sources verified across ${result.workspacesSeeded} workspace(s).`,
      );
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
