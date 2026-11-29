import { describe, it, expect } from 'vitest';
import {
  sleepSessionCreateRequestSchema,
  sleepStageItemSchema,
  sleepSessionResponseSchema,
} from './sleep.ts';

describe('Sleep Session Contracts', () => {
  const validSession = {
    start_at: '2026-11-28T22:00:00Z',
    end_at: '2026-11-29T06:30:00Z',
    tz_offset_minutes: 330,
    tz_id: 'Asia/Kolkata',
    local_date: '2026-11-29', // Wake-up date (measured_at = end_at)
    total_sleep_minutes: 450,
    awake_minutes: 60,
    sleep_score: 85,
    stages: [
      {
        stage: 'light' as const,
        start_at: '2026-11-28T22:30:00Z',
        end_at: '2026-11-28T23:30:00Z',
      },
      {
        stage: 'deep' as const,
        start_at: '2026-11-28T23:30:00Z',
        end_at: '2026-11-29T01:00:00Z',
      },
      {
        stage: 'rem' as const,
        start_at: '2026-11-29T01:00:00Z',
        end_at: '2026-11-29T02:30:00Z',
      },
    ],
  };

  it('validates a complete sleep session with embedded stages', () => {
    const res = sleepSessionCreateRequestSchema.safeParse(validSession);
    expect(res.success).toBe(true);
  });

  it('rejects sleep session when end_at <= start_at', () => {
    const invalid = {
      ...validSession,
      end_at: '2026-11-28T21:00:00Z',
    };
    expect(sleepSessionCreateRequestSchema.safeParse(invalid).success).toBe(false);
  });

  it('rejects stage when stage end_at <= start_at', () => {
    const invalidStage = {
      stage: 'awake' as const,
      start_at: '2026-11-28T23:00:00Z',
      end_at: '2026-11-28T23:00:00Z',
    };
    expect(sleepStageItemSchema.safeParse(invalidStage).success).toBe(false);
  });

  it('rejects stages that overflow session boundaries', () => {
    const overflowStage = {
      ...validSession,
      stages: [
        {
          stage: 'light' as const,
          start_at: '2026-11-28T21:00:00Z', // Before session start
          end_at: '2026-11-28T23:00:00Z',
        },
      ],
    };
    expect(sleepSessionCreateRequestSchema.safeParse(overflowStage).success).toBe(false);
  });

  it('validates wake-up local_date consistency against end_at + offset', () => {
    const wrongDate = {
      ...validSession,
      local_date: '2026-11-28', // Sleep start was 28th, but wake-up is 29th
    };
    expect(sleepSessionCreateRequestSchema.safeParse(wrongDate).success).toBe(false);
  });
});
