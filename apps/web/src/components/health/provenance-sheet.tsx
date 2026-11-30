'use client';

import * as React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface ProvenanceMetadata {
  sourceName?: string | null;
  deviceName?: string | null;
  deviceModel?: string | null;
  method?: string | null;
  protocolVersion?: string | null;
  syncedAt?: string | Date | null;
  recordId?: string | null;
  notes?: string | null;
}

export interface ProvenanceSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  metadata?: ProvenanceMetadata | null;
}

export function ProvenanceSheet({ open, onOpenChange, metadata }: ProvenanceSheetProps) {
  if (!metadata) return null;

  const formatDate = (dateVal?: string | Date | null) => {
    if (!dateVal) return '—';
    try {
      const d = typeof dateVal === 'string' ? new Date(dateVal) : dateVal;
      return d.toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
    } catch {
      return String(dateVal);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" aria-describedby="provenance-description">
        <DialogHeader>
          <DialogTitle>Data Provenance & Source</DialogTitle>
          <DialogDescription id="provenance-description">
            Audit metadata and origin details for this health record.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2 text-sm">
          <div className="flex justify-between border-b border-slate-100 py-1.5 dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400">Data Source</span>
            <span className="font-medium text-slate-900 dark:text-slate-100">
              {metadata.sourceName || 'Unknown source'}
            </span>
          </div>

          <div className="flex justify-between border-b border-slate-100 py-1.5 dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400">Device</span>
            <span className="font-medium text-slate-900 dark:text-slate-100">
              {metadata.deviceName || metadata.deviceModel || 'Manual entry / None'}
            </span>
          </div>

          {metadata.method && (
            <div className="flex justify-between border-b border-slate-100 py-1.5 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400">Method</span>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {metadata.method}
              </span>
            </div>
          )}

          {metadata.protocolVersion && (
            <div className="flex justify-between border-b border-slate-100 py-1.5 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400">Algorithm / Protocol</span>
              <span className="font-mono text-xs text-slate-700 dark:text-slate-300">
                {metadata.protocolVersion}
              </span>
            </div>
          )}

          <div className="flex justify-between border-b border-slate-100 py-1.5 dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400">Sync Time</span>
            <span className="font-medium text-slate-900 dark:text-slate-100">
              {formatDate(metadata.syncedAt)}
            </span>
          </div>

          {metadata.recordId && (
            <div className="flex justify-between py-1.5">
              <span className="text-slate-500 dark:text-slate-400">Record ID</span>
              <span className="font-mono text-xs text-slate-600 dark:text-slate-400">
                {metadata.recordId}
              </span>
            </div>
          )}

          {metadata.notes && (
            <div className="mt-2 rounded-md bg-slate-50 p-2 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <span className="font-medium">Notes:</span> {metadata.notes}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
