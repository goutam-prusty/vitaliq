import { describe, it, expect } from 'vitest';
import {
  bloodPressureCreateRequestSchema,
  bloodPressureUpdateRequestSchema,
  bloodPressureResponseSchema,
  bloodPressureSummaryQuerySchema,
  bloodPressureSummaryResponseSchema,
  evaluateBloodPressureWarnings,
} from './bloodPressure.ts';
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

  describe('evaluateBloodPressureWarnings', () => {
    it('returns empty warnings for normal in-range readings', () => {
      expect(
        evaluateBloodPressureWarnings({
          systolic_mmhg: 120,
          diastolic_mmhg: 80,
          pulse_bpm: 72,
        }),
      ).toEqual([]);
    });

    it('evaluates systolic boundaries (49 warning, 50 no warning, 300 no warning, 301 warning)', () => {
      // 49 -> warning
      const res49 = evaluateBloodPressureWarnings({ systolic_mmhg: 49, diastolic_mmhg: 40 });
      expect(res49).toContain('Systolic blood pressure is below plausible threshold (50 mmHg).');

      // 50 -> no warning
      const res50 = evaluateBloodPressureWarnings({ systolic_mmhg: 50, diastolic_mmhg: 40 });
      expect(res50).toEqual([]);

      // 300 -> no warning
      const res300 = evaluateBloodPressureWarnings({ systolic_mmhg: 300, diastolic_mmhg: 80 });
      expect(res300).toEqual([]);

      // 301 -> warning
      const res301 = evaluateBloodPressureWarnings({ systolic_mmhg: 301, diastolic_mmhg: 80 });
      expect(res301).toContain('Systolic blood pressure is above plausible threshold (300 mmHg).');
    });

    it('evaluates diastolic boundaries (29 warning, 30 no warning, 200 no warning, 201 warning)', () => {
      // 29 -> warning
      const res29 = evaluateBloodPressureWarnings({ systolic_mmhg: 100, diastolic_mmhg: 29 });
      expect(res29).toContain('Diastolic blood pressure is below plausible threshold (30 mmHg).');

      // 30 -> no warning
      const res30 = evaluateBloodPressureWarnings({ systolic_mmhg: 100, diastolic_mmhg: 30 });
      expect(res30).toEqual([]);

      // 200 -> no warning
      const res200 = evaluateBloodPressureWarnings({ systolic_mmhg: 250, diastolic_mmhg: 200 });
      expect(res200).toEqual([]);

      // 201 -> warning
      const res201 = evaluateBloodPressureWarnings({ systolic_mmhg: 250, diastolic_mmhg: 201 });
      expect(res201).toContain('Diastolic blood pressure is above plausible threshold (200 mmHg).');
    });

    it('evaluates pulse boundary (250 no warning, 251 warning)', () => {
      const res250 = evaluateBloodPressureWarnings({
        systolic_mmhg: 120,
        diastolic_mmhg: 80,
        pulse_bpm: 250,
      });
      expect(res250).toEqual([]);

      const res251 = evaluateBloodPressureWarnings({
        systolic_mmhg: 120,
        diastolic_mmhg: 80,
        pulse_bpm: 251,
      });
      expect(res251).toContain('Pulse rate is above plausible threshold (250 bpm).');
    });

    it('handles null and undefined pulse without warning or error', () => {
      expect(
        evaluateBloodPressureWarnings({
          systolic_mmhg: 120,
          diastolic_mmhg: 80,
          pulse_bpm: null,
        }),
      ).toEqual([]);
      expect(
        evaluateBloodPressureWarnings({
          systolic_mmhg: 120,
          diastolic_mmhg: 80,
        }),
      ).toEqual([]);
    });

    it('does not embed measurement values in warning strings', () => {
      const warnings = evaluateBloodPressureWarnings({
        systolic_mmhg: 45,
        diastolic_mmhg: 25,
        pulse_bpm: 275,
      });
      expect(warnings.length).toBe(3);
      expect(warnings[0]).not.toMatch(/\b45\b/);
      expect(warnings[1]).not.toMatch(/\b25\b/);
      expect(warnings[2]).not.toMatch(/\b275\b/);
    });
  });

  describe('bloodPressureUpdateRequestSchema', () => {
    it('parses valid patch with base_version and single field', () => {
      const patch = {
        base_version: 1,
        notes: 'Updated notes after walk',
      };
      const result = bloodPressureUpdateRequestSchema.safeParse(patch);
      expect(result.success).toBe(true);
    });

    it('rejects empty patch without any fields to update', () => {
      const emptyPatch = { base_version: 2 };
      const result = bloodPressureUpdateRequestSchema.safeParse(emptyPatch);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toContain(
          'At least one field to update must be provided',
        );
      }
    });

    it('rejects patch missing base_version', () => {
      const noVersion = { systolic_mmhg: 130 };
      const result = bloodPressureUpdateRequestSchema.safeParse(noVersion);
      expect(result.success).toBe(false);
    });

    it('rejects unknown fields on patch', () => {
      const unknownField = {
        base_version: 1,
        systolic_mmhg: 130,
        unknown_field: 'test',
      };
      expect(bloodPressureUpdateRequestSchema.safeParse(unknownField).success).toBe(false);
    });

    it('rejects partial time groups (e.g. only measured_at without offset and local_date)', () => {
      const partialTime = {
        base_version: 1,
        measured_at: '2026-11-28T02:35:00Z',
      };
      const result = bloodPressureUpdateRequestSchema.safeParse(partialTime);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some((i) => i.path.includes('local_date'))).toBe(true);
      }
    });

    it('accepts complete valid time group', () => {
      const completeTime = {
        base_version: 1,
        measured_at: '2026-11-28T02:35:00Z',
        tz_offset_minutes: 330,
        local_date: '2026-11-28',
      };
      expect(bloodPressureUpdateRequestSchema.safeParse(completeTime).success).toBe(true);
    });

    it('rejects complete time group with local_date mismatch', () => {
      const mismatchedTime = {
        base_version: 1,
        measured_at: '2026-11-28T02:35:00Z',
        tz_offset_minutes: 330,
        local_date: '2026-11-29', // Mismatched date
      };
      const result = bloodPressureUpdateRequestSchema.safeParse(mismatchedTime);
      expect(result.success).toBe(false);
    });

    it('rejects patch with systolic <= diastolic when both are supplied', () => {
      const invalidBp = {
        base_version: 1,
        systolic_mmhg: 80,
        diastolic_mmhg: 120,
      };
      expect(bloodPressureUpdateRequestSchema.safeParse(invalidBp).success).toBe(false);
    });

    it('permits null for nullable fields (pulse_bpm, device_id, session_id, notes, tz_id)', () => {
      const clearingPatch = {
        base_version: 3,
        pulse_bpm: null,
        device_id: null,
        session_id: null,
        session_index: null,
        notes: null,
        tz_id: null,
      };
      expect(bloodPressureUpdateRequestSchema.safeParse(clearingPatch).success).toBe(true);
    });

    it('rejects null for non-nullable fields (systolic_mmhg, arm, body_position)', () => {
      expect(
        bloodPressureUpdateRequestSchema.safeParse({ base_version: 1, systolic_mmhg: null })
          .success,
      ).toBe(false);
      expect(
        bloodPressureUpdateRequestSchema.safeParse({ base_version: 1, arm: null }).success,
      ).toBe(false);
    });
  });

  describe('bloodPressureSummary schemas', () => {
    it('validates summary query requiring from, to, and group', () => {
      const validQuery = {
        from: '2026-11-01T00:00:00Z',
        to: '2026-11-29T00:00:00Z',
        group: 'day',
      };
      expect(bloodPressureSummaryQuerySchema.safeParse(validQuery).success).toBe(true);

      const missingGroup = {
        from: '2026-11-01T00:00:00Z',
        to: '2026-11-29T00:00:00Z',
      };
      expect(bloodPressureSummaryQuerySchema.safeParse(missingGroup).success).toBe(false);
    });

    it('validates summary response payload structure', () => {
      const validResponse = {
        group: 'day',
        data: [
          {
            key: '2026-11-28',
            reading_count: 3,
            average_systolic_mmhg: 122.3,
            average_diastolic_mmhg: 81.0,
            average_pulse_bpm: 70.5,
          },
          {
            key: '2026-11-27',
            reading_count: 1,
            average_systolic_mmhg: 118.0,
            average_diastolic_mmhg: 78.0,
            average_pulse_bpm: null,
          },
        ],
      };
      expect(bloodPressureSummaryResponseSchema.safeParse(validResponse).success).toBe(true);
    });
  });
});
