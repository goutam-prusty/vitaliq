import { describe, it, expect } from 'vitest';
import { buildObservationDedupeKey } from './dedupe.ts';

describe('Observation Deduplication Key Construction (DATABASE_DESIGN.md §7)', () => {
  it('constructs external_id dedupe key with source and data_origin', () => {
    const key = buildObservationDedupeKey({
      workspace_id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001',
      metric: 'steps',
      start: '2026-11-28T02:00:00Z',
      end: '2026-11-28T03:00:00Z',
      value: 1250,
      source: 'health_connect',
      data_origin: 'com.sec.android.app.shealth',
      external_id: 'hc-step-9982',
    });

    expect(key).toBe('health_connect:com.sec.android.app.shealth:hc-step-9982');
  });

  it('constructs external_id dedupe key with empty data_origin when null', () => {
    const key = buildObservationDedupeKey({
      workspace_id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001',
      metric: 'steps',
      start: '2026-11-28T02:00:00Z',
      end: '2026-11-28T03:00:00Z',
      value: 1250,
      source: 'samsung_health',
      data_origin: null,
      external_id: 'sh-dp-12345',
    });

    expect(key).toBe('samsung_health::sh-dp-12345');
  });

  it('constructs deterministic hash-based key with h1: prefix when no external_id exists', () => {
    const input = {
      workspace_id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001',
      metric: 'heart_rate_bpm',
      start: '2026-11-28T02:00:00Z',
      end: '2026-11-28T02:05:00Z',
      value: 72.4,
      source: 'manual_entry',
      data_origin: null,
    };

    const key1 = buildObservationDedupeKey(input);
    const key2 = buildObservationDedupeKey(input);

    expect(key1).toBe(key2);
    expect(key1).toMatch(/^h1:[0-9a-f]{32}$/);
    expect(key1.length).toBe(35);
  });

  it('normalizes timestamp ISO formats so equivalent timestamps produce identical hash', () => {
    const key1 = buildObservationDedupeKey({
      workspace_id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001',
      metric: 'steps',
      start: '2026-11-28T02:00:00Z',
      end: '2026-11-28T03:00:00Z',
      value: 500,
      source: 'manual_entry',
    });

    const key2 = buildObservationDedupeKey({
      workspace_id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001',
      metric: 'steps',
      start: '2026-11-28T02:00:00.000Z',
      end: '2026-11-28T03:00:00.000Z',
      value: 500,
      source: 'manual_entry',
    });

    expect(key1).toBe(key2);
  });

  it('changes key when any input field changes', () => {
    const base = {
      workspace_id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001',
      metric: 'steps',
      start: '2026-11-28T02:00:00Z',
      end: '2026-11-28T03:00:00Z',
      value: 500,
      source: 'manual_entry',
      data_origin: 'test-app',
    };

    const baseKey = buildObservationDedupeKey(base);

    expect(
      buildObservationDedupeKey({ ...base, workspace_id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0002' }),
    ).not.toBe(baseKey);
    expect(buildObservationDedupeKey({ ...base, metric: 'distance_m' })).not.toBe(baseKey);
    expect(buildObservationDedupeKey({ ...base, start: '2026-11-28T02:01:00Z' })).not.toBe(baseKey);
    expect(buildObservationDedupeKey({ ...base, end: '2026-11-28T03:01:00Z' })).not.toBe(baseKey);
    expect(buildObservationDedupeKey({ ...base, value: 501 })).not.toBe(baseKey);
    expect(buildObservationDedupeKey({ ...base, source: 'health_connect' })).not.toBe(baseKey);
    expect(buildObservationDedupeKey({ ...base, data_origin: 'other-app' })).not.toBe(baseKey);
  });
});
