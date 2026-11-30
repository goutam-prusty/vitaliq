import type {
  BloodPressureResponse,
  BloodPressureCreateRequest,
  BloodPressureUpdateRequest,
  BloodPressureArm,
  BloodPressurePosition,
  DeviceResponse,
  ProfileResponse,
} from '@vitaliq/contracts';

export type {
  BloodPressureResponse,
  BloodPressureCreateRequest,
  BloodPressureUpdateRequest,
  BloodPressureArm,
  BloodPressurePosition,
  DeviceResponse,
  ProfileResponse,
};

export interface BpSessionGroup {
  sessionId: string;
  readings: BloodPressureResponse[];
  averageSystolic: number;
  averageDiastolic: number;
  averagePulse: number | null;
}

export interface BpDayGroup {
  localDate: string;
  sessions: BpSessionGroup[];
  standaloneReadings: BloodPressureResponse[];
}

export function groupBloodPressureReadings(readings: BloodPressureResponse[]): BpDayGroup[] {
  // Sort descending by measured_at
  const sorted = [...readings].sort(
    (a, b) => new Date(b.measured_at).getTime() - new Date(a.measured_at).getTime(),
  );

  const dayMap = new Map<string, BloodPressureResponse[]>();
  for (const r of sorted) {
    const list = dayMap.get(r.local_date) ?? [];
    list.push(r);
    dayMap.set(r.local_date, list);
  }

  const result: BpDayGroup[] = [];

  for (const [localDate, dayReadings] of dayMap.entries()) {
    const sessionMap = new Map<string, BloodPressureResponse[]>();
    const standaloneReadings: BloodPressureResponse[] = [];

    for (const r of dayReadings) {
      if (r.session_id) {
        const sList = sessionMap.get(r.session_id) ?? [];
        sList.push(r);
        sessionMap.set(r.session_id, sList);
      } else {
        standaloneReadings.push(r);
      }
    }

    const sessions: BpSessionGroup[] = [];
    for (const [sessionId, sReadings] of sessionMap.entries()) {
      // Sort session readings ascending by session_index or measured_at
      sReadings.sort((a, b) => (a.session_index ?? 0) - (b.session_index ?? 0));

      const count = sReadings.length;
      const sumSys = sReadings.reduce((acc, curr) => acc + curr.systolic_mmhg, 0);
      const sumDia = sReadings.reduce((acc, curr) => acc + curr.diastolic_mmhg, 0);

      const pulseReadings = sReadings.filter((r) => r.pulse_bpm !== null);
      const sumPulse = pulseReadings.reduce((acc, curr) => acc + (curr.pulse_bpm ?? 0), 0);

      sessions.push({
        sessionId,
        readings: sReadings,
        averageSystolic: Math.round((sumSys / count) * 10) / 10,
        averageDiastolic: Math.round((sumDia / count) * 10) / 10,
        averagePulse:
          pulseReadings.length > 0 ? Math.round((sumPulse / pulseReadings.length) * 10) / 10 : null,
      });
    }

    result.push({
      localDate,
      sessions,
      standaloneReadings,
    });
  }

  return result;
}
