import { describe, it, expect } from 'vitest';
import { bloodPressureCreateRequestSchema, bloodPressureResponseSchema } from './bloodPressure.ts';
import validStandardReq from '../../fixtures/blood-pressure/valid-standard-request.json';
import validOmittedDefaultsReq from '../../fixtures/blood-pressure/valid-omitted-defaults-request.json';
import validBoundaryReq from '../../fixtures/blood-pressure/valid-boundary-request.json';
import validStandardRes from '../../fixtures/blood-pressure/valid-standard-response.json';
import invalidSystolicLeDiastolic from '../../fixtures/blood-pressure/invalid-systolic-le-diastolic.json';
import invalidBounds from '../../fixtures/blood-pressure/invalid-bounds.json';
import invalidUnknownField from '../../fixtures/blood-pressure/invalid-unknown-field.json';

describe('Blood Pressure Contracts', () => {
  describe('bloodPressureCreateRequestSchema', () => {
    it('parses valid standard request fixture', () => {
      const result = bloodPressureCreateRequestSchema.safeParse(validStandardReq);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.systolic_mmhg).toBe(120);
        expect(result.data.diastolic_mmhg).toBe(80);
        expect(result.data.arm).toBe('left');
        expect(result.data.body_position).toBe('sitting');
      }
    });

    it('defaults arm and body_position to unknown when omitted (Owner Decision 1)', () => {
      const result = bloodPressureCreateRequestSchema.safeParse(validOmittedDefaultsReq);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.arm).toBe('unknown');
        expect(result.data.body_position).toBe('unknown');
      }
    });

    it('parses valid boundary request fixture', () => {
      const result = bloodPressureCreateRequestSchema.safeParse(validBoundaryReq);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.systolic_mmhg).toBe(350);
        expect(result.data.diastolic_mmhg).toBe(250);
        expect(result.data.pulse_bpm).toBe(300);
        expect(result.data.session_index).toBe(32767);
      }
    });

    it('rejects request when systolic is not greater than diastolic', () => {
      const result = bloodPressureCreateRequestSchema.safeParse(invalidSystolicLeDiastolic);
      expect(result.success).toBe(false);
      if (!result.success) {
        const issue = result.error.issues.find((i) => i.path.includes('systolic_mmhg'));
        expect(issue).toBeDefined();
        expect(issue?.message).toContain('greater than diastolic');
      }
    });

    it('rejects out of bounds blood pressure values', () => {
      const result = bloodPressureCreateRequestSchema.safeParse(invalidBounds);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some((i) => i.path.includes('systolic_mmhg'))).toBe(true);
        expect(result.error.issues.some((i) => i.path.includes('diastolic_mmhg'))).toBe(true);
        expect(result.error.issues.some((i) => i.path.includes('pulse_bpm'))).toBe(true);
      }
    });

    it('rejects unknown fields on write due to strict schema', () => {
      const result = bloodPressureCreateRequestSchema.safeParse(invalidUnknownField);
      expect(result.success).toBe(false);
    });

    it('accepts null notes and unconstrained string notes (Owner Decision 2)', () => {
      const withLongNotes = {
        ...validStandardReq,
        notes: 'A'.repeat(2500), // > 1000 characters
      };
      expect(bloodPressureCreateRequestSchema.safeParse(withLongNotes).success).toBe(true);

      const withNullNotes = {
        ...validStandardReq,
        notes: null,
      };
      expect(bloodPressureCreateRequestSchema.safeParse(withNullNotes).success).toBe(true);
    });
  });

  describe('bloodPressureResponseSchema', () => {
    it('parses valid standard response fixture', () => {
      const result = bloodPressureResponseSchema.safeParse(validStandardRes);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.id).toBe('0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001');
        expect(result.data.device).toBeNull(); // Always present, nullable
        expect(result.data.arm).toBe('left');
        expect(result.data.body_position).toBe('sitting');
        expect(result.data.warnings).toEqual([]);
      }
    });

    it('requires device field to be present (even if null)', () => {
      const { device: _omitted, ...missingDevice } = validStandardRes;
      expect(bloodPressureResponseSchema.safeParse(missingDevice).success).toBe(false);
    });

    it('accepts non-null device open object representation (Owner Decision 3)', () => {
      const withDevice = {
        ...validStandardRes,
        device: {
          manufacturer: 'Omron',
          model: 'Evolv',
        },
      };
      const result = bloodPressureResponseSchema.safeParse(withDevice);
      expect(result.success).toBe(true);
    });

    it('requires arm and body_position in response representation (Owner Decision 1)', () => {
      const { arm: _omittedArm, ...missingArm } = validStandardRes;
      expect(bloodPressureResponseSchema.safeParse(missingArm).success).toBe(false);

      const { body_position: _omittedPos, ...missingPos } = validStandardRes;
      expect(bloodPressureResponseSchema.safeParse(missingPos).success).toBe(false);
    });
  });
});
