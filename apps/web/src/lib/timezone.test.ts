import { describe, it, expect } from 'vitest';
import {
  computeTimePayload,
  extractLocalFromRecord,
  getNowInTimezone,
  formatMeasurementDateTime,
} from './timezone';
import { validateLocalDateConsistency } from '@vitaliq/contracts';

describe('Timezone and local_date utilities', () => {
  it('computes valid payload for Asia/Kolkata near UTC boundary (early morning local, prior day UTC)', () => {
    // 02:35 on Nov 28 in Asia/Kolkata (+05:30) is 21:05 on Nov 27 in UTC
    const payload = computeTimePayload('2026-11-28', '02:35', 'Asia/Kolkata');

    expect(payload.tz_offset_minutes).toBe(330);
    expect(payload.tz_id).toBe('Asia/Kolkata');
    expect(payload.local_date).toBe('2026-11-28');
    expect(payload.measured_at).toBe('2026-11-27T21:05:00Z');

    const valid = validateLocalDateConsistency({
      measured_at: payload.measured_at,
      tz_offset_minutes: payload.tz_offset_minutes,
      local_date: payload.local_date,
    });
    expect(valid).toBe(true);
  });

  it('computes valid payload for America/New_York near UTC boundary (late evening local, next day UTC)', () => {
    // 22:30 on Nov 28 in America/New_York (EST, -05:00) is 03:30 on Nov 29 in UTC
    const payload = computeTimePayload('2026-11-28', '22:30', 'America/New_York');

    expect(payload.tz_offset_minutes).toBe(-300);
    expect(payload.tz_id).toBe('America/New_York');
    expect(payload.local_date).toBe('2026-11-28');
    expect(payload.measured_at).toBe('2026-11-29T03:30:00Z');

    const valid = validateLocalDateConsistency({
      measured_at: payload.measured_at,
      tz_offset_minutes: payload.tz_offset_minutes,
      local_date: payload.local_date,
    });
    expect(valid).toBe(true);
  });

  it('computes valid payload for UTC timezone', () => {
    const payload = computeTimePayload('2026-11-28', '14:20', 'UTC');

    expect(payload.tz_offset_minutes).toBe(0);
    expect(payload.tz_id).toBe('UTC');
    expect(payload.local_date).toBe('2026-11-28');
    expect(payload.measured_at).toBe('2026-11-28T14:20:00Z');

    const valid = validateLocalDateConsistency({
      measured_at: payload.measured_at,
      tz_offset_minutes: payload.tz_offset_minutes,
      local_date: payload.local_date,
    });
    expect(valid).toBe(true);
  });

  it('correctly round-trips stored records back to local date and time inputs', () => {
    const payload = computeTimePayload('2026-11-28', '07:15', 'Asia/Kolkata');
    const extracted = extractLocalFromRecord(payload.measured_at, payload.tz_offset_minutes);

    expect(extracted.localDate).toBe('2026-11-28');
    expect(extracted.localTime).toBe('07:15');
  });

  it('formats measurement date and time with offset and timezone badge info', () => {
    const payload = computeTimePayload('2026-11-28', '08:45', 'Asia/Kolkata');
    const formatted = formatMeasurementDateTime(
      payload.measured_at,
      payload.tz_offset_minutes,
      payload.tz_id,
    );

    expect(formatted).toBe('2026-11-28 08:45 (Asia/Kolkata)');
  });

  it('getNowInTimezone accurately extracts local date and time for a given instant', () => {
    // 2026-11-27T21:05:00Z in Asia/Kolkata is 2026-11-28 02:35
    const date = new Date('2026-11-27T21:05:00Z');
    const kolkataNow = getNowInTimezone('Asia/Kolkata', date);
    expect(kolkataNow.localDate).toBe('2026-11-28');
    expect(kolkataNow.localTime).toBe('02:35');

    // 2026-11-27T21:05:00Z in America/New_York is 2026-11-27 16:05
    const nyNow = getNowInTimezone('America/New_York', date);
    expect(nyNow.localDate).toBe('2026-11-27');
    expect(nyNow.localTime).toBe('16:05');
  });
});
