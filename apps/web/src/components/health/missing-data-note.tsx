import * as React from 'react';
import { AlertCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface MissingDataNoteProps {
  message?: string;
  className?: string;
}

export function MissingDataNote({
  message = 'No data recorded for this time range.',
  className,
}: MissingDataNoteProps) {
  return (
    <div
      role="status"
      className={cn(
        'flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400',
        className,
      )}
    >
      <AlertCircle className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}
