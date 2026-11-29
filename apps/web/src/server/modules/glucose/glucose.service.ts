import 'server-only';
import { eq, and, desc, gte, lt, isNull, sql } from 'drizzle-orm';
import type { DatabaseOrTransaction } from '../../db/client';
import { glucoseReadings, dataSources, devices, revisions } from '../../db/schema';
import {
  type GlucoseCreateRequest,
  type GlucoseUpdateRequest,
  type GlucoseResponse,
  type GlucoseListQuery,
  convertMmolToMgDl,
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
 * Derived fields (value_mg_dl) are omitted per approved decision.
 */
function areGlucoseReadingsEqual(
  existing: typeof glucoseReadings.$inferSelect,
  incoming: GlucoseCreateRequest,
): boolean {
  if (
    Math.round(Number(existing.originalValue) * 100) !== Math.round(incoming.original_value * 100)
  ) {
    return false;
  }
  if (existing.originalUnit !== incoming.original_unit) return false;
  if (normalizeInstant(existing.measuredAt) !== normalizeInstant(incoming.measured_at)) {
    return false;
  }
  if (existing.tzOffsetMinutes !== incoming.tz_offset_minutes) return false;
  if (normalizeNullableString(existing.tzId) !== normalizeNullableString(incoming.tz_id)) {
    return false;
  }
  if (existing.localDate !== incoming.local_date) return false;
  if (existing.context !== incoming.context) return false;
  if (
    normalizeNullableNumber(existing.minutesAfterMeal) !==
    normalizeNullableNumber(incoming.minutes_after_meal)
  ) {
    return false;
  }
  if (normalizeNullableString(existing.deviceId) !== normalizeNullableString(incoming.device_id)) {
    return false;
  }
  if (normalizeNullableString(existing.notes) !== normalizeNullableString(incoming.notes)) {
    return false;
  }
  return true;
}

/**
 * Maps a database row to the GlucoseResponse contract object.
 */
async function mapGlucoseRowToResponse(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  row: typeof glucoseReadings.$inferSelect,
): Promise<GlucoseResponse> {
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

  return {
    id: row.id,
    version: row.version,
    original_value: Number(row.originalValue),
    original_unit: row.originalUnit as 'mg_dl' | 'mmol_l',
    value_mg_dl: Number(row.valueMgDl),
    conversion_factor: Number(row.conversionFactor),
    source: {
      type: sourceType,
      display_name: sourceName,
    },
    device: deviceObj,
    status: row.status as 'active' | 'source_deleted' | 'superseded',
    measured_at: new Date(row.measuredAt).toISOString(),
    tz_offset_minutes: row.tzOffsetMinutes,
    tz_id: row.tzId ?? null,
    local_date: row.localDate,
    context: row.context as
      'fasting' | 'before_meal' | 'after_meal' | 'random' | 'bedtime' | 'other',
    minutes_after_meal: row.minutesAfterMeal ?? null,
    notes: row.notes ?? null,
    warnings: [], // Approved decision: glucose warnings are always []
    created_at: new Date(row.createdAt).toISOString(),
    updated_at: new Date(row.updatedAt).toISOString(),
    deleted_at: row.deletedAt ? new Date(row.deletedAt).toISOString() : null,
  };
}

/**
 * Validates that a referenced device exists within the caller's workspace.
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
 * Computes canonical value_mg_dl and conversion_factor string.
 */
function computeCanonicalGlucose(
  originalValue: number,
  originalUnit: 'mg_dl' | 'mmol_l',
): { canonicalMgDl: number; conversionFactor: string } {
  if (originalUnit === 'mmol_l') {
    const canonicalMgDl = convertMmolToMgDl(originalValue);
    return {
      canonicalMgDl,
      conversionFactor: '18.01560',
    };
  }

  return {
    canonicalMgDl: Math.round(originalValue * 100) / 100,
    conversionFactor: '1.00000',
  };
}

/**
 * Idempotently creates or replays a glucose reading by client-supplied UUIDv7.
 */
export async function putGlucoseReading(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  id: string,
  body: GlucoseCreateRequest,
): Promise<{ status: 200 | 201; data: GlucoseResponse }> {
  return await withTransaction(dbOrTx, async (tx) => {
    // 1. Acquire workspace transaction advisory lock
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`);

    // 2. Query existing reading in caller's workspace
    const [existing] = await tx
      .select()
      .from(glucoseReadings)
      .where(and(eq(glucoseReadings.id, id), eq(glucoseReadings.workspaceId, workspaceId)))
      .limit(1);

    if (existing) {
      // Soft-deleted records cannot be updated or resurrected via PUT
      if (existing.deletedAt !== null) {
        throw new ConflictError('Cannot update or recreate a deleted glucose reading.');
      }

      // Identical normalized payload -> 200 OK idempotent replay
      if (areGlucoseReadingsEqual(existing, body)) {
        const data = await mapGlucoseRowToResponse(tx, workspaceId, existing);
        return { status: 200, data };
      }

      // Differing payload -> 409 Conflict with current server representation
      const currentData = await mapGlucoseRowToResponse(tx, workspaceId, existing);
      throw new ConflictError(
        'A glucose reading with this ID already exists with different data.',
        currentData as unknown as Record<string, unknown>,
      );
    }

    // 3. No row in caller's workspace: check if ID collides with a foreign workspace
    const [foreignRow] = await tx
      .select({ id: glucoseReadings.id })
      .from(glucoseReadings)
      .where(eq(glucoseReadings.id, id))
      .limit(1);

    if (foreignRow) {
      throw new NotFoundError('Glucose reading not found.');
    }

    // 4. Validate device ownership if provided
    await validateDeviceOwnership(tx, workspaceId, body.device_id);

    // 5. Compute canonical value_mg_dl and conversion_factor
    const { canonicalMgDl, conversionFactor } = computeCanonicalGlucose(
      body.original_value,
      body.original_unit,
    );

    // Enforce canonical hard bounds (10 to 1500 mg/dL)
    if (canonicalMgDl < 10 || canonicalMgDl > 1500) {
      throw new ValidationError(
        'Calculated canonical glucose value is outside allowed bounds (10-1500 mg/dL).',
        [
          {
            path: 'original_value',
            code: 'custom',
            message: 'Calculated canonical value must be between 10 and 1500 mg/dL.',
          },
        ],
      );
    }

    // If client provided value_mg_dl, validate tolerance <= 0.05 mg/dL
    if (body.value_mg_dl !== undefined && body.value_mg_dl !== null) {
      if (Math.abs(body.value_mg_dl - canonicalMgDl) > 0.05) {
        throw new ValidationError(
          'Client-supplied value_mg_dl differs from server conversion by more than 0.05 mg/dL.',
          [
            {
              path: 'value_mg_dl',
              code: 'custom',
              message:
                'Client-supplied value_mg_dl differs from server conversion by more than 0.05 mg/dL.',
            },
          ],
        );
      }
    }

    // 6. Resolve manual_entry source ID
    const sourceId = await getManualEntrySourceId(tx, workspaceId);

    // 7. Insert new reading with version = 1
    const [created] = await tx
      .insert(glucoseReadings)
      .values({
        id,
        workspaceId,
        originalValue: String(body.original_value),
        originalUnit: body.original_unit,
        valueMgDl: String(canonicalMgDl),
        conversionFactor,
        measuredAt: body.measured_at,
        tzOffsetMinutes: body.tz_offset_minutes,
        tzId: body.tz_id ?? null,
        localDate: body.local_date,
        context: body.context,
        minutesAfterMeal: body.minutes_after_meal ?? null,
        notes: body.notes ?? null,
        sourceId,
        deviceId: body.device_id ?? null,
        status: 'active',
        version: 1,
      })
      .returning();

    // 8. Append to sync change log
    await appendChangeLog(tx, {
      workspaceId,
      entityType: 'glucose_reading',
      entityId: id,
      op: 'upsert',
      entityVersion: 1,
      originClientId: null,
      changedAt: new Date(),
    });

    const responseData = await mapGlucoseRowToResponse(tx, workspaceId, created!);
    return { status: 201, data: responseData };
  });
}

/**
 * Partially updates an existing glucose reading using optimistic concurrency control.
 */
export async function patchGlucoseReading(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  id: string,
  patch: GlucoseUpdateRequest,
): Promise<GlucoseResponse> {
  return await withTransaction(dbOrTx, async (tx) => {
    // 1. Acquire workspace advisory lock
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`);

    // 2. Fetch existing row
    const [existing] = await tx
      .select()
      .from(glucoseReadings)
      .where(and(eq(glucoseReadings.id, id), eq(glucoseReadings.workspaceId, workspaceId)))
      .limit(1);

    if (!existing || existing.deletedAt !== null) {
      throw new NotFoundError('Glucose reading not found.');
    }

    // 3. Check optimistic concurrency base_version
    if (existing.version !== patch.base_version) {
      const current = await mapGlucoseRowToResponse(tx, workspaceId, existing);
      throw new ConflictError(
        'The resource version submitted does not match the current server version.',
        current as unknown as Record<string, unknown>,
      );
    }

    // 4. Validate device ownership if device_id is being updated to a non-null value
    if (patch.device_id !== undefined && patch.device_id !== null) {
      await validateDeviceOwnership(tx, workspaceId, patch.device_id);
    }

    // 5. Merge state and validate context / minutes_after_meal rules
    const mergedContext = patch.context ?? (existing.context as GlucoseCreateRequest['context']);
    const mergedMinutesAfterMeal =
      patch.minutes_after_meal !== undefined ? patch.minutes_after_meal : existing.minutesAfterMeal;

    if (mergedContext !== 'after_meal' && mergedMinutesAfterMeal !== null) {
      throw new ValidationError(
        "minutes_after_meal is only permitted when context is 'after_meal'.",
        [
          {
            path: 'minutes_after_meal',
            code: 'custom',
            message: "minutes_after_meal is only permitted when context is 'after_meal'.",
          },
        ],
      );
    }

    // 6. Merge value and unit and recalculate canonical glucose
    const mergedOriginalValue =
      patch.original_value !== undefined ? patch.original_value : Number(existing.originalValue);
    const mergedOriginalUnit = (patch.original_unit ??
      existing.originalUnit) as GlucoseCreateRequest['original_unit'];

    const { canonicalMgDl, conversionFactor } = computeCanonicalGlucose(
      mergedOriginalValue,
      mergedOriginalUnit,
    );

    // Enforce canonical hard bounds
    if (canonicalMgDl < 10 || canonicalMgDl > 1500) {
      throw new ValidationError(
        'Calculated canonical glucose value is outside allowed bounds (10-1500 mg/dL).',
        [
          {
            path: 'original_value',
            code: 'custom',
            message: 'Calculated canonical value must be between 10 and 1500 mg/dL.',
          },
        ],
      );
    }

    // If client passed value_mg_dl, validate tolerance <= 0.05 mg/dL
    if (patch.value_mg_dl !== undefined && patch.value_mg_dl !== null) {
      if (Math.abs(patch.value_mg_dl - canonicalMgDl) > 0.05) {
        throw new ValidationError(
          'Client-supplied value_mg_dl differs from server conversion by more than 0.05 mg/dL.',
          [
            {
              path: 'value_mg_dl',
              code: 'custom',
              message:
                'Client-supplied value_mg_dl differs from server conversion by more than 0.05 mg/dL.',
            },
          ],
        );
      }
    }

    const mergedDeviceId = patch.device_id !== undefined ? patch.device_id : existing.deviceId;
    const mergedNotes = patch.notes !== undefined ? patch.notes : existing.notes;
    const mergedMeasuredAt = patch.measured_at ?? existing.measuredAt;
    const mergedTzOffset = patch.tz_offset_minutes ?? existing.tzOffsetMinutes;
    const mergedTzId = patch.tz_id !== undefined ? patch.tz_id : existing.tzId;
    const mergedLocalDate = patch.local_date ?? existing.localDate;

    // 7. Snapshot prior values into revisions table
    const priorValues = {
      original_value: Number(existing.originalValue),
      original_unit: existing.originalUnit,
      value_mg_dl: Number(existing.valueMgDl),
      conversion_factor: Number(existing.conversionFactor),
      context: existing.context,
      minutes_after_meal: existing.minutesAfterMeal,
      measured_at: new Date(existing.measuredAt).toISOString(),
      tz_offset_minutes: existing.tzOffsetMinutes,
      tz_id: existing.tzId,
      local_date: existing.localDate,
      device_id: existing.deviceId,
      notes: existing.notes,
    };

    await tx.insert(revisions).values({
      workspaceId,
      entityType: 'glucose_reading',
      entityId: id,
      version: existing.version, // store prior version
      priorValues,
      reason: 'user_correction',
      changedAt: new Date().toISOString(),
      changedByClientId: null,
    });

    const nextVersion = existing.version + 1;

    // 8. Update row conditionally
    const [updated] = await tx
      .update(glucoseReadings)
      .set({
        originalValue: String(mergedOriginalValue),
        originalUnit: mergedOriginalUnit,
        valueMgDl: String(canonicalMgDl),
        conversionFactor,
        measuredAt: mergedMeasuredAt,
        tzOffsetMinutes: mergedTzOffset,
        tzId: mergedTzId,
        localDate: mergedLocalDate,
        context: mergedContext,
        minutesAfterMeal: mergedMinutesAfterMeal,
        deviceId: mergedDeviceId,
        notes: mergedNotes,
        version: nextVersion,
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(glucoseReadings.id, id),
          eq(glucoseReadings.workspaceId, workspaceId),
          eq(glucoseReadings.version, patch.base_version),
          isNull(glucoseReadings.deletedAt),
        ),
      )
      .returning();

    if (!updated) {
      throw new ConflictError(
        'The resource version submitted does not match the current server version.',
      );
    }

    // 9. Append to change log
    await appendChangeLog(tx, {
      workspaceId,
      entityType: 'glucose_reading',
      entityId: id,
      op: 'upsert',
      entityVersion: nextVersion,
      originClientId: null,
      changedAt: new Date(),
    });

    return mapGlucoseRowToResponse(tx, workspaceId, updated);
  });
}

/**
 * Soft-deletes a glucose reading by ID. Idempotent on repeated delete.
 */
export async function deleteGlucoseReading(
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
      .from(glucoseReadings)
      .where(and(eq(glucoseReadings.id, id), eq(glucoseReadings.workspaceId, workspaceId)))
      .limit(1);

    if (!existing) {
      throw new NotFoundError('Glucose reading not found.');
    }

    // 3. Repeated DELETE is idempotent (204 without further writes)
    if (existing.deletedAt !== null) {
      return;
    }

    const nextVersion = existing.version + 1;
    const now = new Date().toISOString();

    // 4. Soft-delete row (leave status unchanged; deleted_at is the tombstone marker)
    await tx
      .update(glucoseReadings)
      .set({
        deletedAt: now,
        version: nextVersion,
        updatedAt: now,
      })
      .where(
        and(
          eq(glucoseReadings.id, id),
          eq(glucoseReadings.workspaceId, workspaceId),
          isNull(glucoseReadings.deletedAt),
        ),
      );

    // 5. Append delete entry to change log
    await appendChangeLog(tx, {
      workspaceId,
      entityType: 'glucose_reading',
      entityId: id,
      op: 'delete',
      entityVersion: nextVersion,
      originClientId: null,
      changedAt: new Date(),
    });
  });
}

/**
 * Lists glucose readings for authenticated workspace with keyset pagination.
 */
export async function listGlucoseReadings(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  query: GlucoseListQuery,
): Promise<PaginatedResult<GlucoseResponse>> {
  const limit = query.limit ?? 50;
  const conditions = [eq(glucoseReadings.workspaceId, workspaceId)];

  if (!query.include_deleted) {
    conditions.push(isNull(glucoseReadings.deletedAt));
  }

  if (query.from) {
    conditions.push(gte(glucoseReadings.measuredAt, query.from));
  }

  if (query.to) {
    conditions.push(lt(glucoseReadings.measuredAt, query.to));
  }

  if (query.context) {
    conditions.push(eq(glucoseReadings.context, query.context));
  }

  if (query.cursor) {
    const decoded = decodeCursor(query.cursor);
    conditions.push(
      buildKeysetCondition({
        cursor: decoded,
        sortColumn: glucoseReadings.measuredAt,
        idColumn: glucoseReadings.id,
        direction: 'desc',
      }),
    );
  }

  const rows = await dbOrTx
    .select()
    .from(glucoseReadings)
    .where(and(...conditions))
    .orderBy(desc(glucoseReadings.measuredAt), desc(glucoseReadings.id))
    .limit(limit + 1);

  const mapped = await Promise.all(
    rows.map((row) => mapGlucoseRowToResponse(dbOrTx, workspaceId, row)),
  );

  return buildPaginatedResponse({
    rows: mapped,
    limit,
    getSortKey: (item) => item.measured_at,
    getId: (item) => item.id,
  });
}

/**
 * Retrieves a single active glucose reading by ID.
 */
export async function getGlucoseReadingById(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  id: string,
): Promise<GlucoseResponse> {
  const [row] = await dbOrTx
    .select()
    .from(glucoseReadings)
    .where(
      and(
        eq(glucoseReadings.id, id),
        eq(glucoseReadings.workspaceId, workspaceId),
        isNull(glucoseReadings.deletedAt),
      ),
    )
    .limit(1);

  if (!row) {
    throw new NotFoundError('Glucose reading not found.');
  }

  return mapGlucoseRowToResponse(dbOrTx, workspaceId, row);
}
