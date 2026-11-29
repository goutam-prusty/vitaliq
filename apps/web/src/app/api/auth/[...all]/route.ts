import { toNextJsHandler } from 'better-auth/next-js';
import { auth } from '@/server/auth';
import { checkSignInRateLimit, createRateLimitProblemResponse } from '@/server/auth/rate-limit';

const betterAuthHandlers = toNextJsHandler(auth);

function getClientIp(req: Request): string {
  const forwardedFor = req.headers.get('x-forwarded-for');
  if (forwardedFor) {
    return forwardedFor.split(',')[0]?.trim() || '127.0.0.1';
  }
  return req.headers.get('x-real-ip') || '127.0.0.1';
}

export async function POST(req: Request) {
  const url = new URL(req.url);

  // Apply PostgreSQL-backed rate limiting to email sign-in requests
  if (url.pathname.endsWith('/sign-in/email')) {
    const ip = getClientIp(req);
    let email: string | undefined;

    try {
      // Clone request to inspect email without consuming stream
      const clone = req.clone();
      const body = await clone.json();
      if (body && typeof body.email === 'string') {
        email = body.email;
      }
    } catch {
      // Invalid JSON will be rejected by Better Auth validation
    }

    const rateLimit = await checkSignInRateLimit({ ip, email });
    if (!rateLimit.allowed) {
      return createRateLimitProblemResponse(rateLimit.retryAfter, url.pathname);
    }
  }

  return betterAuthHandlers.POST(req);
}

export async function GET(req: Request) {
  return betterAuthHandlers.GET(req);
}
