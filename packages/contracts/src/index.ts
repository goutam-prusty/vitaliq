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
export * from './helpers/timeValidation';
export * from './helpers/dedupe';

// Common primitives and enums
export * from './common/primitives';

// Pagination
export * from './common/pagination';

// RFC 9457 Problem Details
export * from './common/errors';

// Domain: Blood Pressure
export * from './domain/bloodPressure';

// Domain: Glucose
export * from './domain/glucose';

// Domain: Profile
export * from './domain/profile';

// Domain: Devices
export * from './domain/devices';

// Domain: Metrics
export * from './domain/metrics';

// Domain: Observations
export * from './domain/observations';

// Domain: Body Composition
export * from './domain/bodyComposition';

// Domain: Sleep
export * from './domain/sleep';

// Domain: Exercise
export * from './domain/exercise';

// Domain: Sync
export * from './domain/sync';

// Domain: Dashboard
export * from './domain/dashboard';
