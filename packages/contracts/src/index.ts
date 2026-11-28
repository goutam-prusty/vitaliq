import { z } from 'zod';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';

extendZodWithOpenApi(z);

// Legacy T-001 metadata exports for backwards compatibility
export const contractVersionSchema = z.object({
  version: z.string().min(1),
  status: z.literal('ready'),
});

export type ContractVersion = z.infer<typeof contractVersionSchema>;

export const CONTRACT_VERSION: ContractVersion = {
  version: '0.1.0',
  status: 'ready',
};

// Common helpers
export * from './helpers/timeValidation.ts';

// Common primitives and enums
export * from './common/primitives.ts';

// Pagination
export * from './common/pagination.ts';

// RFC 9457 Problem Details
export * from './common/errors.ts';

// Domain: Blood Pressure
export * from './domain/bloodPressure.ts';

// Domain: Glucose
export * from './domain/glucose.ts';
