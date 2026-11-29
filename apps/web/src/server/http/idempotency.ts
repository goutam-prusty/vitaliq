import 'server-only';
import crypto from 'node:crypto';
import { sql, eq, and } from 'drizzle-orm';
import type { AppDatabase, DatabaseOrTransaction } from '../db/client';
import { db as defaultDb } from '../db';
import { httpIdempotencyKeys } from '../db/schema';
import { BadRequestError, IdempotencyMismatchError } from './errors';

export const IDEMPOTENCY_KEY_HEADER = 'idempotency-key';
export const MAX_IDEMPOTENCY_KEY_LENGTH = 255;
export const IDEMPOTENCY_RETENTION_DAYS = 30;

export interface IdempotencyResult<T = unknown> {
  status: number;
  body: T;
  cached: boolean;
}

/**
 * Validates the Idempotency-Key header value.
 * Throws BadRequestError (400) if key is empty or exceeds max length.
 */
export function validateIdempotencyKey(key: string | null | undefined): string | null {
  if (!key) return null;
  const trimmed = key.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
    throw new BadRequestError(
      `Idempotency-Key must be a non-empty string of at most ${MAX_IDEMPOTENCY_KEY_LENGTH} characters.`,
    );
  }
  return trimmed;
}

/**
 * Computes a deterministic SHA-256 hash of the normalized request parameters.
 * Does not store raw payloads or credentials.
 */
export function computeRequestHash(params: {
  method: string;
  path: string;
  body: unknown;
}): string {
  const { method, path, body } = params;
  const normalizedPayload = typeof body === 'string' ? body : JSON.stringify(body ?? {});
  const data = `${method.toUpperCase()}:${path}:${normalizedPayload}`;
  return crypto.createHash('sha256').update(data).digest('hex');
}

/**
 * Coordinates transactional idempotency for non-sync creation requests.
 * Uses workspace-and-key scoped PostgreSQL advisory locks:
 * pg_advisory_xact_lock(hashtext(workspace_id), hashtext(key)).
 * Ensures concurrent identical requests return the same response without duplicate creation.
 */
export async function withIdempotency<T>(params: {
  dbInstance?: AppDatabase;
  workspaceId: string;
  key: string | null;
  method: string;
  path: string;
  body: unknown;
  action: (tx: DatabaseOrTransaction) => Promise<{ status: number; body: T }>;
}): Promise<IdempotencyResult<T>> {
  const { dbInstance = defaultDb, workspaceId, key, method, path, body, action } = params;

  // If no key provided, execute action directly in a transaction
  if (!key) {
    return await dbInstance.transaction(async (tx) => {
      const result = await action(tx);
      return {
        status: result.status,
        body: result.body,
        cached: false,
      };
    });
  }

  const validatedKey = validateIdempotencyKey(key)!;
  const requestHash = computeRequestHash({ method, path, body });

  return await dbInstance.transaction(async (tx) => {
    // 1. Acquire transaction-level advisory lock on (workspaceId, key)
    // pg_advisory_xact_lock(int4, int4) automatically releases on transaction commit/rollback
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}), hashtext(${validatedKey}))`,
    );

    const now = new Date();

    // 2. Query existing key within the lock
    const existingRows = await tx
      .select()
      .from(httpIdempotencyKeys)
      .where(
        and(
          eq(httpIdempotencyKeys.workspaceId, workspaceId),
          eq(httpIdempotencyKeys.key, validatedKey),
        ),
      )
      .limit(1);

    const existing = existingRows[0];
    if (existing) {
      const isExpired = new Date(existing.expiresAt) <= now;

      if (!isExpired) {
        // Compare request hashes
        if (existing.requestHash !== requestHash) {
          throw new IdempotencyMismatchError();
        }

        // If completed, return original cached response
        if (existing.responseStatus !== null) {
          return {
            status: existing.responseStatus,
            body: existing.responseBody as T,
            cached: true,
          };
        }
      }
    }

    // 3. Execute the resource creation action
    const result = await action(tx);

    // 4. Atomically persist the completed idempotency record in the same transaction
    const expiresAt = new Date(now.getTime() + IDEMPOTENCY_RETENTION_DAYS * 24 * 60 * 60 * 1000);

    await tx
      .insert(httpIdempotencyKeys)
      .values({
        workspaceId,
        key: validatedKey,
        requestHash,
        responseStatus: result.status,
        responseBody: (result.body as Record<string, unknown>) ?? null,
        createdAt: now.toISOString(),
        expiresAt: expiresAt.toISOString(),
      })
      .onConflictDoUpdate({
        target: [httpIdempotencyKeys.workspaceId, httpIdempotencyKeys.key],
        set: {
          requestHash,
          responseStatus: result.status,
          responseBody: (result.body as Record<string, unknown>) ?? null,
          createdAt: now.toISOString(),
          expiresAt: expiresAt.toISOString(),
        },
      });

    return {
      status: result.status,
      body: result.body,
      cached: false,
    };
  });
}
