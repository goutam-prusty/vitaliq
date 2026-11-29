import 'server-only';
import { eq, and, desc } from 'drizzle-orm';
import type { DatabaseOrTransaction } from '../../db/client';
import { devices } from '../../db/schema';
import {
  type DeviceResponse,
  type DeviceCreateRequest,
  type DeviceUpdateRequest,
  type DeviceKind,
  type PaginationQuery,
} from '@vitaliq/contracts';
import {
  decodeCursor,
  buildKeysetCondition,
  buildPaginatedResponse,
  type PaginatedResult,
} from '../../http/pagination';
import { NotFoundError } from '../../http/errors';

export function mapDeviceRow(row: typeof devices.$inferSelect): DeviceResponse {
  return {
    id: row.id,
    workspace_id: row.workspaceId,
    kind: row.kind as DeviceKind,
    manufacturer: row.manufacturer,
    model: row.model,
    serial_hint: row.serialHint ?? null,
    notes: row.notes ?? null,
    retired_at: row.retiredAt ? new Date(row.retiredAt).toISOString() : null,
    created_at: new Date(row.createdAt).toISOString(),
    updated_at: new Date(row.updatedAt).toISOString(),
  };
}

/**
 * Lists devices registered to the authenticated workspace, paginated by keyset
 * (created_at DESC, id DESC).
 */
export async function listDevices(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  query: PaginationQuery,
): Promise<PaginatedResult<DeviceResponse>> {
  const limit = query.limit ?? 50;
  const conditions = [eq(devices.workspaceId, workspaceId)];

  if (query.cursor) {
    const decoded = decodeCursor(query.cursor);
    conditions.push(
      buildKeysetCondition({
        cursor: decoded,
        sortColumn: devices.createdAt,
        idColumn: devices.id,
        direction: 'desc',
      }),
    );
  }

  const rows = await dbOrTx
    .select()
    .from(devices)
    .where(and(...conditions))
    .orderBy(desc(devices.createdAt), desc(devices.id))
    .limit(limit + 1);

  const mapped = rows.map(mapDeviceRow);

  return buildPaginatedResponse({
    rows: mapped,
    limit,
    getSortKey: (item) => item.created_at,
    getId: (item) => item.id,
  });
}

/**
 * Creates a new device registered to the workspace.
 */
export async function createDevice(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  input: DeviceCreateRequest,
): Promise<DeviceResponse> {
  const [created] = await dbOrTx
    .insert(devices)
    .values({
      workspaceId,
      kind: input.kind,
      manufacturer: input.manufacturer,
      model: input.model,
      serialHint: input.serial_hint ?? null,
      notes: input.notes ?? null,
    })
    .returning();

  return mapDeviceRow(created!);
}

/**
 * Updates editable fields of a device.
 * Enforces strict workspace isolation: foreign workspace device returns 404 Not Found.
 */
export async function updateDevice(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  deviceId: string,
  patch: DeviceUpdateRequest,
): Promise<DeviceResponse> {
  const updateValues: Partial<typeof devices.$inferInsert> = {
    updatedAt: new Date().toISOString(),
  };

  if (patch.manufacturer !== undefined) {
    updateValues.manufacturer = patch.manufacturer;
  }
  if (patch.model !== undefined) {
    updateValues.model = patch.model;
  }
  if (patch.serial_hint !== undefined) {
    updateValues.serialHint = patch.serial_hint;
  }
  if (patch.notes !== undefined) {
    updateValues.notes = patch.notes;
  }
  if (patch.retired_at !== undefined) {
    updateValues.retiredAt = patch.retired_at;
  }

  const [updated] = await dbOrTx
    .update(devices)
    .set(updateValues)
    .where(and(eq(devices.id, deviceId), eq(devices.workspaceId, workspaceId)))
    .returning();

  if (!updated) {
    throw new NotFoundError('Device not found.');
  }

  return mapDeviceRow(updated);
}

/**
 * Retrieves a single device by ID for the authenticated workspace.
 */
export async function getDevice(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  deviceId: string,
): Promise<DeviceResponse> {
  const [row] = await dbOrTx
    .select()
    .from(devices)
    .where(and(eq(devices.id, deviceId), eq(devices.workspaceId, workspaceId)))
    .limit(1);

  if (!row) {
    throw new NotFoundError('Device not found.');
  }

  return mapDeviceRow(row);
}
