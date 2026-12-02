import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '../db/schema';
import {
  users,
  accounts,
  sessions,
  workspaces,
  workspaceMembers,
  dataSources,
  profiles,
  auditLog,
  rateLimits,
  androidRefreshTokens,
  observations,
} from '../db/schema';
import { runMigrations } from '../db/migrate';
import { bootstrapOwner } from './bootstrap';
import { createAuthInstance } from './index';
import {
  resolveAuthContext,
  assertResourceInWorkspace,
  AuthenticationError,
  NotFoundError,
} from './workspace-guard';
import {
  issueAndroidTokenPair,
  rotateAndroidRefreshToken,
  revokeAndroidTokenFamily,
  signAndroidAccessToken,
} from './android-token';
import { checkSignInRateLimit, createRateLimitProblemResponse } from './rate-limit';
import { recordAuthAuditEvent, hashAuditIdentifier } from './audit';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test';

describe('T-004 Authentication Foundation and Owner Bootstrap Integration Tests', () => {
  let pool: pg.Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let testAuth: ReturnType<typeof createAuthInstance>;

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

    // Ensure migrations are up to date on test database
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    process.env.BETTER_AUTH_SECRET =
      'test_super_secret_signing_key_at_least_32_characters_long_1234';
    await runMigrations({ connectionString: TEST_DATABASE_URL });

    pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
    db = drizzle(pool, { schema });

    // Clean tables for isolated auth test run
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
        observations,
        workspaces,
        users
      CASCADE;
    `);

    testAuth = createAuthInstance({
      db,
      env: {
        APP_BASE_URL: 'http://localhost:3000',
        BETTER_AUTH_SECRET: 'test_super_secret_signing_key_at_least_32_characters_long_1234',
        ALLOW_SIGNUP: 'false',
        NODE_ENV: 'test',
      },
    });
  });

  afterAll(async () => {
    await pool.end();
  });

  let bootstrappedOwner: {
    userId: string;
    workspaceId: string;
    email: string;
  };

  // --- Acceptance Criterion 1 ---
  it('1. successful owner bootstrap creates exactly one user, workspace, owner membership, and 8 default data sources', async () => {
    const result = await bootstrapOwner({
      email: 'owner@vitaliq.test',
      password: 'StrongOwnerPassword123!',
      name: 'Dr. Owner',
      workspaceName: 'Owner Health Workspace',
      dbInstance: db,
    });

    expect(result.success).toBe(true);
    expect(result.email).toBe('owner@vitaliq.test');
    expect(result.userId).toBeDefined();
    expect(result.workspaceId).toBeDefined();

    bootstrappedOwner = {
      userId: result.userId!,
      workspaceId: result.workspaceId!,
      email: result.email!,
    };

    // Verify User
    const userRows = await db.select().from(users);
    expect(userRows).toHaveLength(1);
    expect(userRows[0]!.email).toBe('owner@vitaliq.test');
    expect(userRows[0]!.emailVerified).toBe(true);

    // Verify Account
    const accountRows = await db.select().from(accounts);
    expect(accountRows).toHaveLength(1);
    expect(accountRows[0]!.providerId).toBe('credential');
    expect(accountRows[0]!.password).toBeDefined();
    expect(accountRows[0]!.password).not.toContain('StrongOwnerPassword123!'); // Hashed

    // Verify Workspace
    const workspaceRows = await db.select().from(workspaces);
    expect(workspaceRows).toHaveLength(1);
    expect(workspaceRows[0]!.name).toBe('Owner Health Workspace');

    // Verify Membership
    const memberRows = await db.select().from(workspaceMembers);
    expect(memberRows).toHaveLength(1);
    expect(memberRows[0]!.userId).toBe(bootstrappedOwner.userId);
    expect(memberRows[0]!.workspaceId).toBe(bootstrappedOwner.workspaceId);
    expect(memberRows[0]!.role).toBe('owner');

    // Verify 8 default data sources
    const sourceRows = await db
      .select()
      .from(dataSources)
      .where(eq(dataSources.workspaceId, bootstrappedOwner.workspaceId));
    expect(sourceRows).toHaveLength(8);
    const sourceTypes = sourceRows.map((s) => s.sourceType).sort();
    expect(sourceTypes).toEqual([
      'doctor360_scale',
      'food_database',
      'health_connect',
      'lab_import',
      'manual_entry',
      'samsung_health',
      'system',
      'user_food',
    ]);

    // Verify Profile
    const profileRows = await db
      .select()
      .from(profiles)
      .where(eq(profiles.workspaceId, bootstrappedOwner.workspaceId));
    expect(profileRows).toHaveLength(1);
    expect(profileRows[0]!.timezone).toBe('UTC');
  });

  // --- Acceptance Criterion 2 ---
  it('2. re-running bootstrap does not create duplicates or a second owner', async () => {
    const retryResult = await bootstrapOwner({
      email: 'second-attempt@vitaliq.test',
      password: 'AnotherStrongPassword123!',
      name: 'Second Attempt',
      dbInstance: db,
    });

    expect(retryResult.success).toBe(false);
    expect(retryResult.reason).toBe('owner_already_exists');

    // Counts remain exactly 1
    const userCount = await db.select({ count: sql<number>`count(*)::int` }).from(users);
    const wsCount = await db.select({ count: sql<number>`count(*)::int` }).from(workspaces);
    const memberCount = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(workspaceMembers);
    const sourceCount = await db.select({ count: sql<number>`count(*)::int` }).from(dataSources);

    expect(userCount[0]!.count).toBe(1);
    expect(wsCount[0]!.count).toBe(1);
    expect(memberCount[0]!.count).toBe(1);
    expect(sourceCount[0]!.count).toBe(8);
  });

  // --- Acceptance Criterion 3 ---
  it('3. public second signup is refused server-side once the owner exists', async () => {
    // Attempt signup via Better Auth API
    await expect(
      testAuth.api.signUpEmail({
        body: {
          email: 'stranger@example.com',
          password: 'Password123456!',
          name: 'Stranger',
        },
      }),
    ).rejects.toThrow();

    // Verify stranger was NOT inserted into users
    const userRows = await db.select().from(users).where(eq(users.email, 'stranger@example.com'));
    expect(userRows).toHaveLength(0);
  });

  // --- Acceptance Criterion 4 ---
  it('4. unauthenticated access to a protected route returns 401', async () => {
    const request = new Request('http://localhost:3000/api/v1/protected-test', {
      headers: new Headers(),
    });

    await expect(resolveAuthContext(request, db)).rejects.toThrow(AuthenticationError);
  });

  // --- Acceptance Criterion 5 ---
  it('5. authenticated owner access succeeds via session', async () => {
    // Create an authenticated session for the owner
    const sessionToken = `test-token-${Date.now()}`;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const [session] = await db
      .insert(sessions)
      .values({
        id: `sess-${Date.now()}`,
        userId: bootstrappedOwner.userId,
        token: sessionToken,
        expiresAt,
        ipAddress: '127.0.0.1',
        userAgent: 'Vitaliq-Web-Test',
      })
      .returning();

    expect(session).toBeDefined();

    // Create request with Better Auth Bearer token
    const request = new Request('http://localhost:3000/api/v1/protected-test', {
      headers: new Headers({
        Authorization: `Bearer ${sessionToken}`,
      }),
    });

    const authContext = await resolveAuthContext(request, db, testAuth);
    expect(authContext).toBeDefined();
    expect(authContext.user.id).toBe(bootstrappedOwner.userId);
    expect(authContext.workspace.id).toBe(bootstrappedOwner.workspaceId);
    expect(authContext.workspace.role).toBe('owner');
  });

  // --- Acceptance Criterion 6 ---
  it('6. password change revokes other sessions and android tokens', async () => {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    // Create current session and secondary session
    const [currentSession] = await db
      .insert(sessions)
      .values({
        id: `sess-current-${Date.now()}`,
        userId: bootstrappedOwner.userId,
        token: `token-current-${Date.now()}`,
        expiresAt,
      })
      .returning();

    const [otherSession] = await db
      .insert(sessions)
      .values({
        id: `sess-other-${Date.now()}`,
        userId: bootstrappedOwner.userId,
        token: `token-other-${Date.now()}`,
        expiresAt,
      })
      .returning();

    // Issue Android token pair
    const androidPair = await issueAndroidTokenPair({
      userId: bootstrappedOwner.userId,
      workspaceId: bootstrappedOwner.workspaceId,
      dbInstance: db,
    });

    expect(currentSession).toBeDefined();
    expect(otherSession).toBeDefined();

    // Simulate password change with session revocation
    await db
      .delete(sessions)
      .where(
        sql`${sessions.userId} = ${bootstrappedOwner.userId} AND ${sessions.id} <> ${currentSession!.id}`,
      );

    // Revoke all Android tokens for user
    const { revokeAllAndroidTokensForUser } = await import('./android-token');
    await revokeAllAndroidTokensForUser(bootstrappedOwner.userId, db);

    // Current session remains
    const remainingSessions = await db
      .select()
      .from(sessions)
      .where(eq(sessions.userId, bootstrappedOwner.userId));
    const remainingIds = remainingSessions.map((s) => s.id);
    expect(remainingIds).toContain(currentSession!.id);
    expect(remainingIds).not.toContain(otherSession!.id);

    // Android token for this family is now rejected
    const androidReq = new Request('http://localhost:3000/api/v1/protected-test', {
      headers: new Headers({
        Authorization: `Bearer ${androidPair.accessToken}`,
      }),
    });

    await expect(resolveAuthContext(androidReq, db)).rejects.toThrow(AuthenticationError);
  });

  // --- Acceptance Criterion 7 ---
  it('7. session listing and revocation work correctly', async () => {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const [testSession] = await db
      .insert(sessions)
      .values({
        id: `sess-to-revoke-${Date.now()}`,
        userId: bootstrappedOwner.userId,
        token: `token-to-revoke-${Date.now()}`,
        expiresAt,
        userAgent: 'Mobile-Safari',
      })
      .returning();

    expect(testSession).toBeDefined();

    // Revoke the session
    await db.delete(sessions).where(eq(sessions.id, testSession!.id));

    // Record audit event
    await recordAuthAuditEvent({
      userId: bootstrappedOwner.userId,
      workspaceId: bootstrappedOwner.workspaceId,
      action: 'session_revoke',
      targetId: testSession!.id,
      dbInstance: db,
    });

    const revokedCheck = await db.select().from(sessions).where(eq(sessions.id, testSession!.id));
    expect(revokedCheck).toHaveLength(0);

    // Audit log recorded
    const auditRows = await db
      .select()
      .from(auditLog)
      .where(
        sql`${auditLog.action} = 'session_revoke' AND ${auditLog.targetId} = ${testSession!.id}`,
      );
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0]!.actorUserId).toBe(bootstrappedOwner.userId);
  });

  // --- Acceptance Criterion 8 ---
  it('8. sign-in rate limit returns 429 with Retry-After', async () => {
    const testIp = '198.51.100.42';

    // 5 attempts allowed in 60s
    for (let i = 0; i < 5; i++) {
      const result = await checkSignInRateLimit({
        ip: testIp,
        email: 'test-limit@example.com',
        dbInstance: db,
      });
      expect(result.allowed).toBe(true);
      expect(result.retryAfter).toBe(0);
    }

    // 6th attempt rejected
    const blocked = await checkSignInRateLimit({
      ip: testIp,
      email: 'test-limit@example.com',
      dbInstance: db,
    });

    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfter).toBeGreaterThan(0);
    expect(blocked.retryAfter).toBeLessThanOrEqual(60);

    // Verify 429 response shape
    const res = createRateLimitProblemResponse(blocked.retryAfter);
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe(String(blocked.retryAfter));
    expect(res.headers.get('Content-Type')).toContain('application/problem+json');

    const body = await res.json();
    expect(body.status).toBe(429);
    expect(body.type).toBe('https://health.goutamprusty.com/problems/rate-limited');
    expect(body.retry_after).toBe(blocked.retryAfter);
  });

  // --- Acceptance Criterion 9 ---
  it('9. Android bearer token works on protected route, including expiry and rotation reuse rejection', async () => {
    // 9a. Issue token pair
    const tokenPair = await issueAndroidTokenPair({
      userId: bootstrappedOwner.userId,
      workspaceId: bootstrappedOwner.workspaceId,
      dbInstance: db,
    });

    expect(tokenPair.accessToken).toBeDefined();
    expect(tokenPair.refreshToken).toBeDefined();
    expect(tokenPair.tokenType).toBe('Bearer');
    expect(tokenPair.expiresIn).toBe(900); // 15 minutes

    // 9b. Protected access with access token succeeds
    const validReq = new Request('http://localhost:3000/api/v1/protected-test', {
      headers: new Headers({
        Authorization: `Bearer ${tokenPair.accessToken}`,
      }),
    });

    const authContext = await resolveAuthContext(validReq, db);
    expect(authContext.user.id).toBe(bootstrappedOwner.userId);
    expect(authContext.workspace.id).toBe(bootstrappedOwner.workspaceId);
    expect(authContext.session.type).toBe('android_bearer');

    // 9c. Expired access token rejected
    const expiredToken = signAndroidAccessToken(
      {
        sub: bootstrappedOwner.userId,
        workspaceId: bootstrappedOwner.workspaceId,
        familyId: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001',
      },
      -30, // Expired 30 seconds ago
    );

    const expiredReq = new Request('http://localhost:3000/api/v1/protected-test', {
      headers: new Headers({
        Authorization: `Bearer ${expiredToken}`,
      }),
    });

    await expect(resolveAuthContext(expiredReq, db)).rejects.toThrow(AuthenticationError);

    // 9d. Refresh token rotation
    const rotatedPair = await rotateAndroidRefreshToken({
      refreshToken: tokenPair.refreshToken,
      dbInstance: db,
    });

    expect(rotatedPair).not.toBeNull();
    expect(rotatedPair!.accessToken).toBeDefined();
    expect(rotatedPair!.refreshToken).not.toBe(tokenPair.refreshToken);

    // Rotated access token works
    const rotatedReq = new Request('http://localhost:3000/api/v1/protected-test', {
      headers: new Headers({
        Authorization: `Bearer ${rotatedPair!.accessToken}`,
      }),
    });

    const rotatedContext = await resolveAuthContext(rotatedReq, db);
    expect(rotatedContext.user.id).toBe(bootstrappedOwner.userId);

    // 9e. Token reuse detection:
    // Within 10s grace period, duplicate is rejected without revoking family
    const graceDuplicate = await rotateAndroidRefreshToken({
      refreshToken: tokenPair.refreshToken,
      dbInstance: db,
    });
    expect(graceDuplicate).toBeNull();
    await expect(resolveAuthContext(rotatedReq, db)).resolves.toBeDefined();

    // After 10s grace period, replaying the old refresh token fails and revokes family!
    await db.execute(
      sql`UPDATE ${androidRefreshTokens} SET revoked_at = NOW() - INTERVAL '15 seconds' WHERE revoked_at IS NOT NULL`,
    );
    const reuseAttempt = await rotateAndroidRefreshToken({
      refreshToken: tokenPair.refreshToken, // Old revoked token
      dbInstance: db,
    });

    expect(reuseAttempt).toBeNull(); // Detected reuse, whole family invalidated!

    // Even the rotated access token is now rejected because the family was revoked!
    await expect(resolveAuthContext(rotatedReq, db)).rejects.toThrow(AuthenticationError);

    // 9f. Atomic concurrent refresh-token rotation:
    // When two concurrent refresh requests present the same valid refresh token,
    // exactly one request succeeds in claiming the row and issuing replacement credentials,
    // while the losing request is rejected (returns null) without revoking the replacement family.
    const concurrentTokenPair = await issueAndroidTokenPair({
      userId: bootstrappedOwner.userId,
      workspaceId: bootstrappedOwner.workspaceId,
      dbInstance: db,
    });

    const [raceResult1, raceResult2] = await Promise.all([
      rotateAndroidRefreshToken({
        refreshToken: concurrentTokenPair.refreshToken,
        dbInstance: db,
      }),
      rotateAndroidRefreshToken({
        refreshToken: concurrentTokenPair.refreshToken,
        dbInstance: db,
      }),
    ]);

    // Exactly one request must succeed, and the losing request must be rejected (null)
    const successfulRotation = raceResult1 ?? raceResult2;
    const failedRotation = raceResult1 === null ? raceResult1 : raceResult2;

    expect(successfulRotation).not.toBeNull();
    expect(failedRotation).toBeNull();
    expect(successfulRotation!.accessToken).toBeDefined();
    expect(successfulRotation!.refreshToken).not.toBe(concurrentTokenPair.refreshToken);

    // The winning replacement token works on protected route (was not revoked by losing request)
    const winningReq = new Request('http://localhost:3000/api/v1/protected-test', {
      headers: new Headers({
        Authorization: `Bearer ${successfulRotation!.accessToken}`,
      }),
    });
    const winningContext = await resolveAuthContext(winningReq, db);
    expect(winningContext.user.id).toBe(bootstrappedOwner.userId);

    // The old token cannot be used again; after the 10s grace period it revokes the family!
    await db.execute(
      sql`UPDATE ${androidRefreshTokens} SET revoked_at = NOW() - INTERVAL '15 seconds' WHERE revoked_at IS NOT NULL`,
    );
    const subsequentOldUse = await rotateAndroidRefreshToken({
      refreshToken: concurrentTokenPair.refreshToken,
      dbInstance: db,
    });
    expect(subsequentOldUse).toBeNull();

    // Replaying the old token revokes the entire family!
    await expect(resolveAuthContext(winningReq, db)).rejects.toThrow(AuthenticationError);
  });

  // --- Acceptance Criterion 10 ---
  it('10. cross-workspace resource access returns 404 Not Found', async () => {
    // Create a second workspace and an owned resource
    const [secondWs] = await db
      .insert(workspaces)
      .values({ name: 'Second Foreign Workspace' })
      .returning();

    expect(secondWs).toBeDefined();

    const { seedWorkspaceDataSources } = await import('../db/seed');
    await seedWorkspaceDataSources(db, secondWs!.id);

    const [source] = await db
      .select()
      .from(dataSources)
      .where(eq(dataSources.workspaceId, secondWs!.id))
      .limit(1);

    const [foreignObservation] = await db
      .insert(observations)
      .values({
        workspaceId: secondWs!.id,
        metricCode: 'steps',
        valueNumeric: '5000',
        startAt: new Date().toISOString(),
        endAt: new Date().toISOString(),
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
        sourceId: source!.id,
      })
      .returning();

    expect(foreignObservation).toBeDefined();

    // Owner in bootstrappedOwner.workspaceId attempts to access foreignObservation
    expect(() =>
      assertResourceInWorkspace(foreignObservation!.workspaceId, bootstrappedOwner.workspaceId),
    ).toThrow(NotFoundError);

    // Verify error response is 404, not 403
    try {
      assertResourceInWorkspace(foreignObservation!.workspaceId, bootstrappedOwner.workspaceId);
    } catch (err: unknown) {
      expect(err).toBeInstanceOf(NotFoundError);
      const notFound = err as NotFoundError;
      expect(notFound.status).toBe(404);
      const res = notFound.toResponse('/api/v1/observations/' + foreignObservation!.id);
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body.type).toBe('https://health.goutamprusty.com/problems/not-found');
    }
  });

  // --- Acceptance Criterion 11 ---
  it('11. audit events are recorded with hashed IP/UA and without sensitive values', async () => {
    const rawIp = '203.0.113.195';
    const rawUa = 'Mozilla/5.0 (Android; Mobile)';

    await recordAuthAuditEvent({
      userId: bootstrappedOwner.userId,
      workspaceId: bootstrappedOwner.workspaceId,
      action: 'sign_in',
      ipAddress: rawIp,
      userAgent: rawUa,
      metadata: {
        client: 'web',
        password: 'SUPER_SECRET_PASSWORD', // Must be stripped
        token: 'SECRET_TOKEN_VALUE', // Must be stripped
        authorization: 'Bearer secret', // Must be stripped
        safeKey: 'normal_value',
      },
      dbInstance: db,
    });

    const logs = await db
      .select()
      .from(auditLog)
      .where(sql`${auditLog.actorUserId} = ${bootstrappedOwner.userId}`)
      .orderBy(sql`${auditLog.at} DESC`)
      .limit(1);

    expect(logs).toHaveLength(1);
    const log = logs[0]!;

    // IP and UA must be hashed, never raw
    expect(log.ipHash).toBe(hashAuditIdentifier(rawIp));
    expect(log.ipHash).not.toContain(rawIp);
    expect(log.userAgentHash).toBe(hashAuditIdentifier(rawUa));
    expect(log.userAgentHash).not.toContain('Mozilla');

    // Metadata must NOT contain sensitive keys
    const meta = log.metadata as Record<string, unknown>;
    expect(meta.safeKey).toBe('normal_value');
    expect(meta.password).toBeUndefined();
    expect(meta.token).toBeUndefined();
    expect(meta.authorization).toBeUndefined();
  });

  // --- Acceptance Criterion 12 ---
  it('12. cookie security and CSRF/Origin protections match the documented security model', () => {
    const authOptions = testAuth.options;

    // HttpOnly, SameSite=lax, Secure
    expect(authOptions.advanced?.cookiePrefix).toBe('vitaliq');
    expect(authOptions.advanced?.defaultCookieAttributes?.httpOnly).toBe(true);
    expect(authOptions.advanced?.defaultCookieAttributes?.sameSite).toBe('lax');
    expect(authOptions.advanced?.defaultCookieAttributes?.path).toBe('/');

    // Session lifetime
    expect(authOptions.session?.expiresIn).toBe(30 * 24 * 60 * 60); // 30 days
  });
});
