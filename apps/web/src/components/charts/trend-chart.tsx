'use client';

import * as React from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Table as TableIcon, LineChart as ChartIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface TrendSeriesItem {
  name: string;
  color?: string; // CSS hex or hsl string
  unit?: string;
  data: Array<{ date: string; value: number | null }>;
}

export interface TrendChartProps {
  title: string;
  description?: string;
  series: TrendSeriesItem[];
  defaultUnit?: string;
  className?: string;
}

const DEFAULT_COLORS = ['#0284c7', '#0d9488', '#e11d48', '#8b5cf6', '#d97706'];

export function TrendChart({
  title,
  description,
  series,
  defaultUnit = '',
  className,
}: TrendChartProps) {
  const [viewMode, setViewMode] = React.useState<'chart' | 'table'>('chart');
  const [hoveredPoint, setHoveredPoint] = React.useState<{
    date: string;
    seriesName: string;
    value: number;
    unit?: string;
    x: number;
    y: number;
  } | null>(null);

  // Extract all unique dates in ascending order
  const allDates = React.useMemo(() => {
    const set = new Set<string>();
    for (const s of series) {
      for (const pt of s.data) {
        set.add(pt.date);
      }
    }
    return Array.from(set).sort();
  }, [series]);

  // Determine Y-axis min and max across all numeric non-null values
  const { yMin, yMax, hasAnyData } = React.useMemo(() => {
    let min = Infinity;
    let max = -Infinity;
    let count = 0;

    for (const s of series) {
      for (const pt of s.data) {
        if (pt.value !== null && !isNaN(pt.value)) {
          min = Math.min(min, pt.value);
          max = Math.max(max, pt.value);
          count++;
        }
      }
    }

    if (count === 0) {
      return { yMin: 0, yMax: 100, hasAnyData: false };
    }

    // Add padding to range
    const span = max - min;
    const padding = span > 0 ? span * 0.15 : Math.max(1, Math.abs(max) * 0.1);
    const calculatedMin = Math.floor((min - padding) * 10) / 10;
    const calculatedMax = Math.ceil((max + padding) * 10) / 10;

    return {
      yMin: calculatedMin,
      yMax: calculatedMax,
      hasAnyData: true,
    };
  }, [series]);

  const yRange = yMax - yMin || 1;

  // Chart dimensions
  const width = 640;
  const height = 240;
  const paddingLeft = 50;
  const paddingRight = 20;
  const paddingTop = 25;
  const paddingBottom = 40;
  const plotWidth = width - paddingLeft - paddingRight;
  const plotHeight = height - paddingTop - paddingBottom;

  const dateCount = allDates.length;

  const getX = React.useCallback(
    (index: number) => {
      if (dateCount <= 1) return paddingLeft + plotWidth / 2;
      return paddingLeft + (index / (dateCount - 1)) * plotWidth;
    },
    [dateCount, paddingLeft, plotWidth],
  );

  const getY = React.useCallback(
    (val: number) => {
      const clamped = Math.max(yMin, Math.min(yMax, val));
      return paddingTop + plotHeight - ((clamped - yMin) / yRange) * plotHeight;
    },
    [paddingTop, plotHeight, yMin, yMax, yRange],
  );

  // Build segmented paths for each series to strictly preserve missing days as gaps
  const seriesPaths = React.useMemo(() => {
    return series.map((s, sIdx) => {
      const color = s.color || DEFAULT_COLORS[sIdx % DEFAULT_COLORS.length]!;
      const unit = s.unit || defaultUnit;

      const dateMap = new Map(s.data.map((d) => [d.date, d.value]));
      const segments: Array<Array<{ x: number; y: number; value: number; date: string }>> = [];
      let currentSegment: Array<{ x: number; y: number; value: number; date: string }> = [];

      allDates.forEach((date, i) => {
        const val = dateMap.get(date);
        if (val !== undefined && val !== null && !isNaN(val)) {
          const pt = {
            x: getX(i),
            y: getY(val),
            value: val,
            date,
          };
          currentSegment.push(pt);
        } else {
          if (currentSegment.length > 0) {
            segments.push(currentSegment);
            currentSegment = [];
          }
        }
      });

      if (currentSegment.length > 0) {
        segments.push(currentSegment);
      }

      return {
        name: s.name,
        color,
        unit,
        segments,
      };
    });
  }, [series, allDates, defaultUnit, getX, getY]);

  // Y-axis tick values (4 evenly spaced intervals)
  const yTicks = React.useMemo(() => {
    const ticks = [];
    const step = yRange / 3;
    for (let i = 0; i <= 3; i++) {
      const val = Math.round((yMin + step * i) * 10) / 10;
      ticks.push({
        value: val,
        y: getY(val),
      });
    }
    return ticks;
  }, [yMin, yRange, getY]);

  // X-axis label indices (at start, middle, and end)
  const xLabels = React.useMemo(() => {
    if (dateCount === 0) return [];
    if (dateCount <= 4) {
      return allDates.map((d, i) => ({ date: d, x: getX(i) }));
    }
    const step = Math.floor((dateCount - 1) / 3);
    const indices = [0, step, step * 2, dateCount - 1];
    return Array.from(new Set(indices)).map((idx) => ({
      date: allDates[idx]!,
      x: getX(idx),
    }));
  }, [allDates, dateCount, getX]);

  return (
    <Card
      data-testid={`trend-chart-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
      className={cn('overflow-hidden', className)}
    >
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <div>
          <CardTitle className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {title}
          </CardTitle>
          {description && (
            <CardDescription className="text-xs text-slate-500 dark:text-slate-400">
              {description}
            </CardDescription>
          )}
        </div>
        <div className="flex items-center gap-2">
          {/* Series legend when multiple series present */}
          {series.length > 1 && (
            <div className="hidden sm:flex items-center gap-3 text-xs mr-2">
              {seriesPaths.map((sp) => (
                <div key={sp.name} className="flex items-center gap-1.5">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: sp.color }}
                    aria-hidden="true"
                  />
                  <span className="text-slate-600 dark:text-slate-400">{sp.name}</span>
                </div>
              ))}
            </div>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={() => setViewMode(viewMode === 'chart' ? 'table' : 'chart')}
            className="h-8 text-xs gap-1.5"
          >
            {viewMode === 'chart' ? (
              <>
                <TableIcon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>View as table</span>
              </>
            ) : (
              <>
                <ChartIcon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>View as chart</span>
              </>
            )}
          </Button>
        </div>
      </CardHeader>

      <CardContent>
        {!hasAnyData ? (
          <div className="flex h-52 flex-col items-center justify-center text-center p-4 text-slate-400 dark:text-slate-500">
            <p className="text-sm font-medium">No readings recorded in this date range</p>
            <p className="text-xs mt-1">Days without recordings are not zero-filled.</p>
          </div>
        ) : viewMode === 'chart' ? (
          <div className="relative w-full overflow-hidden">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="w-full h-auto overflow-visible select-none"
              role="img"
              aria-label={`${title} trend chart showing daily records with gaps for absent days`}
            >
              {/* Background Grid Lines & Y-ticks */}
              {yTicks.map((tick, i) => (
                <g key={i}>
                  <line
                    x1={paddingLeft}
                    y1={tick.y}
                    x2={width - paddingRight}
                    y2={tick.y}
                    stroke="currentColor"
                    className="text-slate-200 dark:text-slate-800"
                    strokeDasharray="3 3"
                    strokeWidth={1}
                  />
                  <text
                    x={paddingLeft - 8}
                    y={tick.y + 4}
                    textAnchor="end"
                    className="fill-slate-500 text-[10px] tabular-nums font-mono"
                  >
                    {tick.value}
                  </text>
                </g>
              ))}

              {/* X-axis labels */}
              {xLabels.map((xl, i) => (
                <text
                  key={i}
                  x={xl.x}
                  y={height - 12}
                  textAnchor="middle"
                  className="fill-slate-500 text-[10px] font-mono"
                >
                  {xl.date}
                </text>
              ))}

              {/* Series lines and points: gaps preserved as distinct segment breaks */}
              {seriesPaths.map((sp) => (
                <g key={sp.name}>
                  {sp.segments.map((seg, segIdx) => {
                    if (seg.length === 1) {
                      // Isolated single reading
                      const pt = seg[0]!;
                      return (
                        <circle
                          key={`single-${segIdx}`}
                          cx={pt.x}
                          cy={pt.y}
                          r={4}
                          fill={sp.color}
                          stroke="#ffffff"
                          strokeWidth={1.5}
                          aria-label={`${sp.name}: ${pt.value} ${sp.unit} on ${pt.date}`}
                          onMouseEnter={() =>
                            setHoveredPoint({
                              date: pt.date,
                              seriesName: sp.name,
                              value: pt.value,
                              unit: sp.unit,
                              x: pt.x,
                              y: pt.y,
                            })
                          }
                          onMouseLeave={() => setHoveredPoint(null)}
                          className="cursor-pointer transition-transform hover:scale-125"
                        >
                          <title>{`${sp.name}: ${pt.value} ${sp.unit} on ${pt.date}`}</title>
                        </circle>
                      );
                    }

                    const pathD = seg
                      .map((pt, pIdx) => (pIdx === 0 ? `M ${pt.x} ${pt.y}` : `L ${pt.x} ${pt.y}`))
                      .join(' ');

                    return (
                      <g key={`seg-${segIdx}`}>
                        <path
                          d={pathD}
                          fill="none"
                          stroke={sp.color}
                          strokeWidth={2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        {seg.map((pt, pIdx) => (
                          <circle
                            key={`pt-${segIdx}-${pIdx}`}
                            cx={pt.x}
                            cy={pt.y}
                            r={3.5}
                            fill={sp.color}
                            stroke="#ffffff"
                            strokeWidth={1.5}
                            aria-label={`${sp.name}: ${pt.value} ${sp.unit} on ${pt.date}`}
                            onMouseEnter={() =>
                              setHoveredPoint({
                                date: pt.date,
                                seriesName: sp.name,
                                value: pt.value,
                                unit: sp.unit,
                                x: pt.x,
                                y: pt.y,
                              })
                            }
                            onMouseLeave={() => setHoveredPoint(null)}
                            className="cursor-pointer transition-transform hover:scale-125"
                          >
                            <title>{`${sp.name}: ${pt.value} ${sp.unit} on ${pt.date}`}</title>
                          </circle>
                        ))}
                      </g>
                    );
                  })}
                </g>
              ))}

              {/* Hover Tooltip Overlay */}
              {hoveredPoint && (
                <g pointerEvents="none">
                  <circle
                    cx={hoveredPoint.x}
                    cy={hoveredPoint.y}
                    r={6}
                    fill="none"
                    stroke="#0284c7"
                    strokeWidth={2}
                  />
                  <rect
                    x={Math.min(width - 120, Math.max(10, hoveredPoint.x - 55))}
                    y={Math.max(5, hoveredPoint.y - 38)}
                    width={110}
                    height={30}
                    rx={4}
                    fill="#0f172a"
                    fillOpacity={0.9}
                  />
                  <text
                    x={Math.min(width - 120, Math.max(10, hoveredPoint.x - 55)) + 55}
                    y={Math.max(5, hoveredPoint.y - 38) + 14}
                    textAnchor="middle"
                    fill="#ffffff"
                    className="text-[10px] font-sans font-medium"
                  >
                    {hoveredPoint.date}
                  </text>
                  <text
                    x={Math.min(width - 120, Math.max(10, hoveredPoint.x - 55)) + 55}
                    y={Math.max(5, hoveredPoint.y - 38) + 25}
                    textAnchor="middle"
                    fill="#38bdf8"
                    className="text-[10px] font-mono tabular-nums font-semibold"
                  >
                    {hoveredPoint.value} {hoveredPoint.unit}
                  </text>
                </g>
              )}
            </svg>
          </div>
        ) : (
          /* Accessible Semantic Table Fallback */
          <div className="overflow-x-auto max-h-72">
            <table
              className="w-full text-xs text-left text-slate-700 dark:text-slate-300 border-collapse"
              aria-label={`${title} tabular fallback view`}
            >
              <thead className="text-[11px] uppercase bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Date
                  </th>
                  {series.map((s) => (
                    <th key={s.name} scope="col" className="px-3 py-2 font-medium text-right">
                      {s.name} {s.unit ? `(${s.unit})` : defaultUnit ? `(${defaultUnit})` : ''}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                {allDates.map((d) => (
                  <tr key={d} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/50">
                    <td className="px-3 py-1.5 font-sans font-medium">{d}</td>
                    {series.map((s) => {
                      const entry = s.data.find((pt) => pt.date === d);
                      const hasVal = entry && entry.value !== null && !isNaN(entry.value);
                      return (
                        <td key={s.name} className="px-3 py-1.5 text-right tabular-nums">
                          {hasVal ? (
                            <span>{entry.value}</span>
                          ) : (
                            <span
                              className="text-slate-400 dark:text-slate-600"
                              aria-label="No data"
                            >
                              —
                            </span>
                          )}
                        </td>
                      );
                    })}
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
