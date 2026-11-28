// Pure Gregorian calendar validation logic and time consistency verification

/**
 * Validates whether the given year, month (1-12), and day (1-31) form a valid
 * Gregorian calendar date, correctly accounting for leap years and month lengths.
 */
export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  // Gregorian leap year rule: divisible by 4, not by 100, unless divisible by 400
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const maxDay = daysInMonth[month - 1];

  return maxDay !== undefined && day <= maxDay;
}

const UTC_TIMESTAMP_REGEX = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?Z$/;

/**
 * Parses and strictly validates an ISO 8601 UTC timestamp ending in 'Z'.
 * Rejects invalid calendar dates (e.g. Feb 30), invalid times (e.g. 25:00:00),
 * non-UTC offsets, and formats without 'Z'.
 * Returns UTC epoch milliseconds on success, or null on validation failure.
 */
export function parseAndValidateUtcInstant(value: string): number | null {
  if (typeof value !== 'string') return null;

  const match = UTC_TIMESTAMP_REGEX.exec(value);
  if (!match) return null;

  const year = parseInt(match[1]!, 10);
  const month = parseInt(match[2]!, 10);
  const day = parseInt(match[3]!, 10);
  const hour = parseInt(match[4]!, 10);
  const minute = parseInt(match[5]!, 10);
  const second = parseInt(match[6]!, 10);
  const fractionStr = match[7];

  // Validate time component ranges
  if (hour > 23 || minute > 59 || second > 59) {
    return null;
  }

  // Validate calendar date validity
  if (!isValidCalendarDate(year, month, day)) {
    return null;
  }

  // Parse milliseconds from fraction (take first 3 digits or pad with 0)
  const ms = fractionStr ? parseInt(fractionStr.padEnd(3, '0').slice(0, 3), 10) : 0;

  // Use setUTCFullYear to avoid JavaScript's Date.UTC() 0-99 year interpretation bug
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, ms);

  return date.getTime();
}

const LOCAL_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Validates that the input is a valid Gregorian calendar date formatted as YYYY-MM-DD.
 */
export function isValidLocalDate(value: string): boolean {
  if (typeof value !== 'string') return false;

  const match = LOCAL_DATE_REGEX.exec(value);
  if (!match) return false;

  const year = parseInt(match[1]!, 10);
  const month = parseInt(match[2]!, 10);
  const day = parseInt(match[3]!, 10);

  return isValidCalendarDate(year, month, day);
}

/**
 * Validates the documented consistency rule:
 * local_date === calendar_date(measured_at + tz_offset_minutes)
 *
 * Rejects mismatches, impossible dates, and invalid timestamps without silent normalization.
 */
export function validateLocalDateConsistency(input: {
  measured_at: string;
  tz_offset_minutes: number;
  local_date: string;
}): boolean {
  if (!Number.isInteger(input.tz_offset_minutes)) {
    return false;
  }

  const utcMs = parseAndValidateUtcInstant(input.measured_at);
  if (utcMs === null) {
    return false;
  }

  if (!isValidLocalDate(input.local_date)) {
    return false;
  }

  // Apply offset minutes to the UTC instant
  const shiftedMs = utcMs + input.tz_offset_minutes * 60 * 1000;
  const shiftedDate = new Date(shiftedMs);

  const calcYear = String(shiftedDate.getUTCFullYear()).padStart(4, '0');
  const calcMonth = String(shiftedDate.getUTCMonth() + 1).padStart(2, '0');
  const calcDay = String(shiftedDate.getUTCDate()).padStart(2, '0');
  const expectedDate = `${calcYear}-${calcMonth}-${calcDay}`;

  return expectedDate === input.local_date;
}
