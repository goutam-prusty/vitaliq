import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import path from 'path';
import { fileURLToPath } from 'url';

export interface MigrationOptions {
  connectionString: string;
  migrationsFolder?: string;
}

export function sanitizeDatabaseTarget(connectionString: string): {
  host: string;
  database: string;
} {
  try {
    const url = new URL(connectionString);
    return {
      host: url.host,
      database: url.pathname.replace(/^\//, '') || 'default',
    };
  } catch {
    return { host: 'unknown-host', database: 'unknown-db' };
  }
}

export async function runMigrations(options: MigrationOptions): Promise<void> {
  const { connectionString, migrationsFolder } = options;

  const target = sanitizeDatabaseTarget(connectionString);
  console.log(
    `[MIGRATE] Connecting to PostgreSQL host: ${target.host}, database: ${target.database}`,
  );

  const folder =
    migrationsFolder ||
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../drizzle');

  const client = new pg.Client({
    connectionString,
    ssl: connectionString.includes('.neon.tech') ? { rejectUnauthorized: false } : undefined,
  });

  await client.connect();

  try {
    const db = drizzle(client);
    console.log(`[MIGRATE] Applying migrations from: ${folder}`);
    await migrate(db, { migrationsFolder: folder });
    console.log(`[MIGRATE SUCCESS] Migrations applied cleanly.`);
  } finally {
    await client.end();
  }
}

// Standalone execution entrypoint
if (process.argv[1]?.endsWith('migrate.ts') || process.argv[1]?.endsWith('migrate.js')) {
  (async () => {
    try {
      const dotenv = await import('dotenv');
      dotenv.config({ path: '.env.local' });
      dotenv.config({ path: '.env' });

      const connectionString = process.env.DATABASE_URL_UNPOOLED;
      if (!connectionString) {
        console.error(
          '[MIGRATE ERROR] DATABASE_URL_UNPOOLED is required for migration execution.\n' +
            'Migrations must use the unpooled direct connection string.\n' +
            'Configure DATABASE_URL_UNPOOLED in your environment or apps/web/.env.local.',
        );
        process.exit(1);
      }

      await runMigrations({ connectionString });
      process.exit(0);
    } catch (err: unknown) {
      console.error(
        '[MIGRATE FAILED] An error occurred during migration:',
        err instanceof Error ? err.message : err,
      );
      process.exit(1);
    }
  })();
}
