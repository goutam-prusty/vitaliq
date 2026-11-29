import { z } from 'zod';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import { parseAndValidateUtcInstant, isValidLocalDate } from '../helpers/timeValidation.ts';

extendZodWithOpenApi(z);

/**
 * Validates RFC 9562 UUIDv7 format:
 * 8-4-4-4-12 hex representation with version nibble 7 and variant bits 10xx (8, 9, a, or b).
 */
export const uuidv7Schema = z
  .string()
  .regex(
    /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-7[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/,
    'Invalid UUIDv7 format',
  )
  .openapi({
    format: 'uuid',
    description: 'RFC 9562 UUIDv7 identifier',
    example: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001',
  });

/**
 * Validates a PostgreSQL smallint range (-32768 to 32767).
 */
export const smallintSchema = z
  .number()
  .int('Must be an integer')
  .min(-32768, 'Must be >= -32768')
  .max(32767, 'Must be <= 32767')
  .openapi({
    description: 'PostgreSQL smallint (-32768 to 32767)',
  });

/**
 * Strict ISO 8601 UTC timestamp ending in 'Z'.
 * Rejects invalid calendar dates, invalid times, and non-UTC offsets.
 */
export const utcTimestampSchema = z
  .string()
  .refine(
    (val) => parseAndValidateUtcInstant(val) !== null,
    'Must be a valid ISO 8601 UTC timestamp ending in Z',
  )
  .openapi({
    format: 'date-time',
    description: 'ISO 8601 UTC timestamp ending strictly in Z',
    example: '2026-11-28T02:35:00Z',
  });

/**
 * UTC offset in minutes stored as smallint.
 */
export const tzOffsetMinutesSchema = smallintSchema.openapi({
  description: 'UTC offset in minutes at measurement time',
  example: 330,
});

/**
 * Optional nullable IANA timezone identifier (e.g. Asia/Kolkata).
 */
export const tzIdSchema = z
  .string()
  .min(1, 'tz_id cannot be empty string')
  .nullable()
  .optional()
  .openapi({
    description: 'Optional IANA timezone identifier',
    example: 'Asia/Kolkata',
  });

/**
 * Strict Gregorian calendar date in YYYY-MM-DD format.
 */
export const localDateSchema = z
  .string()
  .refine(
    (val) => isValidLocalDate(val),
    'Must be a valid Gregorian calendar date in YYYY-MM-DD format',
  )
  .openapi({
    format: 'date',
    description: 'Calendar date in YYYY-MM-DD format',
    example: '2026-11-28',
  });

/**
 * Canonical data source types per DATABASE_DESIGN.md §4.3.
 */
export const dataSourceTypeSchema = z
  .enum([
    'samsung_health',
    'health_connect',
    'doctor360_scale',
    'manual_entry',
    'food_database',
    'user_food',
    'lab_import',
    'system',
  ])
  .openapi({
    description: 'Origin system identifier',
    example: 'manual_entry',
  });

export type DataSourceType = z.infer<typeof dataSourceTypeSchema>;

/**
 * Source provenance object included in measurement responses.
 */
export const sourceReferenceSchema = z
  .object({
    type: dataSourceTypeSchema,
    display_name: z.string().min(1),
  })
  .openapi({
    description: 'Data source provenance details',
  });

export type SourceReference = z.infer<typeof sourceReferenceSchema>;

/**
 * Domain record status lifecycle.
 */
export const recordStatusSchema = z.enum(['active', 'source_deleted', 'superseded']).openapi({
  description: 'Lifecycle status of domain record',
  example: 'active',
});

export type RecordStatus = z.infer<typeof recordStatusSchema>;
