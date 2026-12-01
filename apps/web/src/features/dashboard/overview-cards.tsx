'use client';

import * as React from 'react';
import { MetricCard } from '@/components/health';
import type { DashboardOverviewResponse } from './dashboard-types';

export interface OverviewCardsProps {
  cards: DashboardOverviewResponse['cards'];
}

export function OverviewCards({ cards }: OverviewCardsProps) {
  const {
    weight_and_bmi,
    body_composition,
    blood_pressure,
    glucose,
    resting_heart_rate,
    steps,
    sleep,
    exercise,
    spo2,
    nutrition,
  } = cards;

  // Build card descriptor list in specified default order (§4.1)
  const cardDescriptors = [
    // 1. Weight and BMI
    {
      id: 'weight_and_bmi',
      title: 'Weight & BMI',
      availability: weight_and_bmi.availability,
      element: (
        <MetricCard
          key="weight_and_bmi"
          title="Weight & BMI"
          value={weight_and_bmi.latest_weight ? weight_and_bmi.latest_weight.value : null}
          unit={weight_and_bmi.latest_weight ? 'kg' : null}
          isEstimate={weight_and_bmi.latest_weight?.is_estimate}
          isCalculated={Boolean(weight_and_bmi.bmi?.is_calculated)}
          source={weight_and_bmi.latest_weight?.source.display_name}
          measuredAt={weight_and_bmi.latest_weight?.measured_at}
          availability={weight_and_bmi.availability}
          secondaryText={
            weight_and_bmi.bmi?.value
              ? `BMI: ${weight_and_bmi.bmi.value} kg/m² (Calculated)`
              : weight_and_bmi.latest_weight
                ? 'BMI height unavailable'
                : null
          }
          comparison={weight_and_bmi.comparison}
        />
      ),
    },

    // 2. Body fat and available composition
    {
      id: 'body_composition',
      title: 'Body Composition',
      availability: body_composition.availability,
      element: (
        <MetricCard
          key="body_composition"
          title="Body Fat"
          value={body_composition.latest?.body_fat_pct ?? null}
          unit="%"
          isEstimate={body_composition.latest?.is_estimate}
          source={body_composition.latest?.source.display_name}
          measuredAt={body_composition.latest?.measured_at}
          availability={body_composition.availability}
          secondaryText={
            body_composition.latest?.muscle_mass_kg
              ? `Muscle: ${body_composition.latest.muscle_mass_kg} kg`
              : null
          }
          comparison={body_composition.comparison}
        />
      ),
    },

    // 3. Blood pressure: latest reading and 7-day average
    {
      id: 'blood_pressure',
      title: 'Blood Pressure',
      availability: blood_pressure.availability,
      element: (
        <MetricCard
          key="blood_pressure"
          title="Blood Pressure"
          value={
            blood_pressure.latest
              ? `${blood_pressure.latest.systolic_mmhg}/${blood_pressure.latest.diastolic_mmhg}`
              : null
          }
          unit={blood_pressure.latest ? 'mmHg' : null}
          source={blood_pressure.latest?.source.display_name}
          measuredAt={blood_pressure.latest?.measured_at}
          availability={blood_pressure.availability}
          secondaryText={
            blood_pressure.seven_day_average &&
            blood_pressure.seven_day_average.average_systolic_mmhg
              ? `7-day avg: ${blood_pressure.seven_day_average.average_systolic_mmhg}/${blood_pressure.seven_day_average.average_diastolic_mmhg} (${blood_pressure.seven_day_average.reading_count} logs)`
              : blood_pressure.latest?.pulse_bpm
                ? `Pulse: ${blood_pressure.latest.pulse_bpm} bpm`
                : null
          }
          comparison={blood_pressure.comparison}
        />
      ),
    },

    // 4. Glucose: latest reading and context
    {
      id: 'glucose',
      title: 'Blood Glucose',
      availability: glucose.availability,
      element: (
        <MetricCard
          key="glucose"
          title="Glucose"
          value={glucose.latest ? glucose.latest.value_mg_dl : null}
          unit="mg/dL"
          source={glucose.latest?.source.display_name}
          measuredAt={glucose.latest?.measured_at}
          availability={glucose.availability}
          secondaryText={
            glucose.latest?.context ? `Context: ${glucose.latest.context.replace('_', ' ')}` : null
          }
          comparison={glucose.comparison}
        />
      ),
    },

    // 5. Resting heart rate
    {
      id: 'resting_heart_rate',
      title: 'Resting Heart Rate',
      availability: resting_heart_rate.availability,
      element: (
        <MetricCard
          key="resting_heart_rate"
          title="Resting Heart Rate"
          value={resting_heart_rate.latest ? resting_heart_rate.latest.value : null}
          unit="bpm"
          source={resting_heart_rate.latest?.source?.display_name}
          measuredAt={resting_heart_rate.latest?.measured_at}
          availability={resting_heart_rate.availability}
          comparison={resting_heart_rate.comparison}
        />
      ),
    },

    // 6. Steps: today versus goal
    {
      id: 'steps',
      title: 'Steps Today',
      availability: steps.availability,
      element: (
        <MetricCard
          key="steps"
          title="Steps"
          value={steps.today?.total_steps ?? null}
          unit="steps"
          source={steps.today?.source?.display_name}
          measuredAt={steps.today?.measured_at}
          availability={steps.availability}
          secondaryText={
            steps.today?.goal
              ? `Goal: ${steps.today.goal.toLocaleString()} steps`
              : 'No step goal configured'
          }
          comparison={steps.comparison}
        />
      ),
    },

    // 7. Sleep: last night
    {
      id: 'sleep',
      title: 'Sleep (Last Night)',
      availability: sleep.availability,
      element: (
        <MetricCard
          key="sleep"
          title="Sleep"
          value={
            sleep.last_night
              ? `${Math.floor(sleep.last_night.total_sleep_minutes / 60)}h ${sleep.last_night.total_sleep_minutes % 60}m`
              : null
          }
          unit={null}
          source={sleep.last_night?.source?.display_name}
          measuredAt={sleep.last_night?.end_at}
          availability={sleep.availability}
          secondaryText={
            sleep.last_night?.sleep_score ? `Score: ${sleep.last_night.sleep_score}/100` : null
          }
          comparison={sleep.comparison}
        />
      ),
    },

    // 8. Exercise
    {
      id: 'exercise',
      title: 'Exercise',
      availability: exercise.availability,
      element: (
        <MetricCard
          key="exercise"
          title="Exercise"
          value={exercise.latest ? `${Math.round(exercise.latest.duration_seconds / 60)}` : null}
          unit={exercise.latest ? 'min' : null}
          source={exercise.latest?.source?.display_name}
          measuredAt={exercise.latest?.start_at}
          availability={exercise.availability}
          secondaryText={
            exercise.latest
              ? `${exercise.latest.title || exercise.latest.exercise_type} · ${exercise.active_days_count} active days`
              : null
          }
        />
      ),
    },

    // 9. SpO2
    {
      id: 'spo2',
      title: 'Blood Oxygen (SpO2)',
      availability: spo2.availability,
      element: (
        <MetricCard
          key="spo2"
          title="SpO2"
          value={spo2.latest ? spo2.latest.value : null}
          unit="%"
          source={spo2.latest?.source?.display_name}
          measuredAt={spo2.latest?.measured_at}
          availability={spo2.availability}
        />
      ),
    },

    // 10. Nutrition today (Scheduled for T-016/T-017; always unsupported in T-012)
    {
      id: 'nutrition',
      title: 'Nutrition Today',
      availability: nutrition.availability,
      element: (
        <MetricCard
          key="nutrition"
          title="Nutrition"
          value={null}
          availability="unsupported"
          secondaryText={nutrition.status_message}
        />
      ),
    },
  ];

  const availableCards = cardDescriptors.filter((c) => c.availability === 'available');
  const unavailableCards = cardDescriptors.filter((c) => c.availability !== 'available');

  return (
    <div className="space-y-6">
      {/* Primary Available Cards Grid */}
      {availableCards.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {availableCards.map((c) => c.element)}
        </div>
      )}

      {/* Unavailable Cards Section */}
      {unavailableCards.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-900/40">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
            Not Available
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {unavailableCards.map((c) => c.element)}
          </div>
        </div>
      )}
    </div>
  );
}
