'use client';

import * as React from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Table, LineChart as ChartIcon } from 'lucide-react';
import { formatMeasurementDateTime } from '@/lib/timezone';
import type { BloodPressureResponse } from './bp-types';

export interface BpChartProps {
  readings: BloodPressureResponse[];
}

export function BpChart({ readings }: BpChartProps) {
  const [viewMode, setViewMode] = React.useState<'chart' | 'table'>('chart');
  const [showPulse, setShowPulse] = React.useState<boolean>(true);

  // Chronological sort (oldest to newest) for chart timeline
  const chronological = React.useMemo(() => {
    return [...readings].sort(
      (a, b) => new Date(a.measured_at).getTime() - new Date(b.measured_at).getTime(),
    );
  }, [readings]);

  if (chronological.length === 0) {
    return null;
  }

  // Calculate chart boundaries
  const allSystolic = chronological.map((r) => r.systolic_mmhg);
  const allDiastolic = chronological.map((r) => r.diastolic_mmhg);
  const allPulses = chronological.map((r) => r.pulse_bpm).filter((p): p is number => p !== null);

  const minVal = Math.min(
    ...allDiastolic,
    showPulse && allPulses.length > 0 ? Math.min(...allPulses) : 999,
  );
  const maxVal = Math.max(
    ...allSystolic,
    showPulse && allPulses.length > 0 ? Math.max(...allPulses) : 0,
  );

  const yMin = Math.max(30, Math.floor((minVal - 10) / 10) * 10);
  const yMax = Math.min(260, Math.ceil((maxVal + 10) / 10) * 10);
  const yRange = yMax - yMin || 1;

  // Chart dimensions
  const width = 640;
  const height = 240;
  const paddingLeft = 40;
  const paddingRight = 20;
  const paddingTop = 20;
  const paddingBottom = 35;
  const plotWidth = width - paddingLeft - paddingRight;
  const plotHeight = height - paddingTop - paddingBottom;

  const count = chronological.length;

  const getX = (index: number) => {
    if (count <= 1) return paddingLeft + plotWidth / 2;
    return paddingLeft + (index / (count - 1)) * plotWidth;
  };

  const getY = (val: number) => {
    const clamped = Math.max(yMin, Math.min(yMax, val));
    return paddingTop + plotHeight - ((clamped - yMin) / yRange) * plotHeight;
  };

  // Generate paths
  const sysPoints = chronological.map((r, i) => `${getX(i)},${getY(r.systolic_mmhg)}`).join(' ');
  const diaPoints = chronological.map((r, i) => `${getX(i)},${getY(r.diastolic_mmhg)}`).join(' ');

  const pulseReadingsWithIndex = chronological
    .map((r, i) => ({ reading: r, index: i }))
    .filter((item) => item.reading.pulse_bpm !== null);

  const pulsePoints = pulseReadingsWithIndex
    .map((item) => `${getX(item.index)},${getY(item.reading.pulse_bpm!)}`)
    .join(' ');

  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <div>
          <CardTitle className="text-base font-semibold">Blood Pressure Trend</CardTitle>
          <CardDescription>
            Paired systolic and diastolic trend across {count}{' '}
            {count === 1 ? 'recorded reading' : 'recorded readings'}.
          </CardDescription>
        </div>

        <div className="flex items-center gap-2">
          {viewMode === 'chart' && (
            <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={showPulse}
                onChange={(e) => setShowPulse(e.target.checked)}
                className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
              />
              <span>Include Pulse</span>
            </label>
          )}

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
        </div>
      </CardHeader>

      <CardContent>
        {viewMode === 'chart' ? (
          <div>
            <div className="flex items-center gap-4 text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-sky-600" aria-hidden="true" />
                <span>Systolic (mmHg)</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-indigo-600" aria-hidden="true" />
                <span>Diastolic (mmHg)</span>
              </span>
              {showPulse && (
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-500" aria-hidden="true" />
                  <span>Pulse (bpm)</span>
                </span>
              )}
            </div>

            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${width} ${height}`}
                className="w-full h-auto min-w-[500px]"
                role="img"
                aria-label="Paired blood pressure line chart showing systolic and diastolic readings over time."
              >
                {/* Horizontal grid lines */}
                {[yMin, Math.round((yMin + yMax) / 2), yMax].map((tick) => {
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

                {/* Systolic Line */}
                <polyline
                  fill="none"
                  stroke="#0284c7"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={sysPoints}
                />

                {/* Diastolic Line */}
                <polyline
                  fill="none"
                  stroke="#4f46e5"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={diaPoints}
                />

                {/* Pulse Line */}
                {showPulse && pulsePoints && (
                  <polyline
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth="1.8"
                    strokeDasharray="4 2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={pulsePoints}
                  />
                )}

                {/* Data Points */}
                {chronological.map((r, i) => {
                  const cx = getX(i);
                  const cySys = getY(r.systolic_mmhg);
                  const cyDia = getY(r.diastolic_mmhg);
                  const timeLabel = formatMeasurementDateTime(
                    r.measured_at,
                    r.tz_offset_minutes,
                    r.tz_id,
                  );

                  return (
                    <g key={r.id}>
                      {/* Systolic Dot */}
                      <circle
                        cx={cx}
                        cy={cySys}
                        r="4"
                        fill="#0284c7"
                        stroke="#ffffff"
                        strokeWidth="1.5"
                      >
                        <title>{`Systolic: ${r.systolic_mmhg} mmHg · ${timeLabel}`}</title>
                      </circle>

                      {/* Diastolic Dot */}
                      <circle
                        cx={cx}
                        cy={cyDia}
                        r="4"
                        fill="#4f46e5"
                        stroke="#ffffff"
                        strokeWidth="1.5"
                      >
                        <title>{`Diastolic: ${r.diastolic_mmhg} mmHg · ${timeLabel}`}</title>
                      </circle>

                      {/* Pulse Dot */}
                      {showPulse && r.pulse_bpm !== null && (
                        <circle
                          cx={cx}
                          cy={getY(r.pulse_bpm)}
                          r="3"
                          fill="#f59e0b"
                          stroke="#ffffff"
                          strokeWidth="1"
                        >
                          <title>{`Pulse: ${r.pulse_bpm} bpm · ${timeLabel}`}</title>
                        </circle>
                      )}

                      {/* Date label at bottom for first, middle, last */}
                      {(i === 0 ||
                        i === count - 1 ||
                        (count > 4 && i === Math.floor(count / 2))) && (
                        <text
                          x={cx}
                          y={height - 8}
                          textAnchor="middle"
                          fontSize="10"
                          fill="#64748b"
                        >
                          {r.local_date}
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
              aria-label="Table of blood pressure measurements"
            >
              <caption className="sr-only">
                Historical record of blood pressure measurements including date, systolic,
                diastolic, pulse, arm, and position.
              </caption>
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <th scope="col" className="py-2 pr-3 font-semibold">
                    Date & Time
                  </th>
                  <th scope="col" className="py-2 px-3 font-semibold">
                    Systolic (mmHg)
                  </th>
                  <th scope="col" className="py-2 px-3 font-semibold">
                    Diastolic (mmHg)
                  </th>
                  <th scope="col" className="py-2 px-3 font-semibold">
                    Pulse (bpm)
                  </th>
                  <th scope="col" className="py-2 px-3 font-semibold">
                    Arm / Position
                  </th>
                  <th scope="col" className="py-2 pl-3 font-semibold">
                    Session
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {chronological.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/50">
                    <td className="py-2 pr-3 font-medium text-slate-800 dark:text-slate-200">
                      {formatMeasurementDateTime(r.measured_at, r.tz_offset_minutes, r.tz_id)}
                    </td>
                    <td className="py-2 px-3 font-mono font-bold text-slate-900 dark:text-slate-100">
                      {r.systolic_mmhg}
                    </td>
                    <td className="py-2 px-3 font-mono font-bold text-slate-900 dark:text-slate-100">
                      {r.diastolic_mmhg}
                    </td>
                    <td className="py-2 px-3 font-mono">
                      {r.pulse_bpm !== null ? (
                        r.pulse_bpm
                      ) : (
                        <span className="text-slate-400" title="No data">
                          —
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 capitalize text-slate-600 dark:text-slate-400">
                      {r.arm} / {r.body_position}
                    </td>
                    <td className="py-2 pl-3 text-slate-500 font-mono text-[11px]">
                      {r.session_id ? `Index #${r.session_index ?? 1}` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
