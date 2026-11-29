import crypto from 'node:crypto';

export interface ObservationDedupeInput {
  workspace_id: string;
  metric: string;
  start: string;
  end: string;
  value: number;
  source: string;
  data_origin?: string | null;
  external_id?: string | null;
}

/**
 * Deterministically constructs observation deduplication keys per DATABASE_DESIGN.md §7.
 * Priority:
 * 1. "{source}:{data_origin}:{external_id}" when external_id exists.
 * 2. Else sha256(workspace_id|metric|start|end|round(value,4)|source|data_origin)
 *    truncated to 32 hex chars, prefixed with "h1:".
 */
export function buildObservationDedupeKey(input: ObservationDedupeInput): string {
  if (input.external_id && input.external_id.trim().length > 0) {
    const origin = input.data_origin ?? '';
    return `${input.source}:${origin}:${input.external_id}`;
  }

  const startNorm = new Date(input.start).toISOString();
  const endNorm = new Date(input.end).toISOString();
  const roundedValue = Number(input.value).toFixed(4);
  const origin = input.data_origin ?? '';

  const payload = [
    input.workspace_id,
    input.metric,
    startNorm,
    endNorm,
    roundedValue,
    input.source,
    origin,
  ].join('|');

  const hash = crypto.createHash('sha256').update(payload, 'utf8').digest('hex').slice(0, 32);
  return `h1:${hash}`;
}
