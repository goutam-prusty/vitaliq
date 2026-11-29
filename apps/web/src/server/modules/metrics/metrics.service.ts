import 'server-only';
import { asc, eq } from 'drizzle-orm';
import type { DatabaseOrTransaction } from '../../db/client';
import { metricDefinitions } from '../../db/schema';
import type { MetricCatalogueResponse, MetricDefinitionResponse } from '@vitaliq/contracts';

export async function getMetricCatalogue(
  dbOrTx: DatabaseOrTransaction,
): Promise<MetricCatalogueResponse> {
  const rows = await dbOrTx.select().from(metricDefinitions).orderBy(asc(metricDefinitions.code));

  const data: MetricDefinitionResponse[] = rows.map((row) => ({
    code: row.code,
    canonical_unit: row.canonicalUnit,
    kind: row.kind as 'point' | 'interval' | 'daily_total',
    min_plausible: row.minPlausible !== null ? Number(row.minPlausible) : null,
    max_plausible: row.maxPlausible !== null ? Number(row.maxPlausible) : null,
    aggregation: row.aggregation as 'sum' | 'avg' | 'latest',
  }));

  return { data };
}

export async function getMetricDefinitionByCode(
  dbOrTx: DatabaseOrTransaction,
  code: string,
): Promise<MetricDefinitionResponse | null> {
  const [row] = await dbOrTx
    .select()
    .from(metricDefinitions)
    .where(eq(metricDefinitions.code, code))
    .limit(1);

  if (!row) return null;

  return {
    code: row.code,
    canonical_unit: row.canonicalUnit,
    kind: row.kind as 'point' | 'interval' | 'daily_total',
    min_plausible: row.minPlausible !== null ? Number(row.minPlausible) : null,
    max_plausible: row.maxPlausible !== null ? Number(row.maxPlausible) : null,
    aggregation: row.aggregation as 'sum' | 'avg' | 'latest',
  };
}
