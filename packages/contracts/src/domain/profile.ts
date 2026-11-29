import { z } from 'zod';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import { localDateSchema, utcTimestampSchema } from '../common/primitives.ts';
import { createPaginatedResponseSchema } from '../common/pagination.ts';
import { glucoseUnitSchema } from './glucose.ts';

extendZodWithOpenApi(z);

/**
 * User-configured health and fitness goals.
 * Strict object with defined numeric boundaries.
 */
export const profileGoalsSchema = z
  .object({
    steps_daily: z.number().int().positive().max(100000).optional().openapi({
      description: 'Daily step target',
      example: 10000,
    }),
    sleep_hours_daily: z.number().min(1).max(24).optional().openapi({
      description: 'Daily sleep duration target in hours',
      example: 8.0,
    }),
    water_ml_daily: z.number().positive().max(10000).optional().openapi({
      description: 'Daily water intake target in milliliters',
      example: 2500,
    }),
    weight_kg: z.number().positive().max(500).optional().openapi({
      description: 'Target body weight in kilograms',
      example: 70.0,
    }),
    systolic_max_mmhg: z.number().int().min(50).max(300).optional().openapi({
      description: 'Maximum target systolic blood pressure in mmHg',
      example: 120,
    }),
    diastolic_max_mmhg: z.number().int().min(30).max(200).optional().openapi({
      description: 'Maximum target diastolic blood pressure in mmHg',
      example: 80,
    }),
    fasting_glucose_max_mg_dl: z.number().positive().max(500).optional().openapi({
      description: 'Maximum target fasting blood glucose in mg/dL',
      example: 100,
    }),
    active_energy_kcal_daily: z.number().positive().max(20000).optional().openapi({
      description: 'Daily active energy expenditure target in kcal',
      example: 500,
    }),
  })
  .strict()
  .openapi({
    description: 'User-configured health and fitness goals',
  });

export type ProfileGoals = z.infer<typeof profileGoalsSchema>;

/**
 * Biological sex enumeration per DATABASE_DESIGN.md §4.2.
 */
export const profileSexSchema = z.enum(['female', 'male', 'other', 'unspecified']).openapi({
  description: 'Biological sex for algorithmic calculations and reference ranges',
  example: 'male',
});

export type ProfileSex = z.infer<typeof profileSexSchema>;

/**
 * Single versioned biological profile record.
 */
export const profileVersionResponseSchema = z
  .object({
    id: z.string().uuid().openapi({
      format: 'uuid',
      description: 'Unique identifier for the profile version',
      example: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001',
    }),
    workspace_id: z.string().uuid().openapi({
      format: 'uuid',
      description: 'Workspace ID',
      example: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0000',
    }),
    effective_from: localDateSchema.openapi({
      description: 'Date from which this profile version is effective (YYYY-MM-DD)',
      example: '2026-01-01',
    }),
    date_of_birth: localDateSchema.openapi({
      description: 'Date of birth (YYYY-MM-DD)',
      example: '1990-05-15',
    }),
    sex: profileSexSchema,
    height_cm: z.number().positive().openapi({
      description: 'Height in centimeters (numeric 5,1)',
      example: 175.5,
    }),
    superseded_by: z.string().uuid().nullable().openapi({
      format: 'uuid',
      description: 'ID of superseding version, if any',
      example: null,
    }),
    created_at: utcTimestampSchema.openapi({
      description: 'Creation timestamp',
      example: '2026-01-01T00:00:00Z',
    }),
  })
  .strict()
  .openapi({
    description: 'Versioned biological profile attributes effective from a specific date',
  });

export type ProfileVersionResponse = z.infer<typeof profileVersionResponseSchema>;

/**
 * Payload to create a new append-only profile version.
 */
export const profileVersionCreateRequestSchema = z
  .object({
    effective_from: localDateSchema.openapi({
      description: 'Date from which this profile version is effective (YYYY-MM-DD)',
      example: '2026-01-01',
    }),
    date_of_birth: localDateSchema.openapi({
      description: 'Date of birth (YYYY-MM-DD)',
      example: '1990-05-15',
    }),
    sex: profileSexSchema,
    height_cm: z
      .number()
      .min(20, 'Height must be >= 20 cm')
      .max(300, 'Height must be <= 300 cm')
      .openapi({
        description: 'Height in centimeters (20-300)',
        example: 175.5,
      }),
  })
  .strict()
  .openapi({
    description: 'Payload to create a new append-only profile version',
  });

export type ProfileVersionCreateRequest = z.infer<typeof profileVersionCreateRequestSchema>;

/**
 * Paginated profile version history.
 */
export const profileVersionCollectionResponseSchema = createPaginatedResponseSchema(
  profileVersionResponseSchema,
).openapi({
  description: 'Paginated collection of workspace profile versions',
});

export type ProfileVersionCollectionResponse = z.infer<
  typeof profileVersionCollectionResponseSchema
>;

/**
 * Full workspace profile representation (preferences + latest version).
 */
export const profileResponseSchema = z
  .object({
    timezone: z.string().min(1).max(100).openapi({
      description: 'IANA timezone identifier for the workspace',
      example: 'Asia/Kolkata',
    }),
    display_glucose_unit: glucoseUnitSchema,
    dietary_preferences: z.array(z.string().min(1).max(50)).openapi({
      description: 'Configured dietary preferences',
      example: ['vegetarian'],
    }),
    goals: profileGoalsSchema,
    updated_at: utcTimestampSchema,
    latest_version: profileVersionResponseSchema.nullable(),
  })
  .strict()
  .openapi({
    description: 'Workspace profile preferences with current active profile version',
  });

export type ProfileResponse = z.infer<typeof profileResponseSchema>;

/**
 * Payload to update workspace profile preferences.
 */
export const profileUpdateRequestSchema = z
  .object({
    timezone: z.string().min(1).max(100).optional().openapi({
      description: 'Updated IANA timezone identifier',
      example: 'Asia/Kolkata',
    }),
    display_glucose_unit: glucoseUnitSchema.optional(),
    dietary_preferences: z
      .array(z.string().min(1).max(50))
      .max(20)
      .optional()
      .openapi({
        description: 'Updated dietary preferences list',
        example: ['vegetarian', 'gluten_free'],
      }),
    goals: profileGoalsSchema.optional(),
  })
  .strict()
  .openapi({
    description: 'Payload to update workspace profile preferences',
  });

export type ProfileUpdateRequest = z.infer<typeof profileUpdateRequestSchema>;
