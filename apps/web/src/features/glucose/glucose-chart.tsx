'use client';

import * as React from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Table, LineChart as ChartIcon } from 'lucide-react';
import { formatMeasurementDateTime } from '@/lib/timezone';
import {
  formatGlucoseDisplayValue,
  GLUCOSE_CONTEXT_LABELS,
  type GlucoseResponse,
  type GlucoseUnit,
  type GlucoseContext,
} from './glucose-types';

export interface GlucoseChartProps {
  readings: GlucoseResponse[];
  displayUnit: GlucoseUnit;
  activeContextFilter?: GlucoseContext | 'all';
}

export function GlucoseChart({
  readings,
  displayUnit,
  activeContextFilter = 'all',
}: GlucoseChartProps) {
  const [viewMode, setViewMode] = React.useState<'chart' | 'table'>('chart');

  // Filter by context if activeContextFilter !== 'all'
  const filtered = React.useMemo(() => {
    if (activeContextFilter === 'all') return readings;
    return readings.filter((r) => r.context === activeContextFilter);
  }, [readings, activeContextFilter]);

  // Chronological sort (oldest to newest)
  const chronological = React.useMemo(() => {
    return [...filtered].sort(
      (a, b) => new Date(a.measured_at).getTime() - new Date(b.measured_at).getTime(),
    );
  }, [filtered]);

  if (chronological.length === 0) {
    return null;
  }

  // Display values mapped according to displayUnit
  const pointsData = chronological.map((r, i) => {
    const { value, unitLabel } = formatGlucoseDisplayValue(r, displayUnit);
    return {
      reading: r,
      index: i,
      value,
      unitLabel,
    };
  });

  const values = pointsData.map((p) => p.value);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);

  // Y-axis bounds
  const yMin =
    displayUnit === 'mmol_l'
      ? Math.max(1, Math.floor((minVal - 1) * 10) / 10)
      : Math.max(20, Math.floor((minVal - 15) / 10) * 10);

  const yMax =
    displayUnit === 'mmol_l'
      ? Math.ceil((maxVal + 1) * 10) / 10
      : Math.ceil((maxVal + 15) / 10) * 10;

  const yRange = yMax - yMin || 1;

  // Chart dimensions
  const width = 640;
  const height = 240;
  const paddingLeft = 45;
  const paddingRight = 20;
  const paddingTop = 20;
  const paddingBottom = 35;
  const plotWidth = width - paddingLeft - paddingRight;
  const plotHeight = height - paddingTop - paddingBottom;

  const count = pointsData.length;

  const getX = (index: number) => {
    if (count <= 1) return paddingLeft + plotWidth / 2;
    return paddingLeft + (index / (count - 1)) * plotWidth;
  };

  const getY = (val: number) => {
    const clamped = Math.max(yMin, Math.min(yMax, val));
    return paddingTop + plotHeight - ((clamped - yMin) / yRange) * plotHeight;
  };

  const polylinePoints = pointsData.map((p) => `${getX(p.index)},${getY(p.value)}`).join(' ');

  const unitLabel = displayUnit === 'mmol_l' ? 'mmol/L' : 'mg/dL';

  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <div>
          <CardTitle className="text-base font-semibold">Blood Glucose Trend</CardTitle>
          <CardDescription>
            Measured concentration in {unitLabel} across {count}{' '}
            {count === 1 ? 'reading' : 'readings'}
            {activeContextFilter !== 'all'
              ? ` (${GLUCOSE_CONTEXT_LABELS[activeContextFilter]})`
              : ''}
            .
          </CardDescription>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setViewMode(viewMode === 'chart' ? 'table' : 'chart')}
          className="h-8 gap-1.5 text-xs"
        >
          {viewMode === 'chart' ? (
            <>
              <Table className="h-3.5 w-3.5" aria-hidden="true" />
              <span>View as Table</span>
            </>
          ) : (
            <>
              <ChartIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>View as Chart</span>
            </>
          )}
        </Button>
      </CardHeader>

      <CardContent>
        {viewMode === 'chart' ? (
          <div>
            <div className="flex items-center gap-3 text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" aria-hidden="true" />
                <span>Glucose ({unitLabel})</span>
              </span>
            </div>

            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${width} ${height}`}
                className="w-full h-auto min-w-[500px]"
                role="img"
                aria-label={`Blood glucose trend line chart in ${unitLabel} over time.`}
              >
                {/* Horizontal grid lines */}
                {[yMin, Math.round(((yMin + yMax) / 2) * 10) / 10, yMax].map((tick) => {
                  const y = getY(tick);
                  return (
                    <g key={tick} className="text-slate-400">
                      <line
                        x1={paddingLeft}
                        y1={y}
                        x2={width - paddingRight}
                        y2={y}
                        stroke="currentColor"
                        strokeDasharray="3 3"
                        strokeWidth="0.5"
                        opacity="0.4"
                      />
                      <text
                        x={paddingLeft - 6}
                        y={y + 3}
                        textAnchor="end"
                        fontSize="10"
                        fill="currentColor"
                        fontFamily="monospace"
                      >
                        {tick}
                      </text>
                    </g>
                  );
                })}

                {/* Line Path */}
                <polyline
                  fill="none"
                  stroke="#059669"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={polylinePoints}
                />

                {/* Data Points */}
                {pointsData.map((p) => {
                  const cx = getX(p.index);
                  const cy = getY(p.value);
                  const timeLabel = formatMeasurementDateTime(
                    p.reading.measured_at,
                    p.reading.tz_offset_minutes,
                    p.reading.tz_id,
                  );
                  const ctxLabel = GLUCOSE_CONTEXT_LABELS[p.reading.context] || p.reading.context;

                  return (
                    <g key={p.reading.id}>
                      <circle
                        cx={cx}
                        cy={cy}
                        r="4"
                        fill="#059669"
                        stroke="#ffffff"
                        strokeWidth="1.5"
                      >
                        <title>{`Glucose: ${p.value} ${p.unitLabel} (${ctxLabel}) · ${timeLabel}`}</title>
                      </circle>

                      {/* Date label at bottom */}
                      {(p.index === 0 ||
                        p.index === count - 1 ||
                        (count > 4 && p.index === Math.floor(count / 2))) && (
                        <text
                          x={cx}
                          y={height - 8}
                          textAnchor="middle"
                          fontSize="10"
                          fill="#64748b"
                        >
                          {p.reading.local_date}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        ) : (
          /* Accessible Table Alternative */
          <div className="overflow-x-auto">
            <table
              className="w-full text-left text-xs"
              aria-label="Table of blood glucose measurements"
            >
              <caption className="sr-only">
                Historical record of blood glucose measurements including date, value, unit,
                context, and original entered values.
              </caption>
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <th scope="col" className="py-2 pr-3 font-semibold">
                    Date & Time
                  </th>
                  <th scope="col" className="py-2 px-3 font-semibold">
                    Value ({unitLabel})
                  </th>
                  <th scope="col" className="py-2 px-3 font-semibold">
                    Context
                  </th>
                  <th scope="col" className="py-2 px-3 font-semibold">
                    Original Entry
                  </th>
                  <th scope="col" className="py-2 pl-3 font-semibold">
                    Notes
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {pointsData.map((p) => {
                  const ctxLabel = GLUCOSE_CONTEXT_LABELS[p.reading.context] || p.reading.context;
                  const origUnit = p.reading.original_unit === 'mmol_l' ? 'mmol/L' : 'mg/dL';

                  return (
                    <tr key={p.reading.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/50">
                      <td className="py-2 pr-3 font-medium text-slate-800 dark:text-slate-200">
                        {formatMeasurementDateTime(
                          p.reading.measured_at,
                          p.reading.tz_offset_minutes,
                          p.reading.tz_id,
                        )}
                      </td>
                      <td className="py-2 px-3 font-mono font-bold text-slate-900 dark:text-slate-100">
                        {p.value} {p.unitLabel}
                      </td>
                      <td className="py-2 px-3 capitalize text-slate-600 dark:text-slate-400">
                        {ctxLabel}
                        {p.reading.minutes_after_meal !== null && (
                          <span className="text-slate-400 text-[11px] ml-1">
                            ({p.reading.minutes_after_meal}m)
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-400">
                        {p.reading.original_value} {origUnit}
                      </td>
                      <td className="py-2 pl-3 text-slate-500 italic truncate max-w-[180px]">
                        {p.reading.notes || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
