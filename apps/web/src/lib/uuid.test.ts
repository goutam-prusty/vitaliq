import { describe, it, expect } from 'vitest';
import { generateUuidV7 } from './uuid';
import { uuidv7Schema } from '@vitaliq/contracts';

describe('UUIDv7 generator (RFC 9562)', () => {
  it('generates strings matching the UUIDv7 specification and contracts schema', () => {
    for (let i = 0; i < 50; i++) {
      const id = generateUuidV7();
      const parsed = uuidv7Schema.safeParse(id);
      expect(parsed.success).toBe(true);
      // Version nibble is 7
      expect(id.charAt(14)).toBe('7');
      // Variant character is 8, 9, a, or b
      expect(['8', '9', 'a', 'b']).toContain(id.charAt(19).toLowerCase());
    }
  });

  it('generates unique identifiers across rapid calls', () => {
    const ids = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const id = generateUuidV7();
      expect(ids.has(id)).toBe(false);
      ids.add(id);
    }
    expect(ids.size).toBe(100);
  });
});
