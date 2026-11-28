import { describe, it, expect } from 'vitest';
import {
  uuidv7Schema,
  smallintSchema,
  utcTimestampSchema,
  tzOffsetMinutesSchema,
  tzIdSchema,
  localDateSchema,
  dataSourceTypeSchema,
  sourceReferenceSchema,
  recordStatusSchema,
} from './primitives.ts';

describe('Shared Primitives Contracts', () => {
  describe('uuidv7Schema', () => {
    it('accepts valid RFC 9562 UUIDv7 strings', () => {
      // 0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001 (version=7, variant=9)
      const validV7 = '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001';
      expect(uuidv7Schema.safeParse(validV7).success).toBe(true);
      expect(uuidv7Schema.safeParse(validV7.toUpperCase()).success).toBe(true);
    });

    it('rejects UUIDs with versions other than 7 (e.g. UUIDv4)', () => {
      // 550e8400-e29b-41d4-a716-446655440000 (version=4)
      const v4Uuid = '550e8400-e29b-41d4-a716-446655440000';
      const result = uuidv7Schema.safeParse(v4Uuid);
      expect(result.success).toBe(false);
    });

    it('rejects invalid variant bits', () => {
      // Version=7 but variant nibble is '0' (variant bits 0xxx instead of 10xx)
      const invalidVariant = '0193f0c2-7b1e-7cc0-0a1e-4d2f2c5a0001';
      expect(uuidv7Schema.safeParse(invalidVariant).success).toBe(false);
    });

    it('rejects malformed strings', () => {
      expect(uuidv7Schema.safeParse('not-a-uuid').success).toBe(false);
      expect(uuidv7Schema.safeParse('').success).toBe(false);
    });
  });

  describe('smallintSchema', () => {
    it('accepts valid PostgreSQL smallint range (-32768 to 32767)', () => {
      expect(smallintSchema.safeParse(-32768).success).toBe(true);
      expect(smallintSchema.safeParse(0).success).toBe(true);
      expect(smallintSchema.safeParse(32767).success).toBe(true);
    });

    it('rejects out of bounds values and non-integers', () => {
      expect(smallintSchema.safeParse(-32769).success).toBe(false);
      expect(smallintSchema.safeParse(32768).success).toBe(false);
      expect(smallintSchema.safeParse(12.5).success).toBe(false);
    });
  });

  describe('utcTimestampSchema', () => {
    it('accepts ISO 8601 UTC timestamp ending in Z', () => {
      expect(utcTimestampSchema.safeParse('2026-11-28T02:35:00Z').success).toBe(true);
      expect(utcTimestampSchema.safeParse('2026-11-28T02:35:00.123Z').success).toBe(true);
    });

    it('rejects timestamps without Z or with timezone offset', () => {
      expect(utcTimestampSchema.safeParse('2026-11-28T02:35:00').success).toBe(false);
      expect(utcTimestampSchema.safeParse('2026-11-28T02:35:00+05:30').success).toBe(false);
    });
  });

  describe('tzIdSchema', () => {
    it('accepts null, undefined, and valid strings', () => {
      expect(tzIdSchema.safeParse(null).success).toBe(true);
      expect(tzIdSchema.safeParse(undefined).success).toBe(true);
      expect(tzIdSchema.safeParse('Asia/Kolkata').success).toBe(true);
    });

    it('rejects empty strings', () => {
      expect(tzIdSchema.safeParse('').success).toBe(false);
    });
  });

  describe('dataSourceTypeSchema and sourceReferenceSchema', () => {
    it('accepts all 8 documented data source types', () => {
      const types = [
        'samsung_health',
        'health_connect',
        'doctor360_scale',
        'manual_entry',
        'food_database',
        'user_food',
        'lab_import',
        'system',
      ] as const;

      for (const t of types) {
        expect(dataSourceTypeSchema.safeParse(t).success).toBe(true);
        expect(sourceReferenceSchema.safeParse({ type: t, display_name: t }).success).toBe(true);
      }
    });

    it('rejects undocumented source types', () => {
      expect(dataSourceTypeSchema.safeParse('fitbit').success).toBe(false);
      expect(dataSourceTypeSchema.safeParse('apple_health').success).toBe(false);
    });
  });

  describe('recordStatusSchema', () => {
    it('accepts documented record lifecycle statuses', () => {
      expect(recordStatusSchema.safeParse('active').success).toBe(true);
      expect(recordStatusSchema.safeParse('source_deleted').success).toBe(true);
      expect(recordStatusSchema.safeParse('superseded').success).toBe(true);
    });

    it('rejects undocumented statuses', () => {
      expect(recordStatusSchema.safeParse('draft').success).toBe(false);
      expect(recordStatusSchema.safeParse('deleted').success).toBe(false);
    });
  });
});
