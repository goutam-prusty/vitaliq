import 'server-only';
import { eq, and, desc, asc, gte, lt, isNull, sql, inArray } from 'drizzle-orm';
import type { DatabaseOrTransaction } from '../../db/client';
import { observations, metricDefinitions, dataSources, devices } from '../../db/schema';
import {
  type ObservationBatchRequest,
  type ObservationBatchResponse,
  type ObservationListQuery,
  type ObservationResponse,
  type ObservationAggregateResponse,
  type ObservationAggregateItem,
  buildObservationDedupeKey,
} from '@vitaliq/contracts';
import {
  decodeCursor,
  buildKeysetCondition,
  buildPaginatedResponse,
  type PaginatedResult,
} from '../../http/pagination';
import { ValidationError, NotFoundError } from '../../http/errors';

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
 * Validates and caches data sources for a workspace.
 */
async function loadWorkspaceDataSources(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
): Promise<Map<string, { id: string; sourceType: string; displayName: string }>> {
  const rows = await dbOrTx
    .select({
      id: dataSources.id,
      sourceType: dataSources.sourceType,
      displayName: dataSources.displayName,
    })
    .from(dataSources)
    .where(eq(dataSources.workspaceId, workspaceId));

  const map = new Map<string, { id: string; sourceType: string; displayName: string }>();
  for (const r of rows) {
    map.set(r.id, r);
    map.set(r.sourceType, r);
  }
  return map;
}

/**
 * Validates that all devices referenced in a batch belong to caller's workspace.
 */
async function validateDeviceIds(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  deviceIds: string[],
): Promise<void> {
  if (deviceIds.length === 0) return;

  const validDevices = await dbOrTx
    .select({ id: devices.id })
    .from(devices)
    .where(and(eq(devices.workspaceId, workspaceId), inArray(devices.id, deviceIds)));

  const validSet = new Set(validDevices.map((d) => d.id));
  for (const id of deviceIds) {
    if (!validSet.has(id)) {
      throw new ValidationError(`Device reference '${id}' does not exist in workspace.`, [
        {
          path: 'device_id',
          code: 'custom',
          message: `Referenced device does not exist.`,
        },
      ]);
    }
  }
}

/**
 * Ingests a batch of observations (up to 500 items).
 * Enforces metric definition validation, canonical unit matching, device ownership,
 * and deterministic deduplication via PostgreSQL unique partial index.
 */
export async function batchCreateObservations(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  body: ObservationBatchRequest,
): Promise<ObservationBatchResponse> {
  return await withTransaction(dbOrTx, async (tx) => {
    // 1. Validate metric codes and canonical units
    const metricCodes = Array.from(new Set(body.items.map((i) => i.metric_code)));
    const defRows = await tx
      .select()
      .from(metricDefinitions)
      .where(inArray(metricDefinitions.code, metricCodes));

    const defMap = new Map(defRows.map((r) => [r.code, r]));

    for (let idx = 0; idx < body.items.length; idx++) {
      const item = body.items[idx]!;
      const def = defMap.get(item.metric_code);
      if (!def) {
        throw new ValidationError(`Unknown metric code '${item.metric_code}'.`, [
          {
            path: `items.${idx}.metric_code`,
            code: 'custom',
            message: `Metric code '${item.metric_code}' does not exist in metric catalogue.`,
          },
        ]);
      }

      // Check unit consistency if unit was provided
      if (item.unit && item.unit !== def.canonicalUnit) {
        throw new ValidationError(
          `Invalid unit '${item.unit}' for metric '${item.metric_code}'. Expected '${def.canonicalUnit}'.`,
          [
            {
              path: `items.${idx}.unit`,
              code: 'custom',
              message: `Unit must match canonical unit '${def.canonicalUnit}'.`,
            },
          ],
        );
      }
    }

    // 2. Validate device references
    const referencedDeviceIds = Array.from(
      new Set(
        body.items
          .map((i) => i.device_id)
          .filter((id): id is string => typeof id === 'string' && id.length > 0),
      ),
    );
    await validateDeviceIds(tx, workspaceId, referencedDeviceIds);

    // 3. Resolve data sources
    const sourcesMap = await loadWorkspaceDataSources(tx, workspaceId);
    const manualSource = sourcesMap.get('manual_entry');
    if (!manualSource) {
      throw new ValidationError('Workspace manual_entry data source is not configured.');
    }

    let insertedCount = 0;
    let duplicateCount = 0;
    const results: ObservationBatchResponse['results'] = [];

    // 4. Process each observation item
    for (const item of body.items) {
      // Resolve source
      let sourceRow = manualSource;
      if (item.source_id) {
        const found = sourcesMap.get(item.source_id);
        if (!found) {
          throw new ValidationError(`Source '${item.source_id}' does not exist in workspace.`);
        }
        sourceRow = found;
      } else if (item.source) {
        const found = sourcesMap.get(item.source);
        if (found) {
          sourceRow = found;
        }
      }

      // Construct deterministic deduplication key
      const dedupeKey =
        item.dedupe_key && item.dedupe_key.trim().length > 0
          ? item.dedupe_key
          : buildObservationDedupeKey({
              workspace_id: workspaceId,
              metric: item.metric_code,
              start: item.start_at,
              end: item.end_at,
              value: item.value_numeric,
              source: sourceRow.sourceType,
              data_origin: item.data_origin,
              external_id: item.external_id,
            });

      const observationId = item.id ?? crypto.randomUUID();

      // Insert with ON CONFLICT DO NOTHING against unique partial index
      const insertSql = sql`
        INSERT INTO observations (
          id, workspace_id, metric_code, value_numeric, original_value, original_unit,
          start_at, end_at, tz_offset_minutes, tz_id, local_date,
          source_id, device_id, data_origin, external_id, external_updated_at,
          recording_method, dedupe_key, status, version, created_at, updated_at
        ) VALUES (
          ${observationId}, ${workspaceId}, ${item.metric_code}, ${item.value_numeric.toString()},
          ${item.original_value !== undefined && item.original_value !== null ? item.original_value.toString() : null},
          ${item.original_unit ?? null},
          ${item.start_at}, ${item.end_at}, ${item.tz_offset_minutes}, ${item.tz_id ?? null}, ${item.local_date},
          ${sourceRow.id}, ${item.device_id ?? null}, ${item.data_origin ?? null}, ${item.external_id ?? null},
          ${item.external_updated_at ?? null}, ${item.recording_method ?? null}, ${dedupeKey},
          'active', 1, now(), now()
        )
        ON CONFLICT (workspace_id, dedupe_key)
        WHERE dedupe_key IS NOT NULL AND deleted_at IS NULL
        DO NOTHING
        RETURNING id;
      `;

      const insertResult = await tx.execute(insertSql);
      const insertedRows = insertResult.rows as unknown as Array<{ id: string }>;

      if (insertedRows && insertedRows.length > 0 && insertedRows[0]?.id) {
        insertedCount++;
        results.push({
          id: insertedRows[0].id,
          metric_code: item.metric_code,
          status: 'applied',
          dedupe_key: dedupeKey,
        });
      } else {
        // Conflict on dedupe key: find existing active observation ID
        duplicateCount++;
        const [existing] = await tx
          .select({ id: observations.id })
          .from(observations)
          .where(
            and(
              eq(observations.workspaceId, workspaceId),
              eq(observations.dedupeKey, dedupeKey),
              isNull(observations.deletedAt),
            ),
          )
          .limit(1);

        results.push({
          id: existing ? existing.id : observationId,
          metric_code: item.metric_code,
          status: 'duplicate',
          dedupe_key: dedupeKey,
        });
      }
    }

    return {
      inserted_count: insertedCount,
      duplicate_count: duplicateCount,
      results,
    };
  });
}

/**
 * Maps an observation row to the API response contract.
 */
function mapObservationRow(
  row: typeof observations.$inferSelect,
  sourceRow: { sourceType: string; displayName: string } | undefined,
  deviceRow: { id: string; kind: string; manufacturer: string; model: string } | undefined,
): ObservationResponse {
  return {
    id: row.id,
    version: row.version,
    metric_code: row.metricCode,
    value_numeric: Number(row.valueNumeric),
    original_value: row.originalValue !== null ? Number(row.originalValue) : null,
    original_unit: row.originalUnit,
    start_at: new Date(row.startAt).toISOString(),
    end_at: new Date(row.endAt).toISOString(),
    tz_offset_minutes: row.tzOffsetMinutes,
    tz_id: row.tzId,
    local_date: row.localDate,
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
    data_origin: row.dataOrigin,
    external_id: row.externalId,
    recording_method: row.recordingMethod,
    status: row.status as 'active' | 'source_deleted' | 'superseded',
    created_at: new Date(row.createdAt).toISOString(),
    updated_at: new Date(row.updatedAt).toISOString(),
  };
}

/**
 * Queries raw or aggregated observations.
 * When group === 'none', returns paginated raw observations.
 * When group in {'hour', 'day', 'week', 'month'}, aggregates according to the metric definition
 * rule (sum, avg, latest) and preserves gaps (missing intervals are strictly absent, never zero-filled).
 */
export async function getObservations(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  query: ObservationListQuery,
): Promise<PaginatedResult<ObservationResponse> | ObservationAggregateResponse> {
  // 1. Verify metric code exists in metric catalogue
  const [metricDef] = await dbOrTx
    .select()
    .from(metricDefinitions)
    .where(eq(metricDefinitions.code, query.metric))
    .limit(1);

  if (!metricDef) {
    throw new ValidationError(`Unknown metric code '${query.metric}'.`, [
      {
        path: 'metric',
        code: 'custom',
        message: `Metric code '${query.metric}' does not exist in metric catalogue.`,
      },
    ]);
  }

  const group = query.group ?? 'none';

  // 2. Case A: Raw listing (group=none)
  if (group === 'none') {
    const limit = query.limit ?? 50;
    const decoded = query.cursor ? decodeCursor(query.cursor) : null;

    const conditions = [
      eq(observations.workspaceId, workspaceId),
      eq(observations.metricCode, query.metric),
      isNull(observations.deletedAt),
    ];

    if (query.from) {
      conditions.push(gte(observations.startAt, query.from));
    }
    if (query.to) {
      conditions.push(lt(observations.startAt, query.to));
    }

    if (decoded) {
      conditions.push(
        buildKeysetCondition({
          cursor: decoded,
          sortColumn: observations.startAt,
          idColumn: observations.id,
          direction: 'desc',
        }),
      );
    }

    const rows = await dbOrTx
      .select()
      .from(observations)
      .where(and(...conditions))
      .orderBy(desc(observations.startAt), desc(observations.id))
      .limit(limit + 1);

    // Load data sources and devices for mapping
    const sourcesMap = await loadWorkspaceDataSources(dbOrTx, workspaceId);
    const deviceIds = Array.from(
      new Set(
        rows
          .map((r) => r.deviceId)
          .filter((id): id is string => typeof id === 'string' && id.length > 0),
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
      mapObservationRow(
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

  // 3. Case B: Aggregation (group = hour | day | week | month)
  // Build time bucket expression
  let bucketExpr: ReturnType<typeof sql>;
  if (group === 'hour') {
    // UTC hourly bucket: 2026-11-28T08:00:00Z
    bucketExpr = sql`to_char(date_trunc('hour', ${observations.startAt}), 'YYYY-MM-DD"T"HH24:00:00"Z"')`;
  } else if (group === 'day') {
    // Calendar date from stored local_date: YYYY-MM-DD
    bucketExpr = sql`${observations.localDate}::text`;
  } else if (group === 'week') {
    // Week beginning date (Monday): YYYY-MM-DD
    bucketExpr = sql`to_char(date_trunc('week', ${observations.localDate}::date), 'YYYY-MM-DD')`;
  } else {
    // Month: YYYY-MM
    bucketExpr = sql`to_char(date_trunc('month', ${observations.localDate}::date), 'YYYY-MM')`;
  }

  // Aggregation expression based on metric rule
  let aggValueExpr: ReturnType<typeof sql>;
  if (metricDef.aggregation === 'sum') {
    aggValueExpr = sql`round(sum(${observations.valueNumeric})::numeric, 4)`;
  } else if (metricDef.aggregation === 'avg') {
    aggValueExpr = sql`round(avg(${observations.valueNumeric})::numeric, 4)`;
  } else {
    // latest: latest row by start_at desc, id desc in the bucket
    aggValueExpr = sql`(array_agg(${observations.valueNumeric} ORDER BY ${observations.startAt} DESC, ${observations.id} DESC))[1]`;
  }

  const conditions = [
    sql`${observations.workspaceId} = ${workspaceId}`,
    sql`${observations.metricCode} = ${query.metric}`,
    sql`${observations.deletedAt} IS NULL`,
  ];

  if (query.from) {
    conditions.push(sql`${observations.startAt} >= ${query.from}`);
  }
  if (query.to) {
    conditions.push(sql`${observations.startAt} < ${query.to}`);
  }

  const whereClause = sql.join(conditions, sql` AND `);

  const aggregateQuery = sql`
    SELECT
      ${bucketExpr} AS bucket,
      ${aggValueExpr} AS agg_val,
      count(*)::int AS cnt
    FROM ${observations}
    WHERE ${whereClause}
    GROUP BY ${bucketExpr}
    ORDER BY bucket ASC;
  `;

  const aggResult = await dbOrTx.execute(aggregateQuery);
  const rows = aggResult.rows as unknown as Array<{
    bucket: string;
    agg_val: string | number;
    cnt: number;
  }>;

  const data: ObservationAggregateItem[] = rows.map((r) => ({
    bucket: r.bucket,
    value: Number(r.agg_val),
    count: Number(r.cnt),
  }));

  return {
    metric: metricDef.code,
    unit: metricDef.canonicalUnit,
    aggregation: metricDef.aggregation as 'sum' | 'avg' | 'latest',
    group,
    data,
  };
}

/**
 * Retrieves a single active or deleted observation by ID.
 */
export async function getObservationById(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  id: string,
): Promise<ObservationResponse | null> {
  const [row] = await dbOrTx
    .select()
    .from(observations)
    .where(and(eq(observations.id, id), eq(observations.workspaceId, workspaceId)))
    .limit(1);

  if (!row) return null;

  const [sourceRow] = await dbOrTx
    .select({ sourceType: dataSources.sourceType, displayName: dataSources.displayName })
    .from(dataSources)
    .where(and(eq(dataSources.id, row.sourceId), eq(dataSources.workspaceId, workspaceId)))
    .limit(1);

  let deviceRow: { id: string; kind: string; manufacturer: string; model: string } | undefined;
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
    deviceRow = dev;
  }

  return mapObservationRow(row, sourceRow, deviceRow);
}

