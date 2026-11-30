import { defineConfig, devices } from '@playwright/test';

const testDbUrl =
  process.env.TEST_DATABASE_URL ||
  process.env.DATABASE_URL ||
  'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test';

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45000,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3000',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: process.env.PLAYWRIGHT_SKIP_WEBSERVER
    ? undefined
    : {
        command: 'pnpm start',
        url: 'http://localhost:3000/api/v1/health',
        reuseExistingServer: !process.env.CI,
        timeout: 60000,
        env: {
          DATABASE_URL: testDbUrl,
          DATABASE_URL_UNPOOLED: testDbUrl,
          BETTER_AUTH_URL: 'http://localhost:3000',
          APP_BASE_URL: 'http://localhost:3000',
          NODE_ENV: 'production',
        },
      },
});
