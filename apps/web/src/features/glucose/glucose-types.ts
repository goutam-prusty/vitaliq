import {
  GLUCOSE_CONVERSION_FACTOR,
  convertMmolToMgDl,
  type GlucoseResponse,
  type GlucoseCreateRequest,
  type GlucoseUpdateRequest,
  type GlucoseUnit,
  type GlucoseContext,
  type DeviceResponse,
  type ProfileResponse,
} from '@vitaliq/contracts';

export { GLUCOSE_CONVERSION_FACTOR, convertMmolToMgDl };

export type {
  GlucoseResponse,
  GlucoseCreateRequest,
  GlucoseUpdateRequest,
  GlucoseUnit,
  GlucoseContext,
  DeviceResponse,
  ProfileResponse,
};

export const GLUCOSE_CONTEXT_LABELS: Record<GlucoseContext, string> = {
  fasting: 'Fasting',
  before_meal: 'Before meal',
  after_meal: 'After meal',
  random: 'Random',
  bedtime: 'Bedtime',
  other: 'Other',
};

/**
 * Converts canonical mg/dL value to mmol/L using the authoritative conversion factor 18.0156.
 * Rounded to 1 or 2 decimal places for clinical display clarity.
 */
export function convertMgDlToMmol(mgDl: number): number {
  return Math.round((mgDl / GLUCOSE_CONVERSION_FACTOR) * 10) / 10;
}

/**
 * Formats a glucose reading's value for display according to the active display unit.
 */
export function formatGlucoseDisplayValue(
  reading: GlucoseResponse,
  displayUnit: GlucoseUnit,
): { value: number; unitLabel: string } {
  if (displayUnit === 'mmol_l') {
    if (reading.original_unit === 'mmol_l') {
      return { value: reading.original_value, unitLabel: 'mmol/L' };
    }
    return { value: convertMgDlToMmol(reading.value_mg_dl), unitLabel: 'mmol/L' };
  }

  // displayUnit === 'mg_dl'
  return { value: reading.value_mg_dl, unitLabel: 'mg/dL' };
}
