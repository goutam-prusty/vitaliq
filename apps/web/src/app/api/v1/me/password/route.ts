import { eq, and, ne } from 'drizzle-orm';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { db } from '@/server/db';
import { accounts, sessions } from '@/server/db/schema';
import {
  resolveAuthContext,
  AuthenticationError,
  ForbiddenError,
  recordAuthAuditEvent,
  revokeAllAndroidTokensForUser,
} from '@/server/auth';

function getClientIp(req: Request): string {
  const forwardedFor = req.headers.get('x-forwarded-for');
  if (forwardedFor) {
    return forwardedFor.split(',')[0]?.trim() || '127.0.0.1';
  }
  return req.headers.get('x-real-ip') || '127.0.0.1';
}

export async function POST(req: Request) {
  let authContext;
  try {
    authContext = await resolveAuthContext(req);
  } catch (err) {
    if (err instanceof AuthenticationError || err instanceof ForbiddenError) {
      return err.toResponse('/api/v1/me/password');
    }
    throw err;
  }

  const ip = getClientIp(req);
  const userAgent = req.headers.get('user-agent');

  let body: {
    current_password?: string;
    new_password?: string;
    revoke_other_sessions?: boolean;
  };

  try {
    body = await req.json();
  } catch {
    return new Response(
      JSON.stringify({
        type: 'https://health.goutamprusty.com/problems/validation-error',
        title: 'Validation Failed',
        status: 422,
        detail: 'Request body must be valid JSON.',
        instance: '/api/v1/me/password',
      }),
      { status: 422, headers: { 'Content-Type': 'application/problem+json' } },
    );
  }

  const { current_password, new_password, revoke_other_sessions = true } = body;

  if (!current_password || !new_password) {
    return new Response(
      JSON.stringify({
        type: 'https://health.goutamprusty.com/problems/validation-error',
        title: 'Validation Failed',
        status: 422,
        detail: 'Both current_password and new_password are required.',
        instance: '/api/v1/me/password',
      }),
      { status: 422, headers: { 'Content-Type': 'application/problem+json' } },
    );
  }

  if (new_password.length < 12) {
    return new Response(
      JSON.stringify({
        type: 'https://health.goutamprusty.com/problems/validation-error',
        title: 'Validation Failed',
        status: 422,
        detail: 'New password must be at least 12 characters.',
        instance: '/api/v1/me/password',
      }),
      { status: 422, headers: { 'Content-Type': 'application/problem+json' } },
    );
  }

  // Find user credential account
  const accountRow = await db
    .select()
    .from(accounts)
    .where(and(eq(accounts.userId, authContext.user.id), eq(accounts.providerId, 'credential')))
    .limit(1);

  if (!accountRow[0]?.password) {
    return new Response(
      JSON.stringify({
        type: 'https://health.goutamprusty.com/problems/unauthenticated',
        title: 'Authentication Failed',
        status: 401,
        detail: 'Current password is incorrect.',
        instance: '/api/v1/me/password',
      }),
      { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
    );
  }

  // Verify current password
  const isValid = await verifyPassword({
    hash: accountRow[0].password,
    password: current_password,
  });

  if (!isValid) {
    return new Response(
      JSON.stringify({
        type: 'https://health.goutamprusty.com/problems/unauthenticated',
        title: 'Authentication Failed',
        status: 401,
        detail: 'Current password is incorrect.',
        instance: '/api/v1/me/password',
      }),
      { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
    );
  }

  // Hash new password using library-provided crypto
  const newHashedPassword = await hashPassword(new_password);
  const now = new Date();

  await db
    .update(accounts)
    .set({
      password: newHashedPassword,
      updatedAt: now,
    })
    .where(eq(accounts.id, accountRow[0].id));

  // Revoke other sessions if requested (default true per SECURITY_AND_PRIVACY §3)
  if (revoke_other_sessions) {
    await db
      .delete(sessions)
      .where(
        and(eq(sessions.userId, authContext.user.id), ne(sessions.id, authContext.session.id)),
      );

    await revokeAllAndroidTokensForUser(authContext.user.id);
  }

  // Record audit log event
  await recordAuthAuditEvent({
    userId: authContext.user.id,
    workspaceId: authContext.workspace.id,
    action: 'password_change',
    targetType: 'account',
    targetId: accountRow[0].id,
    ipAddress: ip,
    userAgent,
    metadata: { revokedOtherSessions: revoke_other_sessions },
  });

  return Response.json(
    {
      success: true,
      message: 'Password changed successfully. Other sessions have been revoked.',
    },
    {
      headers: {
        'Cache-Control': 'no-store',
      },
    },
  );
}
