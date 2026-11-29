import readline from 'node:readline';
import { Writable } from 'node:stream';
import dotenv from 'dotenv';
import { bootstrapOwner } from './bootstrap';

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
      resolve(answer.trim());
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
  const databaseUrl = process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED;
  if (!databaseUrl) {
    console.error(
      '[BOOTSTRAP ERROR] DATABASE_URL or DATABASE_URL_UNPOOLED is not configured.\n' +
        'Set DATABASE_URL in apps/web/.env.local or your environment.',
    );
    process.exit(1);
  }

  // Guard against accidental production execution per T-004 requirements
  if (
    process.env.APP_BASE_URL?.includes('health.goutamprusty.com') &&
    process.env.NODE_ENV === 'production' &&
    process.env.ALLOW_PRODUCTION_BOOTSTRAP !== 'true'
  ) {
    console.error(
      '[BOOTSTRAP REJECTED] Refusing to run bootstrap against production environment.\n' +
        'Use only the development database branch for T-004 verification.',
    );
    process.exit(1);
  }

  // Secure credential retrieval: environment variable or secure interactive prompt
  let email = process.env.OWNER_EMAIL;
  let name = process.env.OWNER_NAME;
  let password = process.env.OWNER_PASSWORD;

  if (!email) {
    email = await promptVisible('Enter owner email address: ');
  }

  if (!name) {
    name = (await promptVisible('Enter owner display name [Owner]: ')) || 'Owner';
  }

  if (!password) {
    password = await promptHidden('Enter owner password (minimum 12 characters): ');
  }

  if (!email || !email.includes('@')) {
    console.error('[BOOTSTRAP ERROR] A valid email address is required.');
    process.exit(1);
  }

  if (!password || password.length < 12) {
    console.error(
      '[BOOTSTRAP ERROR] Password does not meet security requirements (must be at least 12 characters).',
    );
    process.exit(1);
  }

  try {
    const result = await bootstrapOwner({
      email,
      password,
      name,
    });

    if (!result.success) {
      if (result.reason === 'owner_already_exists') {
        console.log(`[BOOTSTRAP NOTICE] ${result.message}`);
        process.exit(0);
      }
      console.error(`[BOOTSTRAP ERROR] ${result.message}`);
      process.exit(1);
    }

    console.log('[BOOTSTRAP SUCCESS] Owner and workspace bootstrapped successfully:');
    console.log(`  - Email:        ${result.email}`);
    console.log(`  - User ID:      ${result.userId}`);
    console.log(`  - Workspace ID: ${result.workspaceId}`);
    console.log('  - Data sources: 8 default sources verified.');
    console.log('  - Registration: Public registration disabled.');
    process.exit(0);
  } catch (err: unknown) {
    console.error(
      '[BOOTSTRAP FAILED] An unexpected error occurred:',
      err instanceof Error ? err.message : 'Unknown error',
    );
    process.exit(1);
  }
}

main();
