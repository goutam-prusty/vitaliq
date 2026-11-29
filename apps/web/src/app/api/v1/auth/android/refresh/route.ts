import { rotateAndroidRefreshToken } from '@/server/auth';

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
        instance: '/api/v1/auth/android/refresh',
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
        instance: '/api/v1/auth/android/refresh',
      }),
      { status: 422, headers: { 'Content-Type': 'application/problem+json' } },
    );
  }

  const tokenPair = await rotateAndroidRefreshToken({
    refreshToken: refresh_token,
    userAgent,
    ipAddress: ip,
  });

  if (!tokenPair) {
    return new Response(
      JSON.stringify({
        type: 'https://health.goutamprusty.com/problems/unauthenticated',
        title: 'Authentication Failed',
        status: 401,
        detail: 'Invalid, expired, or revoked refresh token.',
        instance: '/api/v1/auth/android/refresh',
      }),
      { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
    );
  }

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
