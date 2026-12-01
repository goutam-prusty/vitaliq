import { Metadata } from 'next';
import { headers } from 'next/headers';
import { resolveAuthContext } from '@/server/auth';
import { getDashboardOverview } from '@/server/modules/dashboard/dashboard.service';
import { db } from '@/server/db';
import { OverviewScreen } from '@/features/dashboard/overview-screen';
import type { DashboardOverviewQuery } from '@vitaliq/contracts';

export const metadata: Metadata = {
  title: 'Overview — Vitaliq',
  description: 'Personal Health Intelligence Platform Overview',
};

interface OverviewPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default async function OverviewPage(props: OverviewPageProps) {
  const headersList = await headers();
  const { workspace } = await resolveAuthContext(headersList);

  const rawParams = props.searchParams ? await props.searchParams : {};
  const getParam = (key: string): string | undefined => {
    const val = rawParams[key];
    if (Array.isArray(val)) return val[0];
    return val;
  };

  const query: DashboardOverviewQuery = {
    range: getParam('range') as any,
    from: getParam('from'),
    to: getParam('to'),
    compare: getParam('compare') === 'true' || getParam('compare') === '1',
  };

  const initialOverview = await getDashboardOverview(db, workspace.id, query);

  return <OverviewScreen initialOverview={initialOverview} />;
}
