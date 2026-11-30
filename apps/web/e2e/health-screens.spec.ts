import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe.serial('Web Blood Pressure and Glucose Screens E2E (T-011)', () => {
  let context: BrowserContext;
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    // Sign in ONCE for the entire T-011 test suite to avoid sign-in rate-limit accumulation
    context = await browser.newContext();
    page = await context.newPage();
    await page.goto('/sign-in');
    await page.getByTestId('sign-in-email').fill('owner@vitaliq.test');
    await page.getByTestId('sign-in-password').fill('StrongOwnerPassword123!');
    await page.getByTestId('sign-in-submit').click();
    await expect(page).toHaveURL(/\/(#.*)?$/);
  });

  test.afterAll(async () => {
    await page.close();
    await context.close();
  });

  test('1. Blood Pressure: Complete Lifecycle Journey (Create, Repeat Session, Detail, Edit, Delete, Axe)', async () => {
    // 1. Navigate to Blood Pressure screen
    await page.getByRole('link', { name: 'Blood pressure' }).click();
    await expect(page).toHaveURL(/\/blood-pressure/);
    await expect(page.getByRole('heading', { name: 'Blood Pressure', exact: true })).toBeVisible();

    // 2. Open Log Blood Pressure dialog
    await page.getByTestId('log-bp-button').click();
    await expect(page.getByRole('dialog')).toBeVisible();

    // 3. Fill and submit initial BP reading as part of a session
    await page.getByTestId('bp-input-systolic').fill('128');
    await page.getByTestId('bp-input-diastolic').fill('82');
    await page.getByTestId('bp-input-pulse').fill('74');
    await page.getByTestId('bp-checkbox-session').check();
    await page.getByTestId('bp-input-notes').fill('Resting baseline reading');
    await page.getByTestId('bp-submit-button').click();

    // 4. Verify reading appears in history list
    await expect(page.getByRole('dialog')).not.toBeVisible();
    const historyContainer = page.getByTestId('bp-history-container');
    const firstReadingCard = historyContainer.locator('[data-testid^="bp-reading-card-"]').first();
    await expect(firstReadingCard).toContainText('128 / 82');
    await expect(firstReadingCard).toContainText('74 bpm');

    // 5. Create a repeat measurement in the same session
    await page
      .getByRole('button', { name: /repeat/i })
      .first()
      .click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText(/Session Measurement #2/)).toBeVisible();

    // Fill repeat reading
    await page.getByTestId('bp-input-systolic').fill('124');
    await page.getByTestId('bp-input-diastolic').fill('80');
    await page.getByTestId('bp-input-pulse').fill('70');
    await page.getByTestId('bp-submit-button').click();
    await expect(page.getByRole('dialog')).not.toBeVisible();

    // 6. Verify session now has both readings and computed session average (126 / 81 mmHg)
    await expect(historyContainer.getByText('2 readings').first()).toBeVisible();
    await expect(historyContainer.getByText('126 / 81')).toBeVisible();
    await expect(historyContainer.getByText('Computed', { exact: true }).first()).toBeVisible();

    // 7. Open reading detail to inspect computed hemodynamics and provenance
    await firstReadingCard.getByRole('button', { name: /view reading details/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText('Blood Pressure Reading Detail')).toBeVisible();
    await expect(page.getByText('MAP (Mean Arterial Pressure)')).toBeVisible();
    await expect(page.getByText('Pulse Pressure')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).first().click();
    await expect(page.getByRole('dialog')).not.toBeVisible();

    // 8. Edit a BP reading
    await firstReadingCard.getByRole('button', { name: /edit reading/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Edit Blood Pressure Reading' })).toBeVisible();
    await page.getByTestId('bp-input-systolic').fill('125');
    await page.getByTestId('bp-submit-button').click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await expect(firstReadingCard).toContainText('125 / 82');

    // 9. Test Accessibility on Blood Pressure screen
    const bpAxe = await new AxeBuilder({ page }).disableRules(['color-contrast']).analyze();
    expect(bpAxe.violations).toEqual([]);

    // 10. Delete the BP readings
    const readingCards = historyContainer.locator('[data-testid^="bp-reading-card-"]');
    const count = await readingCards.count();
    for (let i = 0; i < count; i++) {
      const card = readingCards.first();
      await card.getByRole('button', { name: /delete reading/i }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.getByTestId('bp-confirm-delete-button').click();
      await expect(page.getByRole('dialog')).not.toBeVisible();
    }
  });

  test('2. Glucose: Complete Lifecycle Journey (Create in mmol/L, Canonical Detail, Toggle Unit, Edit, Delete, Axe)', async () => {
    // 1. Navigate to Glucose screen
    await page.getByRole('link', { name: 'Glucose' }).click();
    await expect(page).toHaveURL(/\/glucose/);
    await expect(page.getByRole('heading', { name: 'Blood Glucose', exact: true })).toBeVisible();

    // 2. Open Log Glucose dialog
    await page.getByTestId('log-glucose-button').click();
    await expect(page.getByRole('dialog')).toBeVisible();

    // 3. Select mmol/L and enter 5.6 mmol/L with after_meal context
    await page.getByTestId('glucose-unit-mmoll').click();
    await page.getByTestId('glucose-input-value').fill('5.6');
    await page.getByTestId('glucose-select-context').selectOption('after_meal');
    await page.getByTestId('glucose-input-minutes').fill('120');
    await page.getByTestId('glucose-input-notes').fill('2h post lunch');

    // Verify canonical conversion preview is shown (100.89 mg/dL) inside dialog
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('100.89 mg/dL', { exact: true })).toBeVisible();

    // 4. Submit
    await page.getByTestId('glucose-submit-button').click();
    await expect(page.getByRole('dialog')).not.toBeVisible();

    // 5. Verify reading appears in history container
    const historyContainer = page.getByTestId('glucose-history-container');
    const glucoseCard = historyContainer.locator('[data-testid^="glucose-reading-card-"]').first();
    await expect(glucoseCard.getByText('After meal')).toBeVisible();

    // 6. Inspect detail view to verify original entered value (5.6 mmol/L) and canonical (100.89 mg/dL)
    await glucoseCard.getByRole('button', { name: /view reading details/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText('Glucose Reading Detail')).toBeVisible();

    const origValueElem = page.getByTestId('glucose-detail-original-value');
    await expect(origValueElem).toContainText('5.6');
    await expect(origValueElem).toContainText('mmol/L');

    const canonicalValueElem = page.getByTestId('glucose-detail-canonical-value');
    await expect(canonicalValueElem).toContainText('100.89');
    await expect(canonicalValueElem).toContainText('mg/dL');

    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).first().click();
    await expect(page.getByRole('dialog')).not.toBeVisible();

    // 7. Toggle screen display unit between mg/dL and mmol/L
    await page.getByTestId('screen-unit-mmoll').click();
    await expect(glucoseCard.getByText('mmol/L', { exact: true })).toBeVisible();
    await page.getByTestId('screen-unit-mgdl').click();
    await expect(glucoseCard.getByText('mg/dL', { exact: true })).toBeVisible();

    // 8. Test Accessibility on Glucose screen
    const glucoseAxe = await new AxeBuilder({ page }).disableRules(['color-contrast']).analyze();
    expect(glucoseAxe.violations).toEqual([]);

    // 9. Delete the glucose reading
    await glucoseCard.getByRole('button', { name: /delete reading/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByTestId('glucose-confirm-delete-button').click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
  });

  test('3. Validation, Soft Warnings, and Timezone Boundary Handling', async () => {
    // Open Blood Pressure
    await page.getByRole('link', { name: 'Blood pressure' }).click();
    await page.getByTestId('log-bp-button').click();

    // 1. Attempt invalid entry: systolic <= diastolic
    await page.getByTestId('bp-input-systolic').fill('70');
    await page.getByTestId('bp-input-diastolic').fill('90');
    await page.getByTestId('bp-submit-button').click();

    await expect(page.getByText('Systolic must be greater than diastolic.')).toBeVisible();

    // 2. Soft warning test: values below 50 mmHg trigger inline notice but do not block
    await page.getByTestId('bp-input-systolic').fill('48');
    await page.getByTestId('bp-input-diastolic').fill('32');
    await expect(page.getByTestId('bp-soft-warning')).toBeVisible();

    // 3. Test timezone boundary input: set date to 2026-11-28 and time to 02:35 (near UTC midnight boundary)
    await page.getByTestId('bp-input-systolic').fill('120');
    await page.getByTestId('bp-input-diastolic').fill('80');
    await page.getByTestId('bp-input-date').fill('2026-11-28');
    await page.getByTestId('bp-input-time').fill('02:35');
    await page.getByTestId('bp-submit-button').click();

    await expect(page.getByRole('dialog')).not.toBeVisible();

    // Verify the reading correctly preserves 2026-11-28 local date in history day heading
    await expect(page.getByRole('heading', { name: '2026-11-28' })).toBeVisible();

    // Clean up created reading
    const historyContainer = page.getByTestId('bp-history-container');
    const readingCard = historyContainer.locator('[data-testid^="bp-reading-card-"]').first();
    await readingCard.getByRole('button', { name: /delete reading/i }).click();
    await page.getByTestId('bp-confirm-delete-button').click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
  });
});
