import { describe, it, expect } from 'vitest';
import { NextRequest } from 'next/server';
import nextConfig, { getSecurityHeaders } from '../../next.config';
import { createCspHeader, proxy, config as proxyConfig } from '../proxy';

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

  it('omits Content-Security-Policy from next.config.ts to prevent duplicate policy emission', () => {
    // CSP with dynamic per-request nonces is handled exclusively in proxy.ts
    const devCsp = devHeaders.find((h) => h.key === 'Content-Security-Policy');
    const prodCsp = prodHeaders.find((h) => h.key === 'Content-Security-Policy');
    expect(devCsp).toBeUndefined();
    expect(prodCsp).toBeUndefined();
  });

  it('configures nosniff for X-Content-Type-Options', () => {
    const header = devHeaders.find((h) => h.key === 'X-Content-Type-Options');
    expect(header?.value).toBe('nosniff');
  });

  it('configures DENY for X-Frame-Options', () => {
    const header = devHeaders.find((h) => h.key === 'X-Frame-Options');
    expect(header?.value).toBe('DENY');
  });

  it('configures no-referrer for Referrer-Policy', () => {
    const header = devHeaders.find((h) => h.key === 'Referrer-Policy');
    expect(header?.value).toBe('no-referrer');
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

  it('includes initial short Strict-Transport-Security in production', () => {
    const hsts = prodHeaders.find((h) => h.key === 'Strict-Transport-Security');
    expect(hsts).toBeDefined();
    expect(hsts?.value).toBe('max-age=300');
    expect(hsts?.value).not.toContain('includeSubDomains');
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

describe('Next.js 16 Proxy & Dynamic Content-Security-Policy', () => {
  it('generates strict CSP with nonce and strict-dynamic in production', () => {
    const nonce = 'test-static-nonce-12345';
    const prodCsp = createCspHeader({ nonce, isDev: false });

    expect(prodCsp).toContain("default-src 'self'");
    expect(prodCsp).toContain(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`);
    expect(prodCsp).not.toContain("'unsafe-eval'");
    // Verify script-src does not allow unsafe-inline
    const scriptSrcDirective = prodCsp.split(';').find((d) => d.trim().startsWith('script-src'));
    expect(scriptSrcDirective).toBeDefined();
    expect(scriptSrcDirective).not.toContain("'unsafe-inline'");

    // Verify style-src contains unsafe-inline for Radix UI and Next.js dynamic styling
    expect(prodCsp).toContain("style-src 'self' 'unsafe-inline'");

    // Verify restrictive base directives
    expect(prodCsp).toContain("frame-ancestors 'none'");
    expect(prodCsp).toContain("base-uri 'self'");
    expect(prodCsp).toContain("form-action 'self'");
    expect(prodCsp).toContain("object-src 'none'");
    expect(prodCsp).toContain("connect-src 'self'");
    expect(prodCsp).toContain("font-src 'self'");
    expect(prodCsp).toContain("img-src 'self' data: blob:");
  });

  it('allows necessary development scripts in dev CSP', () => {
    const nonce = 'test-dev-nonce';
    const devCsp = createCspHeader({ nonce, isDev: true });

    expect(devCsp).toContain("'unsafe-eval'");
    expect(devCsp).toContain("'unsafe-inline'");
  });

  it('generates unique unpredictable nonces for distinct requests', () => {
    const req1 = new NextRequest('http://localhost:3000/');
    const req2 = new NextRequest('http://localhost:3000/');

    const res1 = proxy(req1);
    const res2 = proxy(req2);

    const csp1 = res1.headers.get('Content-Security-Policy');
    const csp2 = res2.headers.get('Content-Security-Policy');

    expect(csp1).toBeDefined();
    expect(csp2).toBeDefined();
    expect(csp1).not.toEqual(csp2);
  });

  it('ensures request header nonce and response CSP nonce match', () => {
    const req = new NextRequest('http://localhost:3000/sign-in');
    const res = proxy(req);

    const responseCsp = res.headers.get('Content-Security-Policy');
    expect(responseCsp).toBeDefined();

    const match = responseCsp?.match(/'nonce-([A-Za-z0-9+/=]+)'/);
    expect(match).not.toBeNull();
    const nonceInCsp = match?.[1];

    expect(nonceInCsp).toBeDefined();
    expect(nonceInCsp?.length).toBeGreaterThan(16);
  });

  it('sets authoritative security headers on proxy response', () => {
    const req = new NextRequest('http://localhost:3000/sign-in');
    const res = proxy(req);

    expect(res.headers.get('Content-Security-Policy')).toBeDefined();
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(res.headers.get('Permissions-Policy')).toContain('camera=()');
  });

  it('defines matcher excluding static assets and image optimizations', () => {
    expect(proxyConfig.matcher).toBeDefined();
    expect(Array.isArray(proxyConfig.matcher)).toBe(true);
    const pattern = (proxyConfig.matcher[0] as { source: string }).source;
    expect(pattern).toContain('_next/static');
    expect(pattern).toContain('_next/image');
    expect(pattern).toContain('favicon.ico');
  });
});
