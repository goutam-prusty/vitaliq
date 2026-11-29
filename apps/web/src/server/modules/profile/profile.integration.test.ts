import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import crypto from 'node:crypto';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { eq, and, desc } from 'drizzle-orm';
import * as schema from '@/server/db/schema';
import {
  workspaces,
  workspaceMembers,
  users,
  profiles,
  profileVersions,
  httpIdempotencyKeys,
  androidRefreshTokens,
} from '@/server/db/schema';
import { runMigrations } from '@/server/db/migrate';
import { issueAndroidTokenPair } from '@/server/auth/android-token';
import { GET as getProfile, PATCH as patchProfile } from '@/app/api/v1/profile/route';
import { GET as getVersions, POST as postVersion } from '@/app/api/v1/profile/versions/route';
import { getProfileVersionInEffect } from './profile.service';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test';

describe('Profile and Profile Versions API Integration Tests', () => {
  let pool: pg.Pool;
  let db: NodePgDatabase<typeof schema>;
  let workspaceId: string;
  let userId: string;
  let authHeaders: Record<string, string>;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    process.env.BETTER_AUTH_SECRET =
      'test_super_secret_signing_key_at_least_32_characters_long_1234';
    await runMigrations({ connectionString: TEST_DATABASE_URL });

    pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
    db = drizzle(pool, { schema });

    await pool.query(
      'TRUNCATE TABLE profile_versions, profiles, http_idempotency_keys, android_refresh_tokens, sessions, workspace_members, workspaces, users CASCADE',
    );

    // Setup primary user and workspace
    userId = crypto.randomUUID();
    workspaceId = crypto.randomUUID();

    await db.insert(users).values({
      id: userId,
      name: 'Profile Tester',
      email: 'profile.tester@vitaliq.test',
      emailVerified: true,
    });

    await db.insert(workspaces).values({
      id: workspaceId,
      name: 'Profile Workspace',
    });

    await db.insert(workspaceMembers).values({
      workspaceId,
      userId,
      role: 'owner',
    });

    // Issue Android access token
    const tokenPair = await issueAndroidTokenPair({
      userId,
      workspaceId,
      userAgent: 'Pixel Test',
      dbInstance: db,
    });

    authHeaders = {
      Authorization: `Bearer ${tokenPair.accessToken}`,
      'Content-Type': 'application/json',
    };
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  describe('GET /api/v1/profile', () => {
    it('returns 401 when request is unauthenticated', async () => {
      const req = new Request('http://localhost:3000/api/v1/profile', {
        method: 'GET',
      });
      const res = await getProfile(req);
      expect(res.status).toBe(401);
      const json = await res.json();
      expect(json.type).toContain('unauthenticated');
    });

    it('returns default preferences with latest_version = null when initialized', async () => {
      const req = new Request('http://localhost:3000/api/v1/profile', {
        method: 'GET',
        headers: authHeaders,
      });
      const res = await getProfile(req);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.timezone).toBe('UTC');
      expect(json.display_glucose_unit).toBe('mg_dl');
      expect(json.dietary_preferences).toEqual([]);
      expect(json.goals).toEqual({});
      expect(json.latest_version).toBeNull();
      expect(typeof json.updated_at).toBe('string');
    });
  });

  describe('PATCH /api/v1/profile', () => {
    it('updates preferences successfully', async () => {
      const updatePayload = {
        timezone: 'Asia/Kolkata',
        display_glucose_unit: 'mmol_l',
        dietary_preferences: ['vegetarian', 'low_sodium'],
        goals: {
          steps_daily: 12000,
          sleep_hours_daily: 8.0,
          water_ml_daily: 2500,
        },
      };

      const req = new Request('http://localhost:3000/api/v1/profile', {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify(updatePayload),
      });

      const res = await patchProfile(req);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.timezone).toBe('Asia/Kolkata');
      expect(json.display_glucose_unit).toBe('mmol_l');
      expect(json.dietary_preferences).toEqual(['vegetarian', 'low_sodium']);
      expect(json.goals).toEqual({
        steps_daily: 12000,
        sleep_hours_daily: 8.0,
        water_ml_daily: 2500,
      });
    });

    it('preserves omitted preferences on partial update', async () => {
      const partialPayload = {
        display_glucose_unit: 'mg_dl',
      };

      const req = new Request('http://localhost:3000/api/v1/profile', {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify(partialPayload),
      });

      const res = await patchProfile(req);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.display_glucose_unit).toBe('mg_dl');
      // Previous timezone and dietary_preferences preserved
      expect(json.timezone).toBe('Asia/Kolkata');
      expect(json.dietary_preferences).toEqual(['vegetarian', 'low_sodium']);
    });

    it('rejects unknown fields with 422 Unprocessable Entity', async () => {
      const invalidPayload = {
        timezone: 'UTC',
        unknown_random_field: 'illegal',
      };

      const req = new Request('http://localhost:3000/api/v1/profile', {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify(invalidPayload),
      });

      const res = await patchProfile(req);
      expect(res.status).toBe(422);
      const json = await res.json();
      expect(json.type).toContain('validation');
    });

    it('rejects attempts to mutate height, date_of_birth, sex, or workspace_id with 422', async () => {
      const attempts = [
        { height_cm: 180 },
        { date_of_birth: '1995-01-01' },
        { sex: 'male' },
        { workspace_id: crypto.randomUUID() },
      ];

      for (const attempt of attempts) {
        const req = new Request('http://localhost:3000/api/v1/profile', {
          method: 'PATCH',
          headers: authHeaders,
          body: JSON.stringify(attempt),
        });

        const res = await patchProfile(req);
        expect(res.status).toBe(422);
      }
    });
  });

  describe('POST /api/v1/profile/versions', () => {
    it('creates an append-only profile version and updates latest_version in GET /api/v1/profile', async () => {
      const payload = {
        effective_from: '2025-01-01',
        date_of_birth: '1992-06-15',
        sex: 'male',
        height_cm: 178.5,
      };

      const req = new Request('http://localhost:3000/api/v1/profile/versions', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(payload),
      });

      const res = await postVersion(req);
      expect(res.status).toBe(201);

      const version = await res.json();
      expect(version.id).toBeDefined();
      expect(version.workspace_id).toBe(workspaceId);
      expect(version.effective_from).toBe('2025-01-01');
      expect(version.date_of_birth).toBe('1992-06-15');
      expect(version.sex).toBe('male');
      expect(version.height_cm).toBe(178.5);
      expect(version.superseded_by).toBeNull();
      expect(version.created_at).toBeDefined();

      // Check GET /api/v1/profile latest_version
      const getProfileReq = new Request('http://localhost:3000/api/v1/profile', {
        method: 'GET',
        headers: authHeaders,
      });
      const getProfileRes = await getProfile(getProfileReq);
      const profile = await getProfileRes.json();
      expect(profile.latest_version).not.toBeNull();
      expect(profile.latest_version.id).toBe(version.id);
      expect(profile.latest_version.height_cm).toBe(178.5);
    });

    it('creates subsequent version without mutating old version', async () => {
      // Create second version with effective_from = 2026-01-01
      const payload2 = {
        effective_from: '2026-01-01',
        date_of_birth: '1992-06-15',
        sex: 'male',
        height_cm: 180.0,
      };

      const req = new Request('http://localhost:3000/api/v1/profile/versions', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(payload2),
      });

      const res = await postVersion(req);
      expect(res.status).toBe(201);
      const version2 = await res.json();
      expect(version2.effective_from).toBe('2026-01-01');
      expect(version2.height_cm).toBe(180.0);

      // Verify the original version remains completely unmutated
      const [oldVersion] = await db
        .select()
        .from(profileVersions)
        .where(
          and(
            eq(profileVersions.workspaceId, workspaceId),
            eq(profileVersions.effectiveFrom, '2025-01-01'),
          ),
        );

      expect(oldVersion).toBeDefined();
      expect(Number(oldVersion!.heightCm)).toBe(178.5);
      expect(oldVersion!.supersededBy).toBeNull();

      // Latest version in profile is now the 2026 version
      const getProfileReq = new Request('http://localhost:3000/api/v1/profile', {
        method: 'GET',
        headers: authHeaders,
      });
      const getProfileRes = await getProfile(getProfileReq);
      const profile = await getProfileRes.json();
      expect(profile.latest_version.id).toBe(version2.id);
      expect(profile.latest_version.height_cm).toBe(180.0);
    });

    it('returns 409 Conflict when submitting duplicate effective_from date', async () => {
      const duplicatePayload = {
        effective_from: '2025-01-01',
        date_of_birth: '1992-06-15',
        sex: 'male',
        height_cm: 179.0,
      };

      const req = new Request('http://localhost:3000/api/v1/profile/versions', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(duplicatePayload),
      });

      const res = await postVersion(req);
      expect(res.status).toBe(409);
      const json = await res.json();
      expect(json.type).toContain('conflict');
      expect(json.detail).toContain('already exists');
    });

    it('serializes concurrent duplicate effective_from requests: exactly one 201 and one 409', async () => {
      const concurrentDate = '2024-06-01';
      const payloadA = {
        effective_from: concurrentDate,
        date_of_birth: '1992-06-15',
        sex: 'female',
        height_cm: 165.0,
      };
      const payloadB = {
        effective_from: concurrentDate,
        date_of_birth: '1992-06-15',
        sex: 'female',
        height_cm: 166.0,
      };

      const reqA = new Request('http://localhost:3000/api/v1/profile/versions', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(payloadA),
      });
      const reqB = new Request('http://localhost:3000/api/v1/profile/versions', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(payloadB),
      });

      const results = await Promise.allSettled([postVersion(reqA), postVersion(reqB)]);

      expect(results[0].status).toBe('fulfilled');
      expect(results[1].status).toBe('fulfilled');

      const resA = (results[0] as PromiseFulfilledResult<Response>).value;
      const resB = (results[1] as PromiseFulfilledResult<Response>).value;

      const statuses = [resA.status, resB.status].sort();
      expect(statuses).toEqual([201, 409]);

      // Verify exactly one row in DB for this date
      const rows = await db
        .select()
        .from(profileVersions)
        .where(
          and(
            eq(profileVersions.workspaceId, workspaceId),
            eq(profileVersions.effectiveFrom, concurrentDate),
          ),
        );
      expect(rows.length).toBe(1);
    });

    it('supports idempotent replay via Idempotency-Key header', async () => {
      const idempotencyKey = crypto.randomUUID();
      const payload = {
        effective_from: '2023-01-01',
        date_of_birth: '1992-06-15',
        sex: 'other',
        height_cm: 172.0,
      };

      const makeRequest = () =>
        new Request('http://localhost:3000/api/v1/profile/versions', {
          method: 'POST',
          headers: {
            ...authHeaders,
            'Idempotency-Key': idempotencyKey,
          },
          body: JSON.stringify(payload),
        });

      // First call -> 201 Created
      const res1 = await postVersion(makeRequest());
      expect(res1.status).toBe(201);
      const json1 = await res1.json();

      // Second identical call -> cached 201 Replay
      const res2 = await postVersion(makeRequest());
      expect(res2.status).toBe(201);
      const json2 = await res2.json();

      expect(json2.id).toBe(json1.id);
      expect(json2.effective_from).toBe('2023-01-01');

      // Verify no duplicate row was created
      const rows = await db
        .select()
        .from(profileVersions)
        .where(
          and(
            eq(profileVersions.workspaceId, workspaceId),
            eq(profileVersions.effectiveFrom, '2023-01-01'),
          ),
        );
      expect(rows.length).toBe(1);
    });
  });

  describe('Historical Profile Version Selection (getProfileVersionInEffect)', () => {
    it('resolves historical versions accurately across date intervals', async () => {
      // Existing versions:
      // 2023-01-01 (172.0 cm)
      // 2024-06-01 (165 or 166 cm)
      // 2025-01-01 (178.5 cm)
      // 2026-01-01 (180.0 cm)

      // 1. Date before earliest version -> null
      const vBefore = await getProfileVersionInEffect(db, workspaceId, '2022-12-31');
      expect(vBefore).toBeNull();

      // 2. Exact match on earliest version
      const vExact = await getProfileVersionInEffect(db, workspaceId, '2023-01-01');
      expect(vExact).not.toBeNull();
      expect(vExact!.effective_from).toBe('2023-01-01');
      expect(vExact!.height_cm).toBe(172.0);

      // 3. Date between 2023-01-01 and 2024-06-01 -> picks 2023 version
      const vBetween = await getProfileVersionInEffect(db, workspaceId, '2023-11-15');
      expect(vBetween).not.toBeNull();
      expect(vBetween!.effective_from).toBe('2023-01-01');

      // 4. Date between 2025-01-01 and 2026-01-01 -> picks 2025 version
      const vBetween2 = await getProfileVersionInEffect(db, workspaceId, '2025-08-20');
      expect(vBetween2).not.toBeNull();
      expect(vBetween2!.effective_from).toBe('2025-01-01');
      expect(vBetween2!.height_cm).toBe(178.5);

      // 5. Date far in the future -> picks latest version (2026-01-01)
      const vFuture = await getProfileVersionInEffect(db, workspaceId, '2030-01-01');
      expect(vFuture).not.toBeNull();
      expect(vFuture!.effective_from).toBe('2026-01-01');
      expect(vFuture!.height_cm).toBe(180.0);
    });
  });

  describe('GET /api/v1/profile/versions (Pagination)', () => {
    it('returns paginated version history sorted by effective_from DESC, id DESC', async () => {
      const req = new Request('http://localhost:3000/api/v1/profile/versions?limit=2', {
        method: 'GET',
        headers: authHeaders,
      });

      const res = await getVersions(req);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.data.length).toBe(2);
      expect(json.page.has_more).toBe(true);
      expect(json.page.next_cursor).toBeDefined();

      // First item should be 2026-01-01, second 2025-01-01
      expect(json.data[0].effective_from).toBe('2026-01-01');
      expect(json.data[1].effective_from).toBe('2025-01-01');

      // Fetch page 2 using cursor
      const req2 = new Request(
        `http://localhost:3000/api/v1/profile/versions?limit=2&cursor=${json.page.next_cursor}`,
        {
          method: 'GET',
          headers: authHeaders,
        },
      );

      const res2 = await getVersions(req2);
      expect(res2.status).toBe(200);
      const json2 = await res2.json();
      expect(json2.data.length).toBe(2);
      expect(json2.data[0].effective_from).toBe('2024-06-01');
      expect(json2.data[1].effective_from).toBe('2023-01-01');
    });

    it('rejects invalid cursor with 400 Bad Request', async () => {
      const req = new Request(
        'http://localhost:3000/api/v1/profile/versions?cursor=invalid_garbage_cursor',
        {
          method: 'GET',
          headers: authHeaders,
        },
      );

      const res = await getVersions(req);
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.type).toContain('bad-request');
    });
  });
});
