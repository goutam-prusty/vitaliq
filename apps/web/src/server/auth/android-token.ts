import 'server-only';
import crypto from 'node:crypto';
import { eq, and, sql } from 'drizzle-orm';
import { getEnv } from '../core/env';
import { db as defaultDb } from '../db';
import type { AppDatabase } from '../db/client';
import { androidRefreshTokens, workspaceMembers } from '../db/schema';
import { hashAuditIdentifier } from './audit';

export interface AndroidTokenPayload {
  sub: string; // userId
  workspaceId: string;
  familyId: string;
  type: 'android_access';
  iat: number;
  exp: number;
}

export interface AndroidTokenPair {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number; // in seconds (e.g. 900 = 15m)
}

const ACCESS_TOKEN_TTL_SECONDS = 15 * 60; // 15 minutes
const REFRESH_TOKEN_TTL_DAYS = 30; // 30 days

function base64UrlEncode(str: string): string {
  return Buffer.from(str)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(str: string): string {
  let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) {
    base64 += '=';
  }
  return Buffer.from(base64, 'base64').toString('utf8');
}

function signHmac(data: string, secret: string): string {
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(data);
  return base64UrlEncode(hmac.digest('binary'));
}

/**
 * Sign an Android short-lived access token using BETTER_AUTH_SECRET.
 */
export function signAndroidAccessToken(
  payload: Omit<AndroidTokenPayload, 'type' | 'iat' | 'exp'>,
  ttlSeconds = ACCESS_TOKEN_TTL_SECONDS,
): string {
  const env = getEnv();
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: AndroidTokenPayload = {
    ...payload,
    type: 'android_access',
    iat: now,
    exp: now + ttlSeconds,
  };

  const header = { alg: 'HS256', typ: 'JWT' };
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(fullPayload));
  const signature = signHmac(`${encodedHeader}.${encodedPayload}`, env.BETTER_AUTH_SECRET);

  return `${encodedHeader}.${encodedPayload}.${signature}`;
}

/**
 * Verify and decode an Android access token.
 */
export function verifyAndroidAccessToken(token: string): AndroidTokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, signature] = parts;
    if (!headerB64 || !payloadB64 || !signature) return null;

    const env = getEnv();
    const expectedSignature = signHmac(`${headerB64}.${payloadB64}`, env.BETTER_AUTH_SECRET);

    // Constant-time signature comparison to prevent timing attacks
    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expectedSignature);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const payload = JSON.parse(base64UrlDecode(payloadB64)) as AndroidTokenPayload;
    if (payload.type !== 'android_access') return null;

    const now = Math.floor(Date.now() / 1000);
    if (payload.exp <= now) return null;

    return payload;
  } catch {
    return null;
  }
}

/**
 * Generate a cryptographically secure random refresh token string.
 * Format: vtr_<64 hex chars>
 */
export function generateRawRefreshToken(): string {
  return `vtr_${crypto.randomBytes(32).toString('hex')}`;
}

/**
 * Issue a new token pair for Android login or bootstrap.
 */
export async function issueAndroidTokenPair(params: {
  userId: string;
  workspaceId?: string;
  userAgent?: string | null;
  ipAddress?: string | null;
  dbInstance?: AppDatabase;
}): Promise<AndroidTokenPair> {
  const { userId, userAgent, ipAddress, dbInstance = defaultDb } = params;

  let resolvedWorkspaceId = params.workspaceId;
  if (!resolvedWorkspaceId) {
    const member = await dbInstance
      .select({ workspaceId: workspaceMembers.workspaceId })
      .from(workspaceMembers)
      .where(eq(workspaceMembers.userId, userId))
      .limit(1);

    if (!member[0]?.workspaceId) {
      throw new Error(`User ${userId} does not belong to any workspace.`);
    }
    resolvedWorkspaceId = member[0].workspaceId;
  }

  const familyId = crypto.randomUUID();
  const rawRefreshToken = generateRawRefreshToken();
  const tokenHash = hashAuditIdentifier(rawRefreshToken);
  if (!tokenHash) throw new Error('Failed to generate token hash');

  const now = new Date();
  const refreshExpiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

  await dbInstance.insert(androidRefreshTokens).values({
    userId,
    familyId,
    tokenHash,
    expiresAt: refreshExpiresAt,
    userAgent: userAgent || null,
    ipAddress: ipAddress || null,
  });

  const accessToken = signAndroidAccessToken({
    sub: userId,
    workspaceId: resolvedWorkspaceId,
    familyId,
  });

  return {
    accessToken,
    refreshToken: rawRefreshToken,
    tokenType: 'Bearer',
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  };
}

/**
 * Rotate an Android refresh token atomically.
 * Detects token reuse (OD-05): if a revoked token is used, invalidates the whole family!
 * Concurrency protection:
 * 1. Non-blocking per-tokenHash advisory lock (`pg_try_advisory_xact_lock`) rejects
 *    concurrent duplicate requests across instances without revoking the winner's family.
 * 2. Blocking per-familyId advisory lock (`pg_advisory_xact_lock`) serializes all
 *    refresh operations within the same token family.
 */
export async function rotateAndroidRefreshToken(params: {
  refreshToken: string;
  userAgent?: string | null;
  ipAddress?: string | null;
  dbInstance?: AppDatabase;
}): Promise<AndroidTokenPair | null> {
  const { refreshToken, userAgent, ipAddress, dbInstance = defaultDb } = params;
  const tokenHash = hashAuditIdentifier(refreshToken);
  if (!tokenHash) return null;

  return await dbInstance.transaction(async (tx) => {
    // Non-blocking per-token lock: if another instance/request is currently rotating
    // this exact tokenHash, reject the duplicate immediately without revoking the family.
    const lockResult = await tx.execute(
      sql`SELECT pg_try_advisory_xact_lock(hashtext('android_refresh_token:' || ${tokenHash})) AS acquired`,
    );
    const acquired = Boolean((lockResult.rows[0] as { acquired?: boolean } | undefined)?.acquired);
    if (!acquired) {
      return null;
    }

    const existing = await tx
      .select()
      .from(androidRefreshTokens)
      .where(eq(androidRefreshTokens.tokenHash, tokenHash))
      .limit(1);

    const row = existing[0];
    if (!row) return null;

    // Serialize all refresh operations for the same token family across instances.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('android_refresh:' || ${row.familyId}))`,
    );

    // Re-read after acquiring the family lock to observe the latest committed state.
    const latest = await tx
      .select()
      .from(androidRefreshTokens)
      .where(eq(androidRefreshTokens.id, row.id))
      .limit(1);

    const currentRow = latest[0];
    if (!currentRow) return null;

    const now = new Date();

    // Reuse detection: we hold the per-token lock, so if the token is already revoked,
    // check whether it falls within the bounded 10-second grace period using PostgreSQL time.
    // Within 10s: reject the duplicate without revoking the winner's family.
    // After 10s: treat as a genuine replay and invalidate the entire family.
    if (currentRow.revokedAt) {
      const graceCheck = await tx.execute(
        sql`SELECT (${androidRefreshTokens.revokedAt} > NOW() - INTERVAL '10 seconds') AS within_grace FROM ${androidRefreshTokens} WHERE ${androidRefreshTokens.id} = ${currentRow.id}`,
      );
      const withinGrace = Boolean(
        (graceCheck.rows[0] as { within_grace?: boolean } | undefined)?.within_grace,
      );
      if (!withinGrace) {
        await tx
          .update(androidRefreshTokens)
          .set({ revokedAt: now, updatedAt: now })
          .where(eq(androidRefreshTokens.familyId, currentRow.familyId));
      }
      return null;
    }

    // Expiry check
    if (new Date(currentRow.expiresAt) <= now) {
      return null;
    }

    // Atomically claim the unrevoked token row (conditional update)
    // Only the single request that transitions revoked_at from NULL to now receives a returned row.
    const claimed = await tx
      .update(androidRefreshTokens)
      .set({ revokedAt: sql`NOW()`, updatedAt: sql`NOW()` })
      .where(
        and(
          eq(androidRefreshTokens.id, currentRow.id),
          sql`${androidRefreshTokens.revokedAt} IS NULL`,
        ),
      )
      .returning();

    const claimedRow = claimed[0];
    if (!claimedRow) {
      // The token was claimed by a concurrent request during this transaction.
      // The losing request must not issue replacement credentials and must not
      // revoke the family (since the winning request is legitimate).
      return null;
    }

    // Resolve user workspace
    const member = await tx
      .select({ workspaceId: workspaceMembers.workspaceId })
      .from(workspaceMembers)
      .where(eq(workspaceMembers.userId, claimedRow.userId))
      .limit(1);

    if (!member[0]?.workspaceId) return null;

    // Issue new rotating refresh token in the same family
    const newRawRefreshToken = generateRawRefreshToken();
    const newTokenHash = hashAuditIdentifier(newRawRefreshToken);
    if (!newTokenHash) return null;

    const newRefreshExpiry = new Date(now.getTime() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

    await tx.insert(androidRefreshTokens).values({
      userId: claimedRow.userId,
      familyId: claimedRow.familyId,
      tokenHash: newTokenHash,
      expiresAt: newRefreshExpiry,
      userAgent: userAgent || claimedRow.userAgent,
      ipAddress: ipAddress || claimedRow.ipAddress,
    });

    const accessToken = signAndroidAccessToken({
      sub: claimedRow.userId,
      workspaceId: member[0].workspaceId,
      familyId: claimedRow.familyId,
    });

    return {
      accessToken,
      refreshToken: newRawRefreshToken,
      tokenType: 'Bearer',
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    };
  });
}

/**
 * Revoke an Android token family (server-side revocation).
 */
export async function revokeAndroidTokenFamily(
  familyId: string,
  dbInstance: AppDatabase = defaultDb,
): Promise<void> {
  const now = new Date();
  await dbInstance
    .update(androidRefreshTokens)
    .set({ revokedAt: now, updatedAt: now })
    .where(eq(androidRefreshTokens.familyId, familyId));
}

/**
 * Revoke all Android tokens for a user (e.g. on password change).
 */
export async function revokeAllAndroidTokensForUser(
  userId: string,
  dbInstance: AppDatabase = defaultDb,
): Promise<void> {
  const now = new Date();
  await dbInstance
    .update(androidRefreshTokens)
    .set({ revokedAt: now, updatedAt: now })
    .where(
      and(eq(androidRefreshTokens.userId, userId), sql`${androidRefreshTokens.revokedAt} IS NULL`),
    );
}

/**
 * Validate that an Android access token's family has not been revoked on the server.
 */
export async function isAndroidTokenActive(
  familyId: string,
  dbInstance: AppDatabase = defaultDb,
): Promise<boolean> {
  const now = new Date();
  // Family is active if there is at least one active, non-revoked refresh token in the family
  const activeTokens = await dbInstance
    .select({ id: androidRefreshTokens.id })
    .from(androidRefreshTokens)
    .where(
      and(
        eq(androidRefreshTokens.familyId, familyId),
        sql`${androidRefreshTokens.revokedAt} IS NULL`,
        sql`${androidRefreshTokens.expiresAt} > ${now}`,
      ),
    )
    .limit(1);

  return activeTokens.length > 0;
}
