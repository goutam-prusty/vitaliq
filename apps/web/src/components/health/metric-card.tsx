import * as React from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { ProvenanceBadge } from './provenance-badge';
import { EstimateBadge } from './estimate-badge';
import { CalculatedBadge } from './calculated-badge';
import type { ProvenanceMetadata } from './provenance-sheet';
import type { MetricComparison } from '@vitaliq/contracts';
import { cn } from '@/lib/utils';

export type MetricAvailability =
  'available' | 'no_data' | 'permission_revoked' | 'unsupported' | 'not_supported';

export interface MetricCardProps {
  title: string;
  value?: number | string | null;
  unit?: string | null;
  source?: string | null;
  isEstimate?: boolean;
  isCalculated?: boolean;
  measuredAt?: string | Date | null;
  availability?: MetricAvailability;
  secondaryText?: string | null;
  provenance?: ProvenanceMetadata | null;
  comparison?: MetricComparison | null;
  className?: string;
}

export function MetricCard({
  title,
  value,
  unit,
  source,
  isEstimate,
  isCalculated,
  measuredAt,
  availability = 'available',
  secondaryText,
  provenance,
  comparison,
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
    <Card
      data-testid={`metric-card-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
      className={cn('overflow-hidden transition-shadow hover:shadow-md', className)}
    >
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {title}
        </CardTitle>
        <div className="flex items-center gap-1.5">
          {isCalculated && <CalculatedBadge />}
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
        ) : availability === 'unsupported' || availability === 'not_supported' ? (
          <div className="py-2">
            <span className="text-sm font-medium text-slate-500">Not supported</span>
            <p className="text-xs text-slate-400">
              Not available on connected devices or yet scheduled
            </p>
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

          {comparison && (
            <span className="tabular-nums">
              {comparison.state === 'available' && comparison.change !== null ? (
                <span
                  className={cn(
                    'font-medium',
                    comparison.change > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : comparison.change < 0
                        ? 'text-sky-600 dark:text-sky-400'
                        : 'text-slate-500',
                  )}
                  aria-label={`Change vs previous period: ${comparison.change > 0 ? '+' : ''}${comparison.change}`}
                >
                  {comparison.change > 0 ? '+' : ''}
                  {comparison.change}
                  {comparison.percentage_change !== null
                    ? ` (${comparison.percentage_change > 0 ? '+' : ''}${comparison.percentage_change}%)`
                    : ''}{' '}
                  vs prev
                </span>
              ) : comparison.state === 'no_baseline' ? (
                <span className="text-slate-400" aria-label="No previous baseline available">
                  No baseline
                </span>
              ) : null}
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
