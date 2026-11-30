import { NextRequest, NextResponse } from 'next/server';

export interface CspOptions {
  nonce: string;
  isDev?: boolean;
}

/**
 * Constructs a strict Content-Security-Policy (CSP) string.
 *
 * In production:
 * - script-src enforces 'self', 'nonce-${nonce}', and 'strict-dynamic'.
 *   'unsafe-inline' and 'unsafe-eval' are strictly excluded.
 * - style-src retains 'unsafe-inline' because Radix UI primitives and Next.js
 *   inject dynamic inline styles/attributes that do not accept script nonces.
 * - Restricts default-src, base-uri, form-action, frame-ancestors, object-src,
 *   connect-src, font-src, and img-src.
 *
 * In development:
 * - script-src allows 'unsafe-eval' and 'unsafe-inline' to support Fast Refresh / HMR,
 *   while still including the per-request nonce.
 */
export function createCspHeader(options: CspOptions): string {
  const { nonce, isDev = false } = options;

  const scriptSrc = isDev
    ? `'self' 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval' 'unsafe-inline'`
    : `'self' 'nonce-${nonce}' 'strict-dynamic'`;

  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
}

/**
 * Next.js 16 Proxy handler convention (formerly middleware).
 * Emits the authoritative per-request Content-Security-Policy with unique nonce
 * and baseline security headers on matched web requests.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const isDev = process.env.NODE_ENV === 'development';
  const isProduction = process.env.NODE_ENV === 'production';

  const cspHeader = createCspHeader({ nonce, isDev });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', cspHeader);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  // Set the authoritative response security headers
  response.headers.set('Content-Security-Policy', cspHeader);
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Referrer-Policy', 'no-referrer');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  if (isProduction) {
    response.headers.set('Strict-Transport-Security', 'max-age=300');
  }

  return response;
}

export default proxy;

export const config = {
  matcher: [
    /*
     * Match all request paths except static files and images:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    {
      source: '/((?!_next/static|_next/image|favicon.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
