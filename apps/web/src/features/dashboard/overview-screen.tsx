'use client';

import * as React from 'react';
import { OverviewCards } from './overview-cards';
import { TrendChart } from '@/components/charts/trend-chart';
import { RecentEntriesCard } from './recent-entries-card';
import { DataFreshnessCard } from './data-freshness-card';
import { DisclaimerNote } from '@/components/health';
import type { DashboardOverviewResponse } from './dashboard-types';

export interface OverviewScreenProps {
  initialOverview: DashboardOverviewResponse;
}

export function OverviewScreen({ initialOverview }: OverviewScreenProps) {
  const overview = initialOverview;

  // Construct chart series
  const weightSeries = React.useMemo(() => {
    return [
      {
        name: 'Weight',
        unit: 'kg',
        color: '#0284c7',
        data: overview.trends.weight.map((p) => ({ date: p.date, value: p.weight_kg })),
      },
      {
        name: 'BMI (Calculated)',
        unit: 'kg/m²',
        color: '#8b5cf6',
        data: overview.trends.weight.map((p) => ({ date: p.date, value: p.bmi })),
      },
    ];
  }, [overview.trends.weight]);

  const bpSeries = React.useMemo(() => {
    return [
      {
        name: 'Systolic',
        unit: 'mmHg',
        color: '#e11d48',
        data: overview.trends.blood_pressure.map((p) => ({ date: p.date, value: p.systolic_mmhg })),
      },
      {
        name: 'Diastolic',
        unit: 'mmHg',
        color: '#0284c7',
        data: overview.trends.blood_pressure.map((p) => ({
          date: p.date,
          value: p.diastolic_mmhg,
        })),
      },
      {
        name: 'Pulse',
        unit: 'bpm',
        color: '#0d9488',
        data: overview.trends.blood_pressure.map((p) => ({ date: p.date, value: p.pulse_bpm })),
      },
    ];
  }, [overview.trends.blood_pressure]);

  const glucoseSeries = React.useMemo(() => {
    return [
      {
        name: 'Glucose',
        unit: 'mg/dL',
        color: '#0d9488',
        data: overview.trends.glucose.map((p) => ({ date: p.date, value: p.value })),
      },
    ];
  }, [overview.trends.glucose]);

  const restingHrSeries = React.useMemo(() => {
    return [
      {
        name: 'Resting HR',
        unit: 'bpm',
        color: '#e11d48',
        data: overview.trends.resting_heart_rate.map((p) => ({ date: p.date, value: p.value })),
      },
    ];
  }, [overview.trends.resting_heart_rate]);

  const heartRateSeries = React.useMemo(() => {
    return [
      {
        name: 'Heart Rate',
        unit: 'bpm',
        color: '#f43f5e',
        data: (overview.trends.heart_rate ?? []).map((p) => ({ date: p.date, value: p.value })),
      },
    ];
  }, [overview.trends.heart_rate]);

  const stepsSeries = React.useMemo(() => {
    return [
      {
        name: 'Steps',
        unit: 'steps',
        color: '#0284c7',
        data: overview.trends.steps.map((p) => ({ date: p.date, value: p.value })),
      },
    ];
  }, [overview.trends.steps]);

  const sleepSeries = React.useMemo(() => {
    return [
      {
        name: 'Sleep Duration',
        unit: 'min',
        color: '#6366f1',
        data: overview.trends.sleep.map((p) => ({ date: p.date, value: p.value })),
      },
    ];
  }, [overview.trends.sleep]);

  // FR-DASH-3 Optional Trend Series (render-if-present)
  const hasHrvData = React.useMemo(
    () => (overview.trends.hrv ?? []).some((p) => p.value !== null),
    [overview.trends.hrv],
  );
  const hrvSeries = React.useMemo(
    () => [
      {
        name: 'HRV (RMSSD)',
        unit: 'ms',
        color: '#8b5cf6',
        data: (overview.trends.hrv ?? []).map((p) => ({ date: p.date, value: p.value })),
      },
    ],
    [overview.trends.hrv],
  );

  const hasDistanceData = React.useMemo(
    () => (overview.trends.distance ?? []).some((p) => p.value !== null),
    [overview.trends.distance],
  );
  const distanceSeries = React.useMemo(
    () => [
      {
        name: 'Distance',
        unit: 'm',
        color: '#0284c7',
        data: (overview.trends.distance ?? []).map((p) => ({ date: p.date, value: p.value })),
      },
    ],
    [overview.trends.distance],
  );

  const hasFloorsData = React.useMemo(
    () => (overview.trends.floors ?? []).some((p) => p.value !== null),
    [overview.trends.floors],
  );
  const floorsSeries = React.useMemo(
    () => [
      {
        name: 'Floors Climbed',
        unit: 'floors',
        color: '#d97706',
        data: (overview.trends.floors ?? []).map((p) => ({ date: p.date, value: p.value })),
      },
    ],
    [overview.trends.floors],
  );

  const hasSleepStagesData = React.useMemo(
    () =>
      (overview.trends.sleep_stages ?? []).some(
        (p) =>
          p.deep_minutes !== null ||
          p.rem_minutes !== null ||
          p.light_minutes !== null ||
          p.awake_minutes !== null,
      ),
    [overview.trends.sleep_stages],
  );
  const sleepStagesSeries = React.useMemo(
    () => [
      {
        name: 'Deep',
        unit: 'min',
        color: '#4338ca',
        data: (overview.trends.sleep_stages ?? []).map((p) => ({
          date: p.date,
          value: p.deep_minutes,
        })),
      },
      {
        name: 'REM',
        unit: 'min',
        color: '#0ea5e9',
        data: (overview.trends.sleep_stages ?? []).map((p) => ({
          date: p.date,
          value: p.rem_minutes,
        })),
      },
      {
        name: 'Light',
        unit: 'min',
        color: '#6366f1',
        data: (overview.trends.sleep_stages ?? []).map((p) => ({
          date: p.date,
          value: p.light_minutes,
        })),
      },
      {
        name: 'Awake',
        unit: 'min',
        color: '#f59e0b',
        data: (overview.trends.sleep_stages ?? []).map((p) => ({
          date: p.date,
          value: p.awake_minutes,
        })),
      },
    ],
    [overview.trends.sleep_stages],
  );

  const hasExerciseData = React.useMemo(
    () =>
      (overview.trends.exercise ?? []).some(
        (p) => p.duration_minutes !== null || p.calories_kcal !== null,
      ),
    [overview.trends.exercise],
  );
  const exerciseSeries = React.useMemo(
    () => [
      {
        name: 'Duration',
        unit: 'min',
        color: '#0d9488',
        data: (overview.trends.exercise ?? []).map((p) => ({
          date: p.date,
          value: p.duration_minutes,
        })),
      },
      {
        name: 'Calories',
        unit: 'kcal',
        color: '#e11d48',
        data: (overview.trends.exercise ?? []).map((p) => ({
          date: p.date,
          value: p.calories_kcal,
        })),
      },
    ],
    [overview.trends.exercise],
  );

  const hasSpo2Data = React.useMemo(
    () => (overview.trends.spo2 ?? []).some((p) => p.value !== null),
    [overview.trends.spo2],
  );
  const spo2Series = React.useMemo(
    () => [
      {
        name: 'SpO2',
        unit: '%',
        color: '#0284c7',
        data: (overview.trends.spo2 ?? []).map((p) => ({ date: p.date, value: p.value })),
      },
    ],
    [overview.trends.spo2],
  );

  return (
    <div className="space-y-8">
      {/* Top Header */}
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Personal Health Overview
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Showing records for{' '}
            <span className="font-medium text-slate-700 dark:text-slate-300 font-mono text-xs">
              {overview.time_window.from_date} to {overview.time_window.to_date}
            </span>{' '}
            ({overview.time_window.timezone})
            {overview.time_window.comparison_enabled && (
              <span className="ml-1 text-xs text-sky-600 dark:text-sky-400">
                · Comparing with previous {overview.time_window.previous_from_date} to{' '}
                {overview.time_window.previous_to_date}
              </span>
            )}
          </p>
        </div>
      </div>

      {/* 1. Metric Overview Cards (§4.1 default order) */}
      <section aria-label="Overview Metric Cards">
        <OverviewCards cards={overview.cards} />
      </section>

      {/* 2. Gap-Aware Trends & Charts */}
      <section aria-label="Health Metric Trends" className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Trends & Patterns
        </h2>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <TrendChart
            title="Blood Pressure & Pulse"
            description="Daily systolic, diastolic, and pulse with missing days preserved as gaps"
            series={bpSeries}
            defaultUnit="mmHg"
          />

          <TrendChart
            title="Weight & Calculated BMI"
            description="Historical weight in kg and historically correct calculated BMI"
            series={weightSeries}
            defaultUnit="kg"
          />

          <TrendChart
            title="Blood Glucose"
            description="Daily average blood glucose concentration"
            series={glucoseSeries}
            defaultUnit="mg/dL"
          />

          <TrendChart
            title="Resting Heart Rate"
            description="Resting heart rate in beats per minute"
            series={restingHrSeries}
            defaultUnit="bpm"
          />

          <TrendChart
            title="Heart Rate"
            description="Heart rate in beats per minute"
            series={heartRateSeries}
            defaultUnit="bpm"
          />

          <TrendChart
            title="Daily Steps"
            description="Daily step count observations with gaps for absent days"
            series={stepsSeries}
            defaultUnit="steps"
          />

          <TrendChart
            title="Sleep Duration"
            description="Nightly total sleep duration in minutes"
            series={sleepSeries}
            defaultUnit="min"
          />

          {hasHrvData && (
            <TrendChart
              title="Heart Rate Variability (HRV)"
              description="Daily HRV (RMSSD) in milliseconds with missing days preserved as gaps"
              series={hrvSeries}
              defaultUnit="ms"
            />
          )}

          {hasDistanceData && (
            <TrendChart
              title="Distance"
              description="Daily distance covered in meters with missing days preserved as gaps"
              series={distanceSeries}
              defaultUnit="m"
            />
          )}

          {hasFloorsData && (
            <TrendChart
              title="Floors Climbed"
              description="Daily floors climbed with missing days preserved as gaps"
              series={floorsSeries}
              defaultUnit="floors"
            />
          )}

          {hasSleepStagesData && (
            <TrendChart
              title="Sleep Stages"
              description="Nightly sleep stage breakdown in minutes with missing days preserved as gaps"
              series={sleepStagesSeries}
              defaultUnit="min"
            />
          )}

          {hasExerciseData && (
            <TrendChart
              title="Exercise Duration & Calories"
              description="Daily active exercise duration and calories burned"
              series={exerciseSeries}
              defaultUnit="min"
            />
          )}

          {hasSpo2Data && (
            <TrendChart
              title="Blood Oxygen (SpO2)"
              description="Daily SpO2 percentage with missing days preserved as gaps"
              series={spo2Series}
              defaultUnit="%"
            />
          )}
        </div>
      </section>

      {/* 3. Bottom Sections: Recent Entries and Data Freshness (§4.1) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section aria-label="Recent Entries">
          <RecentEntriesCard entries={overview.recent_entries} />
        </section>

        <section aria-label="Data Freshness">
          <DataFreshnessCard freshness={overview.data_freshness} />
        </section>
      </div>

      {/* Medical Disclaimer */}
      <DisclaimerNote />
    </div>
  );
}
