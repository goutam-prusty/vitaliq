import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { getDatabaseUrl, createRuntimeDb } from './client';

describe('Database client module', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('throws helpful error without credentials when DATABASE_URL is not set', () => {
    delete process.env.DATABASE_URL;
    expect(() => getDatabaseUrl()).toThrowError(/DATABASE_URL.*not configured/);
  });

  it('retrieves DATABASE_URL when set in environment', () => {
    process.env.DATABASE_URL = 'postgresql://app:dummy-pass@localhost:5432/vitaliq';
    expect(getDatabaseUrl()).toBe('postgresql://app:dummy-pass@localhost:5432/vitaliq');
  });

  it('creates local node-postgres runtime db instance for standard connection strings', () => {
    const testDb = createRuntimeDb('postgresql://postgres:postgres@localhost:5432/test');
    expect(testDb).toBeDefined();
    expect(typeof testDb.select).toBe('function');
  });

  it('creates neon serverless runtime db instance for neon.tech connection strings', () => {
    const testDb = createRuntimeDb(
      'postgresql://app:dummy@ep-pool.ap-southeast-1.neon.tech/neondb?sslmode=require',
    );
    expect(testDb).toBeDefined();
    expect(typeof testDb.select).toBe('function');
  });
});
