import { describe, expect, it, vi } from 'vitest';
import { assertDevelopmentEnvironment, resetDevOwnerPassword } from './reset-dev-owner-password';

vi.mock('server-only', () => ({}));

describe('assertDevelopmentEnvironment', () => {
  const validDevUrl =
    'postgresql://user:pass@ep-ancient-snow-biah0cfe-pooler.c-5.ap-southeast-1.aws.neon.tech/neondb';

  it('allows allowlisted development Neon pooler host', () => {
    expect(() =>
      assertDevelopmentEnvironment({
        nodeEnv: 'development',
        appBaseUrl: 'http://localhost:3000',
        databaseUrl: validDevUrl,
      }),
    ).not.toThrow();
  });

  it('rejects NODE_ENV=production', () => {
    expect(() =>
      assertDevelopmentEnvironment({
        nodeEnv: 'production',
        databaseUrl: validDevUrl,
      }),
    ).toThrow(/NODE_ENV=production/);
  });

  it('rejects production APP_BASE_URL', () => {
    expect(() =>
      assertDevelopmentEnvironment({
        nodeEnv: 'development',
        appBaseUrl: 'https://health.goutamprusty.com',
        databaseUrl: validDevUrl,
      }),
    ).toThrow(/APP_BASE_URL/);
  });

  it('rejects non-allowlisted database hostnames', () => {
    expect(() =>
      assertDevelopmentEnvironment({
        nodeEnv: 'development',
        databaseUrl:
          'postgresql://user:pass@ep-other-prod-1234.c-5.ap-southeast-1.aws.neon.tech/neondb',
      }),
    ).toThrow(/allowlisted development endpoint/);
  });
});

describe('resetDevOwnerPassword', () => {
  it('rejects non-allowlisted emails', async () => {
    const result = await resetDevOwnerPassword({
      email: 'someone@example.com',
      password: 'ValidPassword123!',
    });
    expect(result.success).toBe(false);
    expect(result.reason).toBe('unauthorized_email');
  });

  it('rejects passwords shorter than 12 characters', async () => {
    const result = await resetDevOwnerPassword({
      email: 'owner@vitaliq.dev',
      password: 'short',
    });
    expect(result.success).toBe(false);
    expect(result.reason).toBe('validation_failed');
  });

  it('fails when user is not found or multiple users match', async () => {
    const mockDb = {
      transaction: vi.fn(async (cb) =>
        cb({
          select: vi.fn().mockReturnValue({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      ),
    } as unknown as Parameters<typeof resetDevOwnerPassword>[0]['dbInstance'];

    const result = await resetDevOwnerPassword({
      email: 'owner@vitaliq.dev',
      password: 'ValidPassword123!',
      dbInstance: mockDb,
    });
    expect(result.success).toBe(false);
    expect(result.reason).toBe('user_not_found');
  });
});
