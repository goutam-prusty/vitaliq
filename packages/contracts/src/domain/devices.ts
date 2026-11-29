import { z } from 'zod';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import { utcTimestampSchema } from '../common/primitives.ts';
import { createPaginatedResponseSchema } from '../common/pagination.ts';

extendZodWithOpenApi(z);

/**
 * Kind/category of device per DATABASE_DESIGN.md §4.3 and check constraint devices_kind_enum.
 */
export const deviceKindSchema = z
  .enum(['scale', 'bp_monitor', 'glucometer', 'watch', 'phone', 'other'])
  .openapi({
    description: 'Category/kind of device',
    example: 'bp_monitor',
  });

export type DeviceKind = z.infer<typeof deviceKindSchema>;

/**
 * Single device representation.
 */
export const deviceResponseSchema = z
  .object({
    id: z.string().uuid().openapi({
      format: 'uuid',
      description: 'Device unique identifier',
      example: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0099',
    }),
    workspace_id: z.string().uuid().openapi({
      format: 'uuid',
      description: 'Workspace ID',
      example: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0000',
    }),
    kind: deviceKindSchema,
    manufacturer: z.string().openapi({
      description: 'Device manufacturer',
      example: 'Omron',
    }),
    model: z.string().openapi({
      description: 'Device model name or number',
      example: 'Evolv BP7000',
    }),
    serial_hint: z.string().nullable().openapi({
      description: 'Masked or partial serial number for identification',
      example: '***1234',
    }),
    notes: z.string().nullable().openapi({
      description: 'User notes about the device',
      example: 'Upper arm blood pressure monitor',
    }),
    retired_at: utcTimestampSchema.nullable().openapi({
      description: 'Timestamp when device was retired, or null if active',
      example: null,
    }),
    created_at: utcTimestampSchema,
    updated_at: utcTimestampSchema,
  })
  .strict()
  .openapi({
    description: 'Physical or virtual device record',
  });

export type DeviceResponse = z.infer<typeof deviceResponseSchema>;

/**
 * Payload to create an owner-managed device.
 */
export const deviceCreateRequestSchema = z
  .object({
    kind: deviceKindSchema,
    manufacturer: z.string().trim().min(1, 'Manufacturer is required').max(100),
    model: z.string().trim().min(1, 'Model is required').max(100),
    serial_hint: z.string().trim().max(100).nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict()
  .openapi({
    description: 'Payload to create an owner-managed device',
  });

export type DeviceCreateRequest = z.infer<typeof deviceCreateRequestSchema>;

/**
 * Payload to update an owner-managed device.
 */
export const deviceUpdateRequestSchema = z
  .object({
    manufacturer: z.string().trim().min(1).max(100).optional(),
    model: z.string().trim().min(1).max(100).optional(),
    serial_hint: z.string().trim().max(100).nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
    retired_at: utcTimestampSchema.nullable().optional(),
  })
  .strict()
  .openapi({
    description: 'Payload to update an owner-managed device (including retirement)',
  });

export type DeviceUpdateRequest = z.infer<typeof deviceUpdateRequestSchema>;

/**
 * Paginated device collection.
 */
export const deviceCollectionResponseSchema = createPaginatedResponseSchema(
  deviceResponseSchema,
).openapi({
  description: 'Paginated collection of workspace devices',
});

export type DeviceCollectionResponse = z.infer<typeof deviceCollectionResponseSchema>;
