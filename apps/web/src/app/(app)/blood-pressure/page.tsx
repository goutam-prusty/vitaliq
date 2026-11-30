import { Metadata } from 'next';
import { headers } from 'next/headers';
import { resolveAuthContext } from '@/server/auth';
import { listBloodPressureReadings } from '@/server/modules/blood-pressure/blood-pressure.service';
import { listDevices } from '@/server/modules/devices/devices.service';
import { getProfileWithLatestVersion } from '@/server/modules/profile/profile.service';
import { db } from '@/server/db';
import { BpScreen } from '@/features/blood-pressure/bp-screen';

export const metadata: Metadata = {
  title: 'Blood Pressure — Vitaliq',
  description: 'Blood pressure tracking, paired trend charts, and session history.',
};

export default async function BloodPressurePage() {
  const headersList = await headers();
  const { workspace } = await resolveAuthContext(headersList);

  const [initialReadings, initialDevices, initialProfile] = await Promise.all([
    listBloodPressureReadings(db, workspace.id, { limit: 50 }).catch(() => ({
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
    <BpScreen
      initialReadings={initialReadings.data}
      initialDevices={initialDevices.data}
      initialProfile={initialProfile}
    />
  );
}
