'use client';

import * as React from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import {
  parseDateRangeParams,
  serializeDateRangeParams,
  VALID_PRESETS,
  type DateRangePreset,
} from '@/lib/date-range';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Calendar, ArrowLeftRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface DateRangePickerProps {
  className?: string;
}

export function DateRangePicker({ className }: DateRangePickerProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const currentState = React.useMemo(() => {
    return parseDateRangeParams(searchParams);
  }, [searchParams]);

  const [userEditedFrom, setUserEditedFrom] = React.useState<string | null>(null);
  const [userEditedTo, setUserEditedTo] = React.useState<string | null>(null);

  const customFrom = userEditedFrom ?? (currentState.from || '');
  const customTo = userEditedTo ?? (currentState.to || '');

  const updateUrl = (newState: {
    preset: DateRangePreset;
    from?: string;
    to?: string;
    compare: boolean;
  }) => {
    const params = serializeDateRangeParams(newState);
    router.push(`${pathname}?${params.toString()}`);
  };

  const handlePresetSelect = (preset: DateRangePreset) => {
    setUserEditedFrom(null);
    setUserEditedTo(null);

    if (preset === 'custom') {
      const today = new Date().toISOString().split('T')[0] || '';
      const initialFrom = customFrom || today;
      const initialTo = customTo || today;
      updateUrl({
        preset: 'custom',
        from: initialFrom,
        to: initialTo,
        compare: currentState.compare,
      });
    } else {
      updateUrl({
        preset,
        compare: currentState.compare,
      });
    }
  };

  const handleToggleCompare = () => {
    updateUrl({
      ...currentState,
      compare: !currentState.compare,
    });
  };

  const handleApplyCustomDates = (e: React.FormEvent) => {
    e.preventDefault();
    if (customFrom && customTo && customFrom <= customTo) {
      updateUrl({
        preset: 'custom',
        from: customFrom,
        to: customTo,
        compare: currentState.compare,
      });
      setUserEditedFrom(null);
      setUserEditedTo(null);
    }
  };

  return (
    <div
      role="region"
      aria-label="Date range selection"
      className={cn('flex flex-wrap items-center gap-1.5 text-xs', className)}
    >
      <div className="flex items-center rounded-lg border border-slate-200 bg-white p-0.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <Calendar className="ml-2 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
        <div className="ml-1.5 flex items-center gap-0.5">
          {VALID_PRESETS.map((preset) => {
            const isActive = currentState.preset === preset;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => handlePresetSelect(preset)}
                aria-pressed={isActive}
                className={cn(
                  'rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                  isActive
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100',
                )}
              >
                {preset}
              </button>
            );
          })}
        </div>
      </div>

      {currentState.preset === 'custom' && (
        <form onSubmit={handleApplyCustomDates} className="flex items-center gap-1.5">
          <Input
            type="date"
            value={customFrom}
            onChange={(e) => setUserEditedFrom(e.target.value)}
            aria-label="Start Date"
            className="h-8 w-32 px-2 py-0 text-xs"
            required
          />
          <span className="text-slate-400">to</span>
          <Input
            type="date"
            value={customTo}
            onChange={(e) => setUserEditedTo(e.target.value)}
            aria-label="End Date"
            className="h-8 w-32 px-2 py-0 text-xs"
            required
          />
          <Button type="submit" size="sm" variant="secondary" className="h-8 px-2.5 text-xs">
            Apply
          </Button>
        </form>
      )}

      <Button
        type="button"
        size="sm"
        variant={currentState.compare ? 'default' : 'outline'}
        onClick={handleToggleCompare}
        aria-pressed={currentState.compare}
        aria-label="Compare to previous period"
        className="h-8 gap-1.5 px-2.5 text-xs"
      >
        <ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
        <span>Compare</span>
      </Button>
    </div>
  );
}
