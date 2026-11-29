import 'server-only';
import { eq, and, desc, lte, sql } from 'drizzle-orm';
import type { DatabaseOrTransaction } from '../../db/client';
import { profiles, profileVersions } from '../../db/schema';
import {
  type ProfileResponse,
  type ProfileUpdateRequest,
  type ProfileVersionResponse,
  type ProfileVersionCreateRequest,
  type ProfileSex,
  type ProfileGoals,
  type GlucoseUnit,
  type PaginationQuery,
} from '@vitaliq/contracts';
import {
  decodeCursor,
  buildKeysetCondition,
  buildPaginatedResponse,
  type PaginatedResult,
} from '../../http/pagination';
import { ConflictError } from '../../http/errors';

export function mapProfileVersionRow(
  row: typeof profileVersions.$inferSelect,
): ProfileVersionResponse {
  return {
    id: row.id,
    workspace_id: row.workspaceId,
    effective_from: row.effectiveFrom,
    date_of_birth: row.dateOfBirth,
    sex: row.sex as ProfileSex,
    height_cm: Number(row.heightCm),
    superseded_by: row.supersededBy ?? null,
    created_at: new Date(row.createdAt).toISOString(),
  };
}

/**
 * Retrieves the current profile preferences for a workspace along with its
 * latest profile version (or null if none exists).
 * If no profile row exists yet, seeds default preferences.
 */
export async function getProfileWithLatestVersion(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
): Promise<ProfileResponse> {
  let [profileRow] = await dbOrTx
    .select()
    .from(profiles)
    .where(eq(profiles.workspaceId, workspaceId))
    .limit(1);

  if (!profileRow) {
    const [inserted] = await dbOrTx
      .insert(profiles)
      .values({
        workspaceId,
        timezone: 'UTC',
        displayGlucoseUnit: 'mg_dl',
        dietaryPreferences: [],
        goals: {},
      })
      .returning();
    profileRow = inserted!;
  }

  const [latestVersionRow] = await dbOrTx
    .select()
    .from(profileVersions)
    .where(eq(profileVersions.workspaceId, workspaceId))
    .orderBy(desc(profileVersions.effectiveFrom), desc(profileVersions.id))
    .limit(1);

  return {
    timezone: profileRow.timezone,
    display_glucose_unit: profileRow.displayGlucoseUnit as GlucoseUnit,
    dietary_preferences: profileRow.dietaryPreferences ?? [],
    goals: (profileRow.goals ?? {}) as ProfileGoals,
    updated_at: new Date(profileRow.updatedAt).toISOString(),
    latest_version: latestVersionRow ? mapProfileVersionRow(latestVersionRow) : null,
  };
}

/**
 * Updates profile preferences for a workspace. Rejects attempts to mutate
 * height/DOB/sex or inject workspace.
 */
export async function updateProfilePreferences(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  patch: ProfileUpdateRequest,
): Promise<ProfileResponse> {
  const updateValues: Partial<typeof profiles.$inferInsert> = {
    updatedAt: new Date().toISOString(),
  };

  if (patch.timezone !== undefined) {
    updateValues.timezone = patch.timezone;
  }
  if (patch.display_glucose_unit !== undefined) {
    updateValues.displayGlucoseUnit = patch.display_glucose_unit;
  }
  if (patch.dietary_preferences !== undefined) {
    updateValues.dietaryPreferences = patch.dietary_preferences;
  }
  if (patch.goals !== undefined) {
    updateValues.goals = patch.goals;
  }

  const [updated] = await dbOrTx
    .insert(profiles)
    .values({
      workspaceId,
      timezone: patch.timezone ?? 'UTC',
      displayGlucoseUnit: patch.display_glucose_unit ?? 'mg_dl',
      dietaryPreferences: patch.dietary_preferences ?? [],
      goals: patch.goals ?? {},
    })
    .onConflictDoUpdate({
      target: profiles.workspaceId,
      set: updateValues,
    })
    .returning();

  const [latestVersionRow] = await dbOrTx
    .select()
    .from(profileVersions)
    .where(eq(profileVersions.workspaceId, workspaceId))
    .orderBy(desc(profileVersions.effectiveFrom), desc(profileVersions.id))
    .limit(1);

  return {
    timezone: updated!.timezone,
    display_glucose_unit: updated!.displayGlucoseUnit as GlucoseUnit,
    dietary_preferences: updated!.dietaryPreferences ?? [],
    goals: (updated!.goals ?? {}) as ProfileGoals,
    updated_at: new Date(updated!.updatedAt).toISOString(),
    latest_version: latestVersionRow ? mapProfileVersionRow(latestVersionRow) : null,
  };
}

/**
 * Lists profile versions for a workspace, paginated by keyset (effective_from DESC, id DESC).
 */
export async function listProfileVersions(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  query: PaginationQuery,
): Promise<PaginatedResult<ProfileVersionResponse>> {
  const limit = query.limit ?? 50;
  const conditions = [eq(profileVersions.workspaceId, workspaceId)];

  if (query.cursor) {
    const decoded = decodeCursor(query.cursor);
    conditions.push(
      buildKeysetCondition({
        cursor: decoded,
        sortColumn: profileVersions.effectiveFrom,
        idColumn: profileVersions.id,
        direction: 'desc',
      }),
    );
  }

  const rows = await dbOrTx
    .select()
    .from(profileVersions)
    .where(and(...conditions))
    .orderBy(desc(profileVersions.effectiveFrom), desc(profileVersions.id))
    .limit(limit + 1);

  const mapped = rows.map(mapProfileVersionRow);

  return buildPaginatedResponse({
    rows: mapped,
    limit,
    getSortKey: (item) => item.effective_from,
    getId: (item) => item.id,
  });
}

/**
 * Creates an append-only profile version for a workspace.
 * Uses a workspace transaction-level advisory lock to serialize duplicate checks and inserts.
 * Returns 409 Conflict if a version already exists for the given effective_from date.
 */
export async function createProfileVersion(
  tx: DatabaseOrTransaction,
  workspaceId: string,
  input: ProfileVersionCreateRequest,
): Promise<ProfileVersionResponse> {
  // 1. Acquire workspace transaction advisory lock
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`);

  // 2. Check for duplicate effective_from date in workspace
  const [existing] = await tx
    .select({ id: profileVersions.id })
    .from(profileVersions)
    .where(
      and(
        eq(profileVersions.workspaceId, workspaceId),
        eq(profileVersions.effectiveFrom, input.effective_from),
      ),
    )
    .limit(1);

  if (existing) {
    throw new ConflictError(
      `A profile version effective from ${input.effective_from} already exists in this workspace.`,
    );
  }

  // 3. Insert append-only version record
  const [created] = await tx
    .insert(profileVersions)
    .values({
      workspaceId,
      effectiveFrom: input.effective_from,
      dateOfBirth: input.date_of_birth,
      sex: input.sex,
      heightCm: String(input.height_cm),
    })
    .returning();

  return mapProfileVersionRow(created!);
}

/**
 * Resolves the profile version in effect for a given target date.
 * Returns the latest version where effective_from <= targetDate.
 * If targetDate is earlier than the earliest version, returns null.
 */
export async function getProfileVersionInEffect(
  dbOrTx: DatabaseOrTransaction,
  workspaceId: string,
  targetDate: string,
): Promise<ProfileVersionResponse | null> {
  const [row] = await dbOrTx
    .select()
    .from(profileVersions)
    .where(
      and(
        eq(profileVersions.workspaceId, workspaceId),
        lte(profileVersions.effectiveFrom, targetDate),
      ),
    )
    .orderBy(desc(profileVersions.effectiveFrom), desc(profileVersions.id))
    .limit(1);

  return row ? mapProfileVersionRow(row) : null;
}
