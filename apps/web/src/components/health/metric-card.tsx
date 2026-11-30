import * as React from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { ProvenanceBadge } from './provenance-badge';
import { EstimateBadge } from './estimate-badge';
import type { ProvenanceMetadata } from './provenance-sheet';
import { cn } from '@/lib/utils';

export type MetricAvailability = 'available' | 'no_data' | 'permission_revoked' | 'not_supported';

export interface MetricCardProps {
  title: string;
  value?: number | string | null;
  unit?: string | null;
  source?: string | null;
  isEstimate?: boolean;
  measuredAt?: string | Date | null;
  availability?: MetricAvailability;
  secondaryText?: string | null;
  provenance?: ProvenanceMetadata | null;
  className?: string;
}

export function MetricCard({
  title,
  value,
  unit,
  source,
  isEstimate,
  measuredAt,
  availability = 'available',
  secondaryText,
  provenance,
  className,
}: MetricCardProps) {
  const isMissing = value === null || value === undefined || availability === 'no_data';

  const formatTimestamp = (val?: string | Date | null) => {
    if (!val) return null;
    try {
      const d = typeof val === 'string' ? new Date(val) : val;
      return d.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
    } catch {
      return String(val);
    }
  };

  const formattedTime = formatTimestamp(measuredAt);

  return (
    <Card className={cn('overflow-hidden transition-shadow hover:shadow-md', className)}>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {title}
        </CardTitle>
        <div className="flex items-center gap-1.5">
          {isEstimate && <EstimateBadge />}
          {(source || provenance) && <ProvenanceBadge source={source} metadata={provenance} />}
        </div>
      </CardHeader>

      <CardContent>
        {availability === 'permission_revoked' ? (
          <div className="py-2">
            <span className="text-sm font-medium text-amber-600 dark:text-amber-400">
              Permission revoked
            </span>
            <p className="text-xs text-slate-500">Enable in device settings to view data</p>
          </div>
        ) : availability === 'not_supported' ? (
          <div className="py-2">
            <span className="text-sm font-medium text-slate-500">Not supported</span>
            <p className="text-xs text-slate-400">Not available on connected devices</p>
          </div>
        ) : isMissing ? (
          <div className="flex items-baseline space-x-1 py-1">
            <TooltipProvider delayDuration={200}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span
                    className="cursor-help text-2xl font-bold tracking-tight text-slate-400 dark:text-slate-600"
                    aria-label={`${title}: No data recorded`}
                    tabIndex={0}
                  >
                    —
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  <p>No data recorded for this metric</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
            {unit && <span className="text-xs text-slate-400">{unit}</span>}
          </div>
        ) : (
          <div className="flex items-baseline space-x-1.5 py-1">
            <span
              className="tabular-nums text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50"
              aria-label={`${title}: ${value} ${unit || ''}`.trim()}
            >
              {value}
            </span>
            {unit && (
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{unit}</span>
            )}
          </div>
        )}

        <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>{secondaryText || (formattedTime ? `Recorded ${formattedTime}` : null)}</span>
        </div>
      </CardContent>
    </Card>
  );
}
