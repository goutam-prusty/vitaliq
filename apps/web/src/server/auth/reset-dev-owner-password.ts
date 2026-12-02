import 'server-only';
import { hashPassword } from 'better-auth/crypto';
import { and, eq } from 'drizzle-orm';
import { db as defaultDb } from '../db';
import type { AppDatabase } from '../db/client';
import { accounts, users, workspaceMembers } from '../db/schema';

export const ALLOWED_DEV_DB_HOSTS = new Set([
  'ep-ancient-snow-biah0cfe-pooler.c-5.ap-southeast-1.aws.neon.tech',
  'ep-ancient-snow-biah0cfe.c-5.ap-southeast-1.aws.neon.tech',
]);

export const ALLOWED_DEV_OWNER_EMAILS = new Set([
  'owner@vitaliq.dev',
  'owner@vitaliq.test',
]);

export interface EnvValidationInput {
  nodeEnv?: string;
  appBaseUrl?: string;
  databaseUrl?: string;
}

export function assertDevelopmentEnvironment(input: EnvValidationInput): void {
  if (input.nodeEnv === 'production') {
    throw new Error('Refusing to run in NODE_ENV=production.');
  }

  if (input.appBaseUrl?.includes('health.goutamprusty.com')) {
    throw new Error('Refusing to run against production APP_BASE_URL.');
  }

  if (!input.databaseUrl) {
    throw new Error('DATABASE_URL or DATABASE_URL_UNPOOLED is not configured.');
  }

  let hostname: string;
  try {
    hostname = new URL(input.databaseUrl).hostname;
  } catch {
    throw new Error('Invalid database URL configuration.');
  }

  if (!ALLOWED_DEV_DB_HOSTS.has(hostname)) {
    throw new Error('Refusing to run: database host is not an allowlisted development endpoint.');
  }
}

export interface ResetDevOwnerPasswordOptions {
  email: string;
  password: string;
  dbInstance?: AppDatabase;
}

export interface ResetDevOwnerPasswordResult {
  success: boolean;
  reason?:
    | 'validation_failed'
    | 'unauthorized_email'
    | 'user_not_found'
    | 'invalid_owner_membership'
    | 'invalid_credential_account';
  message: string;
}

export async function resetDevOwnerPassword(
  options: ResetDevOwnerPasswordOptions,
): Promise<ResetDevOwnerPasswordResult> {
  const normalizedEmail = options.email.trim().toLowerCase();
  if (!ALLOWED_DEV_OWNER_EMAILS.has(normalizedEmail)) {
    return {
      success: false,
      reason: 'unauthorized_email',
      message: 'Email is not an authorized synthetic development owner account.',
    };
  }

  if (!options.password || options.password.length < 12) {
    return {
      success: false,
      reason: 'validation_failed',
      message: 'Password must be at least 12 characters.',
    };
  }

  const dbInstance = options.dbInstance ?? defaultDb;
  const hashedPassword = await hashPassword(options.password);

  return await dbInstance.transaction(async (tx) => {
    const matchedUsers = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, normalizedEmail));

    const matchedUser = matchedUsers[0];
    if (matchedUsers.length !== 1 || !matchedUser) {
      return {
        success: false,
        reason: 'user_not_found',
        message: `Expected exactly 1 user for ${normalizedEmail}, found ${matchedUsers.length}.`,
      };
    }

    const userId = matchedUser.id;

    const ownerMemberships = await tx
      .select({ workspaceId: workspaceMembers.workspaceId })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.userId, userId), eq(workspaceMembers.role, 'owner')));

    if (ownerMemberships.length !== 1) {
      return {
        success: false,
        reason: 'invalid_owner_membership',
        message: `Expected exactly 1 owner membership for ${normalizedEmail}, found ${ownerMemberships.length}.`,
      };
    }

    const credentialAccounts = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.userId, userId), eq(accounts.providerId, 'credential')));

    const credentialAccount = credentialAccounts[0];
    if (credentialAccounts.length !== 1 || !credentialAccount) {
      return {
        success: false,
        reason: 'invalid_credential_account',
        message: `Expected exactly 1 credential account for ${normalizedEmail}, found ${credentialAccounts.length}.`,
      };
    }

    await tx
      .update(accounts)
      .set({
        password: hashedPassword,
        updatedAt: new Date(),
      })
      .where(eq(accounts.id, credentialAccount.id));

    return {
      success: true,
      message: `Password updated for ${normalizedEmail}.`,
    };
  });
}
