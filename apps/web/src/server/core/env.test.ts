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
    expect(env.DATABASE_URL).toBeUndefined();
    expect(env.DATABASE_URL_UNPOOLED).toBeUndefined();
    expect(env.BETTER_AUTH_SECRET).toBeDefined();
    expect(env.ALLOW_SIGNUP).toBe('false');
  });

  it('accepts valid custom configuration', () => {
    const env = validateEnv({
      NODE_ENV: 'production',
      PORT: '8080',
      APP_BASE_URL: 'https://health.goutamprusty.com',
      LOG_LEVEL: 'warn',
      DATABASE_URL: 'postgresql://app:secret@ep-pool.neon.tech/neondb?sslmode=require',
      DATABASE_URL_UNPOOLED:
        'postgresql://migrator:secret@ep-direct.neon.tech/neondb?sslmode=require',
      BETTER_AUTH_SECRET: 'production_super_secret_key_at_least_32_characters_long_1234',
    });
    expect(env.NODE_ENV).toBe('production');
    expect(env.PORT).toBe(8080);
    expect(env.APP_BASE_URL).toBe('https://health.goutamprusty.com');
    expect(env.LOG_LEVEL).toBe('warn');
    expect(env.DATABASE_URL).toBeDefined();
    expect(env.DATABASE_URL_UNPOOLED).toBeDefined();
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

  it('rejects empty string for DATABASE_URL', () => {
    expect(() =>
      validateEnv({
        DATABASE_URL: '',
      }),
    ).toThrowError(/DATABASE_URL must not be empty/);
  });

  it('recognizes database and auth keys in T-004', () => {
    const recognizedKeys = Object.keys(
      (envSchema as any)._def?.schema?.shape || (envSchema as any).shape || {},
    );
    expect(recognizedKeys).toContain('DATABASE_URL');
    expect(recognizedKeys).toContain('DATABASE_URL_UNPOOLED');
    expect(recognizedKeys).toContain('BETTER_AUTH_SECRET');
    expect(recognizedKeys).toContain('ALLOW_SIGNUP');
  });

  it('fails in production if BETTER_AUTH_SECRET is default or missing', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        BETTER_AUTH_SECRET: 'development_vitaliq_better_auth_secret_min_32_chars',
      }),
    ).toThrowError(
      /BETTER_AUTH_SECRET is required and must not use the development placeholder in production/,
    );
  });
});
