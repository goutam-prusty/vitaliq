'use client';

import * as React from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { CheckCircle2, AlertTriangle, ShieldAlert, CircleSlash, Radio } from 'lucide-react';
import type { SourceFreshnessItem } from './dashboard-types';

export interface DataFreshnessCardProps {
  freshness: SourceFreshnessItem[];
}

export function DataFreshnessCard({ freshness }: DataFreshnessCardProps) {
  const formatTimestamp = (val: string | null) => {
    if (!val) return null;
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

  const renderStatus = (item: SourceFreshnessItem) => {
    switch (item.status) {
      case 'synced':
        return (
          <div className="flex items-center gap-1.5">
            <Badge
              variant="secondary"
              className="gap-1 text-[11px] font-normal py-0 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border-transparent"
            >
              <CheckCircle2
                className="h-3 w-3 text-emerald-600 dark:text-emerald-400"
                aria-hidden="true"
              />
              <span>Synced</span>
            </Badge>
          </div>
        );
      case 'connected_no_sync':
        return (
          <div className="flex items-center gap-1.5">
            <Badge variant="amber" className="gap-1 text-[11px] font-normal py-0">
              <AlertTriangle
                className="h-3 w-3 text-amber-600 dark:text-amber-400"
                aria-hidden="true"
              />
              <span>Connected · No sync yet</span>
            </Badge>
          </div>
        );
      case 'permission_revoked':
        return (
          <div className="flex items-center gap-1.5">
            <Badge
              variant="secondary"
              className="gap-1 text-[11px] font-normal py-0 bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border-transparent"
            >
              <ShieldAlert
                className="h-3 w-3 text-rose-600 dark:text-rose-400"
                aria-hidden="true"
              />
              <span>Permission revoked</span>
            </Badge>
          </div>
        );
      case 'active':
        return (
          <div className="flex items-center gap-1.5">
            <Badge variant="blue" className="gap-1 text-[11px] font-normal py-0">
              <Radio className="h-3 w-3 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>Active</span>
            </Badge>
          </div>
        );
      case 'never_connected':
      default:
        return (
          <div className="flex items-center gap-1.5">
            <Badge variant="outline" className="gap-1 text-[11px] font-normal py-0 text-slate-400">
              <CircleSlash className="h-3 w-3 text-slate-400" aria-hidden="true" />
              <span>Never connected</span>
            </Badge>
          </div>
        );
    }
  };

  return (
    <Card className="overflow-hidden">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Data Freshness & Source Status
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {freshness.map((item) => {
            const formattedTime = formatTimestamp(item.last_sync_at);
            return (
              <div
                key={item.source}
                className="flex items-center justify-between px-4 py-3 hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition-colors"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {item.display_name}
                    </span>
                    {item.client_label && (
                      <span className="text-[11px] text-slate-400 font-mono">
                        ({item.client_label})
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {item.status === 'never_connected'
                      ? 'No device or client connected'
                      : item.status === 'connected_no_sync'
                        ? 'Device registered; awaiting first successful data sync'
                        : item.status === 'permission_revoked'
                          ? 'Permission revoked on device'
                          : formattedTime
                            ? `Last sync: ${formattedTime}`
                            : 'Awaiting first record'}
                  </p>
                </div>

                <div>{renderStatus(item)}</div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
