'use client';

import * as React from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { ProvenanceBadge, EstimateBadge } from '@/components/health';
import { Activity, Heart, Scale, Droplet, Moon, Footprints } from 'lucide-react';
import type { RecentEntryItem } from './dashboard-types';

export interface RecentEntriesCardProps {
  entries: RecentEntryItem[];
}

export function RecentEntriesCard({ entries }: RecentEntriesCardProps) {
  const getEntryIcon = (type: RecentEntryItem['type']) => {
    switch (type) {
      case 'blood_pressure':
        return <Heart className="h-4 w-4 text-rose-500" aria-hidden="true" />;
      case 'glucose':
        return <Droplet className="h-4 w-4 text-emerald-500" aria-hidden="true" />;
      case 'body_composition':
        return <Scale className="h-4 w-4 text-sky-500" aria-hidden="true" />;
      case 'sleep':
        return <Moon className="h-4 w-4 text-indigo-500" aria-hidden="true" />;
      case 'exercise':
        return <Activity className="h-4 w-4 text-amber-500" aria-hidden="true" />;
      case 'steps':
        return <Footprints className="h-4 w-4 text-teal-500" aria-hidden="true" />;
      default:
        return <Activity className="h-4 w-4 text-slate-500" aria-hidden="true" />;
    }
  };

  const formatTimestamp = (val: string) => {
    try {
      const d = new Date(val);
      return d.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
    } catch {
      return val;
    }
  };

  return (
    <Card className="overflow-hidden">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Recent Entries
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {entries.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-400 dark:text-slate-500">
            No entries recorded yet
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {entries.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between px-4 py-3 hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800">
                    {getEntryIcon(item.type)}
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {item.title}
                      </span>
                      {item.is_estimate && <EstimateBadge />}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {formatTimestamp(item.measured_at)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <span className="tabular-nums font-semibold text-sm text-slate-900 dark:text-slate-100">
                    {item.value_display}
                  </span>
                  <ProvenanceBadge source={item.source.display_name} />
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
