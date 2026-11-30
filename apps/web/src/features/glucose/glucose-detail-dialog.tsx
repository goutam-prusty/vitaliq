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
import { Edit2, Trash2, ArrowRightLeft } from 'lucide-react';
import { GLUCOSE_CONTEXT_LABELS, type GlucoseResponse } from './glucose-types';

export interface GlucoseDetailDialogProps {
  reading: GlucoseResponse | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit?: (reading: GlucoseResponse) => void;
  onDelete?: (reading: GlucoseResponse) => void;
}

export function GlucoseDetailDialog({
  reading,
  open,
  onOpenChange,
  onEdit,
  onDelete,
}: GlucoseDetailDialogProps) {
  if (!reading) return null;

  const provenanceMeta: ProvenanceMetadata = {
    sourceName: reading.source?.display_name || 'Manual Entry',
    deviceName:
      typeof reading.device?.manufacturer === 'string'
        ? `${reading.device.manufacturer} ${reading.device.model || ''}`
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

  const contextLabel = GLUCOSE_CONTEXT_LABELS[reading.context] || reading.context;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-lg max-h-[90vh] overflow-y-auto"
        aria-describedby="glucose-detail-desc"
      >
        <DialogHeader>
          <div className="flex items-center justify-between gap-2 pr-6">
            <DialogTitle>Glucose Reading Detail</DialogTitle>
            <ProvenanceBadge source={provenanceMeta.sourceName} metadata={provenanceMeta} />
          </div>
          <DialogDescription id="glucose-detail-desc">
            Exact entered measurement, authoritative canonical conversion, and provenance.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Highlight Card: Original Entered Value vs Canonical */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase tracking-wider">
              <span>Originally Entered Measurement</span>
              <Badge variant="outline" className="text-xs capitalize font-normal">
                {contextLabel}
              </Badge>
            </div>

            <div className="mt-2 flex items-baseline justify-between">
              <div>
                <div
                  data-testid="glucose-detail-original-value"
                  className="text-3xl font-bold font-mono text-slate-900 dark:text-slate-100"
                >
                  {reading.original_value}{' '}
                  <span className="text-base font-normal text-slate-500">
                    {reading.original_unit === 'mmol_l' ? 'mmol/L' : 'mg/dL'}
                  </span>
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Stored entered precision preserved
                </div>
              </div>

              <div className="text-right">
                <div className="text-xs font-medium text-slate-500">Canonical Stored</div>
                <div
                  data-testid="glucose-detail-canonical-value"
                  className="text-xl font-bold font-mono text-slate-800 dark:text-slate-200"
                >
                  {reading.value_mg_dl}{' '}
                  <span className="text-xs font-normal text-slate-500">mg/dL</span>
                </div>
              </div>
            </div>

            {reading.original_unit === 'mmol_l' && (
              <div className="mt-3 flex items-center gap-1.5 text-xs text-slate-500 border-t border-slate-200/80 pt-2 dark:border-slate-800">
                <ArrowRightLeft className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
                <span>
                  Converted via authoritative factor: <strong>{reading.conversion_factor}</strong>
                </span>
              </div>
            )}
          </div>

          {/* Context & Metadata Table */}
          <div className="space-y-2 border-t border-slate-100 pt-3 text-sm dark:border-slate-800">
            <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800/60">
              <span className="text-slate-500">Physiological Context</span>
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {contextLabel}
                {reading.minutes_after_meal !== null && (
                  <span className="text-slate-500 font-normal ml-1">
                    ({reading.minutes_after_meal} minutes after meal)
                  </span>
                )}
              </span>
            </div>

            <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800/60">
              <span className="text-slate-500">Date & Time</span>
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {formattedTime}
              </span>
            </div>

            <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800/60">
              <span className="text-slate-500">Device</span>
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {provenanceMeta.deviceName}
              </span>
            </div>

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
