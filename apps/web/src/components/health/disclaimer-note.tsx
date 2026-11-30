import * as React from 'react';
import { ShieldAlert } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface DisclaimerNoteProps {
  className?: string;
}

export function DisclaimerNote({ className }: DisclaimerNoteProps) {
  return (
    <div
      role="note"
      aria-label="Medical disclaimer"
      className={cn(
        'flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50/80 p-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400',
        className,
      )}
    >
      <ShieldAlert className="h-4 w-4 shrink-0 text-slate-400 mt-0.5" aria-hidden="true" />
      <div>
        <span className="font-semibold text-slate-700 dark:text-slate-300">
          Not Medical Advice:
        </span>{' '}
        Vitaliq does not provide medical diagnosis, clinical interpretation, or treatment
        recommendations. Always consult a qualified healthcare provider for clinical evaluation.
      </div>
    </div>
  );
}
