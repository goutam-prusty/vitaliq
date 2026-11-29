import 'server-only';
import { eq, and, desc, asc, gte, lt, lte, isNull, sql, inArray } from 'drizzle-orm';
import type { DatabaseOrTransaction } from '../../db/client';
import { sleepSessions, sleepStages, dataSources, devices } from '../../db/schema';
import {
  type SleepSessionCreateRequest,
  type SleepSessionResponse,
  type SleepSessionListQuery,
  type SleepStageItem,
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

function areSleepSessionsEqual(
  existing: typeof sleepSessions.$inferSelect,
  existingStages: Array<typeof sleepStages.$inferSelect>,
  incoming: SleepSessionCreateRequest,
): boolean {
  if (normalizeInstant(existing.startAt) !== normalizeInstant(incoming.start_at)) return false;
  if (normalizeInstant(existing.endAt) !== normalizeInstant(incoming.end_at)) return false;
  if (existing.tzOffsetMinutes !== incoming.tz_offset_minutes) return false;
  if (normalizeNullableString(existing.tzId) !== normalizeNullableString(incoming.tz_id))
    return false;
  if (existing.localDate !== incoming.local_date) return false;
  if (existing.totalSleepMinutes !== incoming.total_sleep_minutes) return false;
  if (existing.awakeMinutes !== incoming.awake_minutes) return false;
  if (
    normalizeNullableNumber(existing.sleepScore) !== normalizeNullableNumber(incoming.sleep_score)
  )
    return false;
  if (normalizeNullableString(existing.deviceId) !== normalizeNullableString(incoming.device_id))
    return false;

  const incomingStages = incoming.stages ?? [];
  if (existingStages.length !== incomingStages.length) return false;

  // Compare stages sorted by startAt
  const sortedExisting = [...existingStages].sort(
    (a, b) => normalizeInstant(a.startAt) - normalizeInstant(b.startAt),
  );
  const sortedIncoming = [...incomingStages].sort(
    (a, b) => normalizeInstant(a.start_at) - normalizeInstant(b.start_at),
  );

  for (let i = 0; i < sortedExisting.length; i++) {
    const ex = sortedExisting[i]!;
    const inc = sortedIncoming[i]!;
    if (ex.stage !== inc.stage) return false;
    if (normalizeInstant(ex.startAt) !== normalizeInstant(inc.start_at)) return false;
    if (normalizeInstant(ex.endAt) !== normalizeInstant(inc.end_at)) return false;
  }

  return true;
}

function mapSleepSessionToResponse(
  row: typeof sleepSessions.$inferSelect,
  stagesList: Array<typeof sleepStages.$inferSelect>,
  sourceRow: { sourceType: string; displayName: string } | undefined,
  deviceRow: { id: string; kind: string; manufacturer: string; model: string } | undefined,
): SleepSessionResponse {
  const mappedStages: SleepStageItem[] = stagesList.map((st) => ({
    id: st.id,
    stage: st.stage as any,
    start_at: new Date(st.startAt).toISOString(),
    end_at: new Date(st.endAt).toISOString(),
  }));

  return {
    id: row.id,
    version: row.version,
    start_at: new Date(row.startAt).toISOString(),
    end_at: new Date(row.endAt).toISOString(),
    tz_offset_minutes: row.tzOffsetMinutes,
    tz_id: row.tzId ?? null,
    local_date: row.localDate,
    total_sleep_minutes: row.totalSleepMinutes,
    awake_minutes: row.awakeMinutes,
    sleep_score: row.sleepScore !== null ? Number(row.sleepScore) : null,
    stages: mappedStages,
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
 * Idempotently creates or replays a sleep session with embedded stages.
 */
export async function putSleepSession(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  id: string,
  body: SleepSessionCreateRequest,
): Promise<{ status: 200 | 201; data: SleepSessionResponse }> {
  return await withTransaction(dbOrTx, async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`);

    // 1. Query existing reading in caller workspace
    const [existing] = await tx
      .select()
      .from(sleepSessions)
      .where(and(eq(sleepSessions.id, id), eq(sleepSessions.workspaceId, workspaceId)))
      .limit(1);

    if (existing) {
      if (existing.deletedAt !== null) {
        throw new ConflictError('Cannot update or recreate a deleted sleep session.');
      }

      const existingStages = await tx
        .select()
        .from(sleepStages)
        .where(and(eq(sleepStages.sessionId, id), eq(sleepStages.workspaceId, workspaceId)));

      if (areSleepSessionsEqual(existing, existingStages, body)) {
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
          data: mapSleepSessionToResponse(existing, existingStages, sourceRow, deviceRow),
        };
      }

      throw new ConflictError('A sleep session with this ID already exists with different data.');
    }

    // 2. Prevent cross-workspace ID collision without existence leak
    const [foreign] = await tx
      .select({ id: sleepSessions.id })
      .from(sleepSessions)
      .where(eq(sleepSessions.id, id))
      .limit(1);

    if (foreign) {
      throw new NotFoundError('Sleep session not found.');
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

    // 5. Insert parent sleep session
    const [insertedSession] = await tx
      .insert(sleepSessions)
      .values({
        id,
        workspaceId,
        startAt: body.start_at,
        endAt: body.end_at,
        tzOffsetMinutes: body.tz_offset_minutes,
        tzId: body.tz_id ?? null,
        localDate: body.local_date,
        totalSleepMinutes: body.total_sleep_minutes,
        awakeMinutes: body.awake_minutes,
        sleepScore: body.sleep_score ?? null,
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

    // 6. Insert embedded stages atomically
    let insertedStages: Array<typeof sleepStages.$inferSelect> = [];
    if (body.stages && body.stages.length > 0) {
      const stagesToInsert = body.stages.map((st) => ({
        id: st.id ?? crypto.randomUUID(),
        sessionId: id,
        workspaceId,
        stage: st.stage,
        startAt: st.start_at,
        endAt: st.end_at,
      }));

      insertedStages = await tx.insert(sleepStages).values(stagesToInsert).returning();
    }

    // 7. Append to change log
    await appendChangeLog(tx, {
      workspaceId,
      entityType: 'sleep_session',
      entityId: id,
      op: 'upsert',
      entityVersion: 1,
    });

    return {
      status: 201,
      data: mapSleepSessionToResponse(insertedSession!, insertedStages, sourceRow, deviceRow),
    };
  });
}

/**
 * Retrieves an active sleep session by ID with its embedded stages.
 */
export async function getSleepSessionById(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  id: string,
): Promise<SleepSessionResponse> {
  const [row] = await dbOrTx
    .select()
    .from(sleepSessions)
    .where(
      and(
        eq(sleepSessions.id, id),
        eq(sleepSessions.workspaceId, workspaceId),
        isNull(sleepSessions.deletedAt),
      ),
    )
    .limit(1);

  if (!row) {
    throw new NotFoundError('Sleep session not found.');
  }

  const stagesList = await dbOrTx
    .select()
    .from(sleepStages)
    .where(and(eq(sleepStages.sessionId, id), eq(sleepStages.workspaceId, workspaceId)))
    .orderBy(asc(sleepStages.startAt));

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

  return mapSleepSessionToResponse(row, stagesList, sourceRow, deviceRow);
}

/**
 * Lists sleep sessions with keyset pagination and filtering.
 */
export async function listSleepSessions(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  query: SleepSessionListQuery,
): Promise<PaginatedResult<SleepSessionResponse>> {
  const limit = query.limit ?? 50;
  const decoded = query.cursor ? decodeCursor(query.cursor) : null;

  const conditions = [eq(sleepSessions.workspaceId, workspaceId)];

  if (!query.include_deleted) {
    conditions.push(isNull(sleepSessions.deletedAt));
  }

  if (query.from) {
    conditions.push(gte(sleepSessions.startAt, query.from));
  }
  if (query.to) {
    conditions.push(lt(sleepSessions.startAt, query.to));
  }
  if (query.local_date_from) {
    conditions.push(gte(sleepSessions.localDate, query.local_date_from));
  }
  if (query.local_date_to) {
    conditions.push(lte(sleepSessions.localDate, query.local_date_to));
  }

  if (decoded) {
    conditions.push(
      buildKeysetCondition({
        cursor: decoded,
        sortColumn: sleepSessions.startAt,
        idColumn: sleepSessions.id,
        direction: 'desc',
      }),
    );
  }

  const rows = await dbOrTx
    .select()
    .from(sleepSessions)
    .where(and(...conditions))
    .orderBy(desc(sleepSessions.startAt), desc(sleepSessions.id))
    .limit(limit + 1);

  if (rows.length === 0) {
    return buildPaginatedResponse({
      rows: [],
      limit,
      getSortKey: (item: SleepSessionResponse) => item.start_at,
      getId: (item: SleepSessionResponse) => item.id,
    });
  }

  const sessionIds = rows.map((r) => r.id);
  const allStages = await dbOrTx
    .select()
    .from(sleepStages)
    .where(
      and(eq(sleepStages.workspaceId, workspaceId), inArray(sleepStages.sessionId, sessionIds)),
    )
    .orderBy(asc(sleepStages.startAt));

  const stagesBySession = new Map<string, Array<typeof sleepStages.$inferSelect>>();
  for (const st of allStages) {
    const list = stagesBySession.get(st.sessionId) ?? [];
    list.push(st);
    stagesBySession.set(st.sessionId, list);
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
    mapSleepSessionToResponse(
      row,
      stagesBySession.get(row.id) ?? [],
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
 * Soft-deletes a sleep session returning 204.
 * Appends delete op to sync_changes. Repeated DELETE is idempotent 204.
 */
export async function deleteSleepSession(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  id: string,
): Promise<void> {
  await withTransaction(dbOrTx, async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`);

    const [existing] = await tx
      .select()
      .from(sleepSessions)
      .where(and(eq(sleepSessions.id, id), eq(sleepSessions.workspaceId, workspaceId)))
      .limit(1);

    if (!existing) {
      throw new NotFoundError('Sleep session not found.');
    }

    if (existing.deletedAt !== null) {
      return; // Idempotent 204
    }

    const nextVersion = existing.version + 1;
    await tx
      .update(sleepSessions)
      .set({
        deletedAt: new Date().toISOString(),
        version: nextVersion,
        updatedAt: new Date().toISOString(),
      })
      .where(and(eq(sleepSessions.id, id), eq(sleepSessions.workspaceId, workspaceId)));

    await appendChangeLog(tx, {
      workspaceId,
      entityType: 'sleep_session',
      entityId: id,
      op: 'delete',
      entityVersion: nextVersion,
    });
  });
}
