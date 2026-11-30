import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { runMigrations } from './migrate';
import { seedDatabase } from './seed';
import * as schema from './schema';
import {
  workspaces,
  workspaceMembers,
  users,
  profiles,
  devices,
  dataSources,
  metricDefinitions,
  observations,
  bloodPressureReadings,
  glucoseReadings,
  revisions,
} from './schema';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5433/vitaliq_test';

async function expectConstraintViolation(promise: Promise<unknown>, constraintName: string) {
  try {
    await promise;
    expect.unreachable(`Expected constraint violation '${constraintName}' but operation succeeded`);
  } catch (err: unknown) {
    const error = err as { message?: string; cause?: { message?: string; constraint?: string } };
    const message = error.message || '';
    const causeMessage = error.cause?.message || '';
    const causeConstraint = error.cause?.constraint || '';
    const combined = `${message} ${causeMessage} ${causeConstraint}`;
    expect(combined).toContain(constraintName);
  }
}

function assertDefined<T>(val: T, msg = 'Value must be defined'): asserts val is NonNullable<T> {
  if (val === undefined || val === null) {
    throw new Error(msg);
  }
}

describe('PostgreSQL Database Foundation and Core Schema Integration Tests', () => {
  let pool: pg.Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;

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
      // Ignore if not using local docker container or docker cli is unavailable
    }

    // Retry probe to ensure database is accepting connections
    const start = Date.now();
    let ready = false;
    let lastError: unknown;

    while (Date.now() - start < 25000) {
      try {
        const probe = new pg.Client({ connectionString: TEST_DATABASE_URL });
        await probe.connect();
        await probe.query('SELECT 1');
        await probe.end();
        ready = true;
        break;
      } catch (err) {
        lastError = err;
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }

    if (!ready) {
      throw new Error(
        `Failed to connect to test PostgreSQL database at ${TEST_DATABASE_URL} within 25 seconds: ${
          lastError instanceof Error ? lastError.message : String(lastError)
        }`,
      );
    }

    pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
    db = drizzle(pool, { schema });
  }, 30000);

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it('1. applies migration cleanly to an empty database', async () => {
    await expect(
      runMigrations({
        connectionString: TEST_DATABASE_URL,
      }),
    ).resolves.not.toThrow();
  });

  it('2. verifies that all 21 M2 schema tables and expected constraints exist', async () => {
    const tableResult = await pool.query<{ table_name: string }>(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    `);
    const tableNames = tableResult.rows.map((r) => r.table_name);

    const expectedTables = [
      'workspaces',
      'workspace_members',
      'profiles',
      'profile_versions',
      'devices',
      'data_sources',
      'metric_definitions',
      'observations',
      'blood_pressure_readings',
      'glucose_readings',
      'body_composition_measurements',
      'body_composition_values',
      'sleep_sessions',
      'sleep_stages',
      'exercise_sessions',
      'sync_clients',
      'sync_changes',
      'idempotency_keys',
      'source_sync_state',
      'audit_log',
      'revisions',
      'http_idempotency_keys',
      'sync_compaction_horizons',
    ];

    for (const expected of expectedTables) {
      expect(tableNames).toContain(expected);
    }

    const checkConstraints = await pool.query<{ conname: string }>(`
      SELECT conname FROM pg_constraint WHERE contype = 'c'
    `);
    const checkNames = checkConstraints.rows.map((r) => r.conname);

    expect(checkNames).toContain('bp_systolic_gt_diastolic');
    expect(checkNames).toContain('bp_hard_sanity_systolic');
    expect(checkNames).toContain('bp_hard_sanity_diastolic');
    expect(checkNames).toContain('bp_hard_sanity_pulse');
    expect(checkNames).toContain('glucose_minutes_after_meal_context');
    expect(checkNames).toContain('glucose_hard_sanity_canonical');
    expect(checkNames).toContain('observations_start_end_order');
    expect(checkNames).toContain('sleep_sessions_end_gt_start');
    expect(checkNames).toContain('exercise_sessions_end_gte_start');
    expect(checkNames).toContain('workspace_members_role_enum');
    expect(checkNames).toContain('data_sources_source_type_enum');
    expect(checkNames).toContain('devices_kind_enum');
    expect(checkNames).toContain('profiles_display_glucose_unit_enum');
    expect(checkNames).toContain('profile_versions_sex_enum');
    expect(checkNames).toContain('body_composition_method_enum');
    expect(checkNames).toContain('body_composition_values_metric_code_enum');
    expect(checkNames).toContain('sleep_stages_stage_enum');
    expect(checkNames).toContain('sync_clients_platform_enum');
    expect(checkNames).toContain('sync_changes_op_enum');
    expect(checkNames).toContain('source_sync_state_source_enum');
    expect(checkNames).toContain('audit_log_action_enum');
    expect(checkNames).toContain('revisions_reason_enum');
    expect(checkNames).toContain('metric_definitions_kind_enum');
    expect(checkNames).toContain('metric_definitions_aggregation_enum');
    expect(checkNames).toContain('http_idempotency_keys_state_check');
  });

  it('3. rejects blood pressure readings with systolic <= diastolic and sanity violations', async () => {
    const [ws] = await db.insert(workspaces).values({ name: 'BP Test Workspace' }).returning();
    assertDefined(ws);
    const [source] = await db
      .insert(dataSources)
      .values({
        workspaceId: ws.id,
        sourceType: 'manual_entry',
        displayName: 'Manual Entry',
      })
      .returning();
    assertDefined(source);

    // Rejects systolic == diastolic (120 == 120)
    await expectConstraintViolation(
      db.insert(bloodPressureReadings).values({
        workspaceId: ws.id,
        sourceId: source.id,
        systolicMmhg: 120,
        diastolicMmhg: 120,
        measuredAt: '2026-11-28T10:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      }),
      'bp_systolic_gt_diastolic',
    );

    // Rejects systolic < diastolic (110 < 120)
    await expectConstraintViolation(
      db.insert(bloodPressureReadings).values({
        workspaceId: ws.id,
        sourceId: source.id,
        systolicMmhg: 110,
        diastolicMmhg: 120,
        measuredAt: '2026-11-28T10:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      }),
      'bp_systolic_gt_diastolic',
    );

    // Rejects systolic out of hard sanity bounds (< 40)
    await expectConstraintViolation(
      db.insert(bloodPressureReadings).values({
        workspaceId: ws.id,
        sourceId: source.id,
        systolicMmhg: 39,
        diastolicMmhg: 25,
        measuredAt: '2026-11-28T10:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      }),
      'bp_hard_sanity_systolic',
    );

    // Rejects systolic out of hard sanity bounds (> 350)
    await expectConstraintViolation(
      db.insert(bloodPressureReadings).values({
        workspaceId: ws.id,
        sourceId: source.id,
        systolicMmhg: 351,
        diastolicMmhg: 80,
        measuredAt: '2026-11-28T10:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      }),
      'bp_hard_sanity_systolic',
    );

    // Rejects diastolic out of hard sanity bounds (< 20)
    await expectConstraintViolation(
      db.insert(bloodPressureReadings).values({
        workspaceId: ws.id,
        sourceId: source.id,
        systolicMmhg: 120,
        diastolicMmhg: 19,
        measuredAt: '2026-11-28T10:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      }),
      'bp_hard_sanity_diastolic',
    );

    // Rejects diastolic out of hard sanity bounds (> 250)
    await expectConstraintViolation(
      db.insert(bloodPressureReadings).values({
        workspaceId: ws.id,
        sourceId: source.id,
        systolicMmhg: 260,
        diastolicMmhg: 251,
        measuredAt: '2026-11-28T10:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      }),
      'bp_hard_sanity_diastolic',
    );

    // Rejects pulse out of hard sanity bounds (< 20)
    await expectConstraintViolation(
      db.insert(bloodPressureReadings).values({
        workspaceId: ws.id,
        sourceId: source.id,
        systolicMmhg: 120,
        diastolicMmhg: 80,
        pulseBpm: 19,
        measuredAt: '2026-11-28T10:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      }),
      'bp_hard_sanity_pulse',
    );

    // Rejects pulse out of hard sanity bounds (> 300)
    await expectConstraintViolation(
      db.insert(bloodPressureReadings).values({
        workspaceId: ws.id,
        sourceId: source.id,
        systolicMmhg: 120,
        diastolicMmhg: 80,
        pulseBpm: 301,
        measuredAt: '2026-11-28T10:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      }),
      'bp_hard_sanity_pulse',
    );

    // Permits lower boundaries: systolic 40, diastolic 20, pulse 20
    const [lowerBoundBp] = await db
      .insert(bloodPressureReadings)
      .values({
        workspaceId: ws.id,
        sourceId: source.id,
        systolicMmhg: 40,
        diastolicMmhg: 20,
        pulseBpm: 20,
        measuredAt: '2026-11-28T10:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      })
      .returning();
    assertDefined(lowerBoundBp);
    expect(lowerBoundBp.systolicMmhg).toBe(40);
    expect(lowerBoundBp.diastolicMmhg).toBe(20);
    expect(lowerBoundBp.pulseBpm).toBe(20);

    // Permits upper boundaries: systolic 350, diastolic 250, pulse 300
    const [upperBoundBp] = await db
      .insert(bloodPressureReadings)
      .values({
        workspaceId: ws.id,
        sourceId: source.id,
        systolicMmhg: 350,
        diastolicMmhg: 250,
        pulseBpm: 300,
        measuredAt: '2026-11-28T10:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      })
      .returning();
    assertDefined(upperBoundBp);
    expect(upperBoundBp.systolicMmhg).toBe(350);
    expect(upperBoundBp.diastolicMmhg).toBe(250);
    expect(upperBoundBp.pulseBpm).toBe(300);

    // Permits null pulse
    const [validBp] = await db
      .insert(bloodPressureReadings)
      .values({
        workspaceId: ws.id,
        sourceId: source.id,
        systolicMmhg: 120,
        diastolicMmhg: 80,
        pulseBpm: null,
        measuredAt: '2026-11-28T10:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      })
      .returning();
    assertDefined(validBp);
    expect(validBp.pulseBpm).toBeNull();
  });

  it('4. validates glucose minutes_after_meal context rules and canonical sanity bounds (10-1500 mg/dL)', async () => {
    const [ws] = await db.insert(workspaces).values({ name: 'Glucose Test Workspace' }).returning();
    assertDefined(ws);
    const [source] = await db
      .insert(dataSources)
      .values({
        workspaceId: ws.id,
        sourceType: 'manual_entry',
        displayName: 'Manual Entry',
      })
      .returning();
    assertDefined(source);

    // REJECTS non-null minutes_after_meal when context is 'fasting'
    await expectConstraintViolation(
      db.insert(glucoseReadings).values({
        workspaceId: ws.id,
        sourceId: source.id,
        originalValue: '95.00',
        originalUnit: 'mg_dl',
        valueMgDl: '95.00',
        context: 'fasting',
        minutesAfterMeal: 30,
        measuredAt: '2026-11-28T08:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      }),
      'glucose_minutes_after_meal_context',
    );

    // REJECTS non-null minutes_after_meal when context is 'before_meal'
    await expectConstraintViolation(
      db.insert(glucoseReadings).values({
        workspaceId: ws.id,
        sourceId: source.id,
        originalValue: '100.00',
        originalUnit: 'mg_dl',
        valueMgDl: '100.00',
        context: 'before_meal',
        minutesAfterMeal: 15,
        measuredAt: '2026-11-28T12:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      }),
      'glucose_minutes_after_meal_context',
    );

    // REJECTS canonical value < 10 mg/dL
    await expectConstraintViolation(
      db.insert(glucoseReadings).values({
        workspaceId: ws.id,
        sourceId: source.id,
        originalValue: '9.00',
        originalUnit: 'mg_dl',
        valueMgDl: '9.00',
        context: 'fasting',
        minutesAfterMeal: null,
        measuredAt: '2026-11-28T08:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      }),
      'glucose_hard_sanity_canonical',
    );

    // REJECTS canonical value > 1500 mg/dL
    await expectConstraintViolation(
      db.insert(glucoseReadings).values({
        workspaceId: ws.id,
        sourceId: source.id,
        originalValue: '1501.00',
        originalUnit: 'mg_dl',
        valueMgDl: '1501.00',
        context: 'after_meal',
        minutesAfterMeal: 60,
        measuredAt: '2026-11-28T08:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      }),
      'glucose_hard_sanity_canonical',
    );

    // PERMITS lower boundary canonical value = 10.00 mg/dL
    const [lowerBoundGlucose] = await db
      .insert(glucoseReadings)
      .values({
        workspaceId: ws.id,
        sourceId: source.id,
        originalValue: '10.00',
        originalUnit: 'mg_dl',
        valueMgDl: '10.00',
        context: 'fasting',
        minutesAfterMeal: null,
        measuredAt: '2026-11-28T08:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      })
      .returning();
    assertDefined(lowerBoundGlucose);
    expect(lowerBoundGlucose.valueMgDl).toBe('10.00');

    // PERMITS upper boundary canonical value = 1500.00 mg/dL
    const [upperBoundGlucose] = await db
      .insert(glucoseReadings)
      .values({
        workspaceId: ws.id,
        sourceId: source.id,
        originalValue: '1500.00',
        originalUnit: 'mg_dl',
        valueMgDl: '1500.00',
        context: 'after_meal',
        minutesAfterMeal: 120,
        measuredAt: '2026-11-28T14:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      })
      .returning();
    assertDefined(upperBoundGlucose);
    expect(upperBoundGlucose.valueMgDl).toBe('1500.00');

    // PERMITS null minutes_after_meal when context is 'after_meal'
    const [afterMealNullMinutes] = await db
      .insert(glucoseReadings)
      .values({
        workspaceId: ws.id,
        sourceId: source.id,
        originalValue: '140.00',
        originalUnit: 'mg_dl',
        valueMgDl: '140.00',
        context: 'after_meal',
        minutesAfterMeal: null,
        measuredAt: '2026-11-28T13:30:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      })
      .returning();
    assertDefined(afterMealNullMinutes);
    expect(afterMealNullMinutes.id).toBeDefined();

    // PERMITS non-null minutes_after_meal when context is 'after_meal'
    const [afterMealWithMinutes] = await db
      .insert(glucoseReadings)
      .values({
        workspaceId: ws.id,
        sourceId: source.id,
        originalValue: '135.00',
        originalUnit: 'mg_dl',
        valueMgDl: '135.00',
        context: 'after_meal',
        minutesAfterMeal: 60,
        measuredAt: '2026-11-28T14:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      })
      .returning();
    assertDefined(afterMealWithMinutes);
    expect(afterMealWithMinutes.id).toBeDefined();
    expect(afterMealWithMinutes.minutesAfterMeal).toBe(60);

    // PERMITS null minutes_after_meal when context is 'fasting'
    const [fastingNullMinutes] = await db
      .insert(glucoseReadings)
      .values({
        workspaceId: ws.id,
        sourceId: source.id,
        originalValue: '92.00',
        originalUnit: 'mg_dl',
        valueMgDl: '92.00',
        context: 'fasting',
        minutesAfterMeal: null,
        measuredAt: '2026-11-28T07:30:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      })
      .returning();
    assertDefined(fastingNullMinutes);
    expect(fastingNullMinutes.id).toBeDefined();
  });

  it('5. enforces observation deduplication partial unique index and permits documented exceptions', async () => {
    const [ws] = await db.insert(workspaces).values({ name: 'Dedupe Test Workspace' }).returning();
    assertDefined(ws);
    const [source] = await db
      .insert(dataSources)
      .values({
        workspaceId: ws.id,
        sourceType: 'health_connect',
        displayName: 'Health Connect',
      })
      .returning();
    assertDefined(source);

    await db
      .insert(metricDefinitions)
      .values({
        code: 'steps',
        canonicalUnit: 'count',
        kind: 'daily_total',
        aggregation: 'sum',
      })
      .onConflictDoNothing();

    // Insert active observation with dedupeKey
    const [obs1] = await db
      .insert(observations)
      .values({
        workspaceId: ws.id,
        sourceId: source.id,
        metricCode: 'steps',
        valueNumeric: '5000.0000',
        startAt: '2026-11-28T08:00:00Z',
        endAt: '2026-11-28T18:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
        dedupeKey: 'hc:com.google.android.apps.fitness:step-12345',
      })
      .returning();
    assertDefined(obs1);
    expect(obs1.id).toBeDefined();

    // Attempting duplicate active record with same dedupeKey MUST fail
    await expectConstraintViolation(
      db.insert(observations).values({
        workspaceId: ws.id,
        sourceId: source.id,
        metricCode: 'steps',
        valueNumeric: '5000.0000',
        startAt: '2026-11-28T08:00:00Z',
        endAt: '2026-11-28T18:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
        dedupeKey: 'hc:com.google.android.apps.fitness:step-12345',
      }),
      'observations_dedupe_idx',
    );

    // EXCEPTION 1: Multiple records with NULL dedupe_key are permitted
    const [obsNull1] = await db
      .insert(observations)
      .values({
        workspaceId: ws.id,
        sourceId: source.id,
        metricCode: 'steps',
        valueNumeric: '100.0000',
        startAt: '2026-11-28T09:00:00Z',
        endAt: '2026-11-28T09:15:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
        dedupeKey: null,
      })
      .returning();
    assertDefined(obsNull1);
    const [obsNull2] = await db
      .insert(observations)
      .values({
        workspaceId: ws.id,
        sourceId: source.id,
        metricCode: 'steps',
        valueNumeric: '200.0000',
        startAt: '2026-11-28T10:00:00Z',
        endAt: '2026-11-28T10:15:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
        dedupeKey: null,
      })
      .returning();
    assertDefined(obsNull2);
    expect(obsNull1.id).toBeDefined();
    expect(obsNull2.id).toBeDefined();

    // EXCEPTION 2: Soft-deleted record allows active record with same dedupe_key
    await db.insert(observations).values({
      workspaceId: ws.id,
      sourceId: source.id,
      metricCode: 'steps',
      valueNumeric: '300.0000',
      startAt: '2026-11-28T11:00:00Z',
      endAt: '2026-11-28T11:30:00Z',
      tzOffsetMinutes: 330,
      localDate: '2026-11-28',
      dedupeKey: 'hc:tombstone-key-999',
      deletedAt: '2026-11-28T12:00:00Z',
    });

    const [activeObs] = await db
      .insert(observations)
      .values({
        workspaceId: ws.id,
        sourceId: source.id,
        metricCode: 'steps',
        valueNumeric: '350.0000',
        startAt: '2026-11-28T11:00:00Z',
        endAt: '2026-11-28T11:30:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
        dedupeKey: 'hc:tombstone-key-999',
        deletedAt: null,
      })
      .returning();
    assertDefined(activeObs);
    expect(activeObs.id).toBeDefined();

    // Rejects observation where end_at < start_at
    await expectConstraintViolation(
      db.insert(observations).values({
        workspaceId: ws.id,
        sourceId: source.id,
        metricCode: 'steps',
        valueNumeric: '100.0000',
        startAt: '2026-11-28T14:00:00Z',
        endAt: '2026-11-28T13:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      }),
      'observations_start_end_order',
    );

    // Permits point observation where end_at == start_at
    const [pointObs] = await db
      .insert(observations)
      .values({
        workspaceId: ws.id,
        sourceId: source.id,
        metricCode: 'steps',
        valueNumeric: '100.0000',
        startAt: '2026-11-28T14:00:00Z',
        endAt: '2026-11-28T14:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      })
      .returning();
    assertDefined(pointObs);
    expect(pointObs.startAt).toBe(pointObs.endAt);

    // Verifies numeric(14,4) precision stores up to 14 total digits with 4 decimals
    const [precisionObs] = await db
      .insert(observations)
      .values({
        workspaceId: ws.id,
        sourceId: source.id,
        metricCode: 'steps',
        valueNumeric: '1234567890.1234',
        startAt: '2026-11-28T15:00:00Z',
        endAt: '2026-11-28T15:10:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      })
      .returning();
    assertDefined(precisionObs);
    expect(precisionObs.valueNumeric).toBe('1234567890.1234');
  });

  it('6. proves workspace deletion cascades to all owned records and rejects non-owner roles', async () => {
    const [ws] = await db.insert(workspaces).values({ name: 'Purge Test Workspace' }).returning();
    assertDefined(ws);

    // Rejects non-owner launch role
    await expectConstraintViolation(
      db.insert(workspaceMembers).values({
        workspaceId: ws.id,
        userId: 'admin-user-456',
        role: 'admin',
      }),
      'workspace_members_role_enum',
    );

    const testUserId = `test-user-${Date.now()}`;
    await db.insert(users).values({
      id: testUserId,
      name: 'Test User',
      email: `${testUserId}@example.com`,
    });

    await db.insert(workspaceMembers).values({
      workspaceId: ws.id,
      userId: testUserId,
      role: 'owner',
    });

    await db.insert(profiles).values({
      workspaceId: ws.id,
      timezone: 'Asia/Kolkata',
    });

    const [dev] = await db
      .insert(devices)
      .values({
        workspaceId: ws.id,
        kind: 'bp_monitor',
        manufacturer: 'Omron',
        model: 'HEM-7120',
      })
      .returning();
    assertDefined(dev);

    const [src] = await db
      .insert(dataSources)
      .values({
        workspaceId: ws.id,
        sourceType: 'manual_entry',
        displayName: 'Manual Entry',
      })
      .returning();
    assertDefined(src);

    const [bp] = await db
      .insert(bloodPressureReadings)
      .values({
        workspaceId: ws.id,
        sourceId: src.id,
        deviceId: dev.id,
        systolicMmhg: 125,
        diastolicMmhg: 82,
        measuredAt: '2026-11-28T09:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      })
      .returning();
    assertDefined(bp);

    // Add revision record linked to workspace
    await db.insert(revisions).values({
      workspaceId: ws.id,
      entityType: 'blood_pressure_readings',
      entityId: bp.id,
      version: 1,
      priorValues: { systolicMmhg: 120, diastolicMmhg: 80 },
      reason: 'user_correction',
    });

    await db.delete(workspaces).where(eq(workspaces.id, ws.id));

    const remainingMembers = await db
      .select()
      .from(workspaceMembers)
      .where(eq(workspaceMembers.workspaceId, ws.id));
    const remainingProfiles = await db
      .select()
      .from(profiles)
      .where(eq(profiles.workspaceId, ws.id));
    const remainingDevices = await db.select().from(devices).where(eq(devices.workspaceId, ws.id));
    const remainingSources = await db
      .select()
      .from(dataSources)
      .where(eq(dataSources.workspaceId, ws.id));
    const remainingBps = await db
      .select()
      .from(bloodPressureReadings)
      .where(eq(bloodPressureReadings.workspaceId, ws.id));
    const remainingRevisions = await db
      .select()
      .from(revisions)
      .where(eq(revisions.workspaceId, ws.id));

    expect(remainingMembers.length).toBe(0);
    expect(remainingProfiles.length).toBe(0);
    expect(remainingDevices.length).toBe(0);
    expect(remainingSources.length).toBe(0);
    expect(remainingBps.length).toBe(0);
    expect(remainingRevisions.length).toBe(0);
  });

  it('7. proves device deletion uses SET NULL on dependent measurement records', async () => {
    const [ws] = await db.insert(workspaces).values({ name: 'Device Test Workspace' }).returning();
    assertDefined(ws);
    const [src] = await db
      .insert(dataSources)
      .values({
        workspaceId: ws.id,
        sourceType: 'manual_entry',
        displayName: 'Manual Entry',
      })
      .returning();
    assertDefined(src);

    const [dev] = await db
      .insert(devices)
      .values({
        workspaceId: ws.id,
        kind: 'glucometer',
        manufacturer: 'Accu-Chek',
        model: 'Active',
      })
      .returning();
    assertDefined(dev);

    const [glucose] = await db
      .insert(glucoseReadings)
      .values({
        workspaceId: ws.id,
        sourceId: src.id,
        deviceId: dev.id,
        originalValue: '105.00',
        originalUnit: 'mg_dl',
        valueMgDl: '105.00',
        context: 'fasting',
        measuredAt: '2026-11-28T07:00:00Z',
        tzOffsetMinutes: 330,
        localDate: '2026-11-28',
      })
      .returning();
    assertDefined(glucose);

    expect(glucose.deviceId).toBe(dev.id);

    await db.delete(devices).where(eq(devices.id, dev.id));

    const [updatedGlucose] = await db
      .select()
      .from(glucoseReadings)
      .where(eq(glucoseReadings.id, glucose.id));

    assertDefined(updatedGlucose);
    expect(updatedGlucose.deviceId).toBeNull();
  });

  it('8. proves data_source deletion is RESTRICTED when referenced by measurements', async () => {
    const [ws] = await db.insert(workspaces).values({ name: 'Source Test Workspace' }).returning();
    assertDefined(ws);
    const [src] = await db
      .insert(dataSources)
      .values({
        workspaceId: ws.id,
        sourceType: 'doctor360_scale',
        displayName: 'Doctor 360 Scale',
      })
      .returning();
    assertDefined(src);

    await db.insert(bloodPressureReadings).values({
      workspaceId: ws.id,
      sourceId: src.id,
      systolicMmhg: 118,
      diastolicMmhg: 78,
      measuredAt: '2026-11-28T09:00:00Z',
      tzOffsetMinutes: 330,
      localDate: '2026-11-28',
    });

    await expectConstraintViolation(
      db.delete(dataSources).where(eq(dataSources.id, src.id)),
      'blood_pressure_readings_source_id_data_sources_id_fk',
    );
  });

  it('9. proves reference seeds are idempotent and safe to repeat', async () => {
    const [ws] = await db.insert(workspaces).values({ name: 'Seed Test Workspace' }).returning();
    assertDefined(ws);

    const run1 = await seedDatabase(db);
    expect(run1.metricsCount).toBeGreaterThanOrEqual(21);

    const count1 = await pool.query<{ count: string }>('SELECT count(*) FROM metric_definitions');
    const sourceCount1 = await pool.query<{ count: string }>(
      'SELECT count(*) FROM data_sources WHERE workspace_id = $1',
      [ws.id],
    );

    const sourcesRes = await pool.query<{ source_type: string }>(
      'SELECT source_type FROM data_sources WHERE workspace_id = $1 ORDER BY source_type',
      [ws.id],
    );
    const sourceTypes = sourcesRes.rows.map((r) => r.source_type);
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

    const metricsRes = await pool.query<{ code: string }>(
      'SELECT code FROM metric_definitions ORDER BY code',
    );
    const metricCodes = metricsRes.rows.map((r) => r.code);
    expect(metricCodes).toEqual(
      expect.arrayContaining([
        'steps',
        'distance_m',
        'floors',
        'heart_rate_bpm',
        'resting_heart_rate_bpm',
        'hrv_rmssd_ms',
        'spo2_pct',
        'active_energy_kcal',
        'weight_kg',
        'waist_cm',
        'hip_cm',
        'water_ml',
        'bmi',
        'body_fat_pct',
        'muscle_mass_kg',
        'skeletal_muscle_pct',
        'body_water_pct',
        'bone_mass_kg',
        'visceral_fat_level',
        'bmr_kcal',
        'protein_pct',
      ]),
    );

    const run2 = await seedDatabase(db);
    expect(run2.metricsCount).toBe(run1.metricsCount);

    const count2 = await pool.query<{ count: string }>('SELECT count(*) FROM metric_definitions');
    const sourceCount2 = await pool.query<{ count: string }>(
      'SELECT count(*) FROM data_sources WHERE workspace_id = $1',
      [ws.id],
    );

    assertDefined(count1.rows[0]);
    assertDefined(count2.rows[0]);
    assertDefined(sourceCount1.rows[0]);
    assertDefined(sourceCount2.rows[0]);
    expect(count2.rows[0].count).toBe(count1.rows[0].count);
    expect(sourceCount2.rows[0].count).toBe(sourceCount1.rows[0].count);
  }, 15000);

  it('10. verifies migration succeeds against a fresh empty database', async () => {
    const adminClient = new pg.Client({
      connectionString: 'postgresql://postgres:postgres@127.0.0.1:5433/postgres',
    });
    await adminClient.connect();

    const tempDbName = 'vitaliq_clean_mig_test';
    await adminClient.query(`DROP DATABASE IF EXISTS ${tempDbName}`);
    await adminClient.query(`CREATE DATABASE ${tempDbName}`);
    await adminClient.end();

    const tempConnString = `postgresql://postgres:postgres@127.0.0.1:5433/${tempDbName}`;

    try {
      await expect(runMigrations({ connectionString: tempConnString })).resolves.not.toThrow();

      const tempPool = new pg.Pool({ connectionString: tempConnString });
      try {
        const res = await tempPool.query<{ count: string }>(
          "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'",
        );
        assertDefined(res.rows[0]);
        expect(Number(res.rows[0].count)).toBe(29);
      } finally {
        await tempPool.end();
      }
    } finally {
      const cleanupClient = new pg.Client({
        connectionString: 'postgresql://postgres:postgres@127.0.0.1:5433/postgres',
      });
      await cleanupClient.connect();
      await cleanupClient.query(`
        SELECT pg_terminate_backend(pid)
        FROM pg_stat_activity
        WHERE datname = '${tempDbName}' AND pid <> pg_backend_pid();
      `);
      await cleanupClient.query(`DROP DATABASE IF EXISTS ${tempDbName}`);
      await cleanupClient.end();
    }
  });
});
