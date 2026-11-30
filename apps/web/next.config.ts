import type { NextConfig } from 'next';

const isProduction = process.env.NODE_ENV === 'production';

/**
 * Baseline static security headers registered for all routes.
 * Content-Security-Policy (CSP) with dynamic per-request nonces is
 * handled exclusively in src/proxy.ts to prevent duplicate header
 * emission or conflicting policy intersections.
 */
export function getSecurityHeaders(production: boolean) {
  return [
    {
      key: 'X-Content-Type-Options',
      value: 'nosniff',
    },
    {
      key: 'X-Frame-Options',
      value: 'DENY',
    },
    {
      key: 'Referrer-Policy',
      value: 'no-referrer',
    },
    {
      key: 'Permissions-Policy',
      value: 'camera=(), microphone=(), geolocation=()',
    },
    ...(production
      ? [
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=300',
          },
        ]
      : []),
  ];
}

export const securityHeaders = getSecurityHeaders(isProduction);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
