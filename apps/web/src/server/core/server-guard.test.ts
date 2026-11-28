import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Server-only guard boundary', () => {
  it('enforces import "server-only" in server/core/env.ts', () => {
    const envFilePath = path.resolve(__dirname, './env.ts');
    const content = fs.readFileSync(envFilePath, 'utf-8');
    expect(content).toMatch(/import\s+['"]server-only['"]/);
  });
});
