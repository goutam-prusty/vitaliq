'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { MetricCard, DisclaimerNote } from '@/components/health';
import { parseDateRangeParams, calculateDateBounds } from '@/lib/date-range';
import { apiClient, ProblemDetailsError } from '@/lib/api-client';
import {
  bloodPressureCollectionResponseSchema,
  type BloodPressureArm,
  type BloodPressurePosition,
} from '@vitaliq/contracts';
import { Plus, RefreshCw, Activity, AlertCircle } from 'lucide-react';

import type {
  BloodPressureResponse,
  BpSessionGroup,
  DeviceResponse,
  ProfileResponse,
} from './bp-types';
import { BpHistoryList } from './bp-history-list';
import { BpChart } from './bp-chart';
import { BpFormDialog } from './bp-form-dialog';
import { BpReadingDetailDialog } from './bp-reading-detail-dialog';
import { BpSessionDetailDialog } from './bp-session-detail-dialog';
import { BpDeleteDialog } from './bp-delete-dialog';

export interface BpScreenProps {
  initialReadings?: BloodPressureResponse[];
  initialDevices?: DeviceResponse[];
  initialProfile?: ProfileResponse | null;
}

export function BpScreen({
  initialReadings = [],
  initialDevices = [],
  initialProfile = null,
}: BpScreenProps) {
  const searchParams = useSearchParams();

  const [readings, setReadings] = React.useState<BloodPressureResponse[]>(initialReadings);
  const [devices] = React.useState<DeviceResponse[]>(initialDevices);
  const [profile] = React.useState<ProfileResponse | null>(initialProfile);

  const [isLoading, setIsLoading] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  // Dialog states
  const [formOpen, setFormOpen] = React.useState(false);
  const [formMode, setFormMode] = React.useState<'create' | 'edit'>('create');
  const [selectedReading, setSelectedReading] = React.useState<BloodPressureResponse | null>(null);

  const [repeatSession, setRepeatSession] = React.useState<{
    sessionId: string;
    nextIndex: number;
    arm?: BloodPressureArm;
    position?: BloodPressurePosition;
    deviceId?: string | null;
  } | null>(null);

  const [detailReading, setDetailReading] = React.useState<BloodPressureResponse | null>(null);
  const [detailSession, setDetailSession] = React.useState<BpSessionGroup | null>(null);
  const [deleteReading, setDeleteReading] = React.useState<BloodPressureResponse | null>(null);

  // Fetch readings asynchronously when searchParams change
  React.useEffect(() => {
    let active = true;

    async function load() {
      try {
        const dateRangeState = parseDateRangeParams(searchParams);
        const bounds = calculateDateBounds(dateRangeState);

        const fromUtc = `${bounds.from}T00:00:00Z`;
        const toUtc = `${bounds.to}T23:59:59Z`;

        const response = await apiClient.get(
          `/api/v1/blood-pressure-readings?from=${encodeURIComponent(fromUtc)}&to=${encodeURIComponent(toUtc)}&limit=200`,
          bloodPressureCollectionResponseSchema,
        );

        if (active) {
          setReadings(response.data);
          setLoadError(null);
        }
      } catch (err: unknown) {
        if (active) {
          if (err instanceof ProblemDetailsError) {
            setLoadError(err.problem.detail || err.problem.title);
          } else if (err instanceof Error) {
            setLoadError(err.message);
          } else {
            setLoadError('Failed to load blood pressure readings.');
          }
        }
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [searchParams]);

  const handleManualRefresh = async () => {
    setIsLoading(true);
    setLoadError(null);

    try {
      const dateRangeState = parseDateRangeParams(searchParams);
      const bounds = calculateDateBounds(dateRangeState);

      const fromUtc = `${bounds.from}T00:00:00Z`;
      const toUtc = `${bounds.to}T23:59:59Z`;

      const response = await apiClient.get(
        `/api/v1/blood-pressure-readings?from=${encodeURIComponent(fromUtc)}&to=${encodeURIComponent(toUtc)}&limit=200`,
        bloodPressureCollectionResponseSchema,
      );

      setReadings(response.data);
    } catch (err: unknown) {
      if (err instanceof ProblemDetailsError) {
        setLoadError(err.problem.detail || err.problem.title);
      } else if (err instanceof Error) {
        setLoadError(err.message);
      } else {
        setLoadError('Failed to load blood pressure readings.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  // Summary Metrics calculations
  const latestReading = readings[0] || null;

  const validPulses = readings.map((r) => r.pulse_bpm).filter((p): p is number => p !== null);
  const avgPulse =
    validPulses.length > 0
      ? Math.round((validPulses.reduce((a, b) => a + b, 0) / validPulses.length) * 10) / 10
      : null;

  const avgSys =
    readings.length > 0
      ? Math.round(
          (readings.reduce((acc, curr) => acc + curr.systolic_mmhg, 0) / readings.length) * 10,
        ) / 10
      : null;

  const avgDia =
    readings.length > 0
      ? Math.round(
          (readings.reduce((acc, curr) => acc + curr.diastolic_mmhg, 0) / readings.length) * 10,
        ) / 10
      : null;

  const handleOpenAdd = () => {
    setFormMode('create');
    setSelectedReading(null);
    setRepeatSession(null);
    setFormOpen(true);
  };

  const handleOpenEdit = (reading: BloodPressureResponse) => {
    setFormMode('edit');
    setSelectedReading(reading);
    setRepeatSession(null);
    setFormOpen(true);
  };

  const handleRepeatSession = (session: BpSessionGroup) => {
    const maxIdx = Math.max(...session.readings.map((r) => r.session_index ?? 1), 1);
    const lastReading = session.readings[session.readings.length - 1];

    setFormMode('create');
    setSelectedReading(null);
    setRepeatSession({
      sessionId: session.sessionId,
      nextIndex: maxIdx + 1,
      arm: lastReading?.arm,
      position: lastReading?.body_position,
      deviceId: typeof lastReading?.device?.id === 'string' ? lastReading.device.id : null,
    });
    setFormOpen(true);
  };

  const handleRepeatFromReading = (reading: BloodPressureResponse) => {
    if (!reading.session_id) {
      handleOpenAdd();
      return;
    }
    const sessionReadings = readings.filter((r) => r.session_id === reading.session_id);
    const maxIdx = Math.max(...sessionReadings.map((r) => r.session_index ?? 1), 1);

    setFormMode('create');
    setSelectedReading(null);
    setRepeatSession({
      sessionId: reading.session_id,
      nextIndex: maxIdx + 1,
      arm: reading.arm,
      position: reading.body_position,
      deviceId: typeof reading.device?.id === 'string' ? reading.device.id : null,
    });
    setFormOpen(true);
  };

  const handleSaveSuccess = () => {
    handleManualRefresh();
  };

  const handleDeleteSuccess = () => {
    handleManualRefresh();
  };

  return (
    <div className="space-y-6">
      {/* Screen Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
            <Activity className="h-7 w-7 text-sky-600" aria-hidden="true" />
            <span>Blood Pressure</span>
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Track resting arterial blood pressure, paired hemodynamic trends, and measurement
            sessions.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleManualRefresh}
            disabled={isLoading}
            className="h-9 gap-1.5"
            aria-label="Refresh blood pressure readings"
          >
            <RefreshCw
              className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">Refresh</span>
          </Button>

          <Button
            type="button"
            data-testid="log-bp-button"
            onClick={handleOpenAdd}
            className="h-9 gap-1.5 bg-sky-600 text-white hover:bg-sky-700 shadow-sm"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Log Blood Pressure</span>
          </Button>
        </div>
      </div>

      {/* Error state */}
      {loadError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
        >
          <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Summary Metric Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          title="Latest Reading"
          value={
            latestReading
              ? `${latestReading.systolic_mmhg} / ${latestReading.diastolic_mmhg}`
              : null
          }
          unit={latestReading ? 'mmHg' : undefined}
          measuredAt={latestReading?.measured_at}
          source={latestReading?.source?.display_name || (latestReading ? 'Manual' : undefined)}
          secondaryText={
            latestReading?.pulse_bpm ? `Pulse ${latestReading.pulse_bpm} bpm` : undefined
          }
        />

        <MetricCard
          title="Period Average"
          value={avgSys && avgDia ? `${avgSys} / ${avgDia}` : null}
          unit={avgSys ? 'mmHg' : undefined}
          secondaryText={
            readings.length > 0 ? `Computed across ${readings.length} readings` : 'No data in range'
          }
        />

        <MetricCard
          title="Average Pulse"
          value={avgPulse}
          unit={avgPulse !== null ? 'bpm' : undefined}
          secondaryText={
            validPulses.length > 0 ? `Based on ${validPulses.length} readings` : 'No pulse data'
          }
        />

        <MetricCard
          title="Total Readings"
          value={readings.length > 0 ? readings.length : null}
          secondaryText={readings.length > 0 ? 'Recorded in selected range' : 'Awaiting entries'}
        />
      </div>

      {/* Paired Systolic / Diastolic Trend Chart */}
      <BpChart readings={readings} />

      {/* Grouped History List */}
      <div>
        <div className="mb-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Measurement History
          </h2>
          <p className="text-xs text-slate-500">
            Readings grouped by calendar date and measurement sessions.
          </p>
        </div>

        <BpHistoryList
          readings={readings}
          onAddClick={handleOpenAdd}
          onViewReading={(r) => setDetailReading(r)}
          onEditReading={handleOpenEdit}
          onDeleteReading={(r) => setDeleteReading(r)}
          onViewSession={(s) => setDetailSession(s)}
          onRepeatSession={handleRepeatSession}
        />
      </div>

      {/* Clinical Disclaimer */}
      <DisclaimerNote />

      {/* Dialogs */}
      <BpFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        mode={formMode}
        initialReading={selectedReading}
        repeatSession={repeatSession}
        devices={devices}
        userTimezone={profile?.timezone}
        onSuccess={handleSaveSuccess}
      />

      <BpReadingDetailDialog
        reading={detailReading}
        open={Boolean(detailReading)}
        onOpenChange={(open) => !open && setDetailReading(null)}
        onEdit={handleOpenEdit}
        onDelete={(r) => setDeleteReading(r)}
        onRepeatSession={handleRepeatFromReading}
      />

      <BpSessionDetailDialog
        session={detailSession}
        open={Boolean(detailSession)}
        onOpenChange={(open) => !open && setDetailSession(null)}
        onRepeatMeasurement={handleRepeatSession}
        onViewReading={(r) => setDetailReading(r)}
        onEditReading={handleOpenEdit}
        onDeleteReading={(r) => setDeleteReading(r)}
      />

      <BpDeleteDialog
        reading={deleteReading}
        open={Boolean(deleteReading)}
        onOpenChange={(open) => !open && setDeleteReading(null)}
        onDeleted={handleDeleteSuccess}
      />
    </div>
  );
}
