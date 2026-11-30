// @vitest-environment happy-dom
import * as React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { GlucoseFormDialog } from './glucose-form-dialog';
import { GlucoseHistoryList } from './glucose-history-list';
import { GlucoseDetailDialog } from './glucose-detail-dialog';
import { GlucoseChart } from './glucose-chart';
import { convertMmolToMgDl } from './glucose-types';
import { apiClient, ProblemDetailsError } from '@/lib/api-client';
import type { GlucoseResponse } from './glucose-types';

vi.mock('@/lib/api-client', () => {
  const actual = vi.importActual('@/lib/api-client');
  return {
    ...actual,
    apiClient: {
      put: vi.fn(),
      patch: vi.fn(),
      delete: vi.fn(),
      get: vi.fn(),
    },
    ProblemDetailsError: class ProblemDetailsError extends Error {
      status: number;
      problem: Record<string, unknown>;
      constructor(problem: Record<string, unknown>) {
        super((problem.detail as string) || (problem.title as string) || 'Error');
        this.name = 'ProblemDetailsError';
        this.status = (problem.status as number) || 400;
        this.problem = problem;
      }
    },
  };
});

const mockGlucoseMgDl: GlucoseResponse = {
  id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0011',
  version: 1,
  original_value: 95.0,
  original_unit: 'mg_dl',
  value_mg_dl: 95.0,
  conversion_factor: 1.0,
  source: { type: 'manual_entry', display_name: 'Manual Entry' },
  device: null,
  status: 'active',
  measured_at: '2026-11-28T02:35:00Z',
  tz_offset_minutes: 330,
  tz_id: 'Asia/Kolkata',
  local_date: '2026-11-28',
  context: 'fasting',
  minutes_after_meal: null,
  notes: 'Overnight fast',
  warnings: [],
  created_at: '2026-11-28T02:36:00Z',
  updated_at: '2026-11-28T02:36:00Z',
  deleted_at: null,
};

const mockGlucoseMmol: GlucoseResponse = {
  id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0012',
  version: 1,
  original_value: 5.6,
  original_unit: 'mmol_l',
  value_mg_dl: 100.89,
  conversion_factor: 18.0156,
  source: { type: 'manual_entry', display_name: 'Manual Entry' },
  device: null,
  status: 'active',
  measured_at: '2026-11-28T08:00:00Z',
  tz_offset_minutes: 330,
  tz_id: 'Asia/Kolkata',
  local_date: '2026-11-28',
  context: 'after_meal',
  minutes_after_meal: 120,
  notes: '2 hours post breakfast',
  warnings: [],
  created_at: '2026-11-28T08:01:00Z',
  updated_at: '2026-11-28T08:01:00Z',
  deleted_at: null,
};

describe('Glucose Web Components (T-011)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Glucose Conversion Contract', () => {
    it('accurately converts mmol/L to canonical mg/dL matching contract test vector (5.6 -> 100.89 mg/dL)', () => {
      const converted = convertMmolToMgDl(5.6);
      expect(converted).toBe(100.89);
    });
  });

  describe('Glucose Form & Field Validation', () => {
    it('submits valid glucose reading in mg/dL with client-generated UUID', async () => {
      const onSuccess = vi.fn();
      vi.mocked(apiClient.put).mockResolvedValueOnce(mockGlucoseMgDl);

      render(
        <GlucoseFormDialog
          open={true}
          onOpenChange={() => {}}
          defaultUnit="mg_dl"
          onSuccess={onSuccess}
          userTimezone="Asia/Kolkata"
        />,
      );

      const valInput = screen.getByTestId('glucose-input-value');
      const submitBtn = screen.getByTestId('glucose-submit-button');

      fireEvent.change(valInput, { target: { value: '95.0' } });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(apiClient.put).toHaveBeenCalledTimes(1);
        const [endpoint, payload] = vi.mocked(apiClient.put).mock.calls[0] as [
          string,
          { original_value: number; original_unit: string; value_mg_dl: number },
        ];
        expect(endpoint).toContain('/api/v1/glucose-readings/');
        expect(payload.original_value).toBe(95);
        expect(payload.original_unit).toBe('mg_dl');
        expect(payload.value_mg_dl).toBe(95);
        expect(onSuccess).toHaveBeenCalled();
      });
    });

    it('submits valid glucose reading in mmol/L computing canonical value_mg_dl', async () => {
      const onSuccess = vi.fn();
      vi.mocked(apiClient.put).mockResolvedValueOnce(mockGlucoseMmol);

      render(
        <GlucoseFormDialog
          open={true}
          onOpenChange={() => {}}
          defaultUnit="mmol_l"
          onSuccess={onSuccess}
          userTimezone="Asia/Kolkata"
        />,
      );

      const valInput = screen.getByTestId('glucose-input-value');
      const submitBtn = screen.getByTestId('glucose-submit-button');

      fireEvent.change(valInput, { target: { value: '5.6' } });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(apiClient.put).toHaveBeenCalledTimes(1);
        const [endpoint, payload] = vi.mocked(apiClient.put).mock.calls[0] as [
          string,
          { original_value: number; original_unit: string; value_mg_dl: number },
        ];
        expect(endpoint).toContain('/api/v1/glucose-readings/');
        expect(payload.original_value).toBe(5.6);
        expect(payload.original_unit).toBe('mmol_l');
        expect(payload.value_mg_dl).toBe(100.89);
        expect(onSuccess).toHaveBeenCalled();
      });
    });

    it('shows and requires minutes_after_meal only when context is after_meal', async () => {
      render(
        <GlucoseFormDialog
          open={true}
          onOpenChange={() => {}}
          defaultUnit="mg_dl"
          onSuccess={() => {}}
          userTimezone="Asia/Kolkata"
        />,
      );

      const contextSelect = screen.getByTestId('glucose-select-context');

      // Default is fasting -> minutes field not active
      expect(screen.queryByTestId('minutes-after-meal-field')).toBeNull();

      // Change context to after_meal
      fireEvent.change(contextSelect, { target: { value: 'after_meal' } });

      // Field now appears
      expect(screen.getByTestId('minutes-after-meal-field')).toBeDefined();
      expect(screen.getByTestId('glucose-input-minutes')).toBeDefined();
    });

    it('protects against double-click repeated submissions using client UUID and idempotency', async () => {
      const onSuccess = vi.fn();
      let resolvePromise: (value: unknown) => void = () => {};
      const pendingPromise = new Promise((resolve) => {
        resolvePromise = resolve;
      });

      vi.mocked(apiClient.put).mockReturnValueOnce(pendingPromise as never);

      render(
        <GlucoseFormDialog
          open={true}
          onOpenChange={() => {}}
          defaultUnit="mg_dl"
          onSuccess={onSuccess}
          userTimezone="Asia/Kolkata"
        />,
      );

      const submitBtn = screen.getByTestId('glucose-submit-button');

      // Click rapidly twice
      fireEvent.click(submitBtn);
      fireEvent.click(submitBtn);

      expect(apiClient.put).toHaveBeenCalledTimes(1);

      resolvePromise(mockGlucoseMgDl);
      await waitFor(() => {
        expect(onSuccess).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe('Glucose Detail & Original Unit Visibility', () => {
    it('prominently displays original entered value and original unit in detail view', async () => {
      const { container } = render(
        <GlucoseDetailDialog
          reading={mockGlucoseMmol}
          open={true}
          onOpenChange={() => {}}
          onEdit={() => {}}
          onDelete={() => {}}
        />,
      );

      // Verify original value (5.6 mmol/L) is rendered
      const origVal = screen.getByTestId('glucose-detail-original-value');
      expect(origVal.textContent).toContain('5.6');
      expect(origVal.textContent).toContain('mmol/L');

      // Verify canonical value (100.89 mg/dL) is rendered
      const canonicalVal = screen.getByTestId('glucose-detail-canonical-value');
      expect(canonicalVal.textContent).toContain('100.89');
      expect(canonicalVal.textContent).toContain('mg/dL');

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('Glucose History List & Chart', () => {
    it('displays history list formatted in selected displayUnit and passes axe checks', async () => {
      const { container } = render(
        <GlucoseHistoryList
          readings={[mockGlucoseMgDl, mockGlucoseMmol]}
          displayUnit="mg_dl"
          onAddClick={() => {}}
          onViewReading={() => {}}
          onEditReading={() => {}}
          onDeleteReading={() => {}}
        />,
      );

      expect(screen.getByText('95')).toBeDefined();
      expect(screen.getByText('100.89')).toBeDefined();
      expect(screen.getByText('Fasting')).toBeDefined();
      expect(screen.getByText('After meal')).toBeDefined();

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });

    it('renders glucose trend chart and offers accessible table fallback', async () => {
      const { container } = render(
        <GlucoseChart
          readings={[mockGlucoseMgDl, mockGlucoseMmol]}
          displayUnit="mg_dl"
          activeContextFilter="all"
        />,
      );

      expect(screen.getByText('Blood Glucose Trend')).toBeDefined();

      const tableBtn = screen.getByRole('button', { name: /view as table/i });
      fireEvent.click(tableBtn);

      expect(
        screen.getByRole('table', { name: /table of blood glucose measurements/i }),
      ).toBeDefined();

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });
});
