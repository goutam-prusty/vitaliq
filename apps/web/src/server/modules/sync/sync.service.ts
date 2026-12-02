import 'server-only';
import crypto from 'node:crypto';
import { eq, and, desc, asc, gt, sql, inArray, isNull } from 'drizzle-orm';
import type { DatabaseOrTransaction } from '../../db/client';
import {
  syncClients,
  syncChanges,
  syncCompactionHorizons,
  idempotencyKeys,
  sourceSyncState,
  observations,
  dataSources,
  devices,
  metricDefinitions,
} from '../../db/schema';
import {
  type SyncRegisterRequest,
  type SyncRegisterResponse,
  type SyncPushRequest,
  type SyncPushResponse,
  type SyncPushOp,
  type SyncPushResultItem,
  type SyncPullQuery,
  type SyncPullResponse,
  type SyncPull410Response,
  type SyncSourceStateRequest,
  type SyncSourceStateResponse,
  type SyncStatusResponse,
  type SyncClientStatusItem,
  buildObservationDedupeKey,
  bloodPressureCreateRequestSchema,
  bloodPressureUpdateRequestSchema,
  glucoseCreateRequestSchema,
  glucoseUpdateRequestSchema,
  bodyCompositionCreateRequestSchema,
  sleepSessionCreateRequestSchema,
  exerciseSessionCreateRequestSchema,
} from '@vitaliq/contracts';
import {
  NotFoundError,
  ConflictError,
  ValidationError,
  InternalServerError,
} from '../../http/errors';
import { formatZodIssues } from '../../http/parse';
import { appendChangeLog } from './change-log';
import {
  putBloodPressureReading,
  patchBloodPressureReading,
  deleteBloodPressureReading,
  getBloodPressureReadingById,
} from '../blood-pressure/blood-pressure.service';
import {
  putGlucoseReading,
  patchGlucoseReading,
  deleteGlucoseReading,
  getGlucoseReadingById,
} from '../glucose/glucose.service';
import {
  putBodyCompositionMeasurement,
  deleteBodyCompositionMeasurement,
  getBodyCompositionMeasurementById,
} from '../body-composition/body-composition.service';
import {
  putSleepSession,
  deleteSleepSession,
  getSleepSessionById,
} from '../activity/sleep.service';
import {
  putExerciseSession,
  deleteExerciseSession,
  getExerciseSessionById,
} from '../activity/exercise.service';
import { getObservationById } from '../observations/observations.service';

async function withTransaction<T>(
  dbOrTx: DatabaseOrTransaction,
  fn: (tx: DatabaseOrTransaction) => Promise<T>,
): Promise<T> {
  if (typeof (dbOrTx as { transaction?: unknown })?.transaction === 'function') {
    return await (
      dbOrTx as unknown as {
        transaction: <R>(cb: (tx: DatabaseOrTransaction) => Promise<R>) => Promise<R>;
      }
    ).transaction(fn);
  }
  return await fn(dbOrTx);
}

/**
 * Deterministically computes a canonical SHA-256 hash of a push operation.
 */
function computeOpHash(op: SyncPushOp): string {
  const normalized = {
    base_version: op.base_version ?? null,
    client_op_id: op.client_op_id,
    data: op.data ?? null,
    entity_id: op.entity_id,
    entity_type: op.entity_type,
    op: op.op,
  };
  return crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

// ==========================================
// 1. Client Registration
// ==========================================

export async function registerSyncClient(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  input: SyncRegisterRequest,
): Promise<SyncRegisterResponse> {
  return await withTransaction(dbOrTx, async (tx) => {
    // 1. Acquire per-workspace transaction advisory lock
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`);

    // 2. Check if client ID already exists anywhere in the database
    const [existing] = await tx
      .select({ id: syncClients.id, workspaceId: syncClients.workspaceId })
      .from(syncClients)
      .where(eq(syncClients.id, input.client_id))
      .limit(1);

    const now = new Date().toISOString();

    if (existing) {
      if (existing.workspaceId !== workspaceId) {
        // Cross-workspace ID collision: fail closed without leaking foreign workspace existence
        throw new ConflictError('Client ID registration conflict.');
      }

      // Same-workspace re-registration: idempotent update of telemetry
      await tx
        .update(syncClients)
        .set({
          label: input.label,
          appVersion: input.app_version,
          lastSeenAt: now,
          updatedAt: now,
        })
        .where(and(eq(syncClients.id, input.client_id), eq(syncClients.workspaceId, workspaceId)));

      return {
        server_time: now,
        min_supported_version: '1.0.0',
      };
    }

    // 3. Insert new client registration
    await tx.insert(syncClients).values({
      id: input.client_id,
      workspaceId,
      platform: input.platform,
      label: input.label,
      appVersion: input.app_version,
      lastSeenAt: now,
      lastPushAt: null,
      lastPullCursor: 0n,
      createdAt: now,
      updatedAt: now,
    });

    return {
      server_time: now,
      min_supported_version: '1.0.0',
    };
  });
}

// ==========================================
// 2. Source State Telemetry
// ==========================================

export async function updateSourceSyncState(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  input: SyncSourceStateRequest,
): Promise<SyncSourceStateResponse> {
  return await withTransaction(dbOrTx, async (tx) => {
    // 1. Verify client is registered in caller's workspace
    const [client] = await tx
      .select({ id: syncClients.id })
      .from(syncClients)
      .where(and(eq(syncClients.id, input.client_id), eq(syncClients.workspaceId, workspaceId)))
      .limit(1);

    if (!client) {
      throw new NotFoundError('Sync client not registered in workspace.');
    }

    const now = new Date().toISOString();

    // 2. Upsert source sync state (revocation updates telemetry, never deletes health records)
    await tx
      .insert(sourceSyncState)
      .values({
        workspaceId,
        clientId: input.client_id,
        source: input.source,
        dataType: input.data_type,
        permissionState: input.permission_state,
        changeToken: input.change_token ?? null,
        lastSuccessAt: input.last_success_at ?? null,
        lastErrorCode: input.last_error_code ?? null,
        lastErrorAt: input.last_error_at ?? null,
        coverageStart: input.coverage_start ?? null,
        coverageEnd: input.coverage_end ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          sourceSyncState.workspaceId,
          sourceSyncState.clientId,
          sourceSyncState.source,
          sourceSyncState.dataType,
        ],
        set: {
          permissionState: input.permission_state,
          changeToken: input.change_token ?? null,
          lastSuccessAt: input.last_success_at ?? null,
          lastErrorCode: input.last_error_code ?? null,
          lastErrorAt: input.last_error_at ?? null,
          coverageStart: input.coverage_start ?? null,
          coverageEnd: input.coverage_end ?? null,
          updatedAt: now,
        },
      });

    return {
      success: true,
      updated_at: now,
    };
  });
}

// ==========================================
// 3. Diagnostics & Status API
// ==========================================

export async function getSyncStatus(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
): Promise<SyncStatusResponse> {
  const clientsList = await dbOrTx
    .select()
    .from(syncClients)
    .where(eq(syncClients.workspaceId, workspaceId))
    .orderBy(desc(syncClients.lastSeenAt));

  const clients: SyncClientStatusItem[] = [];

  for (const c of clientsList) {
    // Aggregate 7-day op counts from idempotencyKeys
    const [metrics] = await dbOrTx
      .select({
        applied: sql<number>`count(*) filter (where ${idempotencyKeys.responseStatus} in (200, 201) and ${idempotencyKeys.responseBody}->>'status' = 'applied')::int`,
        duplicate: sql<number>`count(*) filter (where ${idempotencyKeys.responseBody}->>'status' = 'duplicate')::int`,
        rejected: sql<number>`count(*) filter (where ${idempotencyKeys.responseStatus} = 422 or ${idempotencyKeys.responseBody}->>'status' = 'rejected')::int`,
      })
      .from(idempotencyKeys)
      .where(
        and(
          eq(idempotencyKeys.workspaceId, workspaceId),
          eq(idempotencyKeys.clientId, c.id),
          sql`${idempotencyKeys.createdAt} >= now() - interval '7 days'`,
        ),
      );

    clients.push({
      client_id: c.id,
      platform: c.platform as 'android' | 'web',
      label: c.label,
      app_version: c.appVersion,
      last_seen_at: new Date(c.lastSeenAt).toISOString(),
      last_push_at: c.lastPushAt ? new Date(c.lastPushAt).toISOString() : null,
      last_pull_cursor: Number(c.lastPullCursor),
      applied_ops_7d: metrics?.applied ?? 0,
      duplicate_ops_7d: metrics?.duplicate ?? 0,
      rejected_ops_7d: metrics?.rejected ?? 0,
      dead_letter_count: metrics?.rejected ?? 0,
    });
  }

  return {
    clients,
    server_time: new Date().toISOString(),
  };
}

// ==========================================
// 4. Compaction Helper (ADR-018)
// ==========================================

export async function compactWorkspaceChanges(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  upToSeq: bigint,
): Promise<{ deletedCount: number; newHorizon: bigint }> {
  return await withTransaction(dbOrTx, async (tx) => {
    // 1. Acquire per-workspace transaction advisory lock
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`);

    // 2. Query current compaction horizon
    const [current] = await tx
      .select({ horizonSeq: syncCompactionHorizons.horizonSeq })
      .from(syncCompactionHorizons)
      .where(eq(syncCompactionHorizons.workspaceId, workspaceId))
      .limit(1);

    const currentHorizon = current?.horizonSeq ?? 0n;

    // Rule 5: Horizon must never decrease
    if (upToSeq <= currentHorizon) {
      return { deletedCount: 0, newHorizon: currentHorizon };
    }

    // 3. Atomically delete pruned changes
    const deleteResult = await tx.execute(sql`
      DELETE FROM sync_changes
      WHERE workspace_id = ${workspaceId} AND seq <= ${upToSeq}
    `);

    const deletedCount = (deleteResult as unknown as { rowCount?: number }).rowCount ?? 0;

    // Rule 6: Do not advance horizon when no rows were actually deleted
    if (deletedCount === 0) {
      return { deletedCount: 0, newHorizon: currentHorizon };
    }

    // 4. Advance compaction horizon atomically
    const now = new Date().toISOString();
    await tx
      .insert(syncCompactionHorizons)
      .values({
        workspaceId,
        horizonSeq: upToSeq,
        compactedAt: now,
        lastPrunedCount: deletedCount,
      })
      .onConflictDoUpdate({
        target: syncCompactionHorizons.workspaceId,
        set: {
          horizonSeq: sql`GREATEST(${syncCompactionHorizons.horizonSeq}, ${upToSeq})`,
          compactedAt: now,
          lastPrunedCount: deletedCount,
        },
      });

    return { deletedCount, newHorizon: upToSeq };
  });
}

// ==========================================
// 5. Sync Pull API (ADR-018 Snapshot-Consistent)
// ==========================================

export async function getSyncPull(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  query: SyncPullQuery,
): Promise<{ status: 200; data: SyncPullResponse } | { status: 410; data: SyncPull410Response }> {
  return await withTransaction(dbOrTx, async (tx) => {
    const rawCursor =
      typeof query.cursor === 'string' ? BigInt(query.cursor) : BigInt(query.cursor ?? 0);
    const limit = Math.min(Math.max(Number(query.limit ?? 50), 1), 500);

    // 1. Evaluate persistent compaction horizon (ADR-018 Rule 1 & 2)
    const [horizonRow] = await tx
      .select({ horizonSeq: syncCompactionHorizons.horizonSeq })
      .from(syncCompactionHorizons)
      .where(eq(syncCompactionHorizons.workspaceId, workspaceId))
      .limit(1);

    const horizonSeq = horizonRow?.horizonSeq ?? 0n;

    // Rule 2: Return 410 Gone only when cursor < horizon_seq
    if (rawCursor < horizonSeq) {
      return {
        status: 410,
        data: { action: 'full_resync' },
      };
    }

    // 2. Fetch incremental changes
    const conditions = [eq(syncChanges.workspaceId, workspaceId), gt(syncChanges.seq, rawCursor)];

    if (query.entity_types) {
      const types = query.entity_types
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      if (types.length > 0) {
        conditions.push(inArray(syncChanges.entityType, types));
      }
    }

    const rows = await tx
      .select()
      .from(syncChanges)
      .where(and(...conditions))
      .orderBy(asc(syncChanges.seq))
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;

    // 3. Hydrate change items
    const changes: SyncPullResponse['changes'] = [];

    for (const r of pageRows) {
      if (r.op === 'delete') {
        // Tombstone: do not expose deleted health payload
        changes.push({
          seq: Number(r.seq),
          entity_type: r.entityType,
          entity_id: r.entityId,
          op: 'delete',
          version: r.entityVersion,
          changed_at: new Date(r.changedAt).toISOString(),
          data: null,
        });
        continue;
      }

      // Upsert: hydrate entity representation from domain store
      let entityData: Record<string, unknown> | null = null;
      let effectiveOp: 'upsert' | 'delete' = 'upsert';

      try {
        switch (r.entityType) {
          case 'blood_pressure_reading': {
            const reading = await getBloodPressureReadingById(tx, workspaceId, r.entityId);
            if (reading && !reading.deleted_at) {
              entityData = reading as unknown as Record<string, unknown>;
            } else {
              effectiveOp = 'delete';
            }
            break;
          }
          case 'glucose_reading': {
            const reading = await getGlucoseReadingById(tx, workspaceId, r.entityId);
            if (reading && !reading.deleted_at) {
              entityData = reading as unknown as Record<string, unknown>;
            } else {
              effectiveOp = 'delete';
            }
            break;
          }
          case 'body_composition_measurement': {
            const measurement = await getBodyCompositionMeasurementById(
              tx,
              workspaceId,
              r.entityId,
            );
            if (measurement && !measurement.deleted_at) {
              entityData = measurement as unknown as Record<string, unknown>;
            } else {
              effectiveOp = 'delete';
            }
            break;
          }
          case 'sleep_session': {
            const session = await getSleepSessionById(tx, workspaceId, r.entityId);
            if (session && !session.deleted_at) {
              entityData = session as unknown as Record<string, unknown>;
            } else {
              effectiveOp = 'delete';
            }
            break;
          }
          case 'exercise_session': {
            const session = await getExerciseSessionById(tx, workspaceId, r.entityId);
            if (session && !session.deleted_at) {
              entityData = session as unknown as Record<string, unknown>;
            } else {
              effectiveOp = 'delete';
            }
            break;
          }
          case 'observation': {
            const obs = await getObservationById(tx, workspaceId, r.entityId);
            if (obs) {
              entityData = obs as unknown as Record<string, unknown>;
            } else {
              effectiveOp = 'delete';
            }
            break;
          }
          default:
            effectiveOp = 'delete';
        }
      } catch {
        effectiveOp = 'delete';
      }

      changes.push({
        seq: Number(r.seq),
        entity_type: r.entityType,
        entity_id: r.entityId,
        op: effectiveOp,
        version: r.entityVersion,
        changed_at: new Date(r.changedAt).toISOString(),
        data: effectiveOp === 'delete' ? null : entityData,
      });
    }

    const nextCursor =
      pageRows.length > 0 ? Number(pageRows[pageRows.length - 1]!.seq) : Number(rawCursor);

    return {
      status: 200,
      data: {
        changes,
        next_cursor: nextCursor,
        has_more: hasMore,
      },
    };
  });
}

// ==========================================
// 6. Push Engine (Savepoint Isolation)
// ==========================================

/**
 * Dedicated sync observation write path with deduplication and change-log integration.
 */
async function dispatchObservationPush(
  tx: DatabaseOrTransaction,
  workspaceId: string,
  clientId: string,
  op: SyncPushOp,
): Promise<SyncPushResultItem> {
  const data = (op.data ?? {}) as Record<string, unknown>;

  if (op.op === 'delete') {
    const [existing] = await tx
      .select({
        id: observations.id,
        version: observations.version,
        deletedAt: observations.deletedAt,
      })
      .from(observations)
      .where(and(eq(observations.id, op.entity_id), eq(observations.workspaceId, workspaceId)))
      .limit(1);

    if (!existing) {
      throw new NotFoundError('Observation not found.');
    }

    if (existing.deletedAt !== null) {
      return {
        client_op_id: op.client_op_id,
        status: 'duplicate',
        entity_version: existing.version,
      };
    }

    const nextVersion = existing.version + 1;
    const now = new Date().toISOString();

    await tx
      .update(observations)
      .set({ deletedAt: now, version: nextVersion, updatedAt: now })
      .where(and(eq(observations.id, op.entity_id), eq(observations.workspaceId, workspaceId)));

    const change = await appendChangeLog(tx, {
      workspaceId,
      entityType: 'observation',
      entityId: op.entity_id,
      op: 'delete',
      entityVersion: nextVersion,
      originClientId: clientId,
    });

    return {
      client_op_id: op.client_op_id,
      status: 'applied',
      entity_version: nextVersion,
      seq: Number(change.seq),
    };
  }

  // op === 'upsert'
  const metricCode = data.metric_code as string;
  if (!metricCode) {
    throw new ValidationError('Missing metric_code in observation data.');
  }

  // Validate metric code against catalogue
  const [metricDef] = await tx
    .select()
    .from(metricDefinitions)
    .where(eq(metricDefinitions.code, metricCode))
    .limit(1);

  if (!metricDef) {
    throw new ValidationError(`Unknown metric code '${metricCode}'.`);
  }

  // Resolve source ID
  let sourceId = data.source_id as string | undefined;
  if (!sourceId) {
    const [manualSource] = await tx
      .select({ id: dataSources.id })
      .from(dataSources)
      .where(
        and(eq(dataSources.workspaceId, workspaceId), eq(dataSources.sourceType, 'manual_entry')),
      )
      .limit(1);

    if (!manualSource) {
      throw new InternalServerError('Manual entry data source is not configured.');
    }
    sourceId = manualSource.id;
  }

  const dedupeKey =
    typeof data.dedupe_key === 'string' && data.dedupe_key.trim().length > 0
      ? data.dedupe_key.trim()
      : buildObservationDedupeKey({
          workspace_id: workspaceId,
          metric: metricCode,
          start: String(data.start_at),
          end: String(data.end_at),
          value: Number(data.value_numeric),
          source: (data.source as string) ?? 'manual_entry',
          data_origin: (data.data_origin as string) ?? undefined,
          external_id: (data.external_id as string) ?? undefined,
        });

  // Check if dedupe key already exists active
  const [existingDedupe] = await tx
    .select({ id: observations.id, version: observations.version })
    .from(observations)
    .where(
      and(
        eq(observations.workspaceId, workspaceId),
        eq(observations.dedupeKey, dedupeKey),
        isNull(observations.deletedAt),
      ),
    )
    .limit(1);

  if (existingDedupe) {
    const [latestChange] = await tx
      .select({ seq: syncChanges.seq })
      .from(syncChanges)
      .where(
        and(eq(syncChanges.workspaceId, workspaceId), eq(syncChanges.entityId, existingDedupe.id)),
      )
      .orderBy(desc(syncChanges.seq))
      .limit(1);

    return {
      client_op_id: op.client_op_id,
      status: 'duplicate',
      entity_version: existingDedupe.version,
      seq: latestChange ? Number(latestChange.seq) : undefined,
    };
  }

  // Insert observation with ON CONFLICT DO NOTHING
  const now = new Date().toISOString();
  const insertSql = sql`
    INSERT INTO observations (
      id, workspace_id, metric_code, value_numeric, original_value, original_unit,
      start_at, end_at, tz_offset_minutes, tz_id, local_date,
      source_id, device_id, data_origin, external_id, external_updated_at,
      recording_method, dedupe_key, status, version, created_at, updated_at
    ) VALUES (
      ${op.entity_id}, ${workspaceId}, ${metricCode}, ${String(data.value_numeric)},
      ${data.original_value !== undefined && data.original_value !== null ? String(data.original_value) : null},
      ${(data.original_unit as string) ?? null},
      ${String(data.start_at)}, ${String(data.end_at)}, ${Number(data.tz_offset_minutes)}, ${(data.tz_id as string) ?? null},
      ${String(data.local_date)}, ${sourceId}, ${(data.device_id as string) ?? null},
      ${(data.data_origin as string) ?? null}, ${(data.external_id as string) ?? null},
      ${(data.external_updated_at as string) ?? null}, ${(data.recording_method as string) ?? null},
      ${dedupeKey}, 'active', 1, ${now}, ${now}
    )
    ON CONFLICT (workspace_id, dedupe_key)
    WHERE dedupe_key IS NOT NULL AND deleted_at IS NULL
    DO NOTHING
    RETURNING id;
  `;

  const insertResult = await tx.execute(insertSql);
  const rows = insertResult.rows as unknown as Array<{ id: string }>;

  if (rows && rows.length > 0 && rows[0]?.id) {
    // New observation applied: append exactly one change log entry
    const change = await appendChangeLog(tx, {
      workspaceId,
      entityType: 'observation',
      entityId: op.entity_id,
      op: 'upsert',
      entityVersion: 1,
      originClientId: clientId,
    });

    return {
      client_op_id: op.client_op_id,
      status: 'applied',
      entity_version: 1,
      seq: Number(change.seq),
    };
  }

  // Duplicate conflict on dedupe key during concurrent insertion
  const [existing] = await tx
    .select({ id: observations.id, version: observations.version })
    .from(observations)
    .where(
      and(
        eq(observations.workspaceId, workspaceId),
        eq(observations.dedupeKey, dedupeKey),
        isNull(observations.deletedAt),
      ),
    )
    .limit(1);

  return {
    client_op_id: op.client_op_id,
    status: 'duplicate',
    entity_version: existing?.version ?? 1,
  };
}

/**
 * Dispatches a single domain operation to its corresponding service.
 */
async function dispatchSingleOp(
  tx: DatabaseOrTransaction,
  workspaceId: string,
  clientId: string,
  op: SyncPushOp,
): Promise<SyncPushResultItem> {
  const data = (op.data ?? {}) as Record<string, unknown>;

  switch (op.entity_type) {
    case 'blood_pressure_reading': {
      if (op.op === 'upsert') {
        if (op.base_version !== null && op.base_version !== undefined) {
          const parsed = bloodPressureUpdateRequestSchema.safeParse({
            ...data,
            base_version: op.base_version,
          });
          if (!parsed.success) {
            throw new ValidationError(
              'Invalid blood pressure update payload',
              formatZodIssues(parsed.error.issues),
            );
          }
          const updated = await patchBloodPressureReading(
            tx,
            workspaceId,
            op.entity_id,
            parsed.data as any,
          );
          const [change] = await tx
            .select({ seq: syncChanges.seq })
            .from(syncChanges)
            .where(
              and(eq(syncChanges.workspaceId, workspaceId), eq(syncChanges.entityId, op.entity_id)),
            )
            .orderBy(desc(syncChanges.seq))
            .limit(1);
          return {
            client_op_id: op.client_op_id,
            status: 'applied',
            entity_version: updated.version,
            seq: Number(change?.seq ?? 0),
          };
        }
        const parsed = bloodPressureCreateRequestSchema.safeParse(data);
        if (!parsed.success) {
          throw new ValidationError(
            'Invalid blood pressure create payload',
            formatZodIssues(parsed.error.issues),
          );
        }
        const res = await putBloodPressureReading(
          tx,
          workspaceId,
          op.entity_id,
          parsed.data as any,
        );
        const [change] = await tx
          .select({ seq: syncChanges.seq })
          .from(syncChanges)
          .where(
            and(eq(syncChanges.workspaceId, workspaceId), eq(syncChanges.entityId, op.entity_id)),
          )
          .orderBy(desc(syncChanges.seq))
          .limit(1);
        return {
          client_op_id: op.client_op_id,
          status: res.status === 200 ? 'duplicate' : 'applied',
          entity_version: res.data.version,
          seq: Number(change?.seq ?? 0),
        };
      }
      // op === 'delete'
      await deleteBloodPressureReading(tx, workspaceId, op.entity_id);
      const [change] = await tx
        .select({ seq: syncChanges.seq, version: syncChanges.entityVersion })
        .from(syncChanges)
        .where(
          and(eq(syncChanges.workspaceId, workspaceId), eq(syncChanges.entityId, op.entity_id)),
        )
        .orderBy(desc(syncChanges.seq))
        .limit(1);
      return {
        client_op_id: op.client_op_id,
        status: 'applied',
        entity_version: change?.version ?? 2,
        seq: Number(change?.seq ?? 0),
      };
    }

    case 'glucose_reading': {
      if (op.op === 'upsert') {
        if (op.base_version !== null && op.base_version !== undefined) {
          const parsed = glucoseUpdateRequestSchema.safeParse({
            ...data,
            base_version: op.base_version,
          });
          if (!parsed.success) {
            throw new ValidationError(
              'Invalid glucose update payload',
              formatZodIssues(parsed.error.issues),
            );
          }
          const updated = await patchGlucoseReading(
            tx,
            workspaceId,
            op.entity_id,
            parsed.data as any,
          );
          const [change] = await tx
            .select({ seq: syncChanges.seq })
            .from(syncChanges)
            .where(
              and(eq(syncChanges.workspaceId, workspaceId), eq(syncChanges.entityId, op.entity_id)),
            )
            .orderBy(desc(syncChanges.seq))
            .limit(1);
          return {
            client_op_id: op.client_op_id,
            status: 'applied',
            entity_version: updated.version,
            seq: Number(change?.seq ?? 0),
          };
        }
        const parsed = glucoseCreateRequestSchema.safeParse(data);
        if (!parsed.success) {
          throw new ValidationError(
            'Invalid glucose create payload',
            formatZodIssues(parsed.error.issues),
          );
        }
        const res = await putGlucoseReading(tx, workspaceId, op.entity_id, parsed.data as any);
        const [change] = await tx
          .select({ seq: syncChanges.seq })
          .from(syncChanges)
          .where(
            and(eq(syncChanges.workspaceId, workspaceId), eq(syncChanges.entityId, op.entity_id)),
          )
          .orderBy(desc(syncChanges.seq))
          .limit(1);
        return {
          client_op_id: op.client_op_id,
          status: res.status === 200 ? 'duplicate' : 'applied',
          entity_version: res.data.version,
          seq: Number(change?.seq ?? 0),
        };
      }
      // op === 'delete'
      await deleteGlucoseReading(tx, workspaceId, op.entity_id);
      const [change] = await tx
        .select({ seq: syncChanges.seq, version: syncChanges.entityVersion })
        .from(syncChanges)
        .where(
          and(eq(syncChanges.workspaceId, workspaceId), eq(syncChanges.entityId, op.entity_id)),
        )
        .orderBy(desc(syncChanges.seq))
        .limit(1);
      return {
        client_op_id: op.client_op_id,
        status: 'applied',
        entity_version: change?.version ?? 2,
        seq: Number(change?.seq ?? 0),
      };
    }

    case 'body_composition_measurement': {
      if (op.op === 'upsert') {
        const parsed = bodyCompositionCreateRequestSchema.safeParse(data);
        if (!parsed.success) {
          throw new ValidationError(
            'Invalid body composition create payload',
            formatZodIssues(parsed.error.issues),
          );
        }
        const res = await putBodyCompositionMeasurement(
          tx,
          workspaceId,
          op.entity_id,
          parsed.data as any,
        );
        const [change] = await tx
          .select({ seq: syncChanges.seq })
          .from(syncChanges)
          .where(
            and(eq(syncChanges.workspaceId, workspaceId), eq(syncChanges.entityId, op.entity_id)),
          )
          .orderBy(desc(syncChanges.seq))
          .limit(1);
        return {
          client_op_id: op.client_op_id,
          status: res.status === 200 ? 'duplicate' : 'applied',
          entity_version: res.data.version,
          seq: Number(change?.seq ?? 0),
        };
      }
      // op === 'delete'
      await deleteBodyCompositionMeasurement(tx, workspaceId, op.entity_id);
      const [change] = await tx
        .select({ seq: syncChanges.seq, version: syncChanges.entityVersion })
        .from(syncChanges)
        .where(
          and(eq(syncChanges.workspaceId, workspaceId), eq(syncChanges.entityId, op.entity_id)),
        )
        .orderBy(desc(syncChanges.seq))
        .limit(1);
      return {
        client_op_id: op.client_op_id,
        status: 'applied',
        entity_version: change?.version ?? 2,
        seq: Number(change?.seq ?? 0),
      };
    }

    case 'sleep_session': {
      if (op.op === 'upsert') {
        const parsed = sleepSessionCreateRequestSchema.safeParse(data);
        if (!parsed.success) {
          throw new ValidationError(
            'Invalid sleep session create payload',
            formatZodIssues(parsed.error.issues),
          );
        }
        const res = await putSleepSession(tx, workspaceId, op.entity_id, parsed.data as any);
        const [change] = await tx
          .select({ seq: syncChanges.seq })
          .from(syncChanges)
          .where(
            and(eq(syncChanges.workspaceId, workspaceId), eq(syncChanges.entityId, op.entity_id)),
          )
          .orderBy(desc(syncChanges.seq))
          .limit(1);
        return {
          client_op_id: op.client_op_id,
          status: res.status === 200 ? 'duplicate' : 'applied',
          entity_version: res.data.version,
          seq: Number(change?.seq ?? 0),
        };
      }
      // op === 'delete'
      await deleteSleepSession(tx, workspaceId, op.entity_id);
      const [change] = await tx
        .select({ seq: syncChanges.seq, version: syncChanges.entityVersion })
        .from(syncChanges)
        .where(
          and(eq(syncChanges.workspaceId, workspaceId), eq(syncChanges.entityId, op.entity_id)),
        )
        .orderBy(desc(syncChanges.seq))
        .limit(1);
      return {
        client_op_id: op.client_op_id,
        status: 'applied',
        entity_version: change?.version ?? 2,
        seq: Number(change?.seq ?? 0),
      };
    }

    case 'exercise_session': {
      if (op.op === 'upsert') {
        const parsed = exerciseSessionCreateRequestSchema.safeParse(data);
        if (!parsed.success) {
          throw new ValidationError(
            'Invalid exercise session create payload',
            formatZodIssues(parsed.error.issues),
          );
        }
        const res = await putExerciseSession(tx, workspaceId, op.entity_id, parsed.data as any);
        const [change] = await tx
          .select({ seq: syncChanges.seq })
          .from(syncChanges)
          .where(
            and(eq(syncChanges.workspaceId, workspaceId), eq(syncChanges.entityId, op.entity_id)),
          )
          .orderBy(desc(syncChanges.seq))
          .limit(1);
        return {
          client_op_id: op.client_op_id,
          status: res.status === 200 ? 'duplicate' : 'applied',
          entity_version: res.data.version,
          seq: Number(change?.seq ?? 0),
        };
      }
      // op === 'delete'
      await deleteExerciseSession(tx, workspaceId, op.entity_id);
      const [change] = await tx
        .select({ seq: syncChanges.seq, version: syncChanges.entityVersion })
        .from(syncChanges)
        .where(
          and(eq(syncChanges.workspaceId, workspaceId), eq(syncChanges.entityId, op.entity_id)),
        )
        .orderBy(desc(syncChanges.seq))
        .limit(1);
      return {
        client_op_id: op.client_op_id,
        status: 'applied',
        entity_version: change?.version ?? 2,
        seq: Number(change?.seq ?? 0),
      };
    }

    case 'observation': {
      return await dispatchObservationPush(tx, workspaceId, clientId, op);
    }

    default:
      throw new ValidationError(`Unsupported entity_type: '${(op as any).entity_type}'`);
  }
}

/**
 * Processes a single outbox op within an explicit PostgreSQL savepoint.
 */
async function processSinglePushOp(
  outerTx: DatabaseOrTransaction,
  workspaceId: string,
  clientId: string,
  op: SyncPushOp,
  index: number,
): Promise<SyncPushResultItem> {
  const requestHash = computeOpHash(op);

  // 1. Idempotency lookup
  const [existingKey] = await outerTx
    .select()
    .from(idempotencyKeys)
    .where(
      and(
        eq(idempotencyKeys.workspaceId, workspaceId),
        eq(idempotencyKeys.clientId, clientId),
        eq(idempotencyKeys.clientOpId, op.client_op_id),
      ),
    )
    .limit(1);

  if (existingKey) {
    if (existingKey.requestHash === requestHash) {
      // Identical request hash -> replay cached result
      const cached = existingKey.responseBody as SyncPushResultItem;
      if (cached.status === 'applied') {
        return {
          client_op_id: op.client_op_id,
          status: 'duplicate',
          entity_version: cached.entity_version,
          seq: cached.seq,
        };
      }
      return cached;
    }

    // Differing payload with same client_op_id -> rejected
    return {
      client_op_id: op.client_op_id,
      status: 'rejected',
      problem: {
        type: 'https://health.goutamprusty.com/problems/idempotency-key-mismatch',
        title: 'Idempotency Key Mismatch',
        status: 422,
        detail: 'Operation ID was previously used with a different payload.',
        instance: `/api/v1/sync/push#${op.client_op_id}`,
      },
    };
  }

  // 2. New operation: execute within per-operation savepoint
  const spName = `sync_op_${index}_${crypto.randomBytes(4).toString('hex')}`;
  await outerTx.execute(sql.raw(`SAVEPOINT ${spName}`));

  try {
    const outcome = await dispatchSingleOp(outerTx, workspaceId, clientId, op);
    await outerTx.execute(sql.raw(`RELEASE SAVEPOINT ${spName}`));

    // Store successful outcome in idempotencyKeys
    await outerTx.insert(idempotencyKeys).values({
      workspaceId,
      clientId,
      clientOpId: op.client_op_id,
      requestHash,
      responseStatus: 200,
      responseBody: outcome,
      createdAt: new Date().toISOString(),
    });

    return outcome;
  } catch (err: unknown) {
    // Roll back to savepoint immediately to restore PostgreSQL transaction state
    await outerTx.execute(sql.raw(`ROLLBACK TO SAVEPOINT ${spName}`));

    if (err instanceof ConflictError) {
      const conflictOutcome: SyncPushResultItem = {
        client_op_id: op.client_op_id,
        status: 'conflict',
        current: (err as any).currentRecord ?? (err as any).details ?? {},
      };

      await outerTx.insert(idempotencyKeys).values({
        workspaceId,
        clientId,
        clientOpId: op.client_op_id,
        requestHash,
        responseStatus: 409,
        responseBody: conflictOutcome,
        createdAt: new Date().toISOString(),
      });

      return conflictOutcome;
    }

    const isDbValidation =
      (err as any)?.code === '23514' ||
      (err as any)?.code === '23502' ||
      (err as any)?.code === '23503' ||
      (err as any)?.cause?.code === '23514' ||
      (err as any)?.cause?.code === '23502' ||
      (err as any)?.cause?.code === '23503';

    if (
      err instanceof ValidationError ||
      err instanceof NotFoundError ||
      (err as any)?.status === 422 ||
      isDbValidation
    ) {
      const problem = {
        type: 'https://health.goutamprusty.com/problems/validation-error',
        title: 'Validation failed',
        status: 422,
        detail: (err as Error).message,
        instance: `/api/v1/sync/push#${op.client_op_id}`,
        errors: (err as any).errors ?? [],
      };

      const rejectedOutcome: SyncPushResultItem = {
        client_op_id: op.client_op_id,
        status: 'rejected',
        problem,
      };

      await outerTx.insert(idempotencyKeys).values({
        workspaceId,
        clientId,
        clientOpId: op.client_op_id,
        requestHash,
        responseStatus: 422,
        responseBody: rejectedOutcome,
        createdAt: new Date().toISOString(),
      });

      return rejectedOutcome;
    }

    // System / connection errors rethrow to abort outer batch transaction
    throw err;
  }
}

export async function processSyncPush(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  request: SyncPushRequest,
): Promise<SyncPushResponse> {
  // Verify client is registered in caller's workspace
  const [client] = await dbOrTx
    .select({ id: syncClients.id })
    .from(syncClients)
    .where(and(eq(syncClients.id, request.client_id), eq(syncClients.workspaceId, workspaceId)))
    .limit(1);

  if (!client) {
    throw new NotFoundError('Sync client not registered in workspace.');
  }

  return await withTransaction(dbOrTx, async (outerTx) => {
    // 1. Acquire per-workspace transaction advisory lock (ADR-006)
    await outerTx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`);

    // 2. Update client last_push_at and last_seen_at
    const now = new Date().toISOString();
    await outerTx
      .update(syncClients)
      .set({
        lastPushAt: now,
        lastSeenAt: now,
        updatedAt: now,
      })
      .where(and(eq(syncClients.id, request.client_id), eq(syncClients.workspaceId, workspaceId)));

    // 3. Process ops in order within per-operation savepoints
    const results: SyncPushResultItem[] = [];

    for (let i = 0; i < request.ops.length; i++) {
      const op = request.ops[i]!;
      const result = await processSinglePushOp(outerTx, workspaceId, request.client_id, op, i);
      results.push(result);
    }

    return {
      results,
      server_time: now,
    };
  });
}
