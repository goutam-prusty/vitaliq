import { describe, it, expect } from 'vitest';
import {
  parseDateRangeParams,
  serializeDateRangeParams,
  calculateDateBounds,
  calculatePreviousDateBounds,
} from './date-range';

describe('Date Range State and Serialization', () => {
  it('falls back to default 30D when empty parameters provided', () => {
    const params = new URLSearchParams();
    const state = parseDateRangeParams(params);

    expect(state).toEqual({
      preset: '30D',
      compare: false,
    });
  });

  it('parses valid preset correctly', () => {
    const params = new URLSearchParams('range=7D&compare=true');
    const state = parseDateRangeParams(params);

    expect(state).toEqual({
      preset: '7D',
      compare: true,
    });
  });

  it('falls back to 30D when unknown preset provided', () => {
    const params = new URLSearchParams('range=2W');
    const state = parseDateRangeParams(params);

    expect(state.preset).toBe('30D');
  });

  it('parses valid custom date range', () => {
    const params = new URLSearchParams('range=custom&from=2026-01-01&to=2026-01-31');
    const state = parseDateRangeParams(params);

    expect(state).toEqual({
      preset: 'custom',
      from: '2026-01-01',
      to: '2026-01-31',
      compare: false,
    });
  });

  it('rejects custom range where from > to and falls back safely', () => {
    const params = new URLSearchParams('range=custom&from=2026-02-01&to=2026-01-01');
    const state = parseDateRangeParams(params);

    expect(state.preset).toBe('30D');
  });

  it('rejects malformed date strings in custom range', () => {
    const params = new URLSearchParams('range=custom&from=invalid-date&to=2026-01-01');
    const state = parseDateRangeParams(params);

    expect(state.preset).toBe('30D');
  });

  it('serializes state to clean URLSearchParams without sensitive data', () => {
    const serialized = serializeDateRangeParams({
      preset: 'custom',
      from: '2026-03-01',
      to: '2026-03-15',
      compare: true,
    });

    expect(serialized.get('range')).toBe('custom');
    expect(serialized.get('from')).toBe('2026-03-01');
    expect(serialized.get('to')).toBe('2026-03-15');
    expect(serialized.get('compare')).toBe('true');
  });

  it('computes exact bounds for 7D preset', () => {
    const fixedNow = new Date('2026-11-30T12:00:00Z');
    const bounds = calculateDateBounds({ preset: '7D', compare: false }, fixedNow);

    expect(bounds.to).toBe('2026-11-30');
    expect(bounds.from).toBe('2026-11-24');
  });

  it('computes exact bounds for custom preset', () => {
    const bounds = calculateDateBounds({
      preset: 'custom',
      from: '2026-05-10',
      to: '2026-05-20',
      compare: false,
    });

    expect(bounds.from).toBe('2026-05-10');
    expect(bounds.to).toBe('2026-05-20');
  });

  describe('calculatePreviousDateBounds', () => {
    it('computes previous period with equal duration and no overlap for 7 days', () => {
      // 2026-11-22 to 2026-11-28 is 7 inclusive days
      const prev = calculatePreviousDateBounds('2026-11-22', '2026-11-28');

      // Previous period must end the day before current: 2026-11-21
      expect(prev.to).toBe('2026-11-21');
      // Duration is 7 days: Nov 15 through Nov 21
      expect(prev.from).toBe('2026-11-15');
    });

    it('computes previous period across a month boundary correctly', () => {
      // 2026-11-01 to 2026-11-07 (7 days)
      const prev = calculatePreviousDateBounds('2026-11-01', '2026-11-07');

      // Must end on 2026-10-31
      expect(prev.to).toBe('2026-10-31');
      // 7 days in October: Oct 25 to Oct 31 (inclusive 7 days)
      expect(prev.from).toBe('2026-10-25');
    });

    it('computes previous period across a leap year February boundary correctly', () => {
      // Leap year 2024: 2024-03-01 to 2024-03-05 (5 days)
      const prevLeap = calculatePreviousDateBounds('2024-03-01', '2024-03-05');
      expect(prevLeap.to).toBe('2024-02-29'); // February has 29 days in 2024
      expect(prevLeap.from).toBe('2024-02-25'); // 5 days: Feb 25, 26, 27, 28, 29

      // Non-leap year 2026: 2026-03-01 to 2026-03-05 (5 days)
      const prevNonLeap = calculatePreviousDateBounds('2026-03-01', '2026-03-05');
      expect(prevNonLeap.to).toBe('2026-02-28'); // February has 28 days in 2026
      expect(prevNonLeap.from).toBe('2026-02-24');
    });

    it('handles single-day comparison correctly', () => {
      const prev = calculatePreviousDateBounds('2026-11-28', '2026-11-28');
      expect(prev.to).toBe('2026-11-27');
      expect(prev.from).toBe('2026-11-27');
    });
  });
});
