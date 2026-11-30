'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { MetricCard, DisclaimerNote } from '@/components/health';
import { parseDateRangeParams, calculateDateBounds } from '@/lib/date-range';
import { apiClient, ProblemDetailsError } from '@/lib/api-client';
import {
  glucoseCollectionResponseSchema,
  type GlucoseUnit,
  type GlucoseContext,
} from '@vitaliq/contracts';
import { Plus, RefreshCw, Droplet, AlertCircle } from 'lucide-react';

import {
  GLUCOSE_CONTEXT_LABELS,
  formatGlucoseDisplayValue,
  convertMgDlToMmol,
  type GlucoseResponse,
  type DeviceResponse,
  type ProfileResponse,
} from './glucose-types';
import { GlucoseHistoryList } from './glucose-history-list';
import { GlucoseChart } from './glucose-chart';
import { GlucoseFormDialog } from './glucose-form-dialog';
import { GlucoseDetailDialog } from './glucose-detail-dialog';
import { GlucoseDeleteDialog } from './glucose-delete-dialog';

export interface GlucoseScreenProps {
  initialReadings?: GlucoseResponse[];
  initialDevices?: DeviceResponse[];
  initialProfile?: ProfileResponse | null;
}

export function GlucoseScreen({
  initialReadings = [],
  initialDevices = [],
  initialProfile = null,
}: GlucoseScreenProps) {
  const searchParams = useSearchParams();

  // Screen-level display unit toggle, defaulting to profile preference
  const [displayUnit, setDisplayUnit] = React.useState<GlucoseUnit>(
    initialProfile?.display_glucose_unit || 'mg_dl',
  );

  // Context filter state
  const [contextFilter, setContextFilter] = React.useState<GlucoseContext | 'all'>('all');

  const [readings, setReadings] = React.useState<GlucoseResponse[]>(initialReadings);
  const [devices] = React.useState<DeviceResponse[]>(initialDevices);
  const [profile] = React.useState<ProfileResponse | null>(initialProfile);

  const [isLoading, setIsLoading] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  // Dialog states
  const [formOpen, setFormOpen] = React.useState(false);
  const [formMode, setFormMode] = React.useState<'create' | 'edit'>('create');
  const [selectedReading, setSelectedReading] = React.useState<GlucoseResponse | null>(null);

  const [detailReading, setDetailReading] = React.useState<GlucoseResponse | null>(null);
  const [deleteReading, setDeleteReading] = React.useState<GlucoseResponse | null>(null);

  // Fetch readings asynchronously when searchParams or contextFilter changes
  React.useEffect(() => {
    let active = true;

    async function load() {
      try {
        const dateRangeState = parseDateRangeParams(searchParams);
        const bounds = calculateDateBounds(dateRangeState);

        const fromUtc = `${bounds.from}T00:00:00Z`;
        const toUtc = `${bounds.to}T23:59:59Z`;

        let endpoint = `/api/v1/glucose-readings?from=${encodeURIComponent(fromUtc)}&to=${encodeURIComponent(toUtc)}&limit=200`;
        if (contextFilter !== 'all') {
          endpoint += `&context=${encodeURIComponent(contextFilter)}`;
        }

        const response = await apiClient.get(endpoint, glucoseCollectionResponseSchema);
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
            setLoadError('Failed to load glucose readings.');
          }
        }
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [searchParams, contextFilter]);

  const handleManualRefresh = async () => {
    setIsLoading(true);
    setLoadError(null);

    try {
      const dateRangeState = parseDateRangeParams(searchParams);
      const bounds = calculateDateBounds(dateRangeState);

      const fromUtc = `${bounds.from}T00:00:00Z`;
      const toUtc = `${bounds.to}T23:59:59Z`;

      let endpoint = `/api/v1/glucose-readings?from=${encodeURIComponent(fromUtc)}&to=${encodeURIComponent(toUtc)}&limit=200`;
      if (contextFilter !== 'all') {
        endpoint += `&context=${encodeURIComponent(contextFilter)}`;
      }

      const response = await apiClient.get(endpoint, glucoseCollectionResponseSchema);
      setReadings(response.data);
    } catch (err: unknown) {
      if (err instanceof ProblemDetailsError) {
        setLoadError(err.problem.detail || err.problem.title);
      } else if (err instanceof Error) {
        setLoadError(err.message);
      } else {
        setLoadError('Failed to load glucose readings.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  // Filtered readings for display
  const displayedReadings = React.useMemo(() => {
    if (contextFilter === 'all') return readings;
    return readings.filter((r) => r.context === contextFilter);
  }, [readings, contextFilter]);

  // Summary Metrics calculations
  const latestReading = displayedReadings[0] || null;
  const latestDisplay = latestReading
    ? formatGlucoseDisplayValue(latestReading, displayUnit)
    : null;

  const totalCount = displayedReadings.length;

  const avgCanonical =
    totalCount > 0
      ? displayedReadings.reduce((acc, curr) => acc + curr.value_mg_dl, 0) / totalCount
      : null;

  const periodAvgDisplay =
    avgCanonical !== null
      ? displayUnit === 'mmol_l'
        ? convertMgDlToMmol(avgCanonical)
        : Math.round(avgCanonical * 10) / 10
      : null;

  // Fasting readings average
  const fastingReadings = displayedReadings.filter((r) => r.context === 'fasting');
  const fastingAvgCanonical =
    fastingReadings.length > 0
      ? fastingReadings.reduce((acc, curr) => acc + curr.value_mg_dl, 0) / fastingReadings.length
      : null;

  const fastingAvgDisplay =
    fastingAvgCanonical !== null
      ? displayUnit === 'mmol_l'
        ? convertMgDlToMmol(fastingAvgCanonical)
        : Math.round(fastingAvgCanonical * 10) / 10
      : null;

  const unitLabel = displayUnit === 'mmol_l' ? 'mmol/L' : 'mg/dL';

  const handleOpenAdd = () => {
    setFormMode('create');
    setSelectedReading(null);
    setFormOpen(true);
  };

  const handleOpenEdit = (reading: GlucoseResponse) => {
    setFormMode('edit');
    setSelectedReading(reading);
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
            <Droplet className="h-7 w-7 text-sky-600" aria-hidden="true" />
            <span>Blood Glucose</span>
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Monitor glycemic levels, meal-context associations, and original precision measurements.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Display Unit Toggle */}
          <div
            role="group"
            aria-label="Display Unit Toggle"
            className="flex h-9 rounded-md border border-slate-300 p-0.5 bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
          >
            <button
              type="button"
              data-testid="screen-unit-mgdl"
              onClick={() => setDisplayUnit('mg_dl')}
              className={`rounded px-2.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-sky-500 ${
                displayUnit === 'mg_dl'
                  ? 'bg-white text-sky-700 shadow-xs dark:bg-slate-900 dark:text-sky-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              mg/dL
            </button>
            <button
              type="button"
              data-testid="screen-unit-mmoll"
              onClick={() => setDisplayUnit('mmol_l')}
              className={`rounded px-2.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-sky-500 ${
                displayUnit === 'mmol_l'
                  ? 'bg-white text-sky-700 shadow-xs dark:bg-slate-900 dark:text-sky-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              mmol/L
            </button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleManualRefresh}
            disabled={isLoading}
            className="h-9 gap-1.5"
            aria-label="Refresh glucose readings"
          >
            <RefreshCw
              className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">Refresh</span>
          </Button>

          <Button
            type="button"
            data-testid="log-glucose-button"
            onClick={handleOpenAdd}
            className="h-9 gap-1.5 bg-sky-600 text-white hover:bg-sky-700 shadow-sm"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Log Glucose</span>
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

      {/* Context Filter Chips */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1" aria-label="Context Filter">
        <span className="text-xs font-medium text-slate-500 mr-1 shrink-0">Filter by context:</span>
        <button
          type="button"
          data-testid="context-filter-all"
          onClick={() => setContextFilter('all')}
          className={`rounded-full px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
            contextFilter === 'all'
              ? 'bg-sky-600 text-white'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
          }`}
        >
          All Contexts
        </button>
        {(['fasting', 'before_meal', 'after_meal', 'random', 'bedtime', 'other'] as const).map(
          (cKey) => (
            <button
              key={cKey}
              type="button"
              data-testid={`context-filter-${cKey}`}
              onClick={() => setContextFilter(cKey)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors shrink-0 cursor-pointer ${
                contextFilter === cKey
                  ? 'bg-sky-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {GLUCOSE_CONTEXT_LABELS[cKey]}
            </button>
          ),
        )}
      </div>

      {/* Summary Metric Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          title="Latest Reading"
          value={latestDisplay ? latestDisplay.value : null}
          unit={latestDisplay ? latestDisplay.unitLabel : undefined}
          measuredAt={latestReading?.measured_at}
          source={latestReading?.source?.display_name || (latestReading ? 'Manual' : undefined)}
          secondaryText={latestReading ? GLUCOSE_CONTEXT_LABELS[latestReading.context] : undefined}
        />

        <MetricCard
          title="Period Average"
          value={periodAvgDisplay}
          unit={periodAvgDisplay !== null ? unitLabel : undefined}
          secondaryText={totalCount > 0 ? `Across ${totalCount} readings` : 'No data in range'}
        />

        <MetricCard
          title="Fasting Average"
          value={fastingAvgDisplay}
          unit={fastingAvgDisplay !== null ? unitLabel : undefined}
          secondaryText={
            fastingReadings.length > 0
              ? `Based on ${fastingReadings.length} fasting entries`
              : 'No fasting data'
          }
        />

        <MetricCard
          title="Total Readings"
          value={totalCount > 0 ? totalCount : null}
          secondaryText={totalCount > 0 ? 'Matching active filters' : 'Awaiting entries'}
        />
      </div>

      {/* Glucose Trend Chart */}
      <GlucoseChart
        readings={displayedReadings}
        displayUnit={displayUnit}
        activeContextFilter={contextFilter}
      />

      {/* Glucose History List */}
      <div>
        <div className="mb-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Glucose History
          </h2>
          <p className="text-xs text-slate-500">
            Displaying readings in {unitLabel}. Original entered values and units are permanently
            retained.
          </p>
        </div>

        <GlucoseHistoryList
          readings={displayedReadings}
          displayUnit={displayUnit}
          onAddClick={handleOpenAdd}
          onViewReading={(r) => setDetailReading(r)}
          onEditReading={handleOpenEdit}
          onDeleteReading={(r) => setDeleteReading(r)}
        />
      </div>

      {/* Clinical Disclaimer */}
      <DisclaimerNote />

      {/* Dialogs */}
      <GlucoseFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        mode={formMode}
        initialReading={selectedReading}
        defaultUnit={profile?.display_glucose_unit || displayUnit}
        devices={devices}
        userTimezone={profile?.timezone}
        onSuccess={handleSaveSuccess}
      />

      <GlucoseDetailDialog
        reading={detailReading}
        open={Boolean(detailReading)}
        onOpenChange={(open) => !open && setDetailReading(null)}
        onEdit={handleOpenEdit}
        onDelete={(r) => setDeleteReading(r)}
      />

      <GlucoseDeleteDialog
        reading={deleteReading}
        open={Boolean(deleteReading)}
        onOpenChange={(open) => !open && setDeleteReading(null)}
        onDeleted={handleDeleteSuccess}
      />
    </div>
  );
}
