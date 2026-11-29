import 'server-only';
import { betterAuth, APIError } from 'better-auth';
import { bearer } from 'better-auth/plugins';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { db as defaultDb } from '../db';
import type { AppDatabase } from '../db/client';
import { users, sessions, accounts, verifications } from '../db/schema';
import { getEnv, type Env } from '../core/env';
import { recordAuthAuditEvent } from './audit';

export function createAuthInstance(options?: { db?: AppDatabase; env?: Partial<Env> }) {
  const env = getEnv();
  const dbInstance = options?.db || defaultDb;
  const baseUrl =
    options?.env?.BETTER_AUTH_URL ||
    env.BETTER_AUTH_URL ||
    options?.env?.APP_BASE_URL ||
    env.APP_BASE_URL;
  const secret = options?.env?.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET;
  const isProduction = (options?.env?.NODE_ENV || env.NODE_ENV) === 'production';
  const allowSignup = (options?.env?.ALLOW_SIGNUP || env.ALLOW_SIGNUP) === 'true';

  return betterAuth({
    baseURL: baseUrl,
    secret,
    database: drizzleAdapter(dbInstance, {
      provider: 'pg',
      schema: {
        users,
        sessions,
        accounts,
        verifications,
      },
      usePlural: true,
    }),
    emailAndPassword: {
      enabled: true,
    },
    plugins: [bearer()],
    session: {
      expiresIn: 60 * 60 * 24 * 30, // 30 days absolute lifetime
      updateAge: 60 * 60 * 24, // 1 day update window
      cookieCache: {
        enabled: true,
        maxAge: 5 * 60,
      },
    },
    advanced: {
      useSecureCookies: isProduction,
      cookiePrefix: 'vitaliq',
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax',
        secure: isProduction,
        path: '/',
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async () => {
            // Server-side registration disablement check:
            // Public registration is refused once an owner exists or if ALLOW_SIGNUP is false
            const existingUsers = await dbInstance.select({ id: users.id }).from(users).limit(1);

            if (existingUsers.length > 0 || !allowSignup) {
              throw new APIError('FORBIDDEN', {
                message: 'Registration is disabled.',
              });
            }
          },
        },
      },
      session: {
        create: {
          after: async (session) => {
            try {
              await recordAuthAuditEvent({
                userId: session.userId,
                action: 'sign_in',
                targetType: 'session',
                targetId: session.id,
                ipAddress: session.ipAddress,
                userAgent: session.userAgent,
                metadata: { authMethod: 'credential' },
                dbInstance,
              });
            } catch {
              // Audit recording error must not block sign in
            }
          },
        },
        delete: {
          after: async (session) => {
            if (session?.userId) {
              try {
                await recordAuthAuditEvent({
                  userId: session.userId,
                  action: 'sign_out',
                  targetType: 'session',
                  targetId: session.id,
                  ipAddress: session.ipAddress,
                  userAgent: session.userAgent,
                  dbInstance,
                });
              } catch {
                // Audit recording error must not block sign out
              }
            }
          },
        },
      },
    },
  });
}

export const auth = createAuthInstance();

export * from './workspace-guard';
export * from './audit';
export * from './rate-limit';
export * from './android-token';
