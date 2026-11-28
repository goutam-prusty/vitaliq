import { describe, it, expect } from 'vitest';
import { CONTRACT_VERSION, contractVersionSchema } from './index';

describe('Contracts Foundation', () => {
  it('parses valid contract version metadata', () => {
    const result = contractVersionSchema.safeParse(CONTRACT_VERSION);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.status).toBe('ready');
      expect(result.data.version).toBe('0.1.0');
    }
  });

  it('rejects invalid contract version metadata', () => {
    const invalid = { version: '', status: 'draft' };
    const result = contractVersionSchema.safeParse(invalid);
    expect(result.success).toBe(false);
  });
});
