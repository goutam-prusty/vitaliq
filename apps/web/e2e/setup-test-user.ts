import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

import crypto from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { db } from '../src/server/db';
import {
  users,
  accounts,
  workspaces,
  workspaceMembers,
  profiles,
  rateLimits,
} from '../src/server/db/schema';
import { bloodPressureReadings } from '../src/server/db/schema/blood-pressure';
import { glucoseReadings } from '../src/server/db/schema/glucose';
import { seedWorkspaceDataSources } from '../src/server/db/seed';
import { eq } from 'drizzle-orm';

export async function ensureSmokeTestOwner() {
  // Clear rate limits table before E2E tests run so test runs are never blocked
  await db.delete(rateLimits);
  // Clear blood pressure and glucose readings so test runs start with clean state
  await db.delete(bloodPressureReadings);
  await db.delete(glucoseReadings);
  const email = 'owner@vitaliq.test';
  const password = 'StrongOwnerPassword123!';
  const hashedPassword = await hashPassword(password);

  const existingUser = await db.select().from(users).where(eq(users.email, email)).limit(1);

  if (existingUser[0]) {
    await db
      .update(accounts)
      .set({ password: hashedPassword })
      .where(eq(accounts.userId, existingUser[0].id));
    console.log('[E2E SETUP] Updated existing owner password in test DB.');
    return;
  }

  const userId = crypto.randomUUID();
  const accountId = crypto.randomUUID();
  const workspaceId = crypto.randomUUID();
  const now = new Date();

  await db.transaction(async (tx) => {
    await tx.insert(users).values({
      id: userId,
      name: 'Owner',
      email,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });

    await tx.insert(accounts).values({
      id: accountId,
      userId,
      accountId: userId,
      providerId: 'credential',
      password: hashedPassword,
      createdAt: now,
      updatedAt: now,
    });

    await tx.insert(workspaces).values({
      id: workspaceId,
      name: 'Primary Workspace',
    });

    await tx.insert(workspaceMembers).values({
      workspaceId,
      userId,
      role: 'owner',
    });

    await tx.insert(profiles).values({
      workspaceId,
      timezone: 'UTC',
      displayGlucoseUnit: 'mg_dl',
      dietaryPreferences: [],
      goals: {},
    });

    await seedWorkspaceDataSources(tx as any, workspaceId);
  });

  console.log('[E2E SETUP] Created new smoke test owner in test DB.');
}

ensureSmokeTestOwner()
  .then(() => {
    console.log('[E2E SETUP COMPLETE]');
    process.exit(0);
  })
  .catch((err) => {
    console.error('[E2E SETUP ERROR]', err);
    process.exit(1);
  });
