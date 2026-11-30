'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { EmptyState, ProvenanceBadge } from '@/components/health';
import { formatMeasurementDateTime } from '@/lib/timezone';
import { Activity, Layers, Plus, Eye, Edit2, Trash2 } from 'lucide-react';
import {
  groupBloodPressureReadings,
  type BloodPressureResponse,
  type BpSessionGroup,
} from './bp-types';

export interface BpHistoryListProps {
  readings: BloodPressureResponse[];
  onAddClick: () => void;
  onViewReading: (reading: BloodPressureResponse) => void;
  onEditReading: (reading: BloodPressureResponse) => void;
  onDeleteReading: (reading: BloodPressureResponse) => void;
  onViewSession: (session: BpSessionGroup) => void;
  onRepeatSession: (session: BpSessionGroup) => void;
}

export function BpHistoryList({
  readings,
  onAddClick,
  onViewReading,
  onEditReading,
  onDeleteReading,
  onViewSession,
  onRepeatSession,
}: BpHistoryListProps) {
  const dayGroups = React.useMemo(() => {
    return groupBloodPressureReadings(readings);
  }, [readings]);

  if (readings.length === 0) {
    return (
      <EmptyState
        title="No Blood Pressure Readings"
        description="No readings have been logged in this date range. Record your first blood pressure measurement to begin tracking cardiovascular trends."
        actionLabel="Log Blood Pressure"
        onAction={onAddClick}
        icon={<Activity className="h-6 w-6 text-sky-600" aria-hidden="true" />}
      />
    );
  }

  return (
    <div className="space-y-6" data-testid="bp-history-container">
      {dayGroups.map((dayGroup) => (
        <section
          key={dayGroup.localDate}
          aria-label={`Blood pressure readings for ${dayGroup.localDate}`}
          className="space-y-3"
        >
          {/* Day Header */}
          <div className="flex items-center justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
              {dayGroup.localDate}
            </h3>
            <span className="text-xs text-slate-500">
              {dayGroup.sessions.reduce((acc, s) => acc + s.readings.length, 0) +
                dayGroup.standaloneReadings.length}{' '}
              readings
            </span>
          </div>

          {/* Grouped Sessions within this Day */}
          {dayGroup.sessions.map((session) => (
            <div
              key={session.sessionId}
              data-testid={`bp-session-${session.sessionId}`}
              className="rounded-xl border border-sky-100 bg-sky-50/40 p-4 shadow-xs dark:border-sky-950/60 dark:bg-sky-950/20"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-sky-100 dark:border-sky-900/50">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-sky-600" aria-hidden="true" />
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Measurement Session
                  </span>
                  <Badge variant="outline" className="font-mono text-xs">
                    {session.readings.length} readings
                  </Badge>
                </div>

                <div className="flex items-center gap-2">
                  <div className="text-right">
                    <span className="text-xs text-slate-500 mr-2">Session Average:</span>
                    <span className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100">
                      {session.averageSystolic} / {session.averageDiastolic}
                      <span className="text-xs font-normal text-slate-500 ml-1">mmHg</span>
                      {session.averagePulse !== null && (
                        <span className="text-xs font-normal text-slate-600 dark:text-slate-400 ml-1.5">
                          · {session.averagePulse} bpm
                        </span>
                      )}
                    </span>
                    <Badge variant="secondary" className="ml-2 text-[10px] py-0 px-1.5 font-normal">
                      Computed
                    </Badge>
                  </div>

                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs text-sky-600 hover:text-sky-700"
                    onClick={() => onViewSession(session)}
                  >
                    View Details
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs gap-1"
                    onClick={() => onRepeatSession(session)}
                  >
                    <Plus className="h-3 w-3" />
                    <span>Repeat</span>
                  </Button>
                </div>
              </div>

              {/* Session's Readings */}
              <div className="mt-3 space-y-2">
                {session.readings.map((reading) => (
                  <ReadingRow
                    key={reading.id}
                    reading={reading}
                    sessionIndex={reading.session_index}
                    onView={() => onViewReading(reading)}
                    onEdit={() => onEditReading(reading)}
                    onDelete={() => onDeleteReading(reading)}
                  />
                ))}
              </div>
            </div>
          ))}

          {/* Standalone Readings on this Day */}
          {dayGroup.standaloneReadings.length > 0 && (
            <div className="space-y-2">
              {dayGroup.standaloneReadings.map((reading) => (
                <ReadingRow
                  key={reading.id}
                  reading={reading}
                  onView={() => onViewReading(reading)}
                  onEdit={() => onEditReading(reading)}
                  onDelete={() => onDeleteReading(reading)}
                />
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

interface ReadingRowProps {
  reading: BloodPressureResponse;
  sessionIndex?: number | null;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

function ReadingRow({ reading, sessionIndex, onView, onEdit, onDelete }: ReadingRowProps) {
  const formattedTime = formatMeasurementDateTime(
    reading.measured_at,
    reading.tz_offset_minutes,
    reading.tz_id,
  );

  return (
    <div
      data-testid={`bp-reading-card-${reading.id}`}
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3 shadow-xs hover:border-slate-300 transition-colors dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex items-center gap-3">
        {sessionIndex !== undefined && sessionIndex !== null && (
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 font-mono text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
            #{sessionIndex}
          </div>
        )}

        <div>
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-lg font-bold text-slate-900 dark:text-slate-100">
              {reading.systolic_mmhg}
              <span className="text-slate-400 font-normal"> / </span>
              {reading.diastolic_mmhg}
            </span>
            <span className="text-xs text-slate-500">mmHg</span>

            {reading.pulse_bpm !== null ? (
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400 ml-1">
                · {reading.pulse_bpm} bpm
              </span>
            ) : (
              <span className="text-xs text-slate-400 ml-1" title="Pulse unrecorded">
                · Pulse —
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-0.5">
            <span>{formattedTime}</span>
            <span>·</span>
            <span className="capitalize">
              {reading.arm} arm ({reading.body_position})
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
          source={reading.source?.display_name || (reading.is_manual ? 'Manual' : 'Device')}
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
            onClick={onView}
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
            onClick={onEdit}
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
            onClick={onDelete}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
