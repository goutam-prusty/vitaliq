import readline from 'node:readline';
import { Writable } from 'node:stream';
import dotenv from 'dotenv';
import {
  ALLOWED_DEV_OWNER_EMAILS,
  assertDevelopmentEnvironment,
  resetDevOwnerPassword,
} from './reset-dev-owner-password';

dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

function promptHidden(query: string): Promise<string> {
  return new Promise((resolve) => {
    let muted = false;
    const mutableStdout = new Writable({
      write(chunk, encoding, callback) {
        if (!muted) {
          process.stdout.write(chunk, encoding);
        }
        callback();
      },
    });

    const rl = readline.createInterface({
      input: process.stdin,
      output: mutableStdout,
      terminal: true,
    });

    process.stdout.write(query);
    muted = true;

    rl.question('', (answer) => {
      process.stdout.write('\n');
      rl.close();
      resolve(answer);
    });
  });
}

function promptVisible(query: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    rl.question(query, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

async function main() {
  assertDevelopmentEnvironment({
    nodeEnv: process.env.NODE_ENV,
    appBaseUrl: process.env.APP_BASE_URL,
    databaseUrl: process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED,
  });

  console.log('Authorized synthetic development owner accounts:');
  for (const email of ALLOWED_DEV_OWNER_EMAILS) {
    console.log(`  - ${email}`);
  }

  const emailInput = await promptVisible('Enter synthetic owner email to reset: ');
  const normalizedEmail = emailInput.trim().toLowerCase();

  if (!ALLOWED_DEV_OWNER_EMAILS.has(normalizedEmail)) {
    console.error('[RESET REJECTED] Email is not an authorized synthetic development owner.');
    process.exit(1);
  }

  const expectedPhrase = `RESET ${normalizedEmail}`;
  const confirmation = await promptVisible(
    `Type "${expectedPhrase}" to confirm resetting ${normalizedEmail}: `,
  );

  if (confirmation !== expectedPhrase) {
    console.error('[RESET ABORTED] Confirmation phrase did not match.');
    process.exit(1);
  }

  const password = await promptHidden('Enter new password (minimum 12 characters): ');
  if (!password || password.length < 12) {
    console.error('[RESET ERROR] Password must be at least 12 characters.');
    process.exit(1);
  }

  const passwordConfirm = await promptHidden('Confirm new password: ');
  if (password !== passwordConfirm) {
    console.error('[RESET ERROR] Passwords do not match.');
    process.exit(1);
  }

  const result = await resetDevOwnerPassword({
    email: normalizedEmail,
    password,
  });

  if (!result.success) {
    console.error(`[RESET FAILED] ${result.message}`);
    process.exit(1);
  }

  console.log(`[RESET SUCCESS] ${result.message}`);
  process.exit(0);
}

main().catch((err) => {
  console.error('[RESET ERROR]', err instanceof Error ? err.message : 'Unexpected error');
  process.exit(1);
});
