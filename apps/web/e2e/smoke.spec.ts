import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('Web Foundation Smoke Journey (T-010)', () => {
  test('unauthenticated visit redirects to /sign-in, signs in, exercises shell, and signs out with strict CSP', async ({
    page,
  }) => {
    // 0. Set up browser CSP violation listener to catch any runtime CSP violations
    await page.addInitScript(() => {
      // @ts-expect-error test harness tracking variable
      window.__cspViolations = [];
      window.addEventListener('securitypolicyviolation', (e) => {
        // @ts-expect-error test harness tracking variable
        window.__cspViolations.push({
          blockedURI: e.blockedURI,
          violatedDirective: e.violatedDirective,
          effectiveDirective: e.effectiveDirective,
          originalPolicy: e.originalPolicy,
        });
      });
    });

    // 1. Unauthenticated redirect & verify response CSP headers
    const initialResponse = await page.goto('/');
    await expect(page).toHaveURL(/\/sign-in/);

    // Verify exactly one CSP policy is emitted and contains dynamic nonce
    if (initialResponse) {
      const headers = await initialResponse.headersArray();
      const allCspHeaders = headers.filter(
        (h) => h.name.toLowerCase() === 'content-security-policy',
      );
      expect(allCspHeaders).toHaveLength(1);

      const cspValue = allCspHeaders[0]!.value;
      expect(cspValue).toContain("default-src 'self'");
      expect(cspValue).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
      expect(cspValue).not.toContain("'unsafe-eval'");
      // Ensure script-src does not contain unsafe-inline
      const scriptDirective = cspValue
        .split(';')
        .find((d: string) => d.trim().startsWith('script-src'));
      expect(scriptDirective).not.toContain("'unsafe-inline'");
      expect(cspValue).toContain("frame-ancestors 'none'");
      expect(cspValue).toContain("object-src 'none'");
    }

    // 2. Sign-in page accessibility and UI presence
    await expect(page.getByTestId('sign-in-email')).toBeVisible();
    await expect(page.getByTestId('sign-in-password')).toBeVisible();
    await expect(page.getByTestId('sign-in-submit')).toBeVisible();

    const signinAxe = await new AxeBuilder({ page })
      .disableRules(['color-contrast']) // avoid false positives on system scrollbars
      .analyze();
    expect(signinAxe.violations).toEqual([]);

    // 3. Bad credentials check
    await page.getByTestId('sign-in-email').fill('invalid-user@vitaliq.test');
    await page.getByTestId('sign-in-password').fill('InvalidPassword123!');
    await page.getByTestId('sign-in-submit').click();

    await expect(page.getByTestId('sign-in-error')).toBeVisible();
    await expect(page.getByTestId('sign-in-error')).toContainText('Invalid email or password');

    // 4. Successful sign-in
    await page.getByTestId('sign-in-email').fill('owner@vitaliq.test');
    await page.getByTestId('sign-in-password').fill('StrongOwnerPassword123!');
    await page.getByTestId('sign-in-submit').click();

    // 5. Authenticated redirect to overview / shell
    await expect(page).toHaveURL(/\/(#.*)?$/);
    await expect(page.getByRole('heading', { name: 'Personal Health Overview' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Vitaliq' })).toBeVisible();

    // 6. Navigation and shell structure
    await expect(page.getByRole('link', { name: 'Overview' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Blood pressure' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Glucose' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Trends' })).toBeVisible();

    // 7. Date range picker interaction
    await expect(page.getByRole('button', { name: '30D' })).toBeVisible();
    await page.getByRole('button', { name: '7D' }).click();
    await expect(page).toHaveURL(/range=7D/);

    // 8. Authenticated shell accessibility check
    const shellAxe = await new AxeBuilder({ page }).disableRules(['color-contrast']).analyze();
    expect(shellAxe.violations).toEqual([]);

    // 9. User menu and sign out
    const userMenuTrigger = page.getByTestId('user-menu-trigger');
    await expect(userMenuTrigger).toBeVisible();
    await userMenuTrigger.click();

    const signOutBtn = page.getByTestId('sign-out-button');
    await expect(signOutBtn).toBeVisible();
    await signOutBtn.click();

    // 10. Verify redirect back to /sign-in
    await expect(page).toHaveURL(/\/sign-in/);

    // 11. Verify protected route is inaccessible after sign out
    await page.goto('/');
    await expect(page).toHaveURL(/\/sign-in/);

    // 12. Verify ZERO CSP violations occurred across entire browser execution
    const violations = await page.evaluate(() => {
      // @ts-expect-error test harness tracking variable
      return window.__cspViolations || [];
    });
    expect(violations).toEqual([]);
  });
});
