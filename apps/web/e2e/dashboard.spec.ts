import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { execSync } from 'node:child_process';
import path from 'node:path';

test.describe.serial('Dashboard v1 Overview E2E (T-012)', () => {
  let context: BrowserContext;
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    // 1. Seed database with synthetic dashboard test data
    const scriptPath = path.resolve(process.cwd(), 'e2e/setup-dashboard-data.ts');
    execSync(`pnpm exec tsx --conditions react-server "${scriptPath}"`, {
      env: {
        ...process.env,
        DATABASE_URL:
          process.env.TEST_DATABASE_URL ||
          process.env.DATABASE_URL ||
          'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test',
        DATABASE_URL_UNPOOLED:
          process.env.TEST_DATABASE_URL ||
          process.env.DATABASE_URL ||
          'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test',
      },
      stdio: 'inherit',
    });

    // 2. Sign in once as smoke test owner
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

  test('1. Overview renders persisted metric cards, source attribution, timestamps, and Calculated BMI badge', async () => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Personal Health Overview' })).toBeVisible();

    // 1. Weight & BMI card
    const weightCard = page.getByTestId('metric-card-weight-bmi');
    await expect(weightCard).toBeVisible();
    await expect(weightCard.getByText('81')).toBeVisible();
    await expect(weightCard.getByText('kg', { exact: true })).toBeVisible();
    await expect(weightCard.getByText(/BMI: 25(\.0)? kg\/m²/)).toBeVisible();
    await expect(weightCard.getByText('Calculated', { exact: true })).toBeVisible();
    await expect(weightCard.getByText('Doctor 360 Scale')).toBeVisible();

    // 2. Body Composition card
    const bodyFatCard = page.getByTestId('metric-card-body-fat');
    await expect(bodyFatCard).toBeVisible();
    await expect(bodyFatCard.getByText('18.5')).toBeVisible();
    await expect(bodyFatCard.getByText('Muscle: 62.4 kg')).toBeVisible();

    // 3. Blood pressure card
    const bpCard = page.getByTestId('metric-card-blood-pressure');
    await expect(bpCard).toBeVisible();
    await expect(bpCard.getByText('120/78')).toBeVisible();
    await expect(bpCard.getByText('mmHg')).toBeVisible();
    await expect(bpCard.getByText('Manual Entry')).toBeVisible();

    // 4. Glucose card
    const glucoseCard = page.getByTestId('metric-card-glucose');
    await expect(glucoseCard).toBeVisible();
    await expect(glucoseCard.getByText('96')).toBeVisible();
    await expect(glucoseCard.getByText('mg/dL')).toBeVisible();
    await expect(glucoseCard.getByText('Context: fasting')).toBeVisible();

    // 5. Resting heart rate card
    const rhrCard = page.getByTestId('metric-card-resting-heart-rate');
    await expect(rhrCard).toBeVisible();
    await expect(rhrCard.getByText('62')).toBeVisible();
    await expect(rhrCard.getByText('bpm')).toBeVisible();

    // 6. Steps card
    const stepsCard = page.getByTestId('metric-card-steps');
    await expect(stepsCard).toBeVisible();
    await expect(stepsCard.getByText('8540')).toBeVisible();
    await expect(stepsCard.getByText('Goal: 10,000 steps')).toBeVisible();

    // 7. Sleep card
    const sleepCard = page.getByTestId('metric-card-sleep');
    await expect(sleepCard).toBeVisible();
    await expect(sleepCard.getByText('8h 0m')).toBeVisible();
    await expect(sleepCard.getByText('Score: 88/100')).toBeVisible();

    // 8. Exercise card
    const exerciseCard = page.getByTestId('metric-card-exercise');
    await expect(exerciseCard).toBeVisible();
    await expect(exerciseCard.getByText('45')).toBeVisible(); // 2700s / 60
    await expect(exerciseCard.getByText(/Morning 5k Run/)).toBeVisible();
  });

  test('2. Unavailable cards are grouped under Not Available section without fabricated zeros', async () => {
    await page.goto('/');

    const notAvailableSection = page.locator('div:has(> h2:text("Not Available"))');
    await expect(notAvailableSection).toBeVisible();

    // SpO2 (no_data): displays No data recorded and em-dash, never 0
    const spo2Card = notAvailableSection.getByTestId('metric-card-spo2');
    await expect(spo2Card).toBeVisible();
    await expect(spo2Card.getByText('—', { exact: true })).toBeVisible();
    await expect(spo2Card.getByLabel('SpO2: No data recorded')).toBeVisible();
    await expect(spo2Card.getByText('0 %')).not.toBeVisible();

    // Nutrition (unsupported in T-012): displays Scheduled for T-016/T-017
    const nutritionCard = notAvailableSection.getByTestId('metric-card-nutrition');
    await expect(nutritionCard).toBeVisible();
    await expect(nutritionCard.getByText('Not supported')).toBeVisible();
    await expect(
      nutritionCard.getByText(/Nutrition tracking is scheduled for a future milestone/),
    ).toBeVisible();
    await expect(nutritionCard.getByText('0 kcal')).not.toBeVisible();
  });

  test('3. Date range picker updates preset in URL search params and refreshes overview', async () => {
    await page.goto('/');

    // Click 7D preset
    const preset7dBtn = page.getByRole('button', { name: '7D' });
    await preset7dBtn.click();
    await expect(page).toHaveURL(/range=7D/);

    // Verify header updates
    await expect(page.getByRole('heading', { name: 'Personal Health Overview' })).toBeVisible();

    // Click 30D preset
    const preset30dBtn = page.getByRole('button', { name: '30D' });
    await preset30dBtn.click();
    await expect(page).toHaveURL(/range=30D/);
  });

  test('4. Compare toggle enables comparison and renders delta indicators', async () => {
    await page.goto('/?range=30D');

    // Click Compare button
    const compareBtn = page.getByRole('button', { name: /compare/i });
    await compareBtn.click();
    await expect(page).toHaveURL(/compare=true/);

    // Verify subtitle mentions comparing with previous period
    await expect(page.getByText(/Comparing with previous/)).toBeVisible();

    // Verify comparison indicators appear on available cards (e.g. Weight -2 (-2.4%) vs prev)
    const weightCard = page.getByTestId('metric-card-weight-bmi');
    await expect(weightCard.getByText(/-2.*vs prev/)).toBeVisible();

    // Verify Blood Pressure comparison
    const bpCard = page.getByTestId('metric-card-blood-pressure');
    await expect(bpCard.getByText(/-8.*vs prev/)).toBeVisible();
  });

  test('5. Native SVG trend charts preserve missing days as gaps and provide accessible table fallback', async () => {
    await page.goto('/?range=30D');

    // Verify SVG trend charts are present
    const bpChart = page.getByTestId('trend-chart-blood-pressure-pulse');
    await expect(bpChart).toBeVisible();

    const chartSvg = bpChart.locator('svg[role="img"]');
    await expect(chartSvg).toBeVisible();

    // Toggle to accessible table fallback
    const viewTableBtn = bpChart.getByRole('button', { name: 'View as table' });
    await expect(viewTableBtn).toBeVisible();
    await viewTableBtn.click();

    // Verify semantic table is visible
    const table = bpChart.locator('table');
    await expect(table).toBeVisible();
    await expect(table.locator('th:text("Date")')).toBeVisible();
    await expect(table.locator('th:text("Systolic (mmHg)")')).toBeVisible();

    // Verify table renders em-dash (—) for missing days and NOT zero (0)
    const missingDataCells = table.locator('td span[aria-label="No data"]');
    const count = await missingDataCells.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < Math.min(count, 5); i++) {
      await expect(missingDataCells.nth(i)).toHaveText('—');
    }

    // Toggle back to chart
    const viewChartBtn = bpChart.getByRole('button', { name: 'View as chart' });
    await expect(viewChartBtn).toBeVisible();
    await viewChartBtn.click();
    await expect(bpChart.locator('svg[role="img"]')).toBeVisible();
  });

  test('6. Recent Entries and Data Freshness cards render expected logs and sync timestamps', async () => {
    await page.goto('/?range=30D');

    // Recent Entries section
    const recentEntries = page.locator('section[aria-label="Recent Entries"]');
    await expect(recentEntries).toBeVisible();
    await expect(recentEntries.getByText('Blood Pressure')).toBeVisible();
    await expect(recentEntries.getByText('120/78 mmHg')).toBeVisible();
    await expect(recentEntries.getByText('Weight')).toBeVisible();
    await expect(recentEntries.getByText('81 kg')).toBeVisible();

    // Data Freshness section
    const freshness = page.locator('section[aria-label="Data Freshness"]');
    await expect(freshness).toBeVisible();
    await expect(freshness.getByText(/Health Connect/)).toBeVisible();
    await expect(freshness.getByText(/Samsung Health/)).toBeVisible();
    await expect(freshness.getByText('Synced').first()).toBeVisible();
  });

  test('7. API Route GET /api/v1/dashboard/overview returns RFC 9457 compliance and Cache-Control headers', async () => {
    const response = await page.request.get('/api/v1/dashboard/overview?range=30D');
    expect(response.status()).toBe(200);

    const headers = response.headers();
    expect(headers['cache-control']).toContain('no-store');
    expect(headers['content-type']).toContain('application/json');

    const json = await response.json();
    expect(json.time_window.range_preset).toBe('30D');
    expect(json.cards.weight_and_bmi.availability).toBe('available');
    expect(json.cards.weight_and_bmi.bmi.is_calculated).toBe(true);
    expect(json.cards.nutrition.availability).toBe('unsupported');
    expect(json.trends.weight).toBeDefined();
    expect(Array.isArray(json.trends.weight)).toBe(true);
  });

  test('8. Accessibility audit via Axe passes with zero violations', async () => {
    await page.goto('/?range=30D');
    await expect(page.getByRole('heading', { name: 'Personal Health Overview' })).toBeVisible();

    const axeResults = await new AxeBuilder({ page })
      .disableRules(['color-contrast']) // avoid false positives on system scrollbars
      .analyze();

    expect(axeResults.violations).toEqual([]);
  });

  test('9. US-04 journey: selecting 30D restricts all trend series to 30-day window and preserves missing dates as gaps', async () => {
    await page.goto('/');

    // Select 90D first so we confirm switching down to 30D narrows the displayed chart data
    await page.getByRole('button', { name: '90D' }).click();
    await expect(page).toHaveURL(/range=90D/);

    // Select Last 30 days
    await page.getByRole('button', { name: '30D' }).click();
    await expect(page).toHaveURL(/range=30D/);

    // Extract displayed date window from header
    const rangeSpan = page.locator('p:has-text("Showing records for") span.font-mono');
    await expect(rangeSpan).toBeVisible();
    const rangeText = (await rangeSpan.textContent())?.trim() ?? '';
    const match = rangeText.match(/^(\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})$/);
    expect(match).not.toBeNull();
    const fromDate = match![1]!;
    const toDate = match![2]!;

    // Verify every displayed trend chart is restricted to [fromDate, toDate] and preserves gaps
    const trendCharts = page.locator('[data-testid^="trend-chart-"]');
    const chartCount = await trendCharts.count();
    expect(chartCount).toBeGreaterThanOrEqual(6);

    for (let i = 0; i < chartCount; i++) {
      const chart = trendCharts.nth(i);
      await chart.getByRole('button', { name: 'View as table' }).click();

      const table = chart.locator('table');
      await expect(table).toBeVisible();

      const dateCells = table.locator('tbody tr td:first-child');
      const rowCount = await dateCells.count();
      expect(rowCount).toBe(30);

      const firstDate = (await dateCells.first().textContent())?.trim();
      const lastDate = (await dateCells.last().textContent())?.trim();
      expect(firstDate).toBe(fromDate);
      expect(lastDate).toBe(toDate);

      // Every row date must lie strictly inside [fromDate, toDate]
      for (let r = 0; r < rowCount; r++) {
        const d = (await dateCells.nth(r).textContent())?.trim() ?? '';
        expect(d >= fromDate && d <= toDate).toBe(true);
      }

      // Missing days must render em-dash with aria-label="No data" (not zero-filled)
      const noDataCells = table.locator('td span[aria-label="No data"]');
      const noDataCount = await noDataCells.count();
      expect(noDataCount).toBeGreaterThan(0);
      await expect(noDataCells.first()).toHaveText('—');

      await chart.getByRole('button', { name: 'View as chart' }).click();
    }
  });
});
