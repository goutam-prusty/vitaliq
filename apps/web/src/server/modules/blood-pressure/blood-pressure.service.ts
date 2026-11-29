import 'server-only';
import { eq, and, desc, gte, lt, isNull, isNotNull, sql } from 'drizzle-orm';
import type { DatabaseOrTransaction } from '../../db/client';
import { bloodPressureReadings, dataSources, devices, revisions } from '../../db/schema';
import {
  type BloodPressureCreateRequest,
  type BloodPressureUpdateRequest,
  type BloodPressureResponse,
  type BloodPressureListQuery,
  type BloodPressureSummaryQuery,
  type BloodPressureSummaryResponse,
  evaluateBloodPressureWarnings,
} from '@vitaliq/contracts';
import {
  decodeCursor,
  buildKeysetCondition,
  buildPaginatedResponse,
  type PaginatedResult,
} from '../../http/pagination';
import {
  NotFoundError,
  ConflictError,
  ValidationError,
  InternalServerError,
} from '../../http/errors';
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

/**
 * Checks whether an existing stored row matches incoming create payload on all writable fields.
 */
function areBpReadingsEqual(
  existing: typeof bloodPressureReadings.$inferSelect,
  incoming: BloodPressureCreateRequest,
): boolean {
  if (existing.systolicMmhg !== incoming.systolic_mmhg) return false;
  if (existing.diastolicMmhg !== incoming.diastolic_mmhg) return false;
  if (normalizeNullableNumber(existing.pulseBpm) !== normalizeNullableNumber(incoming.pulse_bpm)) {
    return false;
  }
  if (normalizeInstant(existing.measuredAt) !== normalizeInstant(incoming.measured_at)) {
    return false;
  }
  if (existing.tzOffsetMinutes !== incoming.tz_offset_minutes) return false;
  if (normalizeNullableString(existing.tzId) !== normalizeNullableString(incoming.tz_id)) {
    return false;
  }
  if (existing.localDate !== incoming.local_date) return false;
  if (existing.arm !== (incoming.arm ?? 'unknown')) return false;
  if (existing.bodyPosition !== (incoming.body_position ?? 'unknown')) return false;
  if (normalizeNullableString(existing.deviceId) !== normalizeNullableString(incoming.device_id)) {
    return false;
  }
  if (
    normalizeNullableString(existing.sessionId) !== normalizeNullableString(incoming.session_id)
  ) {
    return false;
  }
  if (
    normalizeNullableNumber(existing.sessionIndex) !==
    normalizeNullableNumber(incoming.session_index)
  ) {
    return false;
  }
  if (normalizeNullableString(existing.notes) !== normalizeNullableString(incoming.notes)) {
    return false;
  }
  return true;
}

/**
 * Maps a database row to the BloodPressureResponse contract object.
 */
async function mapBpRowToResponse(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  row: typeof bloodPressureReadings.$inferSelect,
): Promise<BloodPressureResponse> {
  // Resolve source display name
  const [sourceRow] = await dbOrTx
    .select({ displayName: dataSources.displayName, sourceType: dataSources.sourceType })
    .from(dataSources)
    .where(and(eq(dataSources.id, row.sourceId), eq(dataSources.workspaceId, workspaceId)))
    .limit(1);

  const sourceName = sourceRow?.displayName ?? 'Manual Entry';
  const sourceType = (sourceRow?.sourceType ?? 'manual_entry') as 'manual_entry';

  // Resolve device if present
  let deviceObj: Record<string, unknown> | null = null;
  if (row.deviceId) {
    const [dev] = await dbOrTx
      .select({
        id: devices.id,
        kind: devices.kind,
        manufacturer: devices.manufacturer,
        model: devices.model,
      })
      .from(devices)
      .where(and(eq(devices.id, row.deviceId), eq(devices.workspaceId, workspaceId)))
      .limit(1);

    if (dev) {
      deviceObj = {
        id: dev.id,
        kind: dev.kind,
        manufacturer: dev.manufacturer,
        model: dev.model,
      };
    }
  }

  const warnings = evaluateBloodPressureWarnings({
    systolic_mmhg: row.systolicMmhg,
    diastolic_mmhg: row.diastolicMmhg,
    pulse_bpm: row.pulseBpm,
  });

  return {
    id: row.id,
    version: row.version,
    source: {
      type: sourceType,
      display_name: sourceName,
    },
    device: deviceObj,
    is_manual: row.isManual,
    status: row.status as 'active' | 'source_deleted' | 'superseded',
    systolic_mmhg: row.systolicMmhg,
    diastolic_mmhg: row.diastolicMmhg,
    pulse_bpm: row.pulseBpm ?? null,
    measured_at: new Date(row.measuredAt).toISOString(),
    tz_offset_minutes: row.tzOffsetMinutes,
    tz_id: row.tzId ?? null,
    local_date: row.localDate,
    arm: row.arm as 'left' | 'right' | 'unknown',
    body_position: row.bodyPosition as 'sitting' | 'standing' | 'lying' | 'unknown',
    session_id: row.sessionId ?? null,
    session_index: row.sessionIndex ?? null,
    notes: row.notes ?? null,
    warnings,
    created_at: new Date(row.createdAt).toISOString(),
    updated_at: new Date(row.updatedAt).toISOString(),
    deleted_at: row.deletedAt ? new Date(row.deletedAt).toISOString() : null,
  };
}

/**
 * Validates that a referenced device exists within the caller's workspace.
 * Fails with 422 without leaking cross-workspace existence.
 */
async function validateDeviceOwnership(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  deviceId: string | null | undefined,
): Promise<void> {
  if (!deviceId) return;

  const [dev] = await dbOrTx
    .select({ id: devices.id })
    .from(devices)
    .where(and(eq(devices.id, deviceId), eq(devices.workspaceId, workspaceId)))
    .limit(1);

  if (!dev) {
    throw new ValidationError('Invalid device reference.', [
      {
        path: 'device_id',
        code: 'custom',
        message: 'Referenced device does not exist.',
      },
    ]);
  }
}

/**
 * Resolves workspace manual_entry data source id or fails closed.
 */
async function getManualEntrySourceId(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
): Promise<string> {
  const [sourceRow] = await dbOrTx
    .select({ id: dataSources.id })
    .from(dataSources)
    .where(
      and(eq(dataSources.workspaceId, workspaceId), eq(dataSources.sourceType, 'manual_entry')),
    )
    .limit(1);

  if (!sourceRow) {
    throw new InternalServerError('Manual entry data source is not configured for workspace.');
  }

  return sourceRow.id;
}

/**
 * Idempotently creates or replays a blood pressure reading by client-supplied UUIDv7.
 */
export async function putBloodPressureReading(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  id: string,
  body: BloodPressureCreateRequest,
): Promise<{ status: 200 | 201; data: BloodPressureResponse }> {
  return await withTransaction(dbOrTx, async (tx) => {
    // 1. Acquire workspace transaction advisory lock to serialize compare-and-insert
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`);

    // 2. Query existing reading in caller's workspace
    const [existing] = await tx
      .select()
      .from(bloodPressureReadings)
      .where(
        and(eq(bloodPressureReadings.id, id), eq(bloodPressureReadings.workspaceId, workspaceId)),
      )
      .limit(1);

    if (existing) {
      // Soft-deleted records cannot be updated or resurrected via PUT
      if (existing.deletedAt !== null) {
        throw new ConflictError('Cannot update or recreate a deleted blood pressure reading.');
      }

      // Identical normalized payload -> 200 OK idempotent replay
      if (areBpReadingsEqual(existing, body)) {
        const data = await mapBpRowToResponse(tx, workspaceId, existing);
        return { status: 200, data };
      }

      // Differing payload -> 409 Conflict with current server representation
      const currentData = await mapBpRowToResponse(tx, workspaceId, existing);
      throw new ConflictError(
        'A blood pressure reading with this ID already exists with different data.',
        currentData as unknown as Record<string, unknown>,
      );
    }

    // 3. No row in caller's workspace: check if ID collides with a foreign workspace
    const [foreignRow] = await tx
      .select({ id: bloodPressureReadings.id })
      .from(bloodPressureReadings)
      .where(eq(bloodPressureReadings.id, id))
      .limit(1);

    if (foreignRow) {
      // Never leak cross-workspace existence
      throw new NotFoundError('Blood pressure reading not found.');
    }

    // 4. Validate device ownership if provided
    await validateDeviceOwnership(tx, workspaceId, body.device_id);

    // 5. Resolve manual_entry source ID
    const sourceId = await getManualEntrySourceId(tx, workspaceId);

    // 6. Insert new reading with version = 1
    const [created] = await tx
      .insert(bloodPressureReadings)
      .values({
        id,
        workspaceId,
        systolicMmhg: body.systolic_mmhg,
        diastolicMmhg: body.diastolic_mmhg,
        pulseBpm: body.pulse_bpm ?? null,
        measuredAt: body.measured_at,
        tzOffsetMinutes: body.tz_offset_minutes,
        tzId: body.tz_id ?? null,
        localDate: body.local_date,
        arm: body.arm ?? 'unknown',
        bodyPosition: body.body_position ?? 'unknown',
        sessionId: body.session_id ?? null,
        sessionIndex: body.session_index ?? null,
        notes: body.notes ?? null,
        sourceId,
        deviceId: body.device_id ?? null,
        isManual: true,
        status: 'active',
        version: 1,
      })
      .returning();

    // 7. Append to sync change log
    await appendChangeLog(tx, {
      workspaceId,
      entityType: 'blood_pressure_reading',
      entityId: id,
      op: 'upsert',
      entityVersion: 1,
      originClientId: null,
      changedAt: new Date(),
    });

    const responseData = await mapBpRowToResponse(tx, workspaceId, created!);
    return { status: 201, data: responseData };
  });
}

/**
 * Partially updates an existing blood pressure reading using optimistic concurrency control.
 */
export async function patchBloodPressureReading(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  id: string,
  patch: BloodPressureUpdateRequest,
): Promise<BloodPressureResponse> {
  return await withTransaction(dbOrTx, async (tx) => {
    // 1. Acquire workspace advisory lock
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`);

    // 2. Fetch existing row
    const [existing] = await tx
      .select()
      .from(bloodPressureReadings)
      .where(
        and(eq(bloodPressureReadings.id, id), eq(bloodPressureReadings.workspaceId, workspaceId)),
      )
      .limit(1);

    if (!existing || existing.deletedAt !== null) {
      throw new NotFoundError('Blood pressure reading not found.');
    }

    // 3. Check optimistic concurrency base_version
    if (existing.version !== patch.base_version) {
      const current = await mapBpRowToResponse(tx, workspaceId, existing);
      throw new ConflictError(
        'The resource version submitted does not match the current server version.',
        current as unknown as Record<string, unknown>,
      );
    }

    // 4. Validate device ownership if device_id is being updated to a non-null value
    if (patch.device_id !== undefined && patch.device_id !== null) {
      await validateDeviceOwnership(tx, workspaceId, patch.device_id);
    }

    // 5. Merge state and validate cross-field rules
    const mergedSystolic = patch.systolic_mmhg ?? existing.systolicMmhg;
    const mergedDiastolic = patch.diastolic_mmhg ?? existing.diastolicMmhg;
    if (mergedSystolic <= mergedDiastolic) {
      throw new ValidationError('Systolic must be greater than diastolic.', [
        {
          path: 'systolic_mmhg',
          code: 'must_exceed_diastolic',
          message: 'Systolic must be greater than diastolic.',
        },
      ]);
    }

    const mergedPulse = patch.pulse_bpm !== undefined ? patch.pulse_bpm : existing.pulseBpm;
    const mergedArm = patch.arm ?? existing.arm;
    const mergedBodyPosition = patch.body_position ?? existing.bodyPosition;
    const mergedDeviceId = patch.device_id !== undefined ? patch.device_id : existing.deviceId;
    const mergedSessionId = patch.session_id !== undefined ? patch.session_id : existing.sessionId;
    const mergedSessionIndex =
      patch.session_index !== undefined ? patch.session_index : existing.sessionIndex;
    const mergedNotes = patch.notes !== undefined ? patch.notes : existing.notes;
    const mergedMeasuredAt = patch.measured_at ?? existing.measuredAt;
    const mergedTzOffset = patch.tz_offset_minutes ?? existing.tzOffsetMinutes;
    const mergedTzId = patch.tz_id !== undefined ? patch.tz_id : existing.tzId;
    const mergedLocalDate = patch.local_date ?? existing.localDate;

    // 6. Snapshot prior values into revisions table
    const priorValues = {
      systolic_mmhg: existing.systolicMmhg,
      diastolic_mmhg: existing.diastolicMmhg,
      pulse_bpm: existing.pulseBpm,
      measured_at: new Date(existing.measuredAt).toISOString(),
      tz_offset_minutes: existing.tzOffsetMinutes,
      tz_id: existing.tzId,
      local_date: existing.localDate,
      arm: existing.arm,
      body_position: existing.bodyPosition,
      session_id: existing.sessionId,
      session_index: existing.sessionIndex,
      device_id: existing.deviceId,
      notes: existing.notes,
    };

    await tx.insert(revisions).values({
      workspaceId,
      entityType: 'blood_pressure_reading',
      entityId: id,
      version: existing.version, // store prior version
      priorValues,
      reason: 'user_correction',
      changedAt: new Date().toISOString(),
      changedByClientId: null,
    });

    const nextVersion = existing.version + 1;

    // 7. Update row conditionally
    const [updated] = await tx
      .update(bloodPressureReadings)
      .set({
        systolicMmhg: mergedSystolic,
        diastolicMmhg: mergedDiastolic,
        pulseBpm: mergedPulse,
        measuredAt: mergedMeasuredAt,
        tzOffsetMinutes: mergedTzOffset,
        tzId: mergedTzId,
        localDate: mergedLocalDate,
        arm: mergedArm,
        bodyPosition: mergedBodyPosition,
        deviceId: mergedDeviceId,
        sessionId: mergedSessionId,
        sessionIndex: mergedSessionIndex,
        notes: mergedNotes,
        version: nextVersion,
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(bloodPressureReadings.id, id),
          eq(bloodPressureReadings.workspaceId, workspaceId),
          eq(bloodPressureReadings.version, patch.base_version),
          isNull(bloodPressureReadings.deletedAt),
        ),
      )
      .returning();

    if (!updated) {
      throw new ConflictError(
        'The resource version submitted does not match the current server version.',
      );
    }

    // 8. Append to change log
    await appendChangeLog(tx, {
      workspaceId,
      entityType: 'blood_pressure_reading',
      entityId: id,
      op: 'upsert',
      entityVersion: nextVersion,
      originClientId: null,
      changedAt: new Date(),
    });

    return mapBpRowToResponse(tx, workspaceId, updated);
  });
}

/**
 * Soft-deletes a blood pressure reading by ID. Idempotent on repeated delete.
 */
export async function deleteBloodPressureReading(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  id: string,
): Promise<void> {
  return await withTransaction(dbOrTx, async (tx) => {
    // 1. Acquire workspace advisory lock
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`);

    // 2. Fetch existing row
    const [existing] = await tx
      .select()
      .from(bloodPressureReadings)
      .where(
        and(eq(bloodPressureReadings.id, id), eq(bloodPressureReadings.workspaceId, workspaceId)),
      )
      .limit(1);

    if (!existing) {
      throw new NotFoundError('Blood pressure reading not found.');
    }

    // 3. Repeated DELETE is idempotent (204 without further writes)
    if (existing.deletedAt !== null) {
      return;
    }

    const nextVersion = existing.version + 1;
    const now = new Date().toISOString();

    // 4. Soft-delete row (leave status unchanged; deleted_at is the tombstone marker)
    await tx
      .update(bloodPressureReadings)
      .set({
        deletedAt: now,
        version: nextVersion,
        updatedAt: now,
      })
      .where(
        and(
          eq(bloodPressureReadings.id, id),
          eq(bloodPressureReadings.workspaceId, workspaceId),
          isNull(bloodPressureReadings.deletedAt),
        ),
      );

    // 5. Append delete entry to change log
    await appendChangeLog(tx, {
      workspaceId,
      entityType: 'blood_pressure_reading',
      entityId: id,
      op: 'delete',
      entityVersion: nextVersion,
      originClientId: null,
      changedAt: new Date(),
    });
  });
}

/**
 * Lists blood pressure readings for authenticated workspace with keyset pagination.
 */
export async function listBloodPressureReadings(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  query: BloodPressureListQuery,
): Promise<PaginatedResult<BloodPressureResponse>> {
  const limit = query.limit ?? 50;
  const conditions = [eq(bloodPressureReadings.workspaceId, workspaceId)];

  if (!query.include_deleted) {
    conditions.push(isNull(bloodPressureReadings.deletedAt));
  }

  if (query.from) {
    conditions.push(gte(bloodPressureReadings.measuredAt, query.from));
  }

  if (query.to) {
    conditions.push(lt(bloodPressureReadings.measuredAt, query.to));
  }

  if (query.session_id) {
    conditions.push(eq(bloodPressureReadings.sessionId, query.session_id));
  }

  if (query.cursor) {
    const decoded = decodeCursor(query.cursor);
    conditions.push(
      buildKeysetCondition({
        cursor: decoded,
        sortColumn: bloodPressureReadings.measuredAt,
        idColumn: bloodPressureReadings.id,
        direction: 'desc',
      }),
    );
  }

  const rows = await dbOrTx
    .select()
    .from(bloodPressureReadings)
    .where(and(...conditions))
    .orderBy(desc(bloodPressureReadings.measuredAt), desc(bloodPressureReadings.id))
    .limit(limit + 1);

  const mapped = await Promise.all(rows.map((row) => mapBpRowToResponse(dbOrTx, workspaceId, row)));

  return buildPaginatedResponse({
    rows: mapped,
    limit,
    getSortKey: (item) => item.measured_at,
    getId: (item) => item.id,
  });
}

/**
 * Computes read-time blood pressure summary aggregations grouped by day or session.
 */
export async function getBloodPressureSummary(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  query: BloodPressureSummaryQuery,
): Promise<BloodPressureSummaryResponse> {
  const baseConditions = [
    eq(bloodPressureReadings.workspaceId, workspaceId),
    isNull(bloodPressureReadings.deletedAt),
    eq(bloodPressureReadings.status, 'active'),
    gte(bloodPressureReadings.measuredAt, query.from),
    lt(bloodPressureReadings.measuredAt, query.to),
  ];

  if (query.group === 'day') {
    const rows = await dbOrTx
      .select({
        key: bloodPressureReadings.localDate,
        readingCount: sql<number>`count(*)::int`,
        avgSystolic: sql<number>`avg(${bloodPressureReadings.systolicMmhg})::float`,
        avgDiastolic: sql<number>`avg(${bloodPressureReadings.diastolicMmhg})::float`,
        avgPulse: sql<number | null>`avg(${bloodPressureReadings.pulseBpm})::float`,
      })
      .from(bloodPressureReadings)
      .where(and(...baseConditions))
      .groupBy(bloodPressureReadings.localDate)
      .orderBy(desc(bloodPressureReadings.localDate));

    const data = rows.map((r) => ({
      key: r.key,
      reading_count: Number(r.readingCount),
      average_systolic_mmhg: Math.round(Number(r.avgSystolic) * 10) / 10,
      average_diastolic_mmhg: Math.round(Number(r.avgDiastolic) * 10) / 10,
      average_pulse_bpm: r.avgPulse !== null ? Math.round(Number(r.avgPulse) * 10) / 10 : null,
    }));

    return { group: 'day', data };
  } else {
    // Session grouping: strictly exclude records without session_id
    const rows = await dbOrTx
      .select({
        key: bloodPressureReadings.sessionId,
        readingCount: sql<number>`count(*)::int`,
        avgSystolic: sql<number>`avg(${bloodPressureReadings.systolicMmhg})::float`,
        avgDiastolic: sql<number>`avg(${bloodPressureReadings.diastolicMmhg})::float`,
        avgPulse: sql<number | null>`avg(${bloodPressureReadings.pulseBpm})::float`,
        maxMeasuredAt: sql<string>`max(${bloodPressureReadings.measuredAt})`,
      })
      .from(bloodPressureReadings)
      .where(and(...baseConditions, isNotNull(bloodPressureReadings.sessionId)))
      .groupBy(bloodPressureReadings.sessionId)
      .orderBy(
        sql`max(${bloodPressureReadings.measuredAt}) DESC`,
        desc(bloodPressureReadings.sessionId),
      );

    const data = rows.map((r) => ({
      key: r.key!,
      reading_count: Number(r.readingCount),
      average_systolic_mmhg: Math.round(Number(r.avgSystolic) * 10) / 10,
      average_diastolic_mmhg: Math.round(Number(r.avgDiastolic) * 10) / 10,
      average_pulse_bpm: r.avgPulse !== null ? Math.round(Number(r.avgPulse) * 10) / 10 : null,
    }));

    return { group: 'session', data };
  }
}

/**
 * Retrieves a single active blood pressure reading by ID.
 */
export async function getBloodPressureReadingById(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  id: string,
): Promise<BloodPressureResponse> {
  const [row] = await dbOrTx
    .select()
    .from(bloodPressureReadings)
    .where(
      and(
        eq(bloodPressureReadings.id, id),
        eq(bloodPressureReadings.workspaceId, workspaceId),
        isNull(bloodPressureReadings.deletedAt),
      ),
    )
    .limit(1);

  if (!row) {
    throw new NotFoundError('Blood pressure reading not found.');
  }

  return mapBpRowToResponse(dbOrTx, workspaceId, row);
}
