import 'server-only';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../db';
import type { AppDatabase } from '../db/client';
import { rateLimits } from '../db/schema';
import { hashAuditIdentifier } from './audit';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfter: number;
}

/**
 * Atomic PostgreSQL-backed rate limiter (OD-10).
 * Increments counter or resets if window has passed.
 */
export async function consumeRateLimit(params: {
  key: string;
  limit: number;
  windowSeconds: number;
  dbInstance?: AppDatabase;
}): Promise<RateLimitResult> {
  const { key, limit, windowSeconds, dbInstance = defaultDb } = params;
  const now = new Date();
  const windowMs = windowSeconds * 1000;
  const newExpiry = new Date(now.getTime() + windowMs);

  // Atomic upsert with window expiration reset in PostgreSQL
  const result = await dbInstance
    .insert(rateLimits)
    .values({
      key,
      count: 1,
      expiresAt: newExpiry,
      createdAt: now,
    })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`CASE 
          WHEN ${rateLimits.expiresAt} <= ${now} THEN 1 
          ELSE ${rateLimits.count} + 1 
        END`,
        expiresAt: sql`CASE 
          WHEN ${rateLimits.expiresAt} <= ${now} THEN ${newExpiry} 
          ELSE ${rateLimits.expiresAt} 
        END`,
      },
    })
    .returning({
      count: rateLimits.count,
      expiresAt: rateLimits.expiresAt,
    });

  const row = result[0];
  if (!row) {
    return { allowed: true, remaining: limit - 1, retryAfter: 0 };
  }

  const currentCount = row.count;
  const expiryTime = new Date(row.expiresAt).getTime();
  const retryAfter = Math.max(1, Math.ceil((expiryTime - now.getTime()) / 1000));

  if (currentCount > limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfter,
    };
  }

  return {
    allowed: true,
    remaining: Math.max(0, limit - currentCount),
    retryAfter: 0,
  };
}

export interface SignInRateLimitParams {
  ip?: string | null;
  email?: string | null;
  dbInstance?: AppDatabase;
}

/**
 * Check sign-in rate limits per API_SPECIFICATION §5.8:
 * - 5 requests / min per IP
 * - 10 requests / hour per account
 */
export async function checkSignInRateLimit(
  params: SignInRateLimitParams,
): Promise<{ allowed: boolean; retryAfter: number }> {
  const { ip, email, dbInstance = defaultDb } = params;

  // 1. IP check: 5 / min (60s)
  if (ip) {
    const ipHash = hashAuditIdentifier(ip);
    const ipResult = await consumeRateLimit({
      key: `signin:ip:${ipHash}`,
      limit: 5,
      windowSeconds: 60,
      dbInstance,
    });

    if (!ipResult.allowed) {
      return { allowed: false, retryAfter: ipResult.retryAfter };
    }
  }

  // 2. Account check: 10 / hour (3600s)
  if (email) {
    const emailHash = hashAuditIdentifier(email.toLowerCase().trim());
    const accountResult = await consumeRateLimit({
      key: `signin:account:${emailHash}`,
      limit: 10,
      windowSeconds: 3600,
      dbInstance,
    });

    if (!accountResult.allowed) {
      return { allowed: false, retryAfter: accountResult.retryAfter };
    }
  }

  return { allowed: true, retryAfter: 0 };
}

/**
 * RFC 9457 Problem Details HTTP 429 response helper
 */
export function createRateLimitProblemResponse(
  retryAfter: number,
  instancePath = '/api/auth/sign-in/email',
): Response {
  const body = {
    type: 'https://health.goutamprusty.com/problems/rate-limited',
    title: 'Rate Limit Exceeded',
    status: 429,
    detail: 'Too many requests. Please try again later.',
    instance: instancePath,
    retry_after: retryAfter,
  };

  return new Response(JSON.stringify(body), {
    status: 429,
    headers: {
      'Content-Type': 'application/problem+json; charset=utf-8',
      'Retry-After': String(retryAfter),
      'Cache-Control': 'no-store',
    },
  });
}
