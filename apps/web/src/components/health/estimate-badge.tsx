'use client';

import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Calculator } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface EstimateBadgeProps {
  className?: string;
  tooltipText?: string;
}

export function EstimateBadge({
  className,
  tooltipText = 'Consumer-scale or user-estimated value',
}: EstimateBadgeProps) {
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={0}
            className="inline-flex cursor-help focus:outline-none focus-visible:ring-1 focus-visible:ring-sky-500 rounded-full"
          >
            <Badge
              variant="amber"
              className={cn('gap-1 text-[11px] font-normal py-0 px-2', className)}
              aria-label={`Estimated value: ${tooltipText}`}
            >
              <Calculator
                className="h-3 w-3 text-amber-600 dark:text-amber-400"
                aria-hidden="true"
              />
              <span>Estimate</span>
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
