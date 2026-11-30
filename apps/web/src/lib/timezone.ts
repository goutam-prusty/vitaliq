import { validateLocalDateConsistency } from '@vitaliq/contracts';

export interface TimePayload {
  measured_at: string;
  tz_offset_minutes: number;
  tz_id: string;
  local_date: string;
}

/**
 * Returns the browser's default IANA timezone or 'UTC' if unavailable.
 */
export function getDefaultTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/**
 * Formats a Date object in a given IANA timezone into { localDate: 'YYYY-MM-DD', localTime: 'HH:mm' }.
 */
export function getNowInTimezone(
  tzId: string = getDefaultTimezone(),
  date: Date = new Date(),
): {
  localDate: string;
  localTime: string;
} {
  const dtf = new Intl.DateTimeFormat('en-CA', {
    timeZone: tzId,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = dtf.formatToParts(date);
  const partMap: Record<string, string> = {};
  for (const p of parts) {
    partMap[p.type] = p.value;
  }

  const year = partMap.year ?? '1970';
  const month = partMap.month ?? '01';
  const day = partMap.day ?? '01';
  const hour = partMap.hour === '24' ? '00' : (partMap.hour ?? '00');
  const minute = partMap.minute ?? '00';

  return {
    localDate: `${year}-${month}-${day}`,
    localTime: `${hour}:${minute}`,
  };
}

/**
 * Computes the UTC instant, UTC offset in minutes, and local_date from a user's
 * entered local date (YYYY-MM-DD), local time (HH:mm), and IANA timezone.
 *
 * Ensures validateLocalDateConsistency passes strictly.
 */
export function computeTimePayload(
  localDate: string,
  localTime: string,
  tzId: string = getDefaultTimezone(),
): TimePayload {
  const [yearStr, monthStr, dayStr] = localDate.split('-');
  const [hourStr, minStr, secStr = '00'] = localTime.split(':');

  const year = parseInt(yearStr || '1970', 10);
  const month = parseInt(monthStr || '01', 10);
  const day = parseInt(dayStr || '01', 10);
  const hour = parseInt(hourStr || '00', 10);
  const minute = parseInt(minStr || '00', 10);
  const second = parseInt(secStr || '00', 10);

  // Initial naive UTC estimate
  const guessUtc = Date.UTC(year, month - 1, day, hour, minute, second);

  const dtf = new Intl.DateTimeFormat('en-CA', {
    timeZone: tzId,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const getTzTimeMs = (ms: number): number => {
    const parts = dtf.formatToParts(new Date(ms));
    const partMap: Record<string, string> = {};
    for (const p of parts) {
      partMap[p.type] = p.value;
    }
    const y = parseInt(partMap.year ?? '1970', 10);
    const m = parseInt(partMap.month ?? '01', 10);
    const d = parseInt(partMap.day ?? '01', 10);
    const h = partMap.hour === '24' ? 0 : parseInt(partMap.hour ?? '00', 10);
    const min = parseInt(partMap.minute ?? '00', 10);
    const s = parseInt(partMap.second ?? '00', 10);
    return Date.UTC(y, m - 1, d, h, min, s);
  };

  // Two-step iteration to resolve exact UTC instant across timezone offsets and daylight saving
  const tzTime1 = getTzTimeMs(guessUtc);
  const offsetMs1 = tzTime1 - guessUtc;
  const exactUtcMs = guessUtc - offsetMs1;

  const tzTime2 = getTzTimeMs(exactUtcMs);
  const offsetMs2 = tzTime2 - exactUtcMs;
  const finalUtcMs = guessUtc - offsetMs2;

  const tz_offset_minutes = Math.round(offsetMs2 / 60000);
  const utcDate = new Date(finalUtcMs);

  const uYear = String(utcDate.getUTCFullYear()).padStart(4, '0');
  const uMonth = String(utcDate.getUTCMonth() + 1).padStart(2, '0');
  const uDay = String(utcDate.getUTCDate()).padStart(2, '0');
  const uHour = String(utcDate.getUTCHours()).padStart(2, '0');
  const uMin = String(utcDate.getUTCMinutes()).padStart(2, '0');
  const uSec = String(utcDate.getUTCSeconds()).padStart(2, '0');

  const measured_at = `${uYear}-${uMonth}-${uDay}T${uHour}:${uMin}:${uSec}Z`;

  const payload: TimePayload = {
    measured_at,
    tz_offset_minutes,
    tz_id: tzId,
    local_date: localDate,
  };

  const isConsistent = validateLocalDateConsistency({
    measured_at: payload.measured_at,
    tz_offset_minutes: payload.tz_offset_minutes,
    local_date: payload.local_date,
  });

  if (!isConsistent) {
    throw new Error(
      `Computed time payload inconsistent: measured_at=${measured_at}, tz_offset=${tz_offset_minutes}, local_date=${localDate}`,
    );
  }

  return payload;
}

/**
 * Extracts the user-entered local date (YYYY-MM-DD) and local time (HH:mm) from a stored record.
 */
export function extractLocalFromRecord(
  measuredAt: string,
  tzOffsetMinutes: number,
): { localDate: string; localTime: string } {
  const utcMs = Date.parse(measuredAt);
  if (isNaN(utcMs)) {
    return { localDate: '', localTime: '' };
  }
  const shiftedMs = utcMs + tzOffsetMinutes * 60000;
  const shiftedDate = new Date(shiftedMs);

  const year = String(shiftedDate.getUTCFullYear()).padStart(4, '0');
  const month = String(shiftedDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shiftedDate.getUTCDate()).padStart(2, '0');
  const hour = String(shiftedDate.getUTCHours()).padStart(2, '0');
  const minute = String(shiftedDate.getUTCMinutes()).padStart(2, '0');

  return {
    localDate: `${year}-${month}-${day}`,
    localTime: `${hour}:${minute}`,
  };
}

/**
 * Formats a measurement timestamp cleanly for display in the reading's local time.
 */
export function formatMeasurementDateTime(
  measuredAt: string,
  tzOffsetMinutes: number,
  tzId?: string | null,
): string {
  const { localDate, localTime } = extractLocalFromRecord(measuredAt, tzOffsetMinutes);
  if (!localDate) return '—';

  const sign = tzOffsetMinutes >= 0 ? '+' : '-';
  const absOffset = Math.abs(tzOffsetMinutes);
  const offH = String(Math.floor(absOffset / 60)).padStart(2, '0');
  const offM = String(absOffset % 60).padStart(2, '0');
  const offsetString = `UTC${sign}${offH}:${offM}`;

  return `${localDate} ${localTime} (${tzId || offsetString})`;
}
