import { describe, it, expect } from 'vitest';
import nextConfig, { getSecurityHeaders } from '../../next.config';

describe('Security Headers Baseline', () => {
  const devHeaders = getSecurityHeaders(false);
  const prodHeaders = getSecurityHeaders(true);

  it('defines required baseline security headers in development', () => {
    const headerKeys = devHeaders.map((h) => h.key);
    expect(headerKeys).toContain('X-Content-Type-Options');
    expect(headerKeys).toContain('X-Frame-Options');
    expect(headerKeys).toContain('Referrer-Policy');
    expect(headerKeys).toContain('Permissions-Policy');
  });

  it('configures nosniff for X-Content-Type-Options', () => {
    const header = devHeaders.find((h) => h.key === 'X-Content-Type-Options');
    expect(header?.value).toBe('nosniff');
  });

  it('configures DENY for X-Frame-Options', () => {
    const header = devHeaders.find((h) => h.key === 'X-Frame-Options');
    expect(header?.value).toBe('DENY');
  });

  it('configures strict-origin-when-cross-origin for Referrer-Policy', () => {
    const header = devHeaders.find((h) => h.key === 'Referrer-Policy');
    expect(header?.value).toBe('strict-origin-when-cross-origin');
  });

  it('configures restrictive Permissions-Policy', () => {
    const header = devHeaders.find((h) => h.key === 'Permissions-Policy');
    expect(header?.value).toContain('camera=()');
    expect(header?.value).toContain('microphone=()');
    expect(header?.value).toContain('geolocation=()');
  });

  it('omits Strict-Transport-Security in non-production environments', () => {
    const hsts = devHeaders.find((h) => h.key === 'Strict-Transport-Security');
    expect(hsts).toBeUndefined();
  });

  it('includes Strict-Transport-Security in production without premature preload', () => {
    const hsts = prodHeaders.find((h) => h.key === 'Strict-Transport-Security');
    expect(hsts).toBeDefined();
    expect(hsts?.value).toBe('max-age=31536000; includeSubDomains');
    // DEPLOYMENT_AND_OPERATIONS.md §6: avoid preload until stable
    expect(hsts?.value).not.toContain('preload');
  });

  it('registers headers for all routes in next.config.ts', async () => {
    expect(typeof nextConfig.headers).toBe('function');
    if (nextConfig.headers) {
      const registered = await nextConfig.headers();
      expect(registered).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            source: '/:path*',
          }),
        ]),
      );
    }
  });

  it('disables X-Powered-By header', () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});
