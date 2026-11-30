import { describe, it, expect } from 'vitest';
import { parseDateRangeParams, serializeDateRangeParams, calculateDateBounds } from './date-range';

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
});
