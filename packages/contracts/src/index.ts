import { z } from 'zod';

export const contractVersionSchema = z.object({
  version: z.string().min(1),
  status: z.literal('ready'),
});

export type ContractVersion = z.infer<typeof contractVersionSchema>;

export const CONTRACT_VERSION: ContractVersion = {
  version: '0.1.0',
  status: 'ready',
};
