import { describe, it, expect } from 'vitest';
import {
  bodyCompositionCreateRequestSchema,
  bodyCompositionResponseSchema,
  bodyCompositionValueItemSchema,
  BODY_COMPOSITION_METRIC_CODES,
  BODY_COMPOSITION_CANONICAL_UNITS,
} from './bodyComposition.ts';

describe('Body Composition Contracts', () => {
  const validBiaRequest = {
    measured_at: '2026-11-28T02:30:00Z',
    tz_offset_minutes: 330,
    tz_id: 'Asia/Kolkata',
    local_date: '2026-11-28',
    method: 'bia_scale' as const,
    is_estimate: true,
    algorithm_id: 'doctor360-calc',
    algorithm_version: '1.0.0',
    protocol_version: '1.0',
    input_snapshot: {
      height_cm: 175.0,
      age_years: 32,
      sex: 'male',
      raw_impedance_ohms: 485.2,
    },
    values: [
      { metric_code: 'weight_kg' as const, value: 74.2, unit: 'kg' },
      { metric_code: 'body_fat_pct' as const, value: 18.5, unit: 'percent' },
      { metric_code: 'bmi' as const, value: 24.2, unit: 'kg_m2' },
    ],
  };

  it('validates a complete bia_scale create request', () => {
    const res = bodyCompositionCreateRequestSchema.safeParse(validBiaRequest);
    expect(res.success).toBe(true);
  });

  it('requires algorithm fields and non-empty snapshot when method is bia_scale', () => {
    const missingAlgo = {
      ...validBiaRequest,
      algorithm_id: undefined,
    };
    expect(bodyCompositionCreateRequestSchema.safeParse(missingAlgo).success).toBe(false);

    const emptySnapshot = {
      ...validBiaRequest,
      input_snapshot: {},
    };
    expect(bodyCompositionCreateRequestSchema.safeParse(emptySnapshot).success).toBe(false);
  });

  it('permits manual and imported weigh-ins without bia algorithm metadata', () => {
    const manualRequest = {
      measured_at: '2026-11-28T02:30:00Z',
      tz_offset_minutes: 330,
      tz_id: 'Asia/Kolkata',
      local_date: '2026-11-28',
      method: 'manual' as const,
      is_estimate: false,
      input_snapshot: {},
      values: [{ metric_code: 'weight_kg' as const, value: 75.0, unit: 'kg' }],
    };
    expect(bodyCompositionCreateRequestSchema.safeParse(manualRequest).success).toBe(true);
  });

  it('enforces canonical unit validation per metric_code', () => {
    const invalidUnit = {
      metric_code: 'weight_kg' as const,
      value: 75.0,
      unit: 'lbs', // expected 'kg'
    };
    expect(bodyCompositionValueItemSchema.safeParse(invalidUnit).success).toBe(false);

    const validUnit = {
      metric_code: 'body_fat_pct' as const,
      value: 20.0,
      unit: 'percent',
    };
    expect(bodyCompositionValueItemSchema.safeParse(validUnit).success).toBe(true);
  });

  it('validates all 10 documented metric codes with their canonical units', () => {
    for (const code of BODY_COMPOSITION_METRIC_CODES) {
      const unit = BODY_COMPOSITION_CANONICAL_UNITS[code];
      const parsed = bodyCompositionValueItemSchema.safeParse({
        metric_code: code,
        value: 10,
        unit,
      });
      expect(parsed.success).toBe(true);
    }
  });

  it('rejects local_date mismatch against measured_at', () => {
    const mismatch = {
      ...validBiaRequest,
      local_date: '2026-11-29',
    };
    expect(bodyCompositionCreateRequestSchema.safeParse(mismatch).success).toBe(false);
  });
});
