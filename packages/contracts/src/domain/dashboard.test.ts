import { describe, it, expect } from 'vitest';
import {
  dashboardMetricAvailabilitySchema,
  dashboardOverviewQuerySchema,
  dashboardOverviewResponseSchema,
  type DashboardOverviewResponse,
  type DashboardMetricAvailability,
} from './dashboard';

describe('Dashboard Contracts and Availability', () => {
  describe('Availability Enum Validation', () => {
    it('accepts the exact four documented availability states', () => {
      const validStates: DashboardMetricAvailability[] = [
        'available',
        'no_data',
        'permission_revoked',
        'unsupported',
      ];
      for (const state of validStates) {
        expect(dashboardMetricAvailabilitySchema.parse(state)).toBe(state);
      }
    });

    it('rejects competing or invalid availability values such as not_supported or disabled', () => {
      const invalid = ['not_supported', 'disabled', 'unavailable', 'pending', 'unknown', ''];
      for (const inv of invalid) {
        expect(() => dashboardMetricAvailabilitySchema.parse(inv)).toThrow();
      }
    });
  });

  describe('Query Schema Validation', () => {
    it('validates valid query parameters with from and to ISO timestamps', () => {
      const parsed = dashboardOverviewQuerySchema.parse({
        from: '2026-11-01T00:00:00Z',
        to: '2026-11-30T23:59:59Z',
        range: '30D',
        compare: 'true',
      });
      expect(parsed.from).toBe('2026-11-01T00:00:00Z');
      expect(parsed.to).toBe('2026-11-30T23:59:59Z');
      expect(parsed.range).toBe('30D');
      expect(parsed.compare).toBe(true);
    });

    it('validates local date format in from and to', () => {
      const parsed = dashboardOverviewQuerySchema.parse({
        from: '2026-11-01',
        to: '2026-11-30',
        range: 'custom',
        compare: false,
      });
      expect(parsed.from).toBe('2026-11-01');
      expect(parsed.to).toBe('2026-11-30');
      expect(parsed.range).toBe('custom');
      expect(parsed.compare).toBe(false);
    });

    it('rejects when from is greater than to', () => {
      expect(() =>
        dashboardOverviewQuerySchema.parse({
          from: '2026-11-30T00:00:00Z',
          to: '2026-11-01T00:00:00Z',
        }),
      ).toThrow();
    });

    it('allows empty/optional query parameters', () => {
      const parsed = dashboardOverviewQuerySchema.parse({});
      expect(parsed).toEqual({});
    });
  });

  describe('Response Schema Validation and Null Preservation', () => {
    it('validates a complete dashboard overview payload with all fields populated', () => {
      const samplePayload: DashboardOverviewResponse = {
        time_window: {
          from: '2026-11-01T00:00:00Z',
          to: '2026-11-30T23:59:59Z',
          from_date: '2026-11-01',
          to_date: '2026-11-30',
          timezone: 'Asia/Kolkata',
          range_preset: '30D',
          comparison_enabled: true,
          previous_from: '2026-10-02T00:00:00Z',
          previous_to: '2026-10-31T23:59:59Z',
          previous_from_date: '2026-10-02',
          previous_to_date: '2026-10-31',
        },
        cards: {
          weight_and_bmi: {
            availability: 'available',
            latest_weight: {
              value: 74.5,
              unit: 'kg',
              measured_at: '2026-11-28T08:00:00Z',
              local_date: '2026-11-28',
              source: { type: 'doctor360_scale', display_name: 'Doctor 360 Smart Scale' },
              is_estimate: true,
            },
            bmi: {
              value: 23.8,
              unit: 'kg/m²',
              is_calculated: true,
              height_cm_used: 177,
              profile_version_id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001',
            },
            comparison: {
              state: 'available',
              previous_value: 75.2,
              change: -0.7,
              percentage_change: -0.9,
            },
          },
          body_composition: {
            availability: 'available',
            latest: {
              measured_at: '2026-11-28T08:00:00Z',
              local_date: '2026-11-28',
              source: { type: 'doctor360_scale', display_name: 'Doctor 360 Smart Scale' },
              is_estimate: true,
              body_fat_pct: 18.2,
              muscle_mass_kg: 58.1,
              skeletal_muscle_pct: 42.0,
              body_water_pct: 59.4,
              bone_mass_kg: 3.2,
              visceral_fat_level: 6,
              bmr_kcal: 1680,
              protein_pct: 19.5,
            },
            comparison: null,
          },
          blood_pressure: {
            availability: 'available',
            latest: {
              systolic_mmhg: 118,
              diastolic_mmhg: 78,
              pulse_bpm: 68,
              measured_at: '2026-11-28T07:30:00Z',
              local_date: '2026-11-28',
              source: { type: 'manual_entry', display_name: 'Manual Entry' },
              is_estimate: false,
            },
            seven_day_average: {
              average_systolic_mmhg: 120.4,
              average_diastolic_mmhg: 79.1,
              average_pulse_bpm: 70.2,
              reading_count: 5,
              is_calculated: true,
            },
            comparison: {
              state: 'available',
              previous_value: 122.0,
              change: -1.6,
              percentage_change: -1.3,
            },
          },
          glucose: {
            availability: 'available',
            latest: {
              value_mg_dl: 92.5,
              original_value: 92.5,
              original_unit: 'mg_dl',
              context: 'fasting',
              measured_at: '2026-11-28T07:15:00Z',
              local_date: '2026-11-28',
              source: { type: 'manual_entry', display_name: 'Manual Entry' },
              is_estimate: false,
            },
            comparison: null,
          },
          resting_heart_rate: {
            availability: 'available',
            latest: {
              value: 62,
              unit: 'bpm',
              measured_at: '2026-11-28T06:00:00Z',
              local_date: '2026-11-28',
              source: { type: 'samsung_health', display_name: 'Samsung Health' },
              is_estimate: false,
            },
            comparison: null,
          },
          steps: {
            availability: 'available',
            today: {
              local_date: '2026-11-28',
              total_steps: 8420,
              goal: 10000,
              measured_at: '2026-11-28T20:00:00Z',
              source: { type: 'samsung_health', display_name: 'Samsung Health' },
            },
            comparison: null,
          },
          sleep: {
            availability: 'available',
            last_night: {
              local_date: '2026-11-28',
              start_at: '2026-11-27T23:00:00Z',
              end_at: '2026-11-28T06:30:00Z',
              total_sleep_minutes: 420,
              awake_minutes: 30,
              sleep_score: 85,
              source: { type: 'samsung_health', display_name: 'Samsung Health' },
              is_estimate: false,
            },
            comparison: null,
          },
          exercise: {
            availability: 'available',
            latest: {
              id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0002',
              title: 'Morning Run',
              exercise_type: 'running',
              start_at: '2026-11-28T06:45:00Z',
              end_at: '2026-11-28T07:25:00Z',
              local_date: '2026-11-28',
              duration_seconds: 2400,
              active_energy_kcal: 310.5,
              distance_m: 5200,
              source: { type: 'samsung_health', display_name: 'Samsung Health' },
            },
            active_days_count: 12,
            total_duration_minutes: 480,
          },
          spo2: {
            availability: 'available',
            latest: {
              value: 98,
              unit: '%',
              measured_at: '2026-11-28T06:05:00Z',
              local_date: '2026-11-28',
              source: { type: 'samsung_health', display_name: 'Samsung Health' },
              is_estimate: false,
            },
          },
          nutrition: {
            availability: 'unsupported',
            status_message: 'Nutrition tracking is scheduled for a future milestone (T-016/T-017).',
          },
        },
        trends: {
          weight: [
            { date: '2026-11-01', weight_kg: 75.0, bmi: 23.9 },
            { date: '2026-11-02', weight_kg: null, bmi: null },
            { date: '2026-11-03', weight_kg: 74.8, bmi: 23.9 },
          ],
          blood_pressure: [
            { date: '2026-11-01', systolic_mmhg: 120, diastolic_mmhg: 80, pulse_bpm: 70 },
            { date: '2026-11-02', systolic_mmhg: null, diastolic_mmhg: null, pulse_bpm: null },
            { date: '2026-11-03', systolic_mmhg: 118, diastolic_mmhg: 78, pulse_bpm: 68 },
          ],
          glucose: [
            { date: '2026-11-01', value: 95.0 },
            { date: '2026-11-02', value: null },
            { date: '2026-11-03', value: 92.5 },
          ],
          resting_heart_rate: [
            { date: '2026-11-01', value: 64 },
            { date: '2026-11-02', value: null },
            { date: '2026-11-03', value: 62 },
          ],
          heart_rate: [
            { date: '2026-11-01', value: 78 },
            { date: '2026-11-02', value: null },
            { date: '2026-11-03', value: 74 },
          ],
          steps: [
            { date: '2026-11-01', value: 9200 },
            { date: '2026-11-02', value: null },
            { date: '2026-11-03', value: 8420 },
          ],
          sleep: [
            { date: '2026-11-01', value: 430 },
            { date: '2026-11-02', value: null },
            { date: '2026-11-03', value: 420 },
          ],
          hrv: [
            { date: '2026-11-01', value: 45 },
            { date: '2026-11-02', value: null },
            { date: '2026-11-03', value: 48 },
          ],
          distance: [
            { date: '2026-11-01', value: 5200 },
            { date: '2026-11-02', value: null },
            { date: '2026-11-03', value: 4800 },
          ],
          floors: [
            { date: '2026-11-01', value: 10 },
            { date: '2026-11-02', value: null },
            { date: '2026-11-03', value: 12 },
          ],
          sleep_stages: [
            {
              date: '2026-11-01',
              awake_minutes: 20,
              light_minutes: 210,
              deep_minutes: 100,
              rem_minutes: 100,
              unknown_minutes: 0,
            },
            {
              date: '2026-11-02',
              awake_minutes: null,
              light_minutes: null,
              deep_minutes: null,
              rem_minutes: null,
              unknown_minutes: null,
            },
            {
              date: '2026-11-03',
              awake_minutes: 25,
              light_minutes: 200,
              deep_minutes: 95,
              rem_minutes: 100,
              unknown_minutes: 0,
            },
          ],
          exercise: [
            { date: '2026-11-01', duration_minutes: 40, calories_kcal: 310.5 },
            { date: '2026-11-02', duration_minutes: null, calories_kcal: null },
            { date: '2026-11-03', duration_minutes: 30, calories_kcal: 220 },
          ],
          spo2: [
            { date: '2026-11-01', value: 98 },
            { date: '2026-11-02', value: null },
            { date: '2026-11-03', value: 97.5 },
          ],
        },
        recent_entries: [
          {
            id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0003',
            type: 'blood_pressure',
            title: 'Blood Pressure',
            value_display: '118/78 mmHg',
            measured_at: '2026-11-28T07:30:00Z',
            local_date: '2026-11-28',
            source: { type: 'manual_entry', display_name: 'Manual Entry' },
            is_estimate: false,
          },
        ],
        data_freshness: [
          {
            source: 'samsung_health',
            display_name: 'Samsung Health',
            status: 'synced',
            last_sync_at: '2026-11-28T08:00:00Z',
            client_label: 'Pixel 8 Pro',
          },
        ],
      };

      const parsed = dashboardOverviewResponseSchema.parse(samplePayload);
      expect(parsed.cards.weight_and_bmi.availability).toBe('available');
      expect(parsed.cards.nutrition.availability).toBe('unsupported');
      expect(parsed.trends.weight[1]?.weight_kg).toBeNull();
      expect(parsed.trends.weight[1]?.bmi).toBeNull();
    });

    it('strictly preserves nulls and does not coerce null into numeric zero', () => {
      const payloadWithNulls: DashboardOverviewResponse = {
        time_window: {
          from: '2026-11-01T00:00:00Z',
          to: '2026-11-30T23:59:59Z',
          from_date: '2026-11-01',
          to_date: '2026-11-30',
          timezone: 'UTC',
          range_preset: '30D',
          comparison_enabled: false,
          previous_from: null,
          previous_to: null,
          previous_from_date: null,
          previous_to_date: null,
        },
        cards: {
          weight_and_bmi: {
            availability: 'no_data',
            latest_weight: null,
            bmi: null,
            comparison: null,
          },
          body_composition: {
            availability: 'no_data',
            latest: null,
            comparison: null,
          },
          blood_pressure: {
            availability: 'permission_revoked',
            latest: null,
            seven_day_average: null,
            comparison: null,
          },
          glucose: {
            availability: 'no_data',
            latest: null,
            comparison: null,
          },
          resting_heart_rate: {
            availability: 'no_data',
            latest: null,
            comparison: null,
          },
          steps: {
            availability: 'no_data',
            today: null,
            comparison: null,
          },
          sleep: {
            availability: 'no_data',
            last_night: null,
            comparison: null,
          },
          exercise: {
            availability: 'no_data',
            latest: null,
            active_days_count: 0,
            total_duration_minutes: 0,
          },
          spo2: {
            availability: 'no_data',
            latest: null,
          },
          nutrition: {
            availability: 'unsupported',
            status_message: 'Nutrition tracking is scheduled for a future milestone (T-016/T-017).',
          },
        },
        trends: {
          weight: [{ date: '2026-11-01', weight_kg: null, bmi: null }],
          blood_pressure: [
            { date: '2026-11-01', systolic_mmhg: null, diastolic_mmhg: null, pulse_bpm: null },
          ],
          glucose: [{ date: '2026-11-01', value: null }],
          resting_heart_rate: [{ date: '2026-11-01', value: null }],
          heart_rate: [{ date: '2026-11-01', value: null }],
          steps: [{ date: '2026-11-01', value: null }],
          sleep: [{ date: '2026-11-01', value: null }],
          hrv: [{ date: '2026-11-01', value: null }],
          distance: [{ date: '2026-11-01', value: null }],
          floors: [{ date: '2026-11-01', value: null }],
          sleep_stages: [
            {
              date: '2026-11-01',
              awake_minutes: null,
              light_minutes: null,
              deep_minutes: null,
              rem_minutes: null,
              unknown_minutes: null,
            },
          ],
          exercise: [{ date: '2026-11-01', duration_minutes: null, calories_kcal: null }],
          spo2: [{ date: '2026-11-01', value: null }],
        },
        recent_entries: [],
        data_freshness: [
          {
            source: 'health_connect',
            display_name: 'Health Connect',
            status: 'never_connected',
            last_sync_at: null,
            client_label: null,
          },
        ],
      };

      const parsed = dashboardOverviewResponseSchema.parse(payloadWithNulls);
      expect(parsed.cards.weight_and_bmi.latest_weight).toBeNull();
      expect(parsed.cards.weight_and_bmi.bmi).toBeNull();
      expect(parsed.trends.steps[0]?.value).toBeNull();
      expect(parsed.trends.steps[0]?.value).not.toBe(0);
      expect(parsed.trends.blood_pressure[0]?.systolic_mmhg).toBeNull();
      expect(parsed.trends.blood_pressure[0]?.systolic_mmhg).not.toBe(0);
    });
  });
});
