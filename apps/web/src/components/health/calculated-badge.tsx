'use client';

import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

export interface CalculatedBadgeProps {
  className?: string;
  tooltipText?: string;
}

export function CalculatedBadge({
  className,
  tooltipText = 'Calculated from historical measurements and profile version in effect',
}: CalculatedBadgeProps) {
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={0}
            className="inline-flex cursor-help focus:outline-none focus-visible:ring-1 focus-visible:ring-sky-500 rounded-full"
          >
            <Badge
              variant="outline"
              className={cn(
                'gap-1 text-[11px] font-normal py-0 px-1.5 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700',
                className,
              )}
              aria-label={`Calculated metric: ${tooltipText}`}
            >
              <span>Calculated</span>
            </Badge>
          </span>
        </TooltipTrigger>
        <TooltipContent side="top">
          <p>{tooltipText}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
