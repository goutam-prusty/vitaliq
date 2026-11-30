'use client';

import * as React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { formatMeasurementDateTime } from '@/lib/timezone';
import { Layers, Plus, Eye, Edit2, Trash2 } from 'lucide-react';
import type { BpSessionGroup, BloodPressureResponse } from './bp-types';

export interface BpSessionDetailDialogProps {
  session: BpSessionGroup | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRepeatMeasurement: (session: BpSessionGroup) => void;
  onViewReading: (reading: BloodPressureResponse) => void;
  onEditReading: (reading: BloodPressureResponse) => void;
  onDeleteReading: (reading: BloodPressureResponse) => void;
}

export function BpSessionDetailDialog({
  session,
  open,
  onOpenChange,
  onRepeatMeasurement,
  onViewReading,
  onEditReading,
  onDeleteReading,
}: BpSessionDetailDialogProps) {
  if (!session) return null;

  const readingCount = session.readings.length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-xl max-h-[90vh] overflow-y-auto"
        aria-describedby="session-detail-desc"
      >
        <DialogHeader>
          <div className="flex items-center justify-between gap-2 pr-6">
            <div className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-sky-600" aria-hidden="true" />
              <DialogTitle>Blood Pressure Measurement Session</DialogTitle>
            </div>
            <Badge variant="outline" className="font-mono text-xs">
              {readingCount} {readingCount === 1 ? 'Reading' : 'Readings'}
            </Badge>
          </div>
          <DialogDescription id="session-detail-desc">
            Aggregated repeat measurements recorded within this session.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Computed Session Average Card */}
          <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 dark:border-sky-900/60 dark:bg-sky-950/40">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-sky-800 dark:text-sky-300">
                Session Average
              </span>
              <Badge
                variant="secondary"
                className="bg-sky-100 text-sky-800 text-[11px] font-semibold dark:bg-sky-900/60 dark:text-sky-200"
              >
                Computed
              </Badge>
            </div>

            <div className="mt-2 flex items-baseline justify-between">
              <div>
                <div className="text-3xl font-bold font-mono text-slate-900 dark:text-slate-100">
                  {session.averageSystolic}
                  <span className="text-slate-400 font-normal"> / </span>
                  {session.averageDiastolic}
                  <span className="ml-1.5 text-base font-normal text-slate-500">mmHg</span>
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Arithmetic mean across {readingCount} recorded readings
                </div>
              </div>

              <div className="text-right">
                <div className="text-xs text-slate-500 font-medium">Mean Pulse</div>
                <div className="text-2xl font-bold font-mono text-slate-900 dark:text-slate-100">
                  {session.averagePulse !== null ? (
                    <>
                      {session.averagePulse}{' '}
                      <span className="text-xs font-normal text-slate-500">bpm</span>
                    </>
                  ) : (
                    <span className="text-slate-400 font-normal" title="No pulse recorded">
                      —
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Individual Readings List */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Individual Measurements ({readingCount})
              </h4>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="session-repeat-button"
                className="gap-1.5 h-8 text-xs text-sky-600 hover:text-sky-700"
                onClick={() => {
                  onRepeatMeasurement(session);
                  onOpenChange(false);
                }}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Repeat Measurement</span>
              </Button>
            </div>

            <div className="space-y-2">
              {session.readings.map((r) => {
                const timeStr = formatMeasurementDateTime(
                  r.measured_at,
                  r.tz_offset_minutes,
                  r.tz_id,
                );

                return (
                  <div
                    key={r.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-3 shadow-xs hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 font-mono text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        #{r.session_index ?? 1}
                      </div>
                      <div>
                        <div className="font-mono text-base font-bold text-slate-900 dark:text-slate-100">
                          {r.systolic_mmhg} / {r.diastolic_mmhg}
                          <span className="text-xs font-normal text-slate-500 ml-1">mmHg</span>
                          {r.pulse_bpm !== null && (
                            <span className="text-xs font-normal text-slate-600 dark:text-slate-400 ml-2">
                              · {r.pulse_bpm} bpm
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500">
                          {timeStr} · {r.arm} arm · {r.body_position}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 self-end sm:self-center">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-slate-500 hover:text-slate-900"
                        title="View details"
                        aria-label={`View reading #${r.session_index ?? 1}`}
                        onClick={() => {
                          onViewReading(r);
                          onOpenChange(false);
                        }}
                      >
                        <Eye className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-slate-500 hover:text-slate-900"
                        title="Edit reading"
                        aria-label={`Edit reading #${r.session_index ?? 1}`}
                        onClick={() => {
                          onEditReading(r);
                          onOpenChange(false);
                        }}
                      >
                        <Edit2 className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-red-500 hover:text-red-700"
                        title="Delete reading"
                        aria-label={`Delete reading #${r.session_index ?? 1}`}
                        onClick={() => {
                          onDeleteReading(r);
                          onOpenChange(false);
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <DialogFooter className="pt-2">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
