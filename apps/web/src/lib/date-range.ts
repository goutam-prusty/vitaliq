export type DateRangePreset = '7D' | '30D' | '90D' | '1Y' | 'custom';

export interface DateRangeState {
  preset: DateRangePreset;
  from?: string; // ISO date format YYYY-MM-DD
  to?: string; // ISO date format YYYY-MM-DD
  compare: boolean;
}

export const VALID_PRESETS: readonly DateRangePreset[] = [
  '7D',
  '30D',
  '90D',
  '1Y',
  'custom',
] as const;

export const DEFAULT_DATE_RANGE: DateRangeState = {
  preset: '30D',
  compare: false,
};

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(val: string): boolean {
  if (!ISO_DATE_REGEX.test(val)) return false;
  const d = new Date(`${val}T00:00:00Z`);
  return !isNaN(d.getTime());
}

function formatDateToIso(d: Date): string {
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Parses and validates date range parameters from URLSearchParams or query objects.
 * Safely falls back to default 30D without comparing if inputs are invalid.
 */
export function parseDateRangeParams(
  params: URLSearchParams | Record<string, string | string[] | undefined>,
): DateRangeState {
  const getParam = (key: string): string | undefined => {
    if (params instanceof URLSearchParams) {
      return params.get(key) || undefined;
    }
    const val = params[key];
    if (Array.isArray(val)) return val[0];
    return val || undefined;
  };

  const rawPreset = getParam('range');
  const rawFrom = getParam('from');
  const rawTo = getParam('to');
  const rawCompare = getParam('compare');

  const compare = rawCompare === 'true' || rawCompare === '1';

  let preset: DateRangePreset = '30D';
  if (rawPreset && (VALID_PRESETS as readonly string[]).includes(rawPreset)) {
    preset = rawPreset as DateRangePreset;
  }

  if (preset === 'custom') {
    if (rawFrom && rawTo && isValidIsoDate(rawFrom) && isValidIsoDate(rawTo)) {
      if (rawFrom <= rawTo) {
        return {
          preset: 'custom',
          from: rawFrom,
          to: rawTo,
          compare,
        };
      }
    }
    // Invalid custom range falls back safely to default 30D preset
    return { ...DEFAULT_DATE_RANGE, compare };
  }

  return {
    preset,
    compare,
  };
}

/**
 * Computes exact start and end date bounds for a given date range state.
 */
export function calculateDateBounds(
  state: DateRangeState,
  referenceDate: Date = new Date(),
): { from: string; to: string } {
  const toDate = new Date(
    Date.UTC(
      referenceDate.getUTCFullYear(),
      referenceDate.getUTCMonth(),
      referenceDate.getUTCDate(),
    ),
  );

  const to = formatDateToIso(toDate);

  if (state.preset === 'custom' && state.from && state.to) {
    return { from: state.from, to: state.to };
  }

  const fromDate = new Date(toDate.getTime());
  switch (state.preset) {
    case '7D':
      fromDate.setUTCDate(fromDate.getUTCDate() - 6);
      break;
    case '30D':
      fromDate.setUTCDate(fromDate.getUTCDate() - 29);
      break;
    case '90D':
      fromDate.setUTCDate(fromDate.getUTCDate() - 89);
      break;
    case '1Y':
      fromDate.setUTCFullYear(fromDate.getUTCFullYear() - 1);
      fromDate.setUTCDate(fromDate.getUTCDate() + 1);
      break;
    default:
      fromDate.setUTCDate(fromDate.getUTCDate() - 29);
      break;
  }

  return {
    from: formatDateToIso(fromDate),
    to,
  };
}

/**
 * Calculates the immediately preceding equivalent period for comparison.
 * - Current and previous periods have equal durations (inclusive day count).
 * - Avoids overlap: previous_to is immediately prior to current_from (current_from - 1 day).
 * - Handles leap years and month/year boundaries deterministically via UTC date math.
 */
export function calculatePreviousDateBounds(
  currentFrom: string,
  currentTo: string,
): { from: string; to: string } {
  const fromMs = Date.parse(`${currentFrom}T00:00:00Z`);
  const toMs = Date.parse(`${currentTo}T00:00:00Z`);
  const oneDayMs = 86400000;

  // Inclusive day count of current period
  const durationDays = Math.max(1, Math.round((toMs - fromMs) / oneDayMs) + 1);

  // previous_to is currentFrom - 1 day
  const prevToDate = new Date(fromMs - oneDayMs);
  // previous_from is prevToDate - (durationDays - 1) days
  const prevFromDate = new Date(prevToDate.getTime() - (durationDays - 1) * oneDayMs);

  return {
    from: formatDateToIso(prevFromDate),
    to: formatDateToIso(prevToDate),
  };
}

/**
 * Serializes DateRangeState into a clean URLSearchParams instance.

 */
export function serializeDateRangeParams(state: DateRangeState): URLSearchParams {
  const params = new URLSearchParams();

  params.set('range', state.preset);

  if (state.preset === 'custom') {
    if (state.from) params.set('from', state.from);
    if (state.to) params.set('to', state.to);
  }

  if (state.compare) {
    params.set('compare', 'true');
  }

  return params;
}
