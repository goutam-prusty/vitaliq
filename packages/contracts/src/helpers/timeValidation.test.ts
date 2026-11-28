import { describe, it, expect } from 'vitest';
import {
  isValidCalendarDate,
  parseAndValidateUtcInstant,
  isValidLocalDate,
  validateLocalDateConsistency,
} from './timeValidation.ts';
import validTimeCases from '../../fixtures/time/valid-time-cases.json';
import invalidTimeCases from '../../fixtures/time/invalid-time-cases.json';

describe('Time and Calendar Validation Helper', () => {
  describe('isValidCalendarDate', () => {
    it('accepts valid standard calendar dates', () => {
      expect(isValidCalendarDate(2026, 1, 15)).toBe(true);
      expect(isValidCalendarDate(2026, 12, 31)).toBe(true);
      expect(isValidCalendarDate(2026, 4, 30)).toBe(true);
    });

    it('handles leap years correctly', () => {
      // 2024 is a leap year (divisible by 4)
      expect(isValidCalendarDate(2024, 2, 29)).toBe(true);
      // 2025 and 2026 are not leap years
      expect(isValidCalendarDate(2025, 2, 29)).toBe(false);
      expect(isValidCalendarDate(2026, 2, 29)).toBe(false);
      // Century leap year rules (2000 is leap, 1900 and 2100 are not)
      expect(isValidCalendarDate(2000, 2, 29)).toBe(true);
      expect(isValidCalendarDate(1900, 2, 29)).toBe(false);
      expect(isValidCalendarDate(2100, 2, 29)).toBe(false);
    });

    it('rejects impossible days and months', () => {
      expect(isValidCalendarDate(2026, 2, 30)).toBe(false);
      expect(isValidCalendarDate(2026, 4, 31)).toBe(false);
      expect(isValidCalendarDate(2026, 6, 31)).toBe(false);
      expect(isValidCalendarDate(2026, 9, 31)).toBe(false);
      expect(isValidCalendarDate(2026, 11, 31)).toBe(false);
      expect(isValidCalendarDate(2026, 0, 10)).toBe(false);
      expect(isValidCalendarDate(2026, 13, 10)).toBe(false);
      expect(isValidCalendarDate(2026, 5, 0)).toBe(false);
      expect(isValidCalendarDate(2026, 5, 32)).toBe(false);
    });
  });

  describe('parseAndValidateUtcInstant', () => {
    it('accepts valid UTC timestamps ending in Z', () => {
      const ms = parseAndValidateUtcInstant('2026-11-28T02:35:00Z');
      expect(ms).not.toBeNull();
      expect(typeof ms).toBe('number');
    });

    it('accepts fractional seconds ending in Z', () => {
      const ms = parseAndValidateUtcInstant('2026-11-28T02:35:00.123Z');
      expect(ms).not.toBeNull();
    });

    it('rejects non-UTC timestamps without Z or with timezone offsets', () => {
      expect(parseAndValidateUtcInstant('2026-11-28T02:35:00')).toBeNull();
      expect(parseAndValidateUtcInstant('2026-11-28T02:35:00+05:30')).toBeNull();
      expect(parseAndValidateUtcInstant('2026-11-28T02:35:00-05:00')).toBeNull();
    });

    it('rejects invalid time components', () => {
      expect(parseAndValidateUtcInstant('2026-11-28T24:00:00Z')).toBeNull();
      expect(parseAndValidateUtcInstant('2026-11-28T25:00:00Z')).toBeNull();
      expect(parseAndValidateUtcInstant('2026-11-28T12:60:00Z')).toBeNull();
      expect(parseAndValidateUtcInstant('2026-11-28T12:00:60Z')).toBeNull();
    });

    it('rejects impossible calendar dates without silent rollover', () => {
      // In standard JS Date.parse, Feb 30 silently rolls over to March 2.
      // parseAndValidateUtcInstant MUST return null.
      expect(parseAndValidateUtcInstant('2026-02-30T12:00:00Z')).toBeNull();
      expect(parseAndValidateUtcInstant('2025-02-29T12:00:00Z')).toBeNull();
      expect(parseAndValidateUtcInstant('2026-04-31T12:00:00Z')).toBeNull();
    });

    it('avoids JS Date.UTC year 0-99 offset bug', () => {
      const ms1 = parseAndValidateUtcInstant('0050-05-10T12:00:00Z');
      expect(ms1).not.toBeNull();
      const date = new Date(ms1!);
      expect(date.getUTCFullYear()).toBe(50); // NOT 1950
    });
  });

  describe('isValidLocalDate', () => {
    it('accepts valid YYYY-MM-DD dates', () => {
      expect(isValidLocalDate('2026-11-28')).toBe(true);
      expect(isValidLocalDate('2024-02-29')).toBe(true);
    });

    it('rejects invalid calendar dates', () => {
      expect(isValidLocalDate('2026-02-29')).toBe(false);
      expect(isValidLocalDate('2026-04-31')).toBe(false);
      expect(isValidLocalDate('invalid-date')).toBe(false);
    });
  });

  describe('validateLocalDateConsistency with fixtures', () => {
    it('validates all cases in valid-time-cases fixture', () => {
      for (const testCase of validTimeCases) {
        const isValid = validateLocalDateConsistency({
          measured_at: testCase.measured_at,
          tz_offset_minutes: testCase.tz_offset_minutes,
          local_date: testCase.local_date,
        });
        expect(isValid, `Failed on case: ${testCase.description}`).toBe(true);
      }
    });

    it('rejects all cases in invalid-time-cases fixture', () => {
      for (const testCase of invalidTimeCases) {
        const isValid = validateLocalDateConsistency({
          measured_at: testCase.measured_at,
          tz_offset_minutes: testCase.tz_offset_minutes,
          local_date: testCase.local_date,
        });
        expect(isValid, `Expected failure for case: ${testCase.description}`).toBe(false);
      }
    });

    it('rejects date mismatch across midnight rollover', () => {
      // 22:30 UTC + 330 min (5.5h) = 04:00 next day (2026-11-29)
      const valid = validateLocalDateConsistency({
        measured_at: '2026-11-28T22:30:00Z',
        tz_offset_minutes: 330,
        local_date: '2026-11-29',
      });
      expect(valid).toBe(true);

      const invalid = validateLocalDateConsistency({
        measured_at: '2026-11-28T22:30:00Z',
        tz_offset_minutes: 330,
        local_date: '2026-11-28', // Mismatch!
      });
      expect(invalid).toBe(false);
    });
  });
});
