import 'server-only';
import { eq, and, desc, gte, lt, isNull, sql, inArray } from 'drizzle-orm';
import type { DatabaseOrTransaction } from '../../db/client';
import { exerciseSessions, dataSources, devices } from '../../db/schema';
import {
  type ExerciseSessionCreateRequest,
  type ExerciseSessionResponse,
  type ExerciseSessionListQuery,
} from '@vitaliq/contracts';
import {
  decodeCursor,
  buildKeysetCondition,
  buildPaginatedResponse,
  type PaginatedResult,
} from '../../http/pagination';
import { NotFoundError, ConflictError, ValidationError } from '../../http/errors';
import { appendChangeLog } from '../sync/change-log';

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

function normalizeInstant(val: string | Date): number {
  return new Date(val).getTime();
}

function normalizeNullableString(val: string | null | undefined): string | null {
  return val === undefined || val === null || val === '' ? null : val;
}

function normalizeNullableNumber(val: number | null | undefined): number | null {
  return val === undefined || val === null ? null : val;
}

function areExerciseSessionsEqual(
  existing: typeof exerciseSessions.$inferSelect,
  incoming: ExerciseSessionCreateRequest,
): boolean {
  if (existing.exerciseType !== incoming.exercise_type) return false;
  if (normalizeNullableString(existing.title) !== normalizeNullableString(incoming.title))
    return false;
  if (normalizeInstant(existing.startAt) !== normalizeInstant(incoming.start_at)) return false;
  if (normalizeInstant(existing.endAt) !== normalizeInstant(incoming.end_at)) return false;
  if (existing.tzOffsetMinutes !== incoming.tz_offset_minutes) return false;
  if (normalizeNullableString(existing.tzId) !== normalizeNullableString(incoming.tz_id))
    return false;
  if (existing.localDate !== incoming.local_date) return false;
  if (existing.durationSeconds !== incoming.duration_seconds) return false;

  const exEnergy = existing.activeEnergyKcal !== null ? Number(existing.activeEnergyKcal) : null;
  const inEnergy = normalizeNullableNumber(incoming.active_energy_kcal);
  if (exEnergy !== inEnergy) {
    if (exEnergy === null || inEnergy === null || Math.abs(exEnergy - inEnergy) > 0.01)
      return false;
  }

  const exDist = existing.distanceM !== null ? Number(existing.distanceM) : null;
  const inDist = normalizeNullableNumber(incoming.distance_m);
  if (exDist !== inDist) {
    if (exDist === null || inDist === null || Math.abs(exDist - inDist) > 0.01) return false;
  }

  if (
    normalizeNullableNumber(existing.avgHeartRateBpm) !==
    normalizeNullableNumber(incoming.avg_heart_rate_bpm)
  )
    return false;
  if (
    normalizeNullableNumber(existing.maxHeartRateBpm) !==
    normalizeNullableNumber(incoming.max_heart_rate_bpm)
  )
    return false;
  if (normalizeNullableString(existing.deviceId) !== normalizeNullableString(incoming.device_id))
    return false;

  return true;
}

function mapExerciseSessionToResponse(
  row: typeof exerciseSessions.$inferSelect,
  sourceRow: { sourceType: string; displayName: string } | undefined,
  deviceRow: { id: string; kind: string; manufacturer: string; model: string } | undefined,
): ExerciseSessionResponse {
  return {
    id: row.id,
    version: row.version,
    exercise_type: row.exerciseType,
    title: row.title ?? null,
    start_at: new Date(row.startAt).toISOString(),
    end_at: new Date(row.endAt).toISOString(),
    tz_offset_minutes: row.tzOffsetMinutes,
    tz_id: row.tzId ?? null,
    local_date: row.localDate,
    duration_seconds: row.durationSeconds,
    active_energy_kcal: row.activeEnergyKcal !== null ? Number(row.activeEnergyKcal) : null,
    distance_m: row.distanceM !== null ? Number(row.distanceM) : null,
    avg_heart_rate_bpm: row.avgHeartRateBpm !== null ? Number(row.avgHeartRateBpm) : null,
    max_heart_rate_bpm: row.maxHeartRateBpm !== null ? Number(row.maxHeartRateBpm) : null,
    source: {
      type: (sourceRow?.sourceType ?? 'manual_entry') as any,
      display_name: sourceRow?.displayName ?? 'Manual Entry',
    },
    device: deviceRow
      ? {
          id: deviceRow.id,
          kind: deviceRow.kind,
          manufacturer: deviceRow.manufacturer,
          model: deviceRow.model,
        }
      : null,
    data_origin: row.dataOrigin ?? null,
    external_id: row.externalId ?? null,
    recording_method: row.recordingMethod ?? null,
    status: row.status as 'active' | 'source_deleted' | 'superseded',
    created_at: new Date(row.createdAt).toISOString(),
    updated_at: new Date(row.updatedAt).toISOString(),
    deleted_at: row.deletedAt ? new Date(row.deletedAt).toISOString() : null,
  };
}

/**
 * Idempotently creates or replays an exercise session.
 */
export async function putExerciseSession(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  id: string,
  body: ExerciseSessionCreateRequest,
): Promise<{ status: 200 | 201; data: ExerciseSessionResponse }> {
  return await withTransaction(dbOrTx, async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`);

    // 1. Query existing reading in caller workspace
    const [existing] = await tx
      .select()
      .from(exerciseSessions)
      .where(and(eq(exerciseSessions.id, id), eq(exerciseSessions.workspaceId, workspaceId)))
      .limit(1);

    if (existing) {
      if (existing.deletedAt !== null) {
        throw new ConflictError('Cannot update or recreate a deleted exercise session.');
      }

      if (areExerciseSessionsEqual(existing, body)) {
        const [sourceRow] = await tx
          .select({ displayName: dataSources.displayName, sourceType: dataSources.sourceType })
          .from(dataSources)
          .where(
            and(eq(dataSources.id, existing.sourceId), eq(dataSources.workspaceId, workspaceId)),
          )
          .limit(1);

        let deviceRow:
          { id: string; kind: string; manufacturer: string; model: string } | undefined;
        if (existing.deviceId) {
          const [d] = await tx
            .select({
              id: devices.id,
              kind: devices.kind,
              manufacturer: devices.manufacturer,
              model: devices.model,
            })
            .from(devices)
            .where(and(eq(devices.id, existing.deviceId), eq(devices.workspaceId, workspaceId)))
            .limit(1);
          deviceRow = d;
        }

        return {
          status: 200,
          data: mapExerciseSessionToResponse(existing, sourceRow, deviceRow),
        };
      }

      throw new ConflictError(
        'An exercise session with this ID already exists with different data.',
      );
    }

    // 2. Prevent cross-workspace ID collision without existence leak
    const [foreign] = await tx
      .select({ id: exerciseSessions.id })
      .from(exerciseSessions)
      .where(eq(exerciseSessions.id, id))
      .limit(1);

    if (foreign) {
      throw new NotFoundError('Exercise session not found.');
    }

    // 3. Validate device ownership if provided
    let deviceRow: { id: string; kind: string; manufacturer: string; model: string } | undefined;
    if (body.device_id) {
      const [d] = await tx
        .select({
          id: devices.id,
          kind: devices.kind,
          manufacturer: devices.manufacturer,
          model: devices.model,
        })
        .from(devices)
        .where(and(eq(devices.id, body.device_id), eq(devices.workspaceId, workspaceId)))
        .limit(1);

      if (!d) {
        throw new ValidationError('Invalid device reference.', [
          {
            path: 'device_id',
            code: 'custom',
            message: 'Referenced device does not exist.',
          },
        ]);
      }
      deviceRow = d;
    }

    // 4. Resolve data source
    let sourceId: string;
    let sourceRow: { id: string; displayName: string; sourceType: string } | undefined;

    if (body.source_id) {
      const [s] = await tx
        .select({
          id: dataSources.id,
          displayName: dataSources.displayName,
          sourceType: dataSources.sourceType,
        })
        .from(dataSources)
        .where(and(eq(dataSources.id, body.source_id), eq(dataSources.workspaceId, workspaceId)))
        .limit(1);
      if (!s) {
        throw new ValidationError('Referenced data source does not exist.');
      }
      sourceId = s.id;
      sourceRow = s;
    } else if (body.source) {
      const [s] = await tx
        .select({
          id: dataSources.id,
          displayName: dataSources.displayName,
          sourceType: dataSources.sourceType,
        })
        .from(dataSources)
        .where(
          and(eq(dataSources.sourceType, body.source), eq(dataSources.workspaceId, workspaceId)),
        )
        .limit(1);
      if (s) {
        sourceId = s.id;
        sourceRow = s;
      } else {
        const [manual] = await tx
          .select({
            id: dataSources.id,
            displayName: dataSources.displayName,
            sourceType: dataSources.sourceType,
          })
          .from(dataSources)
          .where(
            and(
              eq(dataSources.sourceType, 'manual_entry'),
              eq(dataSources.workspaceId, workspaceId),
            ),
          )
          .limit(1);
        sourceId = manual!.id;
        sourceRow = manual;
      }
    } else {
      const [manual] = await tx
        .select({
          id: dataSources.id,
          displayName: dataSources.displayName,
          sourceType: dataSources.sourceType,
        })
        .from(dataSources)
        .where(
          and(eq(dataSources.sourceType, 'manual_entry'), eq(dataSources.workspaceId, workspaceId)),
        )
        .limit(1);
      sourceId = manual!.id;
      sourceRow = manual;
    }

    const dedupeKey = body.external_id
      ? `${sourceRow?.sourceType ?? 'manual_entry'}:${body.data_origin ?? ''}:${body.external_id}`
      : null;

    // 5. Insert exercise session
    const [insertedSession] = await tx
      .insert(exerciseSessions)
      .values({
        id,
        workspaceId,
        exerciseType: body.exercise_type,
        title: body.title ?? null,
        startAt: body.start_at,
        endAt: body.end_at,
        tzOffsetMinutes: body.tz_offset_minutes,
        tzId: body.tz_id ?? null,
        localDate: body.local_date,
        durationSeconds: body.duration_seconds,
        activeEnergyKcal:
          body.active_energy_kcal !== undefined && body.active_energy_kcal !== null
            ? body.active_energy_kcal.toString()
            : null,
        distanceM:
          body.distance_m !== undefined && body.distance_m !== null
            ? body.distance_m.toString()
            : null,
        avgHeartRateBpm: body.avg_heart_rate_bpm ?? null,
        maxHeartRateBpm: body.max_heart_rate_bpm ?? null,
        deviceId: body.device_id ?? null,
        sourceId,
        dataOrigin: body.data_origin ?? null,
        externalId: body.external_id ?? null,
        recordingMethod: body.recording_method ?? null,
        dedupeKey,
        status: 'active',
        version: 1,
      })
      .returning();

    // 6. Append to change log
    await appendChangeLog(tx, {
      workspaceId,
      entityType: 'exercise_session',
      entityId: id,
      op: 'upsert',
      entityVersion: 1,
    });

    return {
      status: 201,
      data: mapExerciseSessionToResponse(insertedSession!, sourceRow, deviceRow),
    };
  });
}

/**
 * Retrieves an active exercise session by ID.
 */
export async function getExerciseSessionById(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  id: string,
): Promise<ExerciseSessionResponse> {
  const [row] = await dbOrTx
    .select()
    .from(exerciseSessions)
    .where(
      and(
        eq(exerciseSessions.id, id),
        eq(exerciseSessions.workspaceId, workspaceId),
        isNull(exerciseSessions.deletedAt),
      ),
    )
    .limit(1);

  if (!row) {
    throw new NotFoundError('Exercise session not found.');
  }

  const [sourceRow] = await dbOrTx
    .select({ displayName: dataSources.displayName, sourceType: dataSources.sourceType })
    .from(dataSources)
    .where(and(eq(dataSources.id, row.sourceId), eq(dataSources.workspaceId, workspaceId)))
    .limit(1);

  let deviceRow: { id: string; kind: string; manufacturer: string; model: string } | undefined;
  if (row.deviceId) {
    const [d] = await dbOrTx
      .select({
        id: devices.id,
        kind: devices.kind,
        manufacturer: devices.manufacturer,
        model: devices.model,
      })
      .from(devices)
      .where(and(eq(devices.id, row.deviceId), eq(devices.workspaceId, workspaceId)))
      .limit(1);
    deviceRow = d;
  }

  return mapExerciseSessionToResponse(row, sourceRow, deviceRow);
}

/**
 * Lists exercise sessions with keyset pagination and filtering.
 */
export async function listExerciseSessions(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  query: ExerciseSessionListQuery,
): Promise<PaginatedResult<ExerciseSessionResponse>> {
  const limit = query.limit ?? 50;
  const decoded = query.cursor ? decodeCursor(query.cursor) : null;

  const conditions = [eq(exerciseSessions.workspaceId, workspaceId)];

  if (!query.include_deleted) {
    conditions.push(isNull(exerciseSessions.deletedAt));
  }

  if (query.from) {
    conditions.push(gte(exerciseSessions.startAt, query.from));
  }
  if (query.to) {
    conditions.push(lt(exerciseSessions.startAt, query.to));
  }
  if (query.exercise_type) {
    conditions.push(eq(exerciseSessions.exerciseType, query.exercise_type));
  }

  if (decoded) {
    conditions.push(
      buildKeysetCondition({
        cursor: decoded,
        sortColumn: exerciseSessions.startAt,
        idColumn: exerciseSessions.id,
        direction: 'desc',
      }),
    );
  }

  const rows = await dbOrTx
    .select()
    .from(exerciseSessions)
    .where(and(...conditions))
    .orderBy(desc(exerciseSessions.startAt), desc(exerciseSessions.id))
    .limit(limit + 1);

  if (rows.length === 0) {
    return buildPaginatedResponse({
      rows: [],
      limit,
      getSortKey: (item: ExerciseSessionResponse) => item.start_at,
      getId: (item: ExerciseSessionResponse) => item.id,
    });
  }

  const sourceIds = Array.from(new Set(rows.map((r) => r.sourceId)));
  const sourceRows = await dbOrTx
    .select({
      id: dataSources.id,
      displayName: dataSources.displayName,
      sourceType: dataSources.sourceType,
    })
    .from(dataSources)
    .where(and(eq(dataSources.workspaceId, workspaceId), inArray(dataSources.id, sourceIds)));
  const sourcesMap = new Map(sourceRows.map((s) => [s.id, s]));

  const deviceIds = Array.from(
    new Set(
      rows.map((r) => r.deviceId).filter((d): d is string => typeof d === 'string' && d.length > 0),
    ),
  );
  const devicesMap = new Map<
    string,
    { id: string; kind: string; manufacturer: string; model: string }
  >();
  if (deviceIds.length > 0) {
    const devRows = await dbOrTx
      .select({
        id: devices.id,
        kind: devices.kind,
        manufacturer: devices.manufacturer,
        model: devices.model,
      })
      .from(devices)
      .where(and(eq(devices.workspaceId, workspaceId), inArray(devices.id, deviceIds)));
    for (const d of devRows) {
      devicesMap.set(d.id, d);
    }
  }

  const mappedData = rows.map((row) =>
    mapExerciseSessionToResponse(
      row,
      sourcesMap.get(row.sourceId),
      row.deviceId ? devicesMap.get(row.deviceId) : undefined,
    ),
  );

  return buildPaginatedResponse({
    rows: mappedData,
    limit,
    getSortKey: (item) => item.start_at,
    getId: (item) => item.id,
  });
}

/**
 * Soft-deletes an exercise session returning 204.
 * Appends delete op to sync_changes. Repeated DELETE is idempotent 204.
 */
export async function deleteExerciseSession(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  id: string,
): Promise<void> {
  await withTransaction(dbOrTx, async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`);

    const [existing] = await tx
      .select()
      .from(exerciseSessions)
      .where(and(eq(exerciseSessions.id, id), eq(exerciseSessions.workspaceId, workspaceId)))
      .limit(1);

    if (!existing) {
      throw new NotFoundError('Exercise session not found.');
    }

    if (existing.deletedAt !== null) {
      return; // Idempotent 204
    }

    const nextVersion = existing.version + 1;
    await tx
      .update(exerciseSessions)
      .set({
        deletedAt: new Date().toISOString(),
        version: nextVersion,
        updatedAt: new Date().toISOString(),
      })
      .where(and(eq(exerciseSessions.id, id), eq(exerciseSessions.workspaceId, workspaceId)));

    await appendChangeLog(tx, {
      workspaceId,
      entityType: 'exercise_session',
      entityId: id,
      op: 'delete',
      entityVersion: nextVersion,
    });
  });
}
