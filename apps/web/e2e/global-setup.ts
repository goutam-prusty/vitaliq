import { execSync } from 'node:child_process';
import path from 'node:path';

export default async function globalSetup() {
  const dbUrl =
    process.env.TEST_DATABASE_URL ||
    process.env.DATABASE_URL ||
    'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test';

  const scriptPath = path.resolve(process.cwd(), 'e2e/setup-test-user.ts');

  execSync(`npx tsx --conditions react-server "${scriptPath}"`, {
    env: {
      ...process.env,
      DATABASE_URL: dbUrl,
      DATABASE_URL_UNPOOLED: dbUrl,
    },
    stdio: 'inherit',
  });
}
