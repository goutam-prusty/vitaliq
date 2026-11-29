import { eq, and, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { sessions } from '@/server/db/schema';
import { resolveAuthContext, AuthenticationError, ForbiddenError } from '@/server/auth';

export async function GET(req: Request) {
  let authContext;
  try {
    authContext = await resolveAuthContext(req);
  } catch (err) {
    if (err instanceof AuthenticationError || err instanceof ForbiddenError) {
      return err.toResponse('/api/v1/me/sessions');
    }
    throw err;
  }

  const now = new Date();
  const activeSessions = await db
    .select({
      id: sessions.id,
      createdAt: sessions.createdAt,
      expiresAt: sessions.expiresAt,
      ipAddress: sessions.ipAddress,
      userAgent: sessions.userAgent,
    })
    .from(sessions)
    .where(and(eq(sessions.userId, authContext.user.id), sql`${sessions.expiresAt} > ${now}`));

  const data = activeSessions.map((s) => ({
    id: s.id,
    created_at: s.createdAt,
    expires_at: s.expiresAt,
    ip_address: s.ipAddress,
    user_agent: s.userAgent,
    is_current: s.id === authContext.session.id,
  }));

  return Response.json(
    { data },
    {
      headers: {
        'Cache-Control': 'no-store',
      },
    },
  );
}
