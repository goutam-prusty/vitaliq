import { describe, it, expect } from 'vitest';
import {
  metricDefinitionResponseSchema,
  metricCatalogueResponseSchema,
  metricKindSchema,
  metricAggregationSchema,
} from './metrics.ts';

describe('Metric Catalogue Contracts', () => {
  it('validates a valid metric definition item', () => {
    const valid = {
      code: 'steps',
      canonical_unit: 'count',
      kind: 'daily_total',
      min_plausible: 0,
      max_plausible: 200000,
      aggregation: 'sum',
    };
    const parsed = metricDefinitionResponseSchema.safeParse(valid);
    expect(parsed.success).toBe(true);
  });

  it('accepts null plausible bounds', () => {
    const item = {
      code: 'custom_score',
      canonical_unit: 'score',
      kind: 'point',
      min_plausible: null,
      max_plausible: null,
      aggregation: 'latest',
    };
    const parsed = metricDefinitionResponseSchema.safeParse(item);
    expect(parsed.success).toBe(true);
  });

  it('rejects invalid metric kind and aggregation', () => {
    expect(metricKindSchema.safeParse('hourly_total').success).toBe(false);
    expect(metricAggregationSchema.safeParse('median').success).toBe(false);
  });

  it('validates full catalogue envelope', () => {
    const catalogue = {
      data: [
        {
          code: 'steps',
          canonical_unit: 'count',
          kind: 'daily_total',
          min_plausible: 0,
          max_plausible: 200000,
          aggregation: 'sum',
        },
        {
          code: 'heart_rate_bpm',
          canonical_unit: 'bpm',
          kind: 'interval',
          min_plausible: 20,
          max_plausible: 300,
          aggregation: 'avg',
        },
      ],
    };
    const parsed = metricCatalogueResponseSchema.safeParse(catalogue);
    expect(parsed.success).toBe(true);
  });
});
