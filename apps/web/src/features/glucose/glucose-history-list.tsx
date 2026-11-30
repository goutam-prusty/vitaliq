'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { EmptyState, ProvenanceBadge } from '@/components/health';
import { formatMeasurementDateTime } from '@/lib/timezone';
import { Droplet, Eye, Edit2, Trash2 } from 'lucide-react';
import {
  formatGlucoseDisplayValue,
  GLUCOSE_CONTEXT_LABELS,
  type GlucoseResponse,
  type GlucoseUnit,
} from './glucose-types';

export interface GlucoseHistoryListProps {
  readings: GlucoseResponse[];
  displayUnit: GlucoseUnit;
  onAddClick: () => void;
  onViewReading: (reading: GlucoseResponse) => void;
  onEditReading: (reading: GlucoseResponse) => void;
  onDeleteReading: (reading: GlucoseResponse) => void;
}

export function GlucoseHistoryList({
  readings,
  displayUnit,
  onAddClick,
  onViewReading,
  onEditReading,
  onDeleteReading,
}: GlucoseHistoryListProps) {
  if (readings.length === 0) {
    return (
      <EmptyState
        title="No Glucose Readings"
        description="No readings have been logged matching the current filters. Log your first blood glucose measurement to start tracking glycemic patterns."
        actionLabel="Log Blood Glucose"
        onAction={onAddClick}
        icon={<Droplet className="h-6 w-6 text-sky-600" aria-hidden="true" />}
      />
    );
  }

  // Sort descending by measured_at
  const sorted = [...readings].sort(
    (a, b) => new Date(b.measured_at).getTime() - new Date(a.measured_at).getTime(),
  );

  return (
    <div className="space-y-3" data-testid="glucose-history-container">
      {sorted.map((reading) => {
        const { value, unitLabel } = formatGlucoseDisplayValue(reading, displayUnit);
        const formattedTime = formatMeasurementDateTime(
          reading.measured_at,
          reading.tz_offset_minutes,
          reading.tz_id,
        );
        const contextLabel = GLUCOSE_CONTEXT_LABELS[reading.context] || reading.context;
        const originalUnitStr = reading.original_unit === 'mmol_l' ? 'mmol/L' : 'mg/dL';

        return (
          <div
            key={reading.id}
            data-testid={`glucose-reading-card-${reading.id}`}
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3.5 shadow-xs hover:border-slate-300 transition-colors dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                <Droplet className="h-5 w-5" aria-hidden="true" />
              </div>

              <div>
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-xl font-bold text-slate-900 dark:text-slate-100">
                    {value}
                  </span>
                  <span className="text-xs font-semibold text-slate-500">{unitLabel}</span>

                  <Badge variant="outline" className="text-xs font-normal capitalize py-0 px-2">
                    {contextLabel}
                    {reading.minutes_after_meal !== null && (
                      <span className="ml-1 font-mono text-[11px] text-slate-500">
                        {reading.minutes_after_meal}m
                      </span>
                    )}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-1">
                  <span>{formattedTime}</span>
                  <span>·</span>
                  <span className="font-mono">
                    Entered: {reading.original_value} {originalUnitStr}
                  </span>
                  {reading.notes && (
                    <>
                      <span>·</span>
                      <span className="italic truncate max-w-[200px]" title={reading.notes}>
                        &ldquo;{reading.notes}&rdquo;
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-2 border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-100 dark:border-slate-800">
              <ProvenanceBadge
                source={reading.source?.display_name || (reading.device ? 'Device' : 'Manual')}
                metadata={{
                  sourceName: reading.source?.display_name || 'Manual Entry',
                  deviceName:
                    typeof reading.device?.manufacturer === 'string'
                      ? `${reading.device.manufacturer} ${reading.device.model || ''}`
                      : 'Manual',
                  syncedAt: reading.created_at,
                  recordId: reading.id,
                  notes: reading.notes,
                }}
              />

              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                  title="View reading details"
                  aria-label="View reading details"
                  onClick={() => onViewReading(reading)}
                >
                  <Eye className="h-4 w-4" />
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                  title="Edit reading"
                  aria-label="Edit reading"
                  onClick={() => onEditReading(reading)}
                >
                  <Edit2 className="h-4 w-4" />
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-red-500 hover:text-red-700 dark:hover:text-red-400"
                  title="Delete reading"
                  aria-label="Delete reading"
                  onClick={() => onDeleteReading(reading)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
