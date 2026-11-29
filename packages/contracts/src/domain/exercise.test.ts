import { describe, it, expect } from 'vitest';
import { exerciseSessionCreateRequestSchema, exerciseSessionResponseSchema } from './exercise.ts';

describe('Exercise Session Contracts', () => {
  const validWorkout = {
    exercise_type: 'running',
    title: 'Morning 5k Run',
    start_at: '2026-11-28T06:00:00Z',
    end_at: '2026-11-28T06:30:00Z',
    tz_offset_minutes: 330,
    tz_id: 'Asia/Kolkata',
    local_date: '2026-11-28',
    duration_seconds: 1800,
    active_energy_kcal: 265.4,
    distance_m: 5040.0,
    avg_heart_rate_bpm: 145,
    max_heart_rate_bpm: 172,
    recording_method: 'actively_recorded' as const,
  };

  it('validates a complete exercise session', () => {
    const res = exerciseSessionCreateRequestSchema.safeParse(validWorkout);
    expect(res.success).toBe(true);
  });

  it('preserves nullable metrics when unrecorded', () => {
    const sparse = {
      exercise_type: 'yoga',
      start_at: '2026-11-28T06:00:00Z',
      end_at: '2026-11-28T07:00:00Z',
      tz_offset_minutes: 330,
      tz_id: 'Asia/Kolkata',
      local_date: '2026-11-28',
      duration_seconds: 3600,
      active_energy_kcal: null,
      distance_m: null,
      avg_heart_rate_bpm: null,
      max_heart_rate_bpm: null,
    };
    const res = exerciseSessionCreateRequestSchema.safeParse(sparse);
    expect(res.success).toBe(true);
  });

  it('rejects end_at < start_at', () => {
    const invalid = {
      ...validWorkout,
      start_at: '2026-11-28T06:30:00Z',
      end_at: '2026-11-28T06:00:00Z',
    };
    expect(exerciseSessionCreateRequestSchema.safeParse(invalid).success).toBe(false);
  });

  it('rejects max_heart_rate_bpm < avg_heart_rate_bpm', () => {
    const invertedHr = {
      ...validWorkout,
      avg_heart_rate_bpm: 165,
      max_heart_rate_bpm: 150,
    };
    expect(exerciseSessionCreateRequestSchema.safeParse(invertedHr).success).toBe(false);
  });

  it('rejects local_date mismatch against start_at shifted by offset', () => {
    const wrongDate = {
      ...validWorkout,
      local_date: '2026-11-29',
    };
    expect(exerciseSessionCreateRequestSchema.safeParse(wrongDate).success).toBe(false);
  });
});
