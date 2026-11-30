import { Metadata } from 'next';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { MetricCard, EmptyState } from '@/components/health';
import { Activity, Heart, Scale, Droplet } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Overview — Vitaliq',
  description: 'Personal Health Intelligence Platform Overview',
};

export default function OverviewPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Personal Health Overview
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Unified view of your health metrics, device syncs, and manual recordings.
        </p>
      </div>

      {/* Metric Cards Shell Display Preview */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          title="Blood Pressure"
          value={null}
          unit="mmHg"
          secondaryText="Awaiting first log"
        />
        <MetricCard title="Glucose" value={null} unit="mg/dL" secondaryText="Awaiting first log" />
        <MetricCard title="Weight" value={null} unit="kg" secondaryText="Awaiting scale or log" />
        <MetricCard
          title="Resting Heart Rate"
          value={null}
          unit="bpm"
          secondaryText="Awaiting device sync"
        />
      </div>

      <EmptyState
        title="Welcome to your Vitaliq Shell"
        description="The web foundation is initialized. Data collection, manual logging (T-011), and dashboard trend read models (T-012) will populate this overview once enabled."
        icon={<Activity className="h-6 w-6 text-sky-600" aria-hidden="true" />}
      />
    </div>
  );
}
