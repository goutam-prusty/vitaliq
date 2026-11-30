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
import { Loader2, Trash2 } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import type { GlucoseResponse } from './glucose-types';

export interface GlucoseDeleteDialogProps {
  reading: GlucoseResponse | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: (readingId: string) => void;
}

export function GlucoseDeleteDialog({
  reading,
  open,
  onOpenChange,
  onDeleted,
}: GlucoseDeleteDialogProps) {
  const [isDeleting, setIsDeleting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  if (!reading) return null;

  const handleClose = () => {
    setError(null);
    setIsDeleting(false);
    onOpenChange(false);
  };

  const handleDelete = async () => {
    if (isDeleting) return;
    setIsDeleting(true);
    setError(null);

    try {
      await apiClient.delete(`/api/v1/glucose-readings/${reading.id}`);
      onDeleted(reading.id);
      handleClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to delete glucose reading.');
      setIsDeleting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" aria-describedby="glucose-delete-desc">
        <DialogHeader>
          <div className="flex items-center gap-2 text-red-600 dark:text-red-400">
            <Trash2 className="h-5 w-5" aria-hidden="true" />
            <DialogTitle>Delete Glucose Reading</DialogTitle>
          </div>
          <DialogDescription id="glucose-delete-desc">
            Are you sure you want to delete this reading ({reading.original_value}{' '}
            {reading.original_unit === 'mmol_l' ? 'mmol/L' : 'mg/dL'} on {reading.local_date})? This
            will mark the record as deleted and synchronize a tombstone.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 p-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
          >
            {error}
          </div>
        )}

        <DialogFooter className="pt-2">
          <Button type="button" variant="outline" onClick={handleClose} disabled={isDeleting}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={handleDelete}
            disabled={isDeleting}
            data-testid="glucose-confirm-delete-button"
            className="gap-2"
          >
            {isDeleting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>Confirm Delete</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
