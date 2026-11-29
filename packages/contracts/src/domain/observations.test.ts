import { describe, it, expect } from 'vitest';
import {
  observationItemSchema,
  observationBatchRequestSchema,
  observationResponseSchema,
  observationListQuerySchema,
  observationAggregateResponseSchema,
} from './observations.ts';

describe('Observation Contracts', () => {
  const validItem = {
    metric_code: 'steps',
    value_numeric: 1250,
    unit: 'count',
    original_value: 1250,
    original_unit: 'count',
    start_at: '2026-11-28T02:00:00Z',
    end_at: '2026-11-28T03:00:00Z',
    tz_offset_minutes: 330,
    tz_id: 'Asia/Kolkata',
    local_date: '2026-11-28',
    source: 'health_connect',
    data_origin: 'com.sec.android.app.shealth',
    external_id: 'hc-step-9982',
    recording_method: 'automatic',
  };

  it('validates a valid observation item', () => {
    const res = observationItemSchema.safeParse(validItem);
    expect(res.success).toBe(true);
  });

  it('rejects end_at < start_at', () => {
    const res = observationItemSchema.safeParse({
      ...validItem,
      start_at: '2026-11-28T03:00:00Z',
      end_at: '2026-11-28T02:00:00Z',
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0]?.path).toContain('end_at');
    }
  });

  it('rejects local_date mismatch against start_at shifted by tz_offset_minutes', () => {
    const res = observationItemSchema.safeParse({
      ...validItem,
      local_date: '2026-11-29',
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0]?.path).toContain('local_date');
    }
  });

  it('rejects unknown fields on observation item (strict mode)', () => {
    const res = observationItemSchema.safeParse({
      ...validItem,
      unknown_field: 'extra',
    });
    expect(res.success).toBe(false);
  });

  it('validates batch request within 1 to 500 items', () => {
    const res = observationBatchRequestSchema.safeParse({
      items: [validItem],
    });
    expect(res.success).toBe(true);

    const emptyRes = observationBatchRequestSchema.safeParse({
      items: [],
    });
    expect(emptyRes.success).toBe(false);

    const oversized = Array.from({ length: 501 }, () => validItem);
    const overRes = observationBatchRequestSchema.safeParse({
      items: oversized,
    });
    expect(overRes.success).toBe(false);
  });

  it('validates observation query filters and intervals', () => {
    const validQuery = {
      metric: 'heart_rate_bpm',
      from: '2026-11-28T00:00:00Z',
      to: '2026-11-29T00:00:00Z',
      group: 'hour',
    };
    expect(observationListQuerySchema.safeParse(validQuery).success).toBe(true);

    const invalidGroup = {
      metric: 'heart_rate_bpm',
      group: 'minute',
    };
    expect(observationListQuerySchema.safeParse(invalidGroup).success).toBe(false);
  });

  it('validates aggregation response schema', () => {
    const aggRes = {
      metric: 'steps',
      unit: 'count',
      aggregation: 'sum',
      group: 'day',
      data: [
        { bucket: '2026-11-28', value: 8500, count: 4 },
        { bucket: '2026-11-29', value: 10200, count: 6 },
      ],
    };
    expect(observationAggregateResponseSchema.safeParse(aggRes).success).toBe(true);
  });
});
