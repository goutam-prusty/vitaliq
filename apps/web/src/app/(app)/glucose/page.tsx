import { Metadata } from 'next';
import { headers } from 'next/headers';
import { resolveAuthContext } from '@/server/auth';
import { listGlucoseReadings } from '@/server/modules/glucose/glucose.service';
import { listDevices } from '@/server/modules/devices/devices.service';
import { getProfileWithLatestVersion } from '@/server/modules/profile/profile.service';
import { db } from '@/server/db';
import { GlucoseScreen } from '@/features/glucose/glucose-screen';

export const metadata: Metadata = {
  title: 'Blood Glucose — Vitaliq',
  description: 'Blood glucose monitoring, meal-context associations, and glycemic trends.',
};

export default async function GlucosePage() {
  const headersList = await headers();
  const { workspace } = await resolveAuthContext(headersList);

  const [initialReadings, initialDevices, initialProfile] = await Promise.all([
    listGlucoseReadings(db, workspace.id, { limit: 50 }).catch(() => ({
      data: [],
      page: { next_cursor: null, has_more: false },
    })),
    listDevices(db, workspace.id, { limit: 50 }).catch(() => ({
      data: [],
      page: { next_cursor: null, has_more: false },
    })),
    getProfileWithLatestVersion(db, workspace.id).catch(() => null),
  ]);

  return (
    <GlucoseScreen
      initialReadings={initialReadings.data}
      initialDevices={initialDevices.data}
      initialProfile={initialProfile}
    />
  );
}
