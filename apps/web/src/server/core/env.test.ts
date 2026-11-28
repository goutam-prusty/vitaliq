import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { validateEnv, envSchema } from './env';

describe('Environment validation module', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('validates and applies defaults for minimal environment', () => {
    const env = validateEnv({});
    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(3000);
    expect(env.APP_BASE_URL).toBe('http://localhost:3000');
    expect(env.LOG_LEVEL).toBe('info');
  });

  it('accepts valid custom configuration', () => {
    const env = validateEnv({
      NODE_ENV: 'production',
      PORT: '8080',
      APP_BASE_URL: 'https://health.goutamprusty.com',
      LOG_LEVEL: 'warn',
    });
    expect(env.NODE_ENV).toBe('production');
    expect(env.PORT).toBe(8080);
    expect(env.APP_BASE_URL).toBe('https://health.goutamprusty.com');
    expect(env.LOG_LEVEL).toBe('warn');
  });

  it('fails clearly when APP_BASE_URL is not a valid URL', () => {
    expect(() =>
      validateEnv({
        APP_BASE_URL: 'not-a-valid-url',
      }),
    ).toThrowError(/Server environment variable validation failed/);
  });

  it('fails clearly when NODE_ENV has an invalid enum value', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'staging' as any,
      }),
    ).toThrowError(/Server environment variable validation failed/);
  });

  it('fails clearly when PORT is not a valid number', () => {
    expect(() =>
      validateEnv({
        PORT: 'invalid-port',
      }),
    ).toThrowError(/Server environment variable validation failed/);
  });

  it('does not require future database or auth credentials in T-001', () => {
    const recognizedKeys = Object.keys(envSchema.shape);
    expect(recognizedKeys).toEqual(['NODE_ENV', 'PORT', 'APP_BASE_URL', 'LOG_LEVEL']);
    expect(recognizedKeys).not.toContain('DATABASE_URL');
    expect(recognizedKeys).not.toContain('BETTER_AUTH_SECRET');
  });
});
