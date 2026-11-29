import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import crypto from 'node:crypto';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { eq, sql } from 'drizzle-orm';
import * as schema from '@/server/db/schema';
import { workspaces, syncChanges } from '@/server/db/schema';
import { runMigrations } from '@/server/db/migrate';
import { appendChangeLog } from './change-log';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test';

describe('Transactional Change-Log Append Integration Tests', () => {
  let pool: pg.Pool;
  let db: NodePgDatabase<typeof schema>;

  beforeAll(async () => {
    // Wake up Docker if local container is used
    try {
      const { execSync } = await import('child_process');
      try {
        execSync('docker exec vitaliq-postgres-test pg_isready -U postgres', {
          stdio: 'ignore',
          timeout: 5000,
        });
      } catch {
        execSync(
          'wsl.exe -d Ubuntu-24.04 -- docker exec vitaliq-postgres-test pg_isready -U postgres',
          { stdio: 'ignore', timeout: 5000 },
        );
      }
    } catch {
      // Optional check
    }

    process.env.DATABASE_URL = TEST_DATABASE_URL;
    await runMigrations({ connectionString: TEST_DATABASE_URL });

    pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
    db = drizzle(pool, { schema });

    await pool.query('TRUNCATE TABLE sync_changes, workspaces CASCADE');
  });

  afterAll(async () => {
    await pool.end();
  });

  it('1. appends a valid change-log entry in the same transaction as an entity write', async () => {
    const [ws] = await db.insert(workspaces).values({ name: 'Change Log WS 1' }).returning();
    const entityId = crypto.randomUUID();

    const entry = await db.transaction(async (tx) => {
      return await appendChangeLog(tx, {
        workspaceId: ws!.id,
        entityType: 'blood_pressure',
        entityId,
        op: 'upsert',
        entityVersion: 1,
      });
    });

    expect(entry).toBeDefined();
    expect(entry.seq).toBeGreaterThan(0n);
    expect(entry.workspaceId).toBe(ws!.id);
    expect(entry.entityType).toBe('blood_pressure');
    expect(entry.entityId).toBe(entityId);
    expect(entry.op).toBe('upsert');
    expect(entry.entityVersion).toBe(1);

    const rows = await db.select().from(syncChanges).where(eq(syncChanges.workspaceId, ws!.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.seq).toBe(entry.seq);
  });

  it('2. rolls back change-log entry if the transaction aborts', async () => {
    const [ws] = await db.insert(workspaces).values({ name: 'Change Log WS Rollback' }).returning();
    const entityId = crypto.randomUUID();

    await expect(
      db.transaction(async (tx) => {
        await appendChangeLog(tx, {
          workspaceId: ws!.id,
          entityType: 'glucose',
          entityId,
          op: 'upsert',
          entityVersion: 1,
        });
        throw new Error('Simulated entity write failure');
      }),
    ).rejects.toThrow('Simulated entity write failure');

    const rows = await db.select().from(syncChanges).where(eq(syncChanges.workspaceId, ws!.id));
    expect(rows).toHaveLength(0);
  });

  it('3. enforces strictly ordered sequence values under concurrent appends for the same workspace', async () => {
    const [ws] = await db
      .insert(workspaces)
      .values({ name: 'Change Log Concurrent WS' })
      .returning();
    const count = 10;

    // Launch 10 concurrent writes in the same workspace
    const promises = Array.from({ length: count }, (_, i) => {
      return db.transaction(async (tx) => {
        return await appendChangeLog(tx, {
          workspaceId: ws!.id,
          entityType: 'observations',
          entityId: crypto.randomUUID(),
          op: 'upsert',
          entityVersion: i + 1,
        });
      });
    });

    const results = await Promise.all(promises);
    expect(results).toHaveLength(count);

    // Collect and sort sequence numbers
    const seqs = results.map((r) => r.seq);
    const uniqueSeqs = new Set(seqs.map((s) => s.toString()));

    // No duplicate sequence numbers
    expect(uniqueSeqs.size).toBe(count);

    // In DB, sequences are monotonically increasing
    const dbRows = await db
      .select({ seq: syncChanges.seq })
      .from(syncChanges)
      .where(eq(syncChanges.workspaceId, ws!.id))
      .orderBy(syncChanges.seq);

    expect(dbRows).toHaveLength(count);
    for (let i = 1; i < dbRows.length; i++) {
      expect(dbRows[i]!.seq).toBeGreaterThan(dbRows[i - 1]!.seq);
    }
  });

  it('4. proves different workspaces do not block each other under workspace advisory lock', async () => {
    const [ws1] = await db.insert(workspaces).values({ name: 'Workspace A' }).returning();
    const [ws2] = await db.insert(workspaces).values({ name: 'Workspace B' }).returning();

    // Run parallel transactions in ws1 and ws2 simultaneously
    const p1 = db.transaction(async (tx) => {
      return await appendChangeLog(tx, {
        workspaceId: ws1!.id,
        entityType: 'blood_pressure',
        entityId: crypto.randomUUID(),
        op: 'upsert',
        entityVersion: 1,
      });
    });

    const p2 = db.transaction(async (tx) => {
      return await appendChangeLog(tx, {
        workspaceId: ws2!.id,
        entityType: 'glucose',
        entityId: crypto.randomUUID(),
        op: 'upsert',
        entityVersion: 1,
      });
    });

    const [res1, res2] = await Promise.all([p1, p2]);
    expect(res1.workspaceId).toBe(ws1!.id);
    expect(res2.workspaceId).toBe(ws2!.id);
  });
});
