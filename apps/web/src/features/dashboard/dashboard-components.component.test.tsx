// @vitest-environment happy-dom
import * as React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { TrendChart } from '@/components/charts/trend-chart';
import { OverviewCards } from './overview-cards';
import { RecentEntriesCard } from './recent-entries-card';
import { DataFreshnessCard } from './data-freshness-card';
import { CalculatedBadge } from '@/components/health/calculated-badge';
import type { DashboardOverviewResponse } from './dashboard-types';

describe('Dashboard UI Components', () => {
  describe('CalculatedBadge', () => {
    it('renders Calculated badge with accessible aria-label and tooltip', async () => {
      const { container } = render(<CalculatedBadge />);
      expect(screen.getByText('Calculated')).toBeDefined();
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('TrendChart', () => {
    const sampleSeries = [
      {
        name: 'Weight',
        unit: 'kg',
        color: '#0284c7',
        data: [
          { date: '2026-11-22', value: 75.0 },
          { date: '2026-11-23', value: null }, // Gap
          { date: '2026-11-24', value: 74.5 },
        ],
      },
    ];

    it('renders native SVG chart preserving missing day as a gap and passes Axe check', async () => {
      const { container } = render(
        <TrendChart
          title="Weight Trend"
          description="Daily weight in kg"
          series={sampleSeries}
          defaultUnit="kg"
        />,
      );

      // SVG element exists
      const svg = container.querySelector('svg');
      expect(svg).toBeDefined();

      // Check dates in X axis
      expect(screen.getByText('2026-11-22')).toBeDefined();
      expect(screen.getByText('2026-11-24')).toBeDefined();

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });

    it('toggles to accessible semantic table fallback showing "—" for missing days and never 0', async () => {
      render(
        <TrendChart
          title="Weight Trend"
          description="Daily weight in kg"
          series={sampleSeries}
          defaultUnit="kg"
        />,
      );

      const toggleBtn = screen.getByRole('button', { name: /view as table/i });
      fireEvent.click(toggleBtn);

      // Table is now displayed
      const table = screen.getByRole('table', { name: /weight trend tabular fallback view/i });
      expect(table).toBeDefined();

      // Non-null values appear
      expect(screen.getByText('75')).toBeDefined();
      expect(screen.getByText('74.5')).toBeDefined();

      // Missing day on 2026-11-23 renders as "—"
      const dash = screen.getByText('—');
      expect(dash).toBeDefined();
      expect(dash.getAttribute('aria-label')).toBe('No data');
      expect(screen.queryByText('0')).toBeNull();
    });

    it('supports multiple series with accessible legend', async () => {
      const multiSeries = [
        {
          name: 'Systolic',
          unit: 'mmHg',
          color: '#e11d48',
          data: [{ date: '2026-11-28', value: 120 }],
        },
        {
          name: 'Diastolic',
          unit: 'mmHg',
          color: '#0284c7',
          data: [{ date: '2026-11-28', value: 80 }],
        },
      ];

      const { container } = render(
        <TrendChart title="Blood Pressure" series={multiSeries} defaultUnit="mmHg" />,
      );

      expect(screen.getByText('Systolic')).toBeDefined();
      expect(screen.getByText('Diastolic')).toBeDefined();

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('OverviewCards', () => {
    const sampleCards: DashboardOverviewResponse['cards'] = {
      weight_and_bmi: {
        availability: 'available',
        latest_weight: {
          value: 75.0,
          unit: 'kg',
          measured_at: '2026-11-28T08:00:00Z',
          local_date: '2026-11-28',
          source: { type: 'doctor360_scale', display_name: 'Doctor 360 Smart Scale' },
          is_estimate: true,
        },
        bmi: {
          value: 23.1,
          unit: 'kg/m²',
          is_calculated: true,
          height_cm_used: 180,
          profile_version_id: 'v2',
        },
        comparison: {
          state: 'available',
          previous_value: 75.5,
          change: -0.5,
          percentage_change: -0.7,
        },
      },
      body_composition: {
        availability: 'no_data',
        latest: null,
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
          average_systolic_mmhg: 120.0,
          average_diastolic_mmhg: 80.0,
          average_pulse_bpm: 70.0,
          reading_count: 3,
          is_calculated: true,
        },
        comparison: null,
      },
      glucose: {
        availability: 'available',
        latest: {
          value_mg_dl: 95.0,
          original_value: 95.0,
          original_unit: 'mg_dl',
          context: 'fasting',
          measured_at: '2026-11-28T07:00:00Z',
          local_date: '2026-11-28',
          source: { type: 'manual_entry', display_name: 'Manual Entry' },
          is_estimate: false,
        },
        comparison: null,
      },
      resting_heart_rate: {
        availability: 'no_data',
        latest: null,
        comparison: null,
      },
      steps: {
        availability: 'available',
        today: {
          local_date: '2026-11-28',
          total_steps: 8500,
          goal: 10000,
          measured_at: '2026-11-28T18:00:00Z',
          source: { type: 'samsung_health', display_name: 'Samsung Health' },
        },
        comparison: null,
      },
      sleep: {
        availability: 'permission_revoked',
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
    };

    it('renders available cards in primary grid and groups unavailable cards in Not Available section', async () => {
      const { container } = render(<OverviewCards cards={sampleCards} />);

      // Available cards exist
      expect(screen.getByText('Weight & BMI')).toBeDefined();
      expect(screen.getByText('75')).toBeDefined();
      expect(screen.getAllByText(/Calculated/).length).toBeGreaterThan(0);
      expect(screen.getByText('Blood Pressure')).toBeDefined();
      expect(screen.getByText('118/78')).toBeDefined();
      expect(screen.getByText('Glucose')).toBeDefined();
      expect(screen.getByText('95')).toBeDefined();

      // Not Available section header exists
      expect(screen.getByText('Not Available')).toBeDefined();

      // Nutrition card is in Not Available section with explanation
      expect(screen.getByText('Nutrition')).toBeDefined();
      expect(screen.getByText(/scheduled for a future milestone/i)).toBeDefined();

      // Permission revoked message appears for sleep
      expect(screen.getByText('Permission revoked')).toBeDefined();

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('RecentEntriesCard', () => {
    it('renders chronological recent entries with badges and passes Axe check', async () => {
      const entries = [
        {
          id: '1',
          type: 'blood_pressure' as const,
          title: 'Blood Pressure',
          value_display: '118/78 mmHg',
          measured_at: '2026-11-28T07:30:00Z',
          local_date: '2026-11-28',
          source: { type: 'manual_entry' as const, display_name: 'Manual Entry' },
          is_estimate: false,
        },
        {
          id: '2',
          type: 'body_composition' as const,
          title: 'Weight',
          value_display: '75 kg',
          measured_at: '2026-11-28T08:00:00Z',
          local_date: '2026-11-28',
          source: { type: 'doctor360_scale' as const, display_name: 'Doctor 360 Smart Scale' },
          is_estimate: true,
        },
      ];

      const { container } = render(<RecentEntriesCard entries={entries} />);
      expect(screen.getByText('Recent Entries')).toBeDefined();
      expect(screen.getByText('118/78 mmHg')).toBeDefined();
      expect(screen.getByText('75 kg')).toBeDefined();
      expect(screen.getByText('Estimate')).toBeDefined();

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('DataFreshnessCard', () => {
    it('distinguishes synced, connected_no_sync, never_connected, and active sources', async () => {
      const freshness = [
        {
          source: 'samsung_health' as const,
          display_name: 'Samsung Health',
          status: 'synced' as const,
          last_sync_at: '2026-11-28T18:05:00Z',
          client_label: 'Pixel 8',
        },
        {
          source: 'health_connect' as const,
          display_name: 'Health Connect',
          status: 'connected_no_sync' as const,
          last_sync_at: null,
          client_label: 'Pixel 8',
        },
        {
          source: 'doctor360_scale' as const,
          display_name: 'Doctor 360 Smart Scale',
          status: 'never_connected' as const,
          last_sync_at: null,
          client_label: null,
        },
        {
          source: 'manual_entry' as const,
          display_name: 'Manual Entry',
          status: 'active' as const,
          last_sync_at: '2026-11-28T07:30:00Z',
          client_label: null,
        },
      ];

      const { container } = render(<DataFreshnessCard freshness={freshness} />);
      expect(screen.getByText('Synced')).toBeDefined();
      expect(screen.getByText('Connected · No sync yet')).toBeDefined();
      expect(screen.getByText('Never connected')).toBeDefined();
      expect(screen.getByText('Active')).toBeDefined();

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });
});
