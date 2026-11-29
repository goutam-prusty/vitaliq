import { eq, and, ne } from 'drizzle-orm';
import { db } from '@/server/db';
import { sessions } from '@/server/db/schema';
import {
  resolveAuthContext,
  AuthenticationError,
  ForbiddenError,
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
  let authContext;
  try {
    authContext = await resolveAuthContext(req);
  } catch (err) {
    if (err instanceof AuthenticationError || err instanceof ForbiddenError) {
      return err.toResponse('/api/v1/me/sessions/revoke');
    }
    throw err;
  }

  const ip = getClientIp(req);
  const userAgent = req.headers.get('user-agent');

  let body: { session_id?: string; revoke_others?: boolean } = {};
  try {
    body = await req.json();
  } catch {
    // Empty body is acceptable if revoke_others is not set
  }

  const { session_id, revoke_others } = body;

  if (revoke_others) {
    // Revoke all sessions except the current one
    await db
      .delete(sessions)
      .where(
        and(eq(sessions.userId, authContext.user.id), ne(sessions.id, authContext.session.id)),
      );

    await recordAuthAuditEvent({
      userId: authContext.user.id,
      workspaceId: authContext.workspace.id,
      action: 'session_revoke',
      targetType: 'sessions_bulk',
      ipAddress: ip,
      userAgent,
      metadata: { revokedOthers: true },
    });

    return Response.json({ success: true, message: 'All other sessions revoked.' });
  }

  if (session_id) {
    // Verify session belongs to user before deleting
    const targetSession = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(and(eq(sessions.id, session_id), eq(sessions.userId, authContext.user.id)))
      .limit(1);

    if (targetSession[0]) {
      await db.delete(sessions).where(eq(sessions.id, session_id));

      await recordAuthAuditEvent({
        userId: authContext.user.id,
        workspaceId: authContext.workspace.id,
        action: 'session_revoke',
        targetType: 'session',
        targetId: session_id,
        ipAddress: ip,
        userAgent,
      });
    }

    return Response.json({ success: true, revoked_id: session_id });
  }

  return new Response(
    JSON.stringify({
      type: 'https://health.goutamprusty.com/problems/validation-error',
      title: 'Validation Failed',
      status: 422,
      detail: 'Either session_id or revoke_others must be provided.',
      instance: '/api/v1/me/sessions/revoke',
    }),
    { status: 422, headers: { 'Content-Type': 'application/problem+json' } },
  );
}
