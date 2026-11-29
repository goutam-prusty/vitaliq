import { eq } from 'drizzle-orm';
import { db } from '@/server/db';
import { androidRefreshTokens } from '@/server/db/schema';
import { hashAuditIdentifier, revokeAndroidTokenFamily, recordAuthAuditEvent } from '@/server/auth';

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

  let body: { refresh_token?: string };
  try {
    body = await req.json();
  } catch {
    return new Response(
      JSON.stringify({
        type: 'https://health.goutamprusty.com/problems/validation-error',
        title: 'Validation Failed',
        status: 422,
        detail: 'Request body must be valid JSON.',
        instance: '/api/v1/auth/android/revoke',
      }),
      { status: 422, headers: { 'Content-Type': 'application/problem+json' } },
    );
  }

  const { refresh_token } = body;
  if (!refresh_token) {
    return new Response(
      JSON.stringify({
        type: 'https://health.goutamprusty.com/problems/validation-error',
        title: 'Validation Failed',
        status: 422,
        detail: 'refresh_token is required.',
        instance: '/api/v1/auth/android/revoke',
      }),
      { status: 422, headers: { 'Content-Type': 'application/problem+json' } },
    );
  }

  const tokenHash = hashAuditIdentifier(refresh_token);
  if (!tokenHash) {
    return Response.json({ success: true });
  }

  const tokenRow = await db
    .select({
      id: androidRefreshTokens.id,
      userId: androidRefreshTokens.userId,
      familyId: androidRefreshTokens.familyId,
    })
    .from(androidRefreshTokens)
    .where(eq(androidRefreshTokens.tokenHash, tokenHash))
    .limit(1);

  if (tokenRow[0]) {
    await revokeAndroidTokenFamily(tokenRow[0].familyId);

    await recordAuthAuditEvent({
      userId: tokenRow[0].userId,
      action: 'session_revoke',
      targetType: 'android_token_family',
      targetId: tokenRow[0].familyId,
      ipAddress: ip,
      userAgent,
    });
  }

  return Response.json(
    { success: true },
    {
      headers: {
        'Cache-Control': 'no-store',
      },
    },
  );
}
