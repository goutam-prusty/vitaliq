import 'server-only';
import { drizzle as drizzleNeon, NeonDatabase } from 'drizzle-orm/neon-serverless';
import { drizzle as drizzlePg, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool as NeonPool } from '@neondatabase/serverless';
import pg from 'pg';
const { Pool: PgPool } = pg;
import * as schema from './schema';
import { getEnv } from '../core/env';

export type AppDatabase = NeonDatabase<typeof schema> | NodePgDatabase<typeof schema>;
export type AppTransaction = Parameters<Parameters<AppDatabase['transaction']>[0]>[0];
export type DatabaseOrTransaction = AppDatabase | AppTransaction;

let runtimeDb: AppDatabase | null = null;

export function getDatabaseUrl(): string {
  const env = getEnv();
  const url = env.DATABASE_URL || process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      '[CRITICAL] Application database connection string (DATABASE_URL) is not configured.\n' +
        'Set DATABASE_URL in your environment or apps/web/.env.local (pooled connection for runtime).',
    );
  }
  return url;
}

export function createRuntimeDb(connectionString: string): AppDatabase {
  if (connectionString.includes('.neon.tech')) {
    const pool = new NeonPool({ connectionString });
    return drizzleNeon(pool, { schema });
  }

  const pool = new PgPool({ connectionString });
  return drizzlePg(pool, { schema });
}

export function getDb(): AppDatabase {
  if (!runtimeDb) {
    const url = getDatabaseUrl();
    runtimeDb = createRuntimeDb(url);
  }
  return runtimeDb;
}

export const db = new Proxy({} as AppDatabase, {
  get(_target, prop) {
    const instance = getDb();
    const value = (instance as unknown as Record<string, unknown>)[prop as string];
    if (typeof value === 'function') {
      return value.bind(instance);
    }
    return value;
  },
  has(_target, prop) {
    const instance = getDb();
    return prop in instance;
  },
});
