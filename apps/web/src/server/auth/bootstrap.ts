import 'server-only';
import crypto from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../db';
import type { AppDatabase } from '../db/client';
import { users, accounts, workspaces, workspaceMembers, profiles } from '../db/schema';
import { seedWorkspaceDataSources } from '../db/seed';

export interface BootstrapOwnerOptions {
  email: string;
  password: string;
  name?: string;
  workspaceName?: string;
  dbInstance?: AppDatabase;
}

export interface BootstrapOwnerResult {
  success: boolean;
  reason?: 'owner_already_exists' | 'validation_failed';
  message: string;
  userId?: string;
  workspaceId?: string;
  email?: string;
}

/**
 * Transactional, idempotent owner bootstrap for Vitaliq.
 * Creates owner identity, workspace, owner membership, default profile, and 8 default data sources.
 * Refuses execution if an owner already exists.
 */
export async function bootstrapOwner(
  options: BootstrapOwnerOptions,
): Promise<BootstrapOwnerResult> {
  const {
    email,
    password,
    name = 'Owner',
    workspaceName = 'Primary Workspace',
    dbInstance = defaultDb,
  } = options;

  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    return {
      success: false,
      reason: 'validation_failed',
      message: 'Invalid email address provided.',
    };
  }

  if (!password || password.length < 12) {
    return {
      success: false,
      reason: 'validation_failed',
      message: 'Password must be at least 12 characters per security policy.',
    };
  }

  return await dbInstance.transaction(async (tx) => {
    // 1. Idempotency Check: Refuse if an owner user or owner membership already exists
    const existingOwners = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(workspaceMembers)
      .where(sql`${workspaceMembers.role} = 'owner'`);

    const ownerCount = existingOwners[0]?.count ?? 0;
    if (ownerCount > 0) {
      return {
        success: false,
        reason: 'owner_already_exists',
        message: 'An owner already exists in this database. Refusing to create another.',
      };
    }

    const existingUsers = await tx.select({ count: sql<number>`count(*)::int` }).from(users);

    const userCount = existingUsers[0]?.count ?? 0;
    if (userCount > 0) {
      return {
        success: false,
        reason: 'owner_already_exists',
        message: 'A user already exists in this database. Refusing to create another.',
      };
    }

    // 2. Hash password with Better Auth library-provided hashing
    const hashedPassword = await hashPassword(password);

    // 3. Generate entity UUIDs
    const userId = crypto.randomUUID();
    const accountId = crypto.randomUUID();
    const workspaceId = crypto.randomUUID();
    const now = new Date();

    // 4. Create User
    await tx.insert(users).values({
      id: userId,
      name: name.trim() || 'Owner',
      email: normalizedEmail,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });

    // 5. Create Account (credential provider)
    await tx.insert(accounts).values({
      id: accountId,
      accountId: userId,
      providerId: 'credential',
      userId,
      password: hashedPassword,
      createdAt: now,
      updatedAt: now,
    });

    // 6. Create Primary Workspace
    await tx.insert(workspaces).values({
      id: workspaceId,
      name: workspaceName.trim() || 'Primary Workspace',
    });

    // 7. Create Owner Workspace Membership
    await tx.insert(workspaceMembers).values({
      workspaceId,
      userId,
      role: 'owner',
    });

    // 8. Create Default Workspace Profile
    await tx.insert(profiles).values({
      workspaceId,
      timezone: 'UTC',
      displayGlucoseUnit: 'mg_dl',
      dietaryPreferences: [],
      goals: {},
    });

    // 9. Seed the 8 Documented Workspace Data Sources
    await seedWorkspaceDataSources(tx as any, workspaceId);

    return {
      success: true,
      message: 'Owner and primary workspace successfully bootstrapped.',
      userId,
      workspaceId,
      email: normalizedEmail,
    };
  });
}
