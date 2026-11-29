import 'server-only';
import { eq, and, desc, gte, lt, lte, isNull, sql, inArray } from 'drizzle-orm';
import type { DatabaseOrTransaction } from '../../db/client';
import {
  bodyCompositionMeasurements,
  bodyCompositionValues,
  dataSources,
  devices,
} from '../../db/schema';
import {
  type BodyCompositionCreateRequest,
  type BodyCompositionResponse,
  type BodyCompositionListQuery,
  type BodyCompositionValueItem,
  type BodyCompositionMetricCode,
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

/**
 * Validates deep equivalence of JSON-serializable snapshots.
 */
function areSnapshotsEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Validates equivalence of body composition measurements for idempotent PUT replay.
 */
function areBodyCompMeasurementsEqual(
  existing: typeof bodyCompositionMeasurements.$inferSelect,
  existingValues: Array<typeof bodyCompositionValues.$inferSelect>,
  incoming: BodyCompositionCreateRequest,
): boolean {
  if (normalizeInstant(existing.measuredAt) !== normalizeInstant(incoming.measured_at))
    return false;
  if (existing.tzOffsetMinutes !== incoming.tz_offset_minutes) return false;
  if (normalizeNullableString(existing.tzId) !== normalizeNullableString(incoming.tz_id))
    return false;
  if (existing.localDate !== incoming.local_date) return false;
  if (existing.method !== incoming.method) return false;
  if (existing.isEstimate !== (incoming.is_estimate ?? true)) return false;
  if (
    normalizeNullableString(existing.algorithmId) !== normalizeNullableString(incoming.algorithm_id)
  )
    return false;
  if (
    normalizeNullableString(existing.algorithmVersion) !==
    normalizeNullableString(incoming.algorithm_version)
  )
    return false;
  if (
    normalizeNullableString(existing.protocolVersion) !==
    normalizeNullableString(incoming.protocol_version)
  )
    return false;
  if (!areSnapshotsEqual(existing.inputSnapshot, incoming.input_snapshot)) return false;
  if (normalizeNullableString(existing.deviceId) !== normalizeNullableString(incoming.device_id))
    return false;

  // Compare values
  if (existingValues.length !== incoming.values.length) return false;
  const existingMap = new Map(existingValues.map((v) => [v.metricCode, Number(v.valueNumeric)]));
  for (const v of incoming.values) {
    const existingVal = existingMap.get(v.metric_code);
    if (existingVal === undefined || Math.abs(existingVal - v.value) > 0.001) {
      return false;
    }
  }

  return true;
}

/**
 * Maps database rows to the BodyCompositionResponse contract.
 */
function mapBodyCompositionToResponse(
  row: typeof bodyCompositionMeasurements.$inferSelect,
  valuesList: Array<typeof bodyCompositionValues.$inferSelect>,
  sourceRow: { sourceType: string; displayName: string } | undefined,
  deviceRow: { id: string; kind: string; manufacturer: string; model: string } | undefined,
): BodyCompositionResponse {
  const mappedValues: BodyCompositionValueItem[] = valuesList.map((v) => ({
    metric_code: v.metricCode as BodyCompositionMetricCode,
    value: Number(v.valueNumeric),
    unit: v.unit,
  }));

  return {
    id: row.id,
    version: row.version,
    measured_at: new Date(row.measuredAt).toISOString(),
    tz_offset_minutes: row.tzOffsetMinutes,
    tz_id: row.tzId ?? null,
    local_date: row.localDate,
    method: row.method as 'bia_scale' | 'manual' | 'imported',
    is_estimate: row.isEstimate,
    algorithm_id: row.algorithmId ?? null,
    algorithm_version: row.algorithmVersion ?? null,
    protocol_version: row.protocolVersion ?? null,
    input_snapshot: (row.inputSnapshot ?? {}) as Record<string, unknown>,
    recalculated_from: row.recalculatedFrom ?? null,
    values: mappedValues,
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
 * Idempotently creates or replays a body composition measurement.
 */
export async function putBodyCompositionMeasurement(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  id: string,
  body: BodyCompositionCreateRequest,
): Promise<{ status: 200 | 201; data: BodyCompositionResponse }> {
  return await withTransaction(dbOrTx, async (tx) => {
    // 1. Acquire workspace transaction advisory lock
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`);

    // 2. Query existing reading in caller workspace
    const [existing] = await tx
      .select()
      .from(bodyCompositionMeasurements)
      .where(
        and(
          eq(bodyCompositionMeasurements.id, id),
          eq(bodyCompositionMeasurements.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    if (existing) {
      if (existing.deletedAt !== null) {
        throw new ConflictError(
          'Cannot update or recreate a deleted body composition measurement.',
        );
      }

      const existingValues = await tx
        .select()
        .from(bodyCompositionValues)
        .where(
          and(
            eq(bodyCompositionValues.measurementId, id),
            eq(bodyCompositionValues.workspaceId, workspaceId),
          ),
        );

      if (areBodyCompMeasurementsEqual(existing, existingValues, body)) {
        // Resolve source and device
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
          data: mapBodyCompositionToResponse(existing, existingValues, sourceRow, deviceRow),
        };
      }

      throw new ConflictError(
        'A body composition measurement with this ID already exists with different data.',
      );
    }

    // 3. Prevent cross-workspace ID collision without existence leak
    const [foreign] = await tx
      .select({ id: bodyCompositionMeasurements.id })
      .from(bodyCompositionMeasurements)
      .where(eq(bodyCompositionMeasurements.id, id))
      .limit(1);

    if (foreign) {
      throw new NotFoundError('Body composition measurement not found.');
    }

    // 4. Validate device ownership if provided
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

    // 5. Resolve data source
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

    // 6. Insert parent measurement
    const [insertedMeasurement] = await tx
      .insert(bodyCompositionMeasurements)
      .values({
        id,
        workspaceId,
        measuredAt: body.measured_at,
        tzOffsetMinutes: body.tz_offset_minutes,
        tzId: body.tz_id ?? null,
        localDate: body.local_date,
        deviceId: body.device_id ?? null,
        sourceId,
        method: body.method,
        isEstimate: body.is_estimate ?? true,
        algorithmId: body.algorithm_id ?? null,
        algorithmVersion: body.algorithm_version ?? null,
        protocolVersion: body.protocol_version ?? null,
        inputSnapshot: body.input_snapshot,
        dataOrigin: body.data_origin ?? null,
        externalId: body.external_id ?? null,
        recordingMethod: body.recording_method ?? null,
        dedupeKey,
        status: 'active',
        version: 1,
      })
      .returning();

    // 7. Insert values atomically
    const valuesToInsert = body.values.map((v) => ({
      measurementId: id,
      workspaceId,
      metricCode: v.metric_code,
      valueNumeric: v.value.toString(),
      unit: v.unit,
    }));

    const insertedValues = await tx
      .insert(bodyCompositionValues)
      .values(valuesToInsert)
      .returning();

    // 8. Append to change log
    await appendChangeLog(tx, {
      workspaceId,
      entityType: 'body_composition_measurement',
      entityId: id,
      op: 'upsert',
      entityVersion: 1,
    });

    return {
      status: 201,
      data: mapBodyCompositionToResponse(
        insertedMeasurement!,
        insertedValues,
        sourceRow,
        deviceRow,
      ),
    };
  });
}

/**
 * Retrieves an active body composition measurement by ID.
 */
export async function getBodyCompositionMeasurementById(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  id: string,
): Promise<BodyCompositionResponse> {
  const [row] = await dbOrTx
    .select()
    .from(bodyCompositionMeasurements)
    .where(
      and(
        eq(bodyCompositionMeasurements.id, id),
        eq(bodyCompositionMeasurements.workspaceId, workspaceId),
        isNull(bodyCompositionMeasurements.deletedAt),
      ),
    )
    .limit(1);

  if (!row) {
    throw new NotFoundError('Body composition measurement not found.');
  }

  const valuesList = await dbOrTx
    .select()
    .from(bodyCompositionValues)
    .where(
      and(
        eq(bodyCompositionValues.measurementId, id),
        eq(bodyCompositionValues.workspaceId, workspaceId),
      ),
    );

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

  return mapBodyCompositionToResponse(row, valuesList, sourceRow, deviceRow);
}

/**
 * Lists body composition measurements with keyset pagination and filtering.
 */
export async function listBodyCompositionMeasurements(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  query: BodyCompositionListQuery,
): Promise<PaginatedResult<BodyCompositionResponse>> {
  const limit = query.limit ?? 50;
  const decoded = query.cursor ? decodeCursor(query.cursor) : null;

  const conditions = [eq(bodyCompositionMeasurements.workspaceId, workspaceId)];

  if (!query.include_deleted) {
    conditions.push(isNull(bodyCompositionMeasurements.deletedAt));
  }

  if (query.from) {
    conditions.push(gte(bodyCompositionMeasurements.measuredAt, query.from));
  }
  if (query.to) {
    conditions.push(lt(bodyCompositionMeasurements.measuredAt, query.to));
  }
  if (query.local_date_from) {
    conditions.push(gte(bodyCompositionMeasurements.localDate, query.local_date_from));
  }
  if (query.local_date_to) {
    conditions.push(lte(bodyCompositionMeasurements.localDate, query.local_date_to));
  }
  if (query.method) {
    conditions.push(eq(bodyCompositionMeasurements.method, query.method));
  }

  if (decoded) {
    conditions.push(
      buildKeysetCondition({
        cursor: decoded,
        sortColumn: bodyCompositionMeasurements.measuredAt,
        idColumn: bodyCompositionMeasurements.id,
        direction: 'desc',
      }),
    );
  }

  const rows = await dbOrTx
    .select()
    .from(bodyCompositionMeasurements)
    .where(and(...conditions))
    .orderBy(desc(bodyCompositionMeasurements.measuredAt), desc(bodyCompositionMeasurements.id))
    .limit(limit + 1);

  if (rows.length === 0) {
    return buildPaginatedResponse({
      rows: [],
      limit,
      getSortKey: (item: BodyCompositionResponse) => item.measured_at,
      getId: (item: BodyCompositionResponse) => item.id,
    });
  }

  // Batch load values, sources, and devices
  const measurementIds = rows.map((r) => r.id);
  const allValues = await dbOrTx
    .select()
    .from(bodyCompositionValues)
    .where(
      and(
        eq(bodyCompositionValues.workspaceId, workspaceId),
        inArray(bodyCompositionValues.measurementId, measurementIds),
      ),
    );

  const valuesByMeasurement = new Map<string, Array<typeof bodyCompositionValues.$inferSelect>>();
  for (const v of allValues) {
    const list = valuesByMeasurement.get(v.measurementId) ?? [];
    list.push(v);
    valuesByMeasurement.set(v.measurementId, list);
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
    mapBodyCompositionToResponse(
      row,
      valuesByMeasurement.get(row.id) ?? [],
      sourcesMap.get(row.sourceId),
      row.deviceId ? devicesMap.get(row.deviceId) : undefined,
    ),
  );

  return buildPaginatedResponse({
    rows: mappedData,
    limit,
    getSortKey: (item) => item.measured_at,
    getId: (item) => item.id,
  });
}

/**
 * Soft-deletes a body composition measurement returning 204.
 * Appends delete op to sync_changes. Repeated DELETE is idempotent 204.
 */
export async function deleteBodyCompositionMeasurement(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  id: string,
): Promise<void> {
  await withTransaction(dbOrTx, async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`);

    const [existing] = await tx
      .select()
      .from(bodyCompositionMeasurements)
      .where(
        and(
          eq(bodyCompositionMeasurements.id, id),
          eq(bodyCompositionMeasurements.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new NotFoundError('Body composition measurement not found.');
    }

    if (existing.deletedAt !== null) {
      return; // Idempotent 204
    }

    const nextVersion = existing.version + 1;
    await tx
      .update(bodyCompositionMeasurements)
      .set({
        deletedAt: new Date().toISOString(),
        version: nextVersion,
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(bodyCompositionMeasurements.id, id),
          eq(bodyCompositionMeasurements.workspaceId, workspaceId),
        ),
      );

    await appendChangeLog(tx, {
      workspaceId,
      entityType: 'body_composition_measurement',
      entityId: id,
      op: 'delete',
      entityVersion: nextVersion,
    });
  });
}
