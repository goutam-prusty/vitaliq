import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import crypto from 'node:crypto';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { eq, and } from 'drizzle-orm';
import * as schema from '@/server/db/schema';
import {
  workspaces,
  workspaceMembers,
  users,
  devices,
  httpIdempotencyKeys,
  androidRefreshTokens,
} from '@/server/db/schema';
import { runMigrations } from '@/server/db/migrate';
import { issueAndroidTokenPair } from '@/server/auth/android-token';
import { GET as getDevices, POST as postDevice } from '@/app/api/v1/devices/route';
import { PATCH as patchDevice } from '@/app/api/v1/devices/[id]/route';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test';

describe('Devices API Integration Tests', () => {
  let pool: pg.Pool;
  let db: NodePgDatabase<typeof schema>;

  // Workspace A (primary)
  let workspaceAId: string;
  let userAId: string;
  let authHeadersA: Record<string, string>;

  // Workspace B (foreign)
  let workspaceBId: string;
  let userBId: string;
  let authHeadersB: Record<string, string>;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    process.env.BETTER_AUTH_SECRET =
      'test_super_secret_signing_key_at_least_32_characters_long_1234';
    await runMigrations({ connectionString: TEST_DATABASE_URL });

    pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
    db = drizzle(pool, { schema });

    await pool.query(
      'TRUNCATE TABLE devices, http_idempotency_keys, android_refresh_tokens, sessions, workspace_members, workspaces, users CASCADE',
    );

    // Setup Workspace A
    userAId = crypto.randomUUID();
    workspaceAId = crypto.randomUUID();

    await db.insert(users).values({
      id: userAId,
      name: 'User A',
      email: 'userA@vitaliq.test',
      emailVerified: true,
    });

    await db.insert(workspaces).values({
      id: workspaceAId,
      name: 'Workspace A',
    });

    await db.insert(workspaceMembers).values({
      workspaceId: workspaceAId,
      userId: userAId,
      role: 'owner',
    });

    const tokenPairA = await issueAndroidTokenPair({
      userId: userAId,
      workspaceId: workspaceAId,
      userAgent: 'Device A Phone',
      dbInstance: db,
    });

    authHeadersA = {
      Authorization: `Bearer ${tokenPairA.accessToken}`,
      'Content-Type': 'application/json',
    };

    // Setup Workspace B
    userBId = crypto.randomUUID();
    workspaceBId = crypto.randomUUID();

    await db.insert(users).values({
      id: userBId,
      name: 'User B',
      email: 'userB@vitaliq.test',
      emailVerified: true,
    });

    await db.insert(workspaces).values({
      id: workspaceBId,
      name: 'Workspace B',
    });

    await db.insert(workspaceMembers).values({
      workspaceId: workspaceBId,
      userId: userBId,
      role: 'owner',
    });

    const tokenPairB = await issueAndroidTokenPair({
      userId: userBId,
      workspaceId: workspaceBId,
      userAgent: 'Device B Phone',
      dbInstance: db,
    });

    authHeadersB = {
      Authorization: `Bearer ${tokenPairB.accessToken}`,
      'Content-Type': 'application/json',
    };
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  describe('Authentication Guard', () => {
    it('returns 401 when request has no credentials', async () => {
      const req = new Request('http://localhost:3000/api/v1/devices', {
        method: 'GET',
      });
      const res = await getDevices(req);
      expect(res.status).toBe(401);
      const json = await res.json();
      expect(json.type).toContain('unauthenticated');
    });
  });

  describe('POST /api/v1/devices', () => {
    it('creates a new device successfully', async () => {
      const payload = {
        kind: 'scale',
        manufacturer: 'Doctor360',
        model: 'SmartScale Pro',
        serial_hint: '4321',
        notes: 'Bathroom scale',
      };

      const req = new Request('http://localhost:3000/api/v1/devices', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });

      const res = await postDevice(req);
      expect(res.status).toBe(201);

      const device = await res.json();
      expect(device.id).toBeDefined();
      expect(device.workspace_id).toBe(workspaceAId);
      expect(device.kind).toBe('scale');
      expect(device.manufacturer).toBe('Doctor360');
      expect(device.model).toBe('SmartScale Pro');
      expect(device.serial_hint).toBe('4321');
      expect(device.notes).toBe('Bathroom scale');
      expect(device.retired_at).toBeNull();
      expect(device.created_at).toBeDefined();
      expect(device.updated_at).toBeDefined();
    });

    it('rejects invalid device kind with 422 Unprocessable Entity', async () => {
      const payload = {
        kind: 'invalid_appliance',
        manufacturer: 'Acme',
        model: 'Toaster',
      };

      const req = new Request('http://localhost:3000/api/v1/devices', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });

      const res = await postDevice(req);
      expect(res.status).toBe(422);
      const json = await res.json();
      expect(json.type).toContain('validation');
    });

    it('rejects unknown fields with 422 Unprocessable Entity', async () => {
      const payload = {
        kind: 'bp_monitor',
        manufacturer: 'Omron',
        model: 'Upper Arm Gold',
        unexpected_extra_field: 'illegal',
      };

      const req = new Request('http://localhost:3000/api/v1/devices', {
        method: 'POST',
        headers: authHeadersA,
        body: JSON.stringify(payload),
      });

      const res = await postDevice(req);
      expect(res.status).toBe(422);
      const json = await res.json();
      expect(json.type).toContain('validation');
    });

    it('supports idempotent replay via Idempotency-Key header', async () => {
      const idempotencyKey = crypto.randomUUID();
      const payload = {
        kind: 'glucometer',
        manufacturer: 'Contour',
        model: 'Next One',
        serial_hint: '8888',
      };

      const makeRequest = () =>
        new Request('http://localhost:3000/api/v1/devices', {
          method: 'POST',
          headers: {
            ...authHeadersA,
            'Idempotency-Key': idempotencyKey,
          },
          body: JSON.stringify(payload),
        });

      // Call 1 -> 201 Created
      const res1 = await postDevice(makeRequest());
      expect(res1.status).toBe(201);
      const json1 = await res1.json();

      // Call 2 -> 201 Replay
      const res2 = await postDevice(makeRequest());
      expect(res2.status).toBe(201);
      const json2 = await res2.json();

      expect(json2.id).toBe(json1.id);
      expect(json2.model).toBe('Next One');

      // Verify only 1 device created with this serial_hint
      const rows = await db
        .select()
        .from(devices)
        .where(and(eq(devices.workspaceId, workspaceAId), eq(devices.serialHint, '8888')));
      expect(rows.length).toBe(1);
    });
  });

  describe('GET /api/v1/devices (Listing & Pagination)', () => {
    it('lists devices for authenticated workspace paginated by keyset', async () => {
      // Add a third device to workspace A
      await db.insert(devices).values({
        workspaceId: workspaceAId,
        kind: 'watch',
        manufacturer: 'Samsung',
        model: 'Galaxy Watch 6',
      });

      const req = new Request('http://localhost:3000/api/v1/devices?limit=2', {
        method: 'GET',
        headers: authHeadersA,
      });

      const res = await getDevices(req);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.data.length).toBe(2);
      expect(json.page.has_more).toBe(true);
      expect(json.page.next_cursor).toBeDefined();

      // Fetch second page
      const req2 = new Request(
        `http://localhost:3000/api/v1/devices?limit=2&cursor=${json.page.next_cursor}`,
        {
          method: 'GET',
          headers: authHeadersA,
        },
      );

      const res2 = await getDevices(req2);
      expect(res2.status).toBe(200);
      const json2 = await res2.json();
      expect(json2.data.length).toBe(1);
      expect(json2.page.has_more).toBe(false);
      expect(json2.page.next_cursor).toBeNull();
    });
  });

  describe('PATCH /api/v1/devices/{id}', () => {
    let targetDeviceId: string;

    beforeAll(async () => {
      const [dev] = await db
        .select()
        .from(devices)
        .where(eq(devices.workspaceId, workspaceAId))
        .limit(1);
      targetDeviceId = dev!.id;
    });

    it('updates editable fields and retires device successfully', async () => {
      const retiredTimestamp = '2026-11-29T10:00:00.000Z';
      const patchPayload = {
        notes: 'Retired due to replacement with newer model',
        retired_at: retiredTimestamp,
      };

      const req = new Request(`http://localhost:3000/api/v1/devices/${targetDeviceId}`, {
        method: 'PATCH',
        headers: authHeadersA,
        body: JSON.stringify(patchPayload),
      });

      const res = await patchDevice(req, {
        params: Promise.resolve({ id: targetDeviceId }),
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.id).toBe(targetDeviceId);
      expect(json.notes).toBe('Retired due to replacement with newer model');
      expect(json.retired_at).toBe(retiredTimestamp);
    });

    it('rejects unknown fields with 422', async () => {
      const patchPayload = {
        kind: 'watch', // kind is immutable on PATCH
      };

      const req = new Request(`http://localhost:3000/api/v1/devices/${targetDeviceId}`, {
        method: 'PATCH',
        headers: authHeadersA,
        body: JSON.stringify(patchPayload),
      });

      const res = await patchDevice(req, {
        params: Promise.resolve({ id: targetDeviceId }),
      });

      expect(res.status).toBe(422);
    });

    it('returns 404 Not Found when device id is non-existent', async () => {
      const nonExistentId = crypto.randomUUID();
      const patchPayload = {
        notes: 'Should fail',
      };

      const req = new Request(`http://localhost:3000/api/v1/devices/${nonExistentId}`, {
        method: 'PATCH',
        headers: authHeadersA,
        body: JSON.stringify(patchPayload),
      });

      const res = await patchDevice(req, {
        params: Promise.resolve({ id: nonExistentId }),
      });

      expect(res.status).toBe(404);
      const json = await res.json();
      expect(json.type).toContain('not-found');
    });
  });

  describe('Cross-Workspace Isolation', () => {
    it('returns 404 when Workspace B attempts to PATCH Workspace A device', async () => {
      // Find a device belonging to Workspace A
      const [devA] = await db
        .select()
        .from(devices)
        .where(eq(devices.workspaceId, workspaceAId))
        .limit(1);

      expect(devA).toBeDefined();

      const patchPayload = {
        notes: 'Unauthorized malicious overwrite attempt',
      };

      const req = new Request(`http://localhost:3000/api/v1/devices/${devA!.id}`, {
        method: 'PATCH',
        headers: authHeadersB, // Workspace B credentials
        body: JSON.stringify(patchPayload),
      });

      const res = await patchDevice(req, {
        params: Promise.resolve({ id: devA!.id }),
      });

      // Must return 404 (not 403) to prevent ID existence enumeration
      expect(res.status).toBe(404);
      const json = await res.json();
      expect(json.type).toContain('not-found');

      // Verify in DB that Workspace A device was not altered
      const [freshDevA] = await db.select().from(devices).where(eq(devices.id, devA!.id));
      expect(freshDevA!.notes).not.toBe('Unauthorized malicious overwrite attempt');
    });

    it('Workspace B GET /api/v1/devices returns only Workspace B devices (zero leakage)', async () => {
      // Workspace B has not created any devices yet
      const req = new Request('http://localhost:3000/api/v1/devices', {
        method: 'GET',
        headers: authHeadersB,
      });

      const res = await getDevices(req);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.data.length).toBe(0);
      expect(json.page.has_more).toBe(false);

      // Now create a device in Workspace B
      await db.insert(devices).values({
        workspaceId: workspaceBId,
        kind: 'phone',
        manufacturer: 'Google',
        model: 'Pixel 8',
      });

      const res2 = await getDevices(req);
      expect(res2.status).toBe(200);
      const json2 = await res2.json();
      expect(json2.data.length).toBe(1);
      expect(json2.data[0].workspace_id).toBe(workspaceBId);
      expect(json2.data[0].model).toBe('Pixel 8');
    });
  });
});
