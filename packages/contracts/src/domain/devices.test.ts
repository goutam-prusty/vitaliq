import { describe, it, expect } from 'vitest';
import {
  deviceResponseSchema,
  deviceCreateRequestSchema,
  deviceUpdateRequestSchema,
} from './devices';
import validDeviceCreate from '../../fixtures/devices/valid-device-create.json';
import validDevicePatch from '../../fixtures/devices/valid-device-patch.json';
import invalidDeviceCreateKind from '../../fixtures/devices/invalid-device-create-kind.json';
import invalidDeviceUnknownField from '../../fixtures/devices/invalid-device-unknown-field.json';

describe('Device Contracts', () => {
  describe('deviceCreateRequestSchema', () => {
    it('parses valid device create fixture', () => {
      const result = deviceCreateRequestSchema.safeParse(validDeviceCreate);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.kind).toBe('bp_monitor');
        expect(result.data.manufacturer).toBe('Omron');
        expect(result.data.model).toBe('Evolv BP7000');
        expect(result.data.serial_hint).toBe('***5678');
      }
    });

    it('rejects invalid device kind', () => {
      const result = deviceCreateRequestSchema.safeParse(invalidDeviceCreateKind);
      expect(result.success).toBe(false);
    });

    it('rejects unknown fields strictly', () => {
      const result = deviceCreateRequestSchema.safeParse(invalidDeviceUnknownField);
      expect(result.success).toBe(false);
      if (!result.success) {
        const hasUnrecognized = result.error.issues.some((i) => i.code === 'unrecognized_keys');
        expect(hasUnrecognized).toBe(true);
      }
    });

    it('rejects empty manufacturer or model', () => {
      expect(
        deviceCreateRequestSchema.safeParse({
          ...validDeviceCreate,
          manufacturer: '   ',
        }).success,
      ).toBe(false);

      expect(
        deviceCreateRequestSchema.safeParse({
          ...validDeviceCreate,
          model: '',
        }).success,
      ).toBe(false);
    });
  });

  describe('deviceUpdateRequestSchema', () => {
    it('parses valid device patch fixture', () => {
      const result = deviceUpdateRequestSchema.safeParse(validDevicePatch);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.model).toBe('Evolv BP7000 Series 2');
        expect(result.data.retired_at).toBeNull();
      }
    });

    it('allows retiring a device with valid ISO timestamp', () => {
      const result = deviceUpdateRequestSchema.safeParse({
        retired_at: '2026-11-29T10:00:00Z',
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.retired_at).toBe('2026-11-29T10:00:00Z');
      }
    });

    it('rejects non-UTC timestamp for retired_at', () => {
      const result = deviceUpdateRequestSchema.safeParse({
        retired_at: '2026-11-29T10:00:00+05:30',
      });
      expect(result.success).toBe(false);
    });
  });

  describe('deviceResponseSchema', () => {
    it('validates a complete device response object', () => {
      const dev = {
        id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0099',
        workspace_id: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0000',
        kind: 'watch',
        manufacturer: 'Samsung',
        model: 'Galaxy Watch 6',
        serial_hint: null,
        notes: null,
        retired_at: null,
        created_at: '2026-11-28T00:00:00Z',
        updated_at: '2026-11-28T00:00:00Z',
      };
      const result = deviceResponseSchema.safeParse(dev);
      expect(result.success).toBe(true);
    });
  });
});
