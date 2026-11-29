import { describe, it, expect } from 'vitest';
import {
  profileResponseSchema,
  profileUpdateRequestSchema,
  profileVersionCreateRequestSchema,
  profileVersionResponseSchema,
  profileGoalsSchema,
} from './profile';
import validProfileRes from '../../fixtures/profile/valid-profile-response.json';
import validProfilePatch from '../../fixtures/profile/valid-profile-patch.json';
import invalidProfilePatchUnknownField from '../../fixtures/profile/invalid-profile-patch-unknown-field.json';
import validProfileVersionCreate from '../../fixtures/profile/valid-profile-version-create.json';
import invalidProfileVersionCreate from '../../fixtures/profile/invalid-profile-version-create.json';

describe('Profile Contracts', () => {
  describe('profileResponseSchema', () => {
    it('parses valid profile response fixture', () => {
      const result = profileResponseSchema.safeParse(validProfileRes);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.timezone).toBe('Asia/Kolkata');
        expect(result.data.display_glucose_unit).toBe('mg_dl');
        expect(result.data.latest_version).not.toBeNull();
        expect(result.data.latest_version?.height_cm).toBe(175.5);
      }
    });

    it('accepts null latest_version for freshly bootstrapped workspace', () => {
      const result = profileResponseSchema.safeParse({
        ...validProfileRes,
        latest_version: null,
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.latest_version).toBeNull();
      }
    });
  });

  describe('profileUpdateRequestSchema', () => {
    it('parses valid profile patch fixture', () => {
      const result = profileUpdateRequestSchema.safeParse(validProfilePatch);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.timezone).toBe('UTC');
        expect(result.data.display_glucose_unit).toBe('mmol_l');
        expect(result.data.dietary_preferences).toEqual(['vegan']);
        expect(result.data.goals?.steps_daily).toBe(12000);
      }
    });

    it('allows empty patch object (all fields omitted)', () => {
      const result = profileUpdateRequestSchema.safeParse({});
      expect(result.success).toBe(true);
    });

    it('rejects unknown fields strictly (e.g. attempting to modify height)', () => {
      const result = profileUpdateRequestSchema.safeParse(invalidProfilePatchUnknownField);
      expect(result.success).toBe(false);
      if (!result.success) {
        const hasUnrecognized = result.error.issues.some((i) => i.code === 'unrecognized_keys');
        expect(hasUnrecognized).toBe(true);
      }
    });

    it('rejects invalid display_glucose_unit', () => {
      const result = profileUpdateRequestSchema.safeParse({
        display_glucose_unit: 'invalid_unit',
      });
      expect(result.success).toBe(false);
    });
  });

  describe('profileGoalsSchema', () => {
    it('rejects negative or implausible goals', () => {
      expect(profileGoalsSchema.safeParse({ steps_daily: -100 }).success).toBe(false);
      expect(profileGoalsSchema.safeParse({ sleep_hours_daily: 26 }).success).toBe(false);
      expect(profileGoalsSchema.safeParse({ weight_kg: 0 }).success).toBe(false);
      expect(profileGoalsSchema.safeParse({ systolic_max_mmhg: 10 }).success).toBe(false);
    });

    it('rejects arbitrary non-goal fields strictly', () => {
      const result = profileGoalsSchema.safeParse({
        steps_daily: 10000,
        arbitrary_custom_field: 'not_allowed',
      });
      expect(result.success).toBe(false);
    });
  });

  describe('profileVersionCreateRequestSchema', () => {
    it('parses valid profile version create fixture', () => {
      const result = profileVersionCreateRequestSchema.safeParse(validProfileVersionCreate);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.effective_from).toBe('2026-06-01');
        expect(result.data.sex).toBe('male');
        expect(result.data.height_cm).toBe(176.0);
      }
    });

    it('rejects invalid profile version create fixture', () => {
      const result = profileVersionCreateRequestSchema.safeParse(invalidProfileVersionCreate);
      expect(result.success).toBe(false);
    });

    it('rejects height below 20 or above 300', () => {
      expect(
        profileVersionCreateRequestSchema.safeParse({
          ...validProfileVersionCreate,
          height_cm: 19,
        }).success,
      ).toBe(false);
      expect(
        profileVersionCreateRequestSchema.safeParse({
          ...validProfileVersionCreate,
          height_cm: 301,
        }).success,
      ).toBe(false);
    });

    it('rejects invalid sex enum', () => {
      expect(
        profileVersionCreateRequestSchema.safeParse({
          ...validProfileVersionCreate,
          sex: 'unknown_gender',
        }).success,
      ).toBe(false);
    });
  });
});
