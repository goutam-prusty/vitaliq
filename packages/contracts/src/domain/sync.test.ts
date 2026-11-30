import { describe, it, expect } from 'vitest';
import {
  syncRegisterRequestSchema,
  syncRegisterResponseSchema,
  syncPushRequestSchema,
  syncPushResponseSchema,
  syncPullQuerySchema,
  syncPullResponseSchema,
  syncPull410ResponseSchema,
  syncSourceStateRequestSchema,
  syncStatusResponseSchema,
} from './sync.ts';

describe('Sync Contracts Validation', () => {
  const validClientId = '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001';
  const validOpId = '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0010';
  const validEntityId = '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0020';

  describe('Client Registration', () => {
    it('validates a correct registration request', () => {
      const valid = {
        client_id: validClientId,
        platform: 'android',
        label: 'Pixel 8 Pro',
        app_version: '1.0.0',
      };
      const parsed = syncRegisterRequestSchema.parse(valid);
      expect(parsed.client_id).toBe(validClientId);
      expect(parsed.platform).toBe('android');
    });

    it('rejects invalid platform', () => {
      expect(() =>
        syncRegisterRequestSchema.parse({
          client_id: validClientId,
          platform: 'ios',
          label: 'iPhone',
          app_version: '1.0.0',
        }),
      ).toThrow();
    });

    it('validates registration response', () => {
      const resp = {
        server_time: '2026-11-29T21:00:00Z',
        min_supported_version: '1.0.0',
      };
      expect(syncRegisterResponseSchema.parse(resp)).toEqual(resp);
    });
  });

  describe('Push Batch', () => {
    it('validates a valid push request with mixed ops', () => {
      const req = {
        client_id: validClientId,
        ops: [
          {
            client_op_id: validOpId,
            entity_type: 'blood_pressure_reading',
            entity_id: validEntityId,
            op: 'upsert',
            base_version: null,
            client_created_at: '2026-11-29T20:59:00Z',
            data: {
              systolic_mmhg: 120,
              diastolic_mmhg: 80,
            },
          },
          {
            client_op_id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0011',
            entity_type: 'glucose_reading',
            entity_id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0021',
            op: 'delete',
            base_version: 2,
          },
        ],
      };
      const parsed = syncPushRequestSchema.parse(req);
      expect(parsed.ops).toHaveLength(2);
    });

    it('rejects push request exceeding 200 operations', () => {
      const ops = Array.from({ length: 201 }, (_, i) => ({
        client_op_id: `0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a${String(i).padStart(4, '0')}`,
        entity_type: 'blood_pressure_reading' as const,
        entity_id: validEntityId,
        op: 'delete' as const,
      }));
      expect(() =>
        syncPushRequestSchema.parse({
          client_id: validClientId,
          ops,
        }),
      ).toThrow();
    });

    it('validates push response with applied, duplicate, conflict, and rejected outcomes', () => {
      const resp = {
        results: [
          {
            client_op_id: validOpId,
            status: 'applied',
            entity_version: 1,
            seq: 10231,
          },
          {
            client_op_id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0011',
            status: 'duplicate',
            entity_version: 1,
            seq: 10231,
          },
          {
            client_op_id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0012',
            status: 'conflict',
            current: { version: 3, systolic_mmhg: 130 },
          },
          {
            client_op_id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0013',
            status: 'rejected',
            problem: {
              type: 'https://health.goutamprusty.com/problems/validation-error',
              title: 'Validation failed',
              status: 422,
              detail: 'Invalid blood pressure fields',
              instance: '/api/v1/sync/push',
            },
          },
        ],
        server_time: '2026-11-29T21:00:00Z',
      };
      const parsed = syncPushResponseSchema.parse(resp);
      expect(parsed.results).toHaveLength(4);
      expect(parsed.results[0]?.status).toBe('applied');
      expect(parsed.results[3]?.status).toBe('rejected');
    });
  });

  describe('Pull API', () => {
    it('validates pull query parameters with defaults', () => {
      const parsed = syncPullQuerySchema.parse({});
      expect(parsed.cursor).toBe(0);
      expect(parsed.limit).toBe(50);
      expect(parsed.entity_types).toBeUndefined();
    });

    it('parses explicit query parameters', () => {
      const parsed = syncPullQuerySchema.parse({
        cursor: '1000',
        limit: '200',
        entity_types: 'blood_pressure_reading,observation',
      });
      expect(parsed.cursor).toBe('1000');
      expect(parsed.limit).toBe(200);
      expect(parsed.entity_types).toBe('blood_pressure_reading,observation');
    });

    it('validates pull response', () => {
      const resp = {
        changes: [
          {
            seq: 10240,
            entity_type: 'blood_pressure_reading',
            entity_id: validEntityId,
            op: 'upsert',
            version: 1,
            data: { systolic_mmhg: 120 },
          },
          {
            seq: 10241,
            entity_type: 'glucose_reading',
            entity_id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0021',
            op: 'delete',
            version: 2,
            data: null,
          },
        ],
        next_cursor: 10241,
        has_more: false,
      };
      const parsed = syncPullResponseSchema.parse(resp);
      expect(parsed.changes).toHaveLength(2);
      expect(parsed.next_cursor).toBe(10241);
      expect(parsed.has_more).toBe(false);
    });

    it('validates 410 full_resync response', () => {
      const resp = { action: 'full_resync' };
      expect(syncPull410ResponseSchema.parse(resp)).toEqual({ action: 'full_resync' });
    });
  });

  describe('Source State & Status', () => {
    it('validates source state request', () => {
      const req = {
        client_id: validClientId,
        source: 'samsung_health',
        data_type: 'blood_pressure',
        permission_state: 'granted',
        change_token: 'token_abc123',
        last_success_at: '2026-11-29T20:00:00Z',
      };
      const parsed = syncSourceStateRequestSchema.parse(req);
      expect(parsed.source).toBe('samsung_health');
      expect(parsed.permission_state).toBe('granted');
    });

    it('validates sync status response', () => {
      const resp = {
        clients: [
          {
            client_id: validClientId,
            platform: 'android',
            label: 'Pixel 8 Pro',
            app_version: '1.0.0',
            last_seen_at: '2026-11-29T20:55:00Z',
            last_push_at: '2026-11-29T20:50:00Z',
            last_pull_cursor: 10240,
            applied_ops_7d: 15,
            duplicate_ops_7d: 2,
            rejected_ops_7d: 0,
            dead_letter_count: 0,
          },
        ],
        server_time: '2026-11-29T21:00:00Z',
      };
      const parsed = syncStatusResponseSchema.parse(resp);
      expect(parsed.clients).toHaveLength(1);
    });
  });
});
