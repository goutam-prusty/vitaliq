import { describe, it, expect } from 'vitest';
import { glucoseCreateRequestSchema, glucoseResponseSchema } from './glucose.ts';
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
});
