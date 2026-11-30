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
import { ProvenanceBadge, type ProvenanceMetadata } from '@/components/health';
import { formatMeasurementDateTime } from '@/lib/timezone';
import { Edit2, Trash2, AlertTriangle, Layers } from 'lucide-react';
import type { BloodPressureResponse } from './bp-types';

export interface BpReadingDetailDialogProps {
  reading: BloodPressureResponse | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit?: (reading: BloodPressureResponse) => void;
  onDelete?: (reading: BloodPressureResponse) => void;
  onRepeatSession?: (reading: BloodPressureResponse) => void;
}

export function BpReadingDetailDialog({
  reading,
  open,
  onOpenChange,
  onEdit,
  onDelete,
  onRepeatSession,
}: BpReadingDetailDialogProps) {
  if (!reading) return null;

  const provenanceMeta: ProvenanceMetadata = {
    sourceName: reading.source?.display_name || (reading.is_manual ? 'Manual Entry' : 'Unknown'),
    deviceName:
      typeof reading.device?.manufacturer === 'string' && typeof reading.device?.model === 'string'
        ? `${reading.device.manufacturer} ${reading.device.model}`
        : 'Manual / None',
    syncedAt: reading.created_at,
    recordId: reading.id,
    notes: reading.notes,
  };

  const formattedTime = formatMeasurementDateTime(
    reading.measured_at,
    reading.tz_offset_minutes,
    reading.tz_id,
  );

  // Mean Arterial Pressure (MAP) = Diastolic + (Systolic - Diastolic) / 3
  const mapValue =
    Math.round(
      (reading.diastolic_mmhg + (reading.systolic_mmhg - reading.diastolic_mmhg) / 3) * 100,
    ) / 100;
  // Pulse Pressure = Systolic - Diastolic
  const pulsePressure = reading.systolic_mmhg - reading.diastolic_mmhg;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-lg max-h-[90vh] overflow-y-auto"
        aria-describedby="bp-detail-desc"
      >
        <DialogHeader>
          <div className="flex items-center justify-between gap-2 pr-6">
            <DialogTitle>Blood Pressure Reading Detail</DialogTitle>
            <ProvenanceBadge source={provenanceMeta.sourceName} metadata={provenanceMeta} />
          </div>
          <DialogDescription id="bp-detail-desc">
            Full record attributes, calculated hemodynamic parameters, and source provenance.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Main Primary Reading Values */}
          <div className="flex items-baseline justify-between rounded-lg bg-slate-50 p-4 border border-slate-200 dark:border-slate-800 dark:bg-slate-900/60">
            <div>
              <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
                Pressure
              </div>
              <div className="text-3xl font-bold font-mono text-slate-900 dark:text-slate-100">
                {reading.systolic_mmhg}
                <span className="text-slate-400 font-normal"> / </span>
                {reading.diastolic_mmhg}
                <span className="ml-1.5 text-base font-normal text-slate-500">mmHg</span>
              </div>
            </div>

            <div className="text-right">
              <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
                Pulse
              </div>
              <div className="text-2xl font-bold font-mono text-slate-900 dark:text-slate-100">
                {reading.pulse_bpm !== null ? (
                  <>
                    {reading.pulse_bpm}{' '}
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

          {/* Soft Warnings, if any */}
          {reading.warnings && reading.warnings.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-300">
              <div className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                <span>Plausibility Notice:</span>
              </div>
              <ul className="mt-1 list-disc pl-5 space-y-0.5">
                {reading.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Computed Hemodynamics */}
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-md border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
              <span className="text-slate-500 block">MAP (Mean Arterial Pressure)</span>
              <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                {mapValue} mmHg
              </span>
              <span className="text-[10px] text-slate-400 block mt-0.5">
                Computed: DBP + (SBP-DBP)/3
              </span>
            </div>

            <div className="rounded-md border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
              <span className="text-slate-500 block">Pulse Pressure</span>
              <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                {pulsePressure} mmHg
              </span>
              <span className="text-[10px] text-slate-400 block mt-0.5">Computed: SBP - DBP</span>
            </div>
          </div>

          {/* Measurement Context & Details */}
          <div className="space-y-2 border-t border-slate-100 pt-3 text-sm dark:border-slate-800">
            <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800/60">
              <span className="text-slate-500">Date & Time</span>
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {formattedTime}
              </span>
            </div>

            <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800/60">
              <span className="text-slate-500">Arm / Position</span>
              <span className="font-medium text-slate-800 dark:text-slate-200 capitalize">
                {reading.arm} arm · {reading.body_position}
              </span>
            </div>

            {reading.session_id && (
              <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/60">
                <span className="text-slate-500 flex items-center gap-1">
                  <Layers className="h-3.5 w-3.5 text-slate-400" />
                  <span>Session</span>
                </span>
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="font-mono text-xs">
                    Index #{reading.session_index ?? 1}
                  </Badge>
                  {onRepeatSession && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 text-xs text-sky-600 hover:text-sky-700 p-1"
                      onClick={() => {
                        onRepeatSession(reading);
                        onOpenChange(false);
                      }}
                    >
                      + Repeat
                    </Button>
                  )}
                </div>
              </div>
            )}

            {reading.notes && (
              <div className="py-1">
                <span className="text-slate-500 block text-xs font-medium mb-1">Notes</span>
                <div className="rounded-md bg-slate-50 p-2.5 text-xs text-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                  {reading.notes}
                </div>
              </div>
            )}

            <div className="flex justify-between py-1 text-xs text-slate-400">
              <span>Record Version</span>
              <span className="font-mono">v{reading.version}</span>
            </div>

            <div className="flex justify-between py-1 text-xs text-slate-400">
              <span>ID</span>
              <span className="font-mono">{reading.id}</span>
            </div>
          </div>
        </div>

        <DialogFooter className="flex-row justify-between sm:justify-between pt-2">
          {onDelete && (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              className="gap-1.5"
              onClick={() => {
                onDelete(reading);
                onOpenChange(false);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Delete</span>
            </Button>
          )}

          <div className="flex items-center gap-2">
            {onEdit && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() => {
                  onEdit(reading);
                  onOpenChange(false);
                }}
              >
                <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Edit</span>
              </Button>
            )}
            <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
