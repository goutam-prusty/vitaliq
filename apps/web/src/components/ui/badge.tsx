import * as React from 'react';
import { cn } from '@/lib/utils';

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'secondary' | 'outline' | 'amber' | 'blue' | 'slate';
}

export function Badge({ className, variant = 'default', ...props }: BadgeProps) {
  const variantClasses = {
    default: 'bg-sky-100 text-sky-800 border-transparent dark:bg-sky-950 dark:text-sky-300',
    secondary:
      'bg-slate-100 text-slate-800 border-transparent dark:bg-slate-800 dark:text-slate-300',
    outline: 'border border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-300',
    amber: 'bg-amber-100 text-amber-800 border-transparent dark:bg-amber-950 dark:text-amber-300',
    blue: 'bg-blue-100 text-blue-800 border-transparent dark:bg-blue-950 dark:text-blue-300',
    slate: 'bg-slate-200 text-slate-800 border-transparent dark:bg-slate-700 dark:text-slate-200',
  }[variant];

  return (
    <div
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-sky-500',
        variantClasses,
        className,
      )}
      {...props}
    />
  );
}
