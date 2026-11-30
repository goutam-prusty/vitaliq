// @vitest-environment happy-dom
import * as React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { BpFormDialog } from './bp-form-dialog';
import { BpHistoryList } from './bp-history-list';
import { BpSessionDetailDialog } from './bp-session-detail-dialog';
import { BpReadingDetailDialog } from './bp-reading-detail-dialog';
import { BpChart } from './bp-chart';
import { groupBloodPressureReadings } from './bp-types';
import { apiClient, ProblemDetailsError } from '@/lib/api-client';
import type { BloodPressureResponse, BpSessionGroup } from './bp-types';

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

const mockReadingA: BloodPressureResponse = {
  id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001',
  version: 1,
  systolic_mmhg: 120,
  diastolic_mmhg: 80,
  pulse_bpm: 72,
  measured_at: '2026-11-28T02:35:00Z',
  tz_offset_minutes: 330,
  tz_id: 'Asia/Kolkata',
  local_date: '2026-11-28',
  arm: 'left',
  body_position: 'sitting',
  session_id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0100',
  session_index: 1,
  is_manual: true,
  status: 'active',
  source: { type: 'manual_entry', display_name: 'Manual Entry' },
  device: null,
  warnings: [],
  notes: 'First resting measurement',
  created_at: '2026-11-28T02:36:00Z',
  updated_at: '2026-11-28T02:36:00Z',
  deleted_at: null,
};

const mockReadingB: BloodPressureResponse = {
  id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0002',
  version: 1,
  systolic_mmhg: 118,
  diastolic_mmhg: 78,
  pulse_bpm: 70,
  measured_at: '2026-11-28T02:37:00Z',
  tz_offset_minutes: 330,
  tz_id: 'Asia/Kolkata',
  local_date: '2026-11-28',
  arm: 'left',
  body_position: 'sitting',
  session_id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0100',
  session_index: 2,
  is_manual: true,
  status: 'active',
  source: { type: 'manual_entry', display_name: 'Manual Entry' },
  device: null,
  warnings: [],
  notes: null,
  created_at: '2026-11-28T02:38:00Z',
  updated_at: '2026-11-28T02:38:00Z',
  deleted_at: null,
};

const mockStandaloneReading: BloodPressureResponse = {
  id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0003',
  version: 1,
  systolic_mmhg: 130,
  diastolic_mmhg: 85,
  pulse_bpm: null,
  measured_at: '2026-11-29T10:00:00Z',
  tz_offset_minutes: 0,
  tz_id: 'UTC',
  local_date: '2026-11-29',
  arm: 'right',
  body_position: 'standing',
  session_id: null,
  session_index: null,
  is_manual: true,
  status: 'active',
  source: { type: 'manual_entry', display_name: 'Manual Entry' },
  device: null,
  warnings: [],
  notes: 'Post workout check',
  created_at: '2026-11-29T10:01:00Z',
  updated_at: '2026-11-29T10:01:00Z',
  deleted_at: null,
};

describe('Blood Pressure Web Components (T-011)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('BP Form & Validation', () => {
    it('validates systolic <= diastolic with field-level error and prevents submission', async () => {
      const onSuccess = vi.fn();
      render(
        <BpFormDialog
          open={true}
          onOpenChange={() => {}}
          onSuccess={onSuccess}
          userTimezone="Asia/Kolkata"
        />,
      );

      const sysInput = screen.getByTestId('bp-input-systolic');
      const diaInput = screen.getByTestId('bp-input-diastolic');
      const submitBtn = screen.getByTestId('bp-submit-button');

      // Set systolic <= diastolic: e.g. 80 / 120
      fireEvent.change(sysInput, { target: { value: '80' } });
      fireEvent.change(diaInput, { target: { value: '120' } });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(screen.getByText('Systolic must be greater than diastolic.')).toBeDefined();
      });
      expect(apiClient.put).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
    });

    it('displays soft warnings inline when thresholds are crossed, but allows saving', async () => {
      const onSuccess = vi.fn();
      vi.mocked(apiClient.put).mockResolvedValueOnce(mockReadingA);

      render(
        <BpFormDialog
          open={true}
          onOpenChange={() => {}}
          onSuccess={onSuccess}
          userTimezone="Asia/Kolkata"
        />,
      );

      const sysInput = screen.getByTestId('bp-input-systolic');
      const diaInput = screen.getByTestId('bp-input-diastolic');
      const submitBtn = screen.getByTestId('bp-submit-button');

      // Enter unusual but valid values (systolic 45 < 50 mmHg threshold)
      fireEvent.change(sysInput, { target: { value: '45' } });
      fireEvent.change(diaInput, { target: { value: '35' } });

      // Soft warning is rendered inline
      await waitFor(() => {
        const warning = screen.getByTestId('bp-soft-warning');
        expect(warning).toBeDefined();
        expect(warning.textContent).toContain('below plausible threshold');
      });

      // Saving is NOT blocked
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(apiClient.put).toHaveBeenCalledTimes(1);
        expect(onSuccess).toHaveBeenCalled();
      });
    });

    it('protects against double-click repeated submissions using client UUID and idempotency', async () => {
      const onSuccess = vi.fn();
      let resolvePromise: (value: unknown) => void = () => {};
      const pendingPromise = new Promise((resolve) => {
        resolvePromise = resolve;
      });

      vi.mocked(apiClient.put).mockReturnValueOnce(pendingPromise as never);

      render(
        <BpFormDialog
          open={true}
          onOpenChange={() => {}}
          onSuccess={onSuccess}
          userTimezone="Asia/Kolkata"
        />,
      );

      const submitBtn = screen.getByTestId('bp-submit-button');

      // Click first time
      fireEvent.click(submitBtn);
      // Click second time rapidly
      fireEvent.click(submitBtn);

      // Only one PUT call was dispatched because submit button is immediately guarded
      expect(apiClient.put).toHaveBeenCalledTimes(1);

      // Resolve pending call
      resolvePromise(mockReadingA);
      await waitFor(() => {
        expect(onSuccess).toHaveBeenCalledTimes(1);
      });
    });

    it('pre-populates session ID and increments session index when repeating measurement', async () => {
      const onSuccess = vi.fn();
      vi.mocked(apiClient.put).mockResolvedValueOnce(mockReadingB);

      render(
        <BpFormDialog
          open={true}
          onOpenChange={() => {}}
          repeatSession={{
            sessionId: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0100',
            nextIndex: 2,
            arm: 'left',
            position: 'sitting',
            deviceId: null,
          }}
          onSuccess={onSuccess}
          userTimezone="Asia/Kolkata"
        />,
      );

      expect(screen.getByText(/Repeat Reading \(Session Measurement #2\)/)).toBeDefined();

      const submitBtn = screen.getByTestId('bp-submit-button');
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(apiClient.put).toHaveBeenCalledTimes(1);
        const [endpoint, payload] = vi.mocked(apiClient.put).mock.calls[0] as [
          string,
          { session_id: string; session_index: number },
        ];
        expect(endpoint).toContain('/api/v1/blood-pressure-readings/');
        expect(payload.session_id).toBe('0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0100');
        expect(payload.session_index).toBe(2);
      });
    });

    it('handles stale-version 409 conflict during edit visibly without silent overwrite', async () => {
      vi.mocked(apiClient.patch).mockRejectedValueOnce(
        new ProblemDetailsError({
          type: 'https://vitaliq.health/problems/conflict',
          status: 409,
          title: 'Conflict',
          detail: 'Record has been modified by another concurrent request.',
        }),
      );

      render(
        <BpFormDialog
          open={true}
          mode="edit"
          initialReading={mockReadingA}
          onOpenChange={() => {}}
          onSuccess={() => {}}
          userTimezone="Asia/Kolkata"
        />,
      );

      const submitBtn = screen.getByTestId('bp-submit-button');
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(
          screen.getByText(/This reading was modified in another session \(conflict\)/),
        ).toBeDefined();
      });
    });
  });

  describe('BP Grouping and History List', () => {
    it('groups readings by calendar day and sessions with computed session averages', () => {
      const grouped = groupBloodPressureReadings([
        mockReadingA,
        mockReadingB,
        mockStandaloneReading,
      ]);

      expect(grouped).toHaveLength(2);

      // Day 1: 2026-11-29 (newest first)
      const day29 = grouped.find((g) => g.localDate === '2026-11-29')!;
      expect(day29.standaloneReadings).toHaveLength(1);
      expect(day29.sessions).toHaveLength(0);

      // Day 2: 2026-11-28
      const day28 = grouped.find((g) => g.localDate === '2026-11-28')!;
      expect(day28.sessions).toHaveLength(1);
      const session = day28.sessions[0]!;
      expect(session.readings).toHaveLength(2);
      // Average of 120 and 118 = 119
      expect(session.averageSystolic).toBe(119);
      // Average of 80 and 78 = 79
      expect(session.averageDiastolic).toBe(79);
      // Average pulse of 72 and 70 = 71
      expect(session.averagePulse).toBe(71);
    });

    it('renders history list with computed session average label', async () => {
      const { container } = render(
        <BpHistoryList
          readings={[mockReadingA, mockReadingB, mockStandaloneReading]}
          onAddClick={() => {}}
          onViewReading={() => {}}
          onEditReading={() => {}}
          onDeleteReading={() => {}}
          onViewSession={() => {}}
          onRepeatSession={() => {}}
        />,
      );

      expect(screen.getByText('2026-11-28')).toBeDefined();
      expect(screen.getByText('2026-11-29')).toBeDefined();
      expect(screen.getByText('Measurement Session')).toBeDefined();
      expect(screen.getByText('Computed')).toBeDefined();

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });

    it('renders paired systolic/diastolic chart with table view alternative', async () => {
      const { container } = render(
        <BpChart readings={[mockReadingA, mockReadingB, mockStandaloneReading]} />,
      );

      // Initial chart view
      expect(screen.getByText('Blood Pressure Trend')).toBeDefined();
      expect(screen.getByText('Include Pulse')).toBeDefined();

      // Toggle to accessible table view
      const toggleBtn = screen.getByRole('button', { name: /view as table/i });
      fireEvent.click(toggleBtn);

      expect(
        screen.getByRole('table', { name: /table of blood pressure measurements/i }),
      ).toBeDefined();

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('BP Detail Dialogs Accessibility', () => {
    it('renders reading detail dialog and satisfies axe accessibility criteria', async () => {
      const { container } = render(
        <BpReadingDetailDialog
          reading={mockReadingA}
          open={true}
          onOpenChange={() => {}}
          onEdit={() => {}}
          onDelete={() => {}}
        />,
      );

      expect(screen.getByText('Blood Pressure Reading Detail')).toBeDefined();
      expect(screen.getByText('MAP (Mean Arterial Pressure)')).toBeDefined();
      expect(screen.getByText('Pulse Pressure')).toBeDefined();

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });

    it('renders session detail dialog with computed badge and passes axe checks', async () => {
      const sessionGroup: BpSessionGroup = {
        sessionId: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0100',
        readings: [mockReadingA, mockReadingB],
        averageSystolic: 119,
        averageDiastolic: 79,
        averagePulse: 71,
      };

      const { container } = render(
        <BpSessionDetailDialog
          session={sessionGroup}
          open={true}
          onOpenChange={() => {}}
          onRepeatMeasurement={() => {}}
          onViewReading={() => {}}
          onEditReading={() => {}}
          onDeleteReading={() => {}}
        />,
      );

      expect(screen.getByText('Blood Pressure Measurement Session')).toBeDefined();
      expect(screen.getByText('Session Average')).toBeDefined();

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });
});
