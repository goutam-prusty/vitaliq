import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '@/server/db/schema';
import { runMigrations } from '@/server/db/migrate';
import { bootstrapOwner } from '@/server/auth/bootstrap';
import { POST as tokenPost } from './token/route';
import { POST as refreshPost } from './refresh/route';
import { POST as revokePost } from './revoke/route';
import { GET as protectedGet } from '../../protected-test/route';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test';

describe('Android Auth and Protected Route Handlers', () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    // Wake up Docker container if local container is used
    try {
      const { execSync } = await import('child_process');
      try {
        execSync('docker exec vitaliq-postgres-test pg_isready -U postgres', {
          stdio: 'ignore',
          timeout: 5000,
        });
      } catch {
        execSync(
          'wsl.exe -d Ubuntu-24.04 -- docker exec vitaliq-postgres-test pg_isready -U postgres',
          { stdio: 'ignore', timeout: 5000 },
        );
      }
    } catch {
      // Container check is optional if TEST_DATABASE_URL points elsewhere
    }

    process.env.DATABASE_URL = TEST_DATABASE_URL;
    process.env.BETTER_AUTH_SECRET =
      'test_super_secret_signing_key_at_least_32_characters_long_1234';
    await runMigrations({ connectionString: TEST_DATABASE_URL });

    pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
    const db = drizzle(pool, { schema });

    await pool.query(`
      TRUNCATE TABLE 
        audit_log,
        rate_limits,
        android_refresh_tokens,
        sessions,
        accounts,
        workspace_members,
        data_sources,
        profiles,
        workspaces,
        users
      CASCADE;
    `);

    // Bootstrap test owner
    await bootstrapOwner({
      email: 'android-owner@vitaliq.test',
      password: 'StrongAndroidOwnerPassword123!',
      name: 'Android Owner',
      dbInstance: db,
    });
  });

  afterAll(async () => {
    await pool.end();
  });

  let activeTokens: { access_token: string; refresh_token: string };

  it('POST /api/v1/auth/android/token: returns 401 on wrong credentials', async () => {
    const req = new Request('http://localhost:3000/api/v1/auth/android/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'android-owner@vitaliq.test',
        password: 'WrongPassword1234!',
      }),
    });

    const res = await tokenPost(req);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.detail).toBe('Invalid email or password.');
  });

  it('POST /api/v1/auth/android/token: returns token pair on valid credentials', async () => {
    const req = new Request('http://localhost:3000/api/v1/auth/android/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'android-owner@vitaliq.test',
        password: 'StrongAndroidOwnerPassword123!',
      }),
    });

    const res = await tokenPost(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.access_token).toBeDefined();
    expect(body.refresh_token).toBeDefined();
    expect(body.token_type).toBe('Bearer');
    expect(body.expires_in).toBe(900);

    activeTokens = body;
  });

  it('GET /api/v1/protected-test: authenticated access succeeds with bearer access token', async () => {
    const req = new Request('http://localhost:3000/api/v1/protected-test', {
      headers: {
        Authorization: `Bearer ${activeTokens.access_token}`,
      },
    });

    const res = await protectedGet(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('authenticated');
    expect(body.user.email).toBe('android-owner@vitaliq.test');
    expect(body.workspace.role).toBe('owner');
    expect(body.session.type).toBe('android_bearer');
  });

  it('POST /api/v1/auth/android/refresh: rotates refresh token', async () => {
    const req = new Request('http://localhost:3000/api/v1/auth/android/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        refresh_token: activeTokens.refresh_token,
      }),
    });

    const res = await refreshPost(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.access_token).toBeDefined();
    expect(body.refresh_token).toBeDefined();
    expect(body.refresh_token).not.toBe(activeTokens.refresh_token);

    // Update active tokens
    activeTokens = body;
  });

  it('POST /api/v1/auth/android/refresh: exactly one concurrent request succeeds', async () => {
    // 1. Get a fresh token pair
    const tokenReq = new Request('http://localhost:3000/api/v1/auth/android/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'android-owner@vitaliq.test',
        password: 'StrongAndroidOwnerPassword123!',
      }),
    });
    const tokenRes = await tokenPost(tokenReq);
    expect(tokenRes.status).toBe(200);
    const tokenBody = await tokenRes.json();

    // 2. Launch two concurrent refresh requests with the same refresh token
    const createRefreshReq = () =>
      new Request('http://localhost:3000/api/v1/auth/android/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          refresh_token: tokenBody.refresh_token,
        }),
      });

    const [res1, res2] = await Promise.all([
      refreshPost(createRefreshReq()),
      refreshPost(createRefreshReq()),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 401]);

    const successRes = res1.status === 200 ? res1 : res2;
    const failureRes = res1.status === 401 ? res1 : res2;

    const successBody = await successRes.json();
    const failureBody = await failureRes.json();

    expect(successBody.access_token).toBeDefined();
    expect(successBody.refresh_token).toBeDefined();
    expect(failureBody.status).toBe(401);
    expect(failureBody.detail).toBe('Invalid, expired, or revoked refresh token.');

    // 3. Winning replacement token can access protected route
    const checkReq = new Request('http://localhost:3000/api/v1/protected-test', {
      headers: {
        Authorization: `Bearer ${successBody.access_token}`,
      },
    });
    const checkRes = await protectedGet(checkReq);
    expect(checkRes.status).toBe(200);
  });

  it('POST /api/v1/auth/android/revoke: revokes token family', async () => {
    const req = new Request('http://localhost:3000/api/v1/auth/android/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        refresh_token: activeTokens.refresh_token,
      }),
    });

    const res = await revokePost(req);
    expect(res.status).toBe(200);

    // Access token is now rejected on protected route
    const checkReq = new Request('http://localhost:3000/api/v1/protected-test', {
      headers: {
        Authorization: `Bearer ${activeTokens.access_token}`,
      },
    });

    const checkRes = await protectedGet(checkReq);
    expect(checkRes.status).toBe(401);
  });
});
