import { eq, and } from 'drizzle-orm';
import { verifyPassword } from 'better-auth/crypto';
import { db } from '@/server/db';
import { users, accounts } from '@/server/db/schema';
import {
  issueAndroidTokenPair,
  checkSignInRateLimit,
  createRateLimitProblemResponse,
  recordAuthAuditEvent,
} from '@/server/auth';

function getClientIp(req: Request): string {
  const forwardedFor = req.headers.get('x-forwarded-for');
  if (forwardedFor) {
    return forwardedFor.split(',')[0]?.trim() || '127.0.0.1';
  }
  return req.headers.get('x-real-ip') || '127.0.0.1';
}

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const userAgent = req.headers.get('user-agent') || 'Vitaliq-Android';

  let body: { email?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return new Response(
      JSON.stringify({
        type: 'https://health.goutamprusty.com/problems/validation-error',
        title: 'Validation Failed',
        status: 422,
        detail: 'Request body must be valid JSON.',
        instance: '/api/v1/auth/android/token',
      }),
      { status: 422, headers: { 'Content-Type': 'application/problem+json' } },
    );
  }

  const { email, password } = body;
  if (!email || !password) {
    return new Response(
      JSON.stringify({
        type: 'https://health.goutamprusty.com/problems/validation-error',
        title: 'Validation Failed',
        status: 422,
        detail: 'Email and password are required.',
        instance: '/api/v1/auth/android/token',
      }),
      { status: 422, headers: { 'Content-Type': 'application/problem+json' } },
    );
  }

  // Rate limit check (5/min/IP and 10/hour/account)
  const rateLimit = await checkSignInRateLimit({ ip, email });
  if (!rateLimit.allowed) {
    return createRateLimitProblemResponse(rateLimit.retryAfter, '/api/v1/auth/android/token');
  }

  const normalizedEmail = email.toLowerCase().trim();

  // Find user
  const userRow = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);

  if (!userRow[0]) {
    // Generic error to prevent account enumeration
    return new Response(
      JSON.stringify({
        type: 'https://health.goutamprusty.com/problems/unauthenticated',
        title: 'Authentication Failed',
        status: 401,
        detail: 'Invalid email or password.',
        instance: '/api/v1/auth/android/token',
      }),
      { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
    );
  }

  // Find credential account
  const accountRow = await db
    .select()
    .from(accounts)
    .where(and(eq(accounts.userId, userRow[0].id), eq(accounts.providerId, 'credential')))
    .limit(1);

  if (!accountRow[0]?.password) {
    return new Response(
      JSON.stringify({
        type: 'https://health.goutamprusty.com/problems/unauthenticated',
        title: 'Authentication Failed',
        status: 401,
        detail: 'Invalid email or password.',
        instance: '/api/v1/auth/android/token',
      }),
      { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
    );
  }

  // Verify password with Better Auth library-provided cryptography
  const isValid = await verifyPassword({
    hash: accountRow[0].password,
    password,
  });

  if (!isValid) {
    return new Response(
      JSON.stringify({
        type: 'https://health.goutamprusty.com/problems/unauthenticated',
        title: 'Authentication Failed',
        status: 401,
        detail: 'Invalid email or password.',
        instance: '/api/v1/auth/android/token',
      }),
      { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
    );
  }

  // Issue Android access token and rotating refresh token
  const tokenPair = await issueAndroidTokenPair({
    userId: userRow[0].id,
    userAgent,
    ipAddress: ip,
  });

  // Record audit log event
  await recordAuthAuditEvent({
    userId: userRow[0].id,
    action: 'sign_in',
    targetType: 'android_token',
    ipAddress: ip,
    userAgent,
    metadata: { client: 'android' },
  });

  return Response.json(
    {
      access_token: tokenPair.accessToken,
      refresh_token: tokenPair.refreshToken,
      token_type: tokenPair.tokenType,
      expires_in: tokenPair.expiresIn,
    },
    {
      headers: {
        'Cache-Control': 'no-store',
      },
    },
  );
}
