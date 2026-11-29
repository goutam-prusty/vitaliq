import { describe, it, expect } from 'vitest';
import {
  glucoseCreateRequestSchema,
  glucoseUpdateRequestSchema,
  glucoseResponseSchema,
  glucoseListQuerySchema,
  convertMmolToMgDl,
  GLUCOSE_CONVERSION_FACTOR,
} from './glucose.ts';
import validMgDlReq from '../../fixtures/glucose/valid-mg-dl-request.json';
import validMmolLReq from '../../fixtures/glucose/valid-mmol-l-request.json';
import validStandardRes from '../../fixtures/glucose/valid-standard-response.json';
import invalidUnit from '../../fixtures/glucose/invalid-unit.json';
import invalidPrecision from '../../fixtures/glucose/invalid-precision.json';
import invalidContextMinutes from '../../fixtures/glucose/invalid-context-minutes.json';
import invalidUnknownField from '../../fixtures/glucose/invalid-unknown-field.json';

describe('Glucose Contracts', () => {
  describe('glucoseCreateRequestSchema', () => {
    it('parses valid mg_dl request fixture', () => {
      const result = glucoseCreateRequestSchema.safeParse(validMgDlReq);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.original_value).toBe(95.0);
        expect(result.data.original_unit).toBe('mg_dl');
        expect(result.data.context).toBe('fasting');
      }
    });

    it('parses valid mmol_l request fixture with minutes_after_meal', () => {
      const result = glucoseCreateRequestSchema.safeParse(validMmolLReq);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.original_value).toBe(5.6);
        expect(result.data.original_unit).toBe('mmol_l');
        expect(result.data.context).toBe('after_meal');
        expect(result.data.minutes_after_meal).toBe(120);
      }
    });

    it('rejects invalid glucose unit', () => {
      const result = glucoseCreateRequestSchema.safeParse(invalidUnit);
      expect(result.success).toBe(false);
    });

    it('rejects values with more than 2 decimal places (numeric(6,2))', () => {
      const result = glucoseCreateRequestSchema.safeParse(invalidPrecision);
      expect(result.success).toBe(false);
    });

    it('rejects non-positive original_value', () => {
      const zeroVal = { ...validMgDlReq, original_value: 0 };
      expect(glucoseCreateRequestSchema.safeParse(zeroVal).success).toBe(false);

      const negVal = { ...validMgDlReq, original_value: -5.0 };
      expect(glucoseCreateRequestSchema.safeParse(negVal).success).toBe(false);
    });

    it('rejects minutes_after_meal when context is not after_meal (Owner Decision 5)', () => {
      const result = glucoseCreateRequestSchema.safeParse(invalidContextMinutes);
      expect(result.success).toBe(false);
      if (!result.success) {
        const issue = result.error.issues.find((i) => i.path.includes('minutes_after_meal'));
        expect(issue).toBeDefined();
        expect(issue?.message).toContain("only permitted when context is 'after_meal'");
      }
    });

    it('accepts after_meal context when minutes_after_meal is omitted or null', () => {
      const omittedMinutes = {
        ...validMmolLReq,
        context: 'after_meal',
        minutes_after_meal: undefined,
      };
      const resultOmitted = glucoseCreateRequestSchema.safeParse(omittedMinutes);
      expect(resultOmitted.success).toBe(true);

      const nullMinutes = {
        ...validMmolLReq,
        context: 'after_meal',
        minutes_after_meal: null,
      };
      const resultNull = glucoseCreateRequestSchema.safeParse(nullMinutes);
      expect(resultNull.success).toBe(true);
    });

    it('rejects undocumented alternative fields like value_mmol_l or measured_at_local', () => {
      const withUndocumentedField = {
        ...validMgDlReq,
        value_mmol_l: 5.27,
      };
      expect(glucoseCreateRequestSchema.safeParse(withUndocumentedField).success).toBe(false);

      const withMeasuredAtLocal = {
        ...validMgDlReq,
        measured_at_local: '2026-11-28',
      };
      expect(glucoseCreateRequestSchema.safeParse(withMeasuredAtLocal).success).toBe(false);
    });

    it('rejects unknown fields on write due to strict schema', () => {
      const result = glucoseCreateRequestSchema.safeParse(invalidUnknownField);
      expect(result.success).toBe(false);
    });
  });

  describe('glucoseResponseSchema', () => {
    it('parses valid standard response fixture', () => {
      const result = glucoseResponseSchema.safeParse(validStandardRes);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.id).toBe('0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0002');
        expect(result.data.original_value).toBe(5.6);
        expect(result.data.original_unit).toBe('mmol_l');
        expect(result.data.value_mg_dl).toBe(100.89);
        expect(result.data.conversion_factor).toBe(18.0156);
        expect(result.data.device).toEqual({
          manufacturer: 'Contour',
          model: 'Next One',
        });
      }
    });

    it('enforces canonical glucose hard bounds (10 to 1500 mg/dL)', () => {
      const tooLow = { ...validStandardRes, value_mg_dl: 9.9 };
      expect(glucoseResponseSchema.safeParse(tooLow).success).toBe(false);

      const tooHigh = { ...validStandardRes, value_mg_dl: 1500.1 };
      expect(glucoseResponseSchema.safeParse(tooHigh).success).toBe(false);

      const boundaryMin = { ...validStandardRes, value_mg_dl: 10.0 };
      expect(glucoseResponseSchema.safeParse(boundaryMin).success).toBe(true);

      const boundaryMax = { ...validStandardRes, value_mg_dl: 1500.0 };
      expect(glucoseResponseSchema.safeParse(boundaryMax).success).toBe(true);
    });

    it('requires device field to be present (even if null)', () => {
      const { device: _omitted, ...missingDevice } = validStandardRes;
      expect(glucoseResponseSchema.safeParse(missingDevice).success).toBe(false);

      const withNullDevice = { ...validStandardRes, device: null };
      expect(glucoseResponseSchema.safeParse(withNullDevice).success).toBe(true);
    });
  });

  describe('convertMmolToMgDl and GLUCOSE_CONVERSION_FACTOR', () => {
    it('uses exact conversion factor 18.0156 (FR-GLU-2, DB §4.6)', () => {
      expect(GLUCOSE_CONVERSION_FACTOR).toBe(18.0156);
    });

    it('converts 5.6 mmol/L to 100.89 mg/dL satisfying US-02 and T-007 acceptance criteria', () => {
      const canonical = convertMmolToMgDl(5.6);
      expect(canonical).toBe(100.89);
      // Acceptance criteria: unit conversion matches test table (5.6 mmol/L -> 100.9 mg/dL +-0.05)
      expect(Math.abs(canonical - 100.9)).toBeLessThanOrEqual(0.05);
    });

    it('converts clinical test table values accurately with half-up rounding', () => {
      // 4.0 mmol/L -> 72.06 mg/dL
      expect(convertMmolToMgDl(4.0)).toBe(72.06);
      // 7.0 mmol/L -> 126.11 mg/dL
      expect(convertMmolToMgDl(7.0)).toBe(126.11);
      // 10.0 mmol/L -> 180.16 mg/dL
      expect(convertMmolToMgDl(10.0)).toBe(180.16);
      // 15.5 mmol/L -> 279.24 mg/dL
      expect(convertMmolToMgDl(15.5)).toBe(279.24);
    });
  });

  describe('glucoseUpdateRequestSchema', () => {
    it('parses valid patch with base_version and single field', () => {
      const patch = {
        base_version: 1,
        notes: 'Updated note fasting confirmed',
      };
      expect(glucoseUpdateRequestSchema.safeParse(patch).success).toBe(true);
    });

    it('rejects empty patch without any fields to update', () => {
      const emptyPatch = { base_version: 1 };
      const result = glucoseUpdateRequestSchema.safeParse(emptyPatch);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toContain(
          'At least one field to update must be provided',
        );
      }
    });

    it('rejects patch missing base_version', () => {
      const noVersion = { original_value: 105.0 };
      expect(glucoseUpdateRequestSchema.safeParse(noVersion).success).toBe(false);
    });

    it('rejects unknown fields on patch', () => {
      const unknownField = {
        base_version: 1,
        original_value: 105.0,
        extra: 'not allowed',
      };
      expect(glucoseUpdateRequestSchema.safeParse(unknownField).success).toBe(false);
    });

    it('rejects partial time groups (e.g. only measured_at without offset and local_date)', () => {
      const partialTime = {
        base_version: 1,
        measured_at: '2026-11-28T08:00:00Z',
      };
      const result = glucoseUpdateRequestSchema.safeParse(partialTime);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some((i) => i.path.includes('local_date'))).toBe(true);
      }
    });

    it('accepts complete valid time group', () => {
      const completeTime = {
        base_version: 1,
        measured_at: '2026-11-28T08:00:00Z',
        tz_offset_minutes: 330,
        local_date: '2026-11-28',
      };
      expect(glucoseUpdateRequestSchema.safeParse(completeTime).success).toBe(true);
    });

    it('rejects complete time group with local_date mismatch', () => {
      const mismatchedTime = {
        base_version: 1,
        measured_at: '2026-11-28T08:00:00Z',
        tz_offset_minutes: 330,
        local_date: '2026-11-29',
      };
      expect(glucoseUpdateRequestSchema.safeParse(mismatchedTime).success).toBe(false);
    });

    it('rejects minutes_after_meal when context is patched to non-after_meal', () => {
      const invalidContext = {
        base_version: 1,
        context: 'fasting',
        minutes_after_meal: 60,
      };
      const result = glucoseUpdateRequestSchema.safeParse(invalidContext);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some((i) => i.path.includes('minutes_after_meal'))).toBe(true);
      }
    });

    it('permits null for nullable fields (minutes_after_meal, device_id, notes, tz_id)', () => {
      const clearingPatch = {
        base_version: 2,
        minutes_after_meal: null,
        device_id: null,
        notes: null,
        tz_id: null,
      };
      expect(glucoseUpdateRequestSchema.safeParse(clearingPatch).success).toBe(true);
    });

    it('rejects null for non-nullable fields (original_value, original_unit, context)', () => {
      expect(
        glucoseUpdateRequestSchema.safeParse({ base_version: 1, original_value: null }).success,
      ).toBe(false);
      expect(glucoseUpdateRequestSchema.safeParse({ base_version: 1, context: null }).success).toBe(
        false,
      );
    });
  });

  describe('glucoseListQuerySchema', () => {
    it('parses valid list query with filters', () => {
      const query = {
        from: '2026-11-01T00:00:00Z',
        to: '2026-11-29T00:00:00Z',
        context: 'fasting',
        include_deleted: 'true',
        limit: '25',
      };
      const result = glucoseListQuerySchema.safeParse(query);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.context).toBe('fasting');
        expect(result.data.include_deleted).toBe(true);
        expect(result.data.limit).toBe(25);
      }
    });
  });
});
