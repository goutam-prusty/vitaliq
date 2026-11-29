import 'server-only';
import { sql } from 'drizzle-orm';
import type { DatabaseOrTransaction } from '../../db/client';
import { syncChanges } from '../../db/schema';

export interface AppendChangeLogParams {
  workspaceId: string;
  entityType: string;
  entityId: string;
  op: 'upsert' | 'delete';
  entityVersion: number;
  originClientId?: string | null;
  changedAt?: Date | string;
}

export interface ChangeLogEntry {
  seq: bigint;
  workspaceId: string;
  entityType: string;
  entityId: string;
  op: string;
  entityVersion: number;
  changedAt: string;
  originClientId: string | null;
}

/**
 * Appends a record to the sync change log within an active database transaction.
 * Uses a workspace-scoped PostgreSQL transaction advisory lock (pg_advisory_xact_lock)
 * to serialize commit order per workspace, ensuring sequence order matches commit order (ADR-006).
 * Different workspaces do not block each other.
 */
export async function appendChangeLog(
  tx: DatabaseOrTransaction,
  params: AppendChangeLogParams,
): Promise<ChangeLogEntry> {
  const {
    workspaceId,
    entityType,
    entityId,
    op,
    entityVersion,
    originClientId = null,
    changedAt = new Date(),
  } = params;

  // 1. Acquire per-workspace transaction advisory lock
  // hashtext(text) returns a stable 32-bit signed integer hash of workspaceId.
  // pg_advisory_xact_lock releases automatically when the transaction commits or aborts.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`);

  // 2. Insert into sync_changes
  const formattedChangedAt = changedAt instanceof Date ? changedAt.toISOString() : changedAt;

  const result = await tx
    .insert(syncChanges)
    .values({
      workspaceId,
      entityType,
      entityId,
      op,
      entityVersion,
      originClientId,
      changedAt: formattedChangedAt,
    })
    .returning({
      seq: syncChanges.seq,
      workspaceId: syncChanges.workspaceId,
      entityType: syncChanges.entityType,
      entityId: syncChanges.entityId,
      op: syncChanges.op,
      entityVersion: syncChanges.entityVersion,
      changedAt: syncChanges.changedAt,
      originClientId: syncChanges.originClientId,
    });

  const entry = result[0];
  if (!entry) {
    throw new Error('Failed to insert sync change log entry.');
  }

  return entry as ChangeLogEntry;
}
