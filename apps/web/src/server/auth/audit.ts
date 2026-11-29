import 'server-only';
import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db as defaultDb } from '../db';
import type { AppDatabase } from '../db/client';
import { auditLog, workspaceMembers } from '../db/schema';

export type AuthAuditAction = 'sign_in' | 'sign_out' | 'password_change' | 'session_revoke';

/**
 * Hash IP addresses and User-Agents using SHA-256 for privacy.
 * Per SECURITY_AND_PRIVACY §3 & §6.
 */
export function hashAuditIdentifier(value: string | null | undefined): string | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return crypto.createHash('sha256').update(trimmed).digest('hex');
}

/**
 * Redact sensitive fields from audit metadata.
 * Passwords, tokens, database URLs, and health payloads must NEVER be recorded.
 */
const FORBIDDEN_METADATA_KEYS = new Set([
  'password',
  'newpassword',
  'currentpassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'sessiontoken',
  'secret',
  'authorization',
  'cookie',
  'systolic',
  'diastolic',
  'glucose',
  'payload',
  'body',
]);

export function sanitizeAuditMetadata(
  meta: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!meta || typeof meta !== 'object') return {};
  const sanitized: Record<string, unknown> = {};

  for (const [key, val] of Object.entries(meta)) {
    const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (FORBIDDEN_METADATA_KEYS.has(normalizedKey)) {
      continue;
    }
    if (val !== undefined && typeof val !== 'function') {
      sanitized[key] = val;
    }
  }

  return sanitized;
}

export interface RecordAuthAuditParams {
  userId: string;
  workspaceId?: string;
  action: AuthAuditAction;
  targetType?: string;
  targetId?: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
  dbInstance?: AppDatabase;
}

/**
 * Record an authentication audit event to `audit_log`.
 */
export async function recordAuthAuditEvent(params: RecordAuthAuditParams): Promise<void> {
  const {
    userId,
    action,
    targetType,
    targetId,
    ipAddress,
    userAgent,
    metadata,
    dbInstance = defaultDb,
  } = params;

  let resolvedWorkspaceId = params.workspaceId;

  if (!resolvedWorkspaceId) {
    const membership = await dbInstance
      .select({ workspaceId: workspaceMembers.workspaceId })
      .from(workspaceMembers)
      .where(eq(workspaceMembers.userId, userId))
      .limit(1);

    if (membership[0]?.workspaceId) {
      resolvedWorkspaceId = membership[0].workspaceId;
    }
  }

  if (!resolvedWorkspaceId) {
    // If user has no workspace yet, cannot record foreign-keyed audit row.
    return;
  }

  await dbInstance.insert(auditLog).values({
    workspaceId: resolvedWorkspaceId,
    actorUserId: userId,
    action,
    targetType: targetType || 'session',
    targetId: targetId || null,
    ipHash: hashAuditIdentifier(ipAddress),
    userAgentHash: hashAuditIdentifier(userAgent),
    metadata: sanitizeAuditMetadata(metadata),
  });
}
