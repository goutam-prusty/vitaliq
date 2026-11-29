# Implementation Plan

Each task is sized for one Antigravity session: implement, test, verify. Do tasks in order unless the dependency graph (ROADMAP §3) allows parallelism. **Hardware/permission-dependent tasks are marked 🔧.** Owner-input dependencies are marked 👤.

## Global rules for every task

1. Read the docs listed under Context first; do not invent behaviour that contradicts them. If a conflict is found, stop and report.
2. Implement only the task's scope. No drive-by features.
3. Add/update tests as stated; run the full relevant suite; report results.
4. No real health data anywhere; synthetic fixtures only.
5. Update docs touched by the change (and list them in the summary).
6. Summary format: files changed, decisions made, tests run + results, deviations, follow-ups.
7. Definition of done (DoD) for all tasks: acceptance criteria met; tests pass in CI; lint/typecheck clean; no secrets; docs updated; PROJECT_STATUS next-action proposed.

Common abbreviations: AC = acceptance criteria, V = verification steps.

---

## M1 — Foundation

### T-001 Repository and tooling
- **Objective**: Monorepo skeleton with CI.
- **Context**: SYSTEM_ARCHITECTURE §3.3; DEPLOYMENT §2.
- **Prerequisites**: OD-01 (hosting), pinned versions verified (Next.js, React, TypeScript, Drizzle, Better Auth, Zod — check official docs, record in `docs/TECH_VERSIONS.md`).
- **Scope**: `apps/web` (Next.js App Router, TS strict), `packages/contracts`, workspace manager (pnpm), lint/format, unit-test runner, env validation module, `.gitignore`, secret scanning config, GitHub Actions (typecheck, lint, test), `README` dev instructions.
- **Files**: root configs, `apps/web/**`, `packages/contracts/**`, `.github/workflows/ci.yml`.
- **Requirements**: strict TS; `server-only` guard pattern; `/api/v1/health` returns `{status:"ok"}`; env schema fails fast; security headers baseline in `next.config`.
- **AC**: `pnpm install && pnpm test && pnpm build` pass locally and in CI; health endpoint test passes; headers present.
- **Tests**: health route test; env validation tests.
- **V**: run commands; curl health locally.

### T-002 Contracts package and OpenAPI generation
- **Objective**: Zod schemas as contract source; OpenAPI generation; fixtures.
- **Context**: API_SPECIFICATION §5, §11; DATABASE_DESIGN conventions.
- **Prereq**: T-001.
- **Scope**: shared primitives (UUIDv7, timestamps, tz fields, pagination, problem details, enums), schemas for BP and glucose first, generator script, committed `openapi.json`, fixtures dir, CI staleness check. Select OpenAPI generation library (verify Zod-version compatibility).
- **AC**: `openapi.json` validates against OpenAPI 3.1; CI fails when stale; fixtures parse with schemas.
- **Tests**: schema unit tests (valid/invalid fixtures incl. systolic ≤ diastolic, glucose unit enum, local_date/offset consistency helper).
- **V**: run generator; validate with an OpenAPI linter.

### T-003 Database foundation and core schema
- **Objective**: Drizzle + Neon dev branch; first migration.
- **Context**: DATABASE_DESIGN §1–4 (all tables needed through M2: tenancy, profile, provenance, observations, BP, glucose, body composition, sleep/exercise, sync, audit, revisions, metric catalogue seeds). Nutrition and labs tables arrive in T-016/T-019.
- **Prereq**: T-001, T-002; Neon project created (owner).
- **Scope**: Drizzle schema files, migrations, seed (metric_definitions, default data_sources), db client with pooled connection, migration runner script, test DB strategy (Neon branch or local Postgres container for CI — choose, document).
- **AC**: migration applies cleanly to empty DB; all CHECK/unique/FK constraints exist; constraint tests prove invalid rows are rejected; seed idempotent.
- **Tests**: DB integration tests for each constraint (systolic>diastolic, minutes_after_meal rule, dedupe unique partial index, workspace cascade).
- **V**: apply on a fresh branch; inspect schema; run tests.
- **Rollback note**: forward-fix; document drop script for dev only.

### T-004 Authentication and workspace guard
- **Objective**: Better Auth integrated; owner bootstrap; guard; rate limiting.
- **Context**: SECURITY §3–4, §9; WEB §6; API §3–4; OD-05, OD-10.
- **Prereq**: T-003.
- **Scope**: Better Auth with Drizzle adapter, email+password, owner bootstrap command (creates user + workspace + membership; registration then disabled), session cookie config, bearer/token approach for Android (verify plugin; else implement token module per OD-05 decision), workspace guard helper, audit log writes for auth events, rate limiting on sign-in, sessions list/revoke endpoints.
- **AC**: US-09; unauthenticated → 401 on a protected test route; second signup refused; password change revokes other sessions; rate limit returns 429 with Retry-After; bearer token works on a protected route.
- **Tests**: integration tests for each AC; cross-workspace access returns 404 (with two test workspaces).
- **V**: manual sign-in in browser; token via curl.

### T-005 API foundations
- **Objective**: Shared HTTP helpers.
- **Context**: API §5, SYSTEM_ARCHITECTURE §3.2 rules.
- **Prereq**: T-004.
- **Scope**: route wrapper (auth → parse → service → respond), Zod parsing, problem-details mapper (no value echo), cursor pagination helper, idempotency-key middleware, request-id, structured logger with redaction, change-log append helper (advisory lock per workspace) for syncable writes.
- **AC**: error shapes match spec; pagination stable under inserts; idempotent replay returns identical response; logger never prints bodies (test with spy).
- **Tests**: unit + integration for each helper; concurrency test for change-log seq ordering.
- **V**: run suite.

## M2 — Core data APIs

### T-006 Profile and devices API
- Context: DB §4.2–4.3; API §6.1; FR-PRO.
- Scope: profile get/patch, profile versions append-only, devices CRUD.
- AC: version in effect at a date resolved correctly; editing height creates new version; no mutation of old versions.
- Tests: unit (version selection), API integration, contract fixtures.

### T-007 Blood pressure and glucose API
- Context: PRD FR-BP, FR-GLU; DB §4.5–4.6; API §6.2–6.3.
- Scope: PUT/GET/PATCH/DELETE, session summary, glucose conversion (factor documented, rounding rule), soft warnings, revisions on edit, change-log entries.
- AC: US-01 server part, US-02; replay PUT idempotent; PATCH requires base_version; unit conversion matches test table (5.6 mmol/L → 100.9 mg/dL ±0.05).
- Tests: unit conversion table; integration for idempotency/conflict; boundary/validation tests; local_date mismatch → 422.

### T-008 Observations and body composition API
- Context: DB §4.4, 4.7–4.8; API §6.4–6.6.
- Scope: metric catalogue endpoint, observations batch + aggregate GET (gap-preserving), body composition CRUD with values/input_snapshot validation, sleep/exercise endpoints.
- AC: aggregation returns no zero-filled buckets; dedupe unique constraint produces `duplicate` semantics; body composition cannot be created without algorithm fields when `method=bia_scale`.
- Tests: aggregation unit tests with gaps; DB dedupe tests; contract fixtures.

### T-009 Sync API
- Context: API §9; DB §4.11, §8; ADR-006, ADR-017, ADR-018.
- Scope: DDL migration for `sync_compaction_horizons` table (ADR-018); client register (`POST /sync/clients/register`), push (`POST /sync/push`: ordered ops, per-operation savepoints, domain dispatchers including observation sync handler, idempotency table caching, results), pull (`GET /sync/pull`: snapshot-consistent horizon check, cursor pagination, tombstones, 410 full_resync strictly when `cursor < horizon_seq`), status (`GET /sync/status`), source-state endpoint (`POST /sync/source-state`), atomic compaction helper/script updating `sync_compaction_horizons` (scheduled worker deferred; OD-13 remains Open).
- AC: replaying any push batch yields identical state/results (`duplicate`); out-of-order concurrent pushes keep `seq` consistent; deletes propagate; rejected ops reported not dropped; pull from cursor 0 reproduces full dataset even with global sequence gaps; HTTP 410 returned only when `cursor < horizon_seq`; pull reads horizon and changes from a single consistent snapshot.
- Tests: sync matrix (see TESTING §7): duplicate, partial failure, conflict, tombstone, late-arrival, large batch (200), cursor resume, concurrency, and compaction horizon scenarios (S9, S9a–S9f: global sequence gaps, cursor at/ahead of horizon, total compaction, post-compaction write, concurrent pull/compaction).

## M3 — Web MVP

### T-010 Web foundation
- Context: WEB §2–7; UI §2–3.
- Scope: shell layout, sign-in page, authenticated layout guard, API client, UI kit setup, MetricCard/Provenance/Estimate/Empty components, date range control (URL state), theming, CSP headers.
- AC: sign-in/out works; protected routes redirect; components render null as "—"; axe checks pass on shell.
- Tests: component tests; Playwright smoke (sign-in).

### T-011 Web BP and glucose screens
- Context: UI §4.3–4.4.
- Scope: lists, forms (client-generated UUID, tz-aware local_date), session repeat, unit toggle, edit/delete, soft-warning display.
- AC: US-01 (web), US-02; double-submit creates one record; offset/local_date correct across a mocked timezone change.
- Tests: Playwright E2E + form unit tests.

### T-012 Dashboard v1
- Context: PRD FR-DASH; API §6.9; UI §4.1.
- Scope: `/dashboard/overview` read model, BMI logic using height valid at date, overview cards and trend charts (gap-aware), availability states, compare-to-previous.
- AC: US-04; missing days show gaps; BMI uses correct profile version; every card shows source + timestamp.
- Tests: read-model unit/integration with synthetic data incl. gaps and profile change; visual/table fallback test.

## M4 — Android

### T-013 Android foundation
- Context: ANDROID §2–4, §11–12; OD-03.
- Prereq: T-002 (fixtures), T-004 (auth).
- Scope: Gradle multi-module skeleton, DI, theme, navigation shell, network client with auth + problem-details parsing, secure token storage, sign-in screen, CI (build + unit tests), versions pinned (verify AGP/Kotlin/Compose/Java 17 compatibility).
- AC: app builds; signs in against dev backend; token stored securely; `allowBackup=false`; contract fixtures parse in unit tests.
- Tests: unit tests for DTO parsing against shared fixtures; instrumented smoke.

### T-014 Room, outbox and sync engine
- Context: ANDROID §5, §7; API §9; TESTING §7.
- Scope: Room entities/DAOs/migration test harness, outbox, sync engine (push/pull, backoff, dead-letter, conflict items), WorkManager scheduling, sync status data source, UUIDv7 generator, clock abstraction.
- AC: US-01 offline end-to-end; kill app mid-push → no loss/duplication; full resync path works; dead-letter surfaced.
- Tests: unit tests with fake server; instrumented DB tests; emulator integration against dev backend; sync matrix client side.

### T-015 Android BP, glucose, dashboard
- Context: UI §4.1, 4.3–4.4, 4.11.
- Scope: entry screens, history, dashboard v1 (offline from Room), sync status screen.
- AC: BP/glucose entry ≤ target taps; works in airplane mode; TalkBack labels present.
- Tests: Compose UI tests; manual accessibility pass.

## M5 — Nutrition and labs

### T-016 Nutrition backend
- Context: PRD FR-NUT; DB §4.9; API §6.7; INTEGRATION §6.1.
- Scope: migration for nutrition tables and nutrient definitions seed; foods/servings CRUD; USDA client + mapping (server key); meal logs with snapshot computation; summaries with `incomplete` semantics; Open Food Facts excluded.
- AC: US-06 exactly (30 g protein; calcium unknown; edit food → old log unchanged); USDA import creates attributed food; rate-limit/ error handling for USDA.
- Tests: calculation unit tests (null handling, rounding), snapshot immutability integration test, USDA mapping tests with recorded synthetic responses.

### T-017 Nutrition web
- UI §4.7. Scope: diary, add-item dialog, foods catalogue, USDA search tab, summaries.
- AC: US-06 UI-level; incomplete chips; provenance badges.
- Tests: Playwright flow.

### T-018 Nutrition Android
- Scope: diary, food cache + offline logging, provisional snapshot with server-wins reconciliation, sync entity types for foods/meal logs.
- AC: offline meal logged then synced; server snapshot replaces provisional with visible diff handling.
- Tests: sync tests for meal logs; calculation parity test using shared fixtures (Kotlin vs TS expected outputs).

### T-019 Lab import backend
- Context: INTEGRATION §7; DB §4.10; API §6.8.
- Scope: migration; JSON schema v1 (Zod) + generated JSON Schema; prompt generator (prompt_version); validate/normalize/suspicious detection; draft batch CRUD; transactional commit; supersession corrections; results trend query; draft purge job (manual script initially).
- AC: US-07; invalid JSON yields path-level errors, nothing saved; duplicates preserved and flagged; commit atomic (failure → no rows); patient name never persisted (test with a payload containing a name field).
- Tests: validation matrix (≥ 25 cases), commit atomicity test, size/depth limit tests.

### T-020 Lab import web UI
- UI §4.8. Scope: wizard, privacy notice gate, review table with edit/exclude, reports list/detail, trend view.
- AC: US-07 end-to-end; Confirm disabled with blocking errors; draft survives refresh.
- Tests: Playwright wizard flow with synthetic JSON.

## M6 — Device sources (gated)

### T-021 🔧 Samsung Health Data SDK feasibility spike
- Objective: Decide if/how Samsung SDK can be used. **Output is a written findings document and ADR update, not production code.**
- Context: INTEGRATION §2; PLANNING_ANALYSIS V5–V6; OD-02.
- Prereq: T-013; owner's physical phone with Samsung Health ≥ 6.30.2.
- Scope: throwaway module reading each target data type; record: access/approval requirements, developer-mode steps, which types return data on the owner's device, resting HR/HRV/distance availability, change-read behaviour, steps aggregate behaviour, Health Connect sync overlap observations.
- AC: `docs/INTEGRATION_SPECIFICATION.md` §2.3 and ADR-010-A updated with evidence (screenshots/log excerpts without health values); go/no-go decision recorded by owner.
- V: owner reviews findings.

### T-022 🔧 Health Connect ingestion
- Context: INTEGRATION §3–4; ANDROID §8.
- Scope: availability/permissions UX (incl. history + background), per-type readers, mappers with provenance, change tokens after server ack, backfill with checkpoints, expired-token fallback, source_state reporting, heart-rate bucketing, ingestion for MVP types, local dedupe rules.
- AC: US-05 (HC part); permission revocation shows state and keeps data; interrupted backfill resumes; re-running sync creates no duplicates.
- Tests: unit tests for mappers/dedupe with synthetic records; manual device checklist (TESTING §10).

### T-023 🔧 Samsung ingestion and cross-source dedupe (only if T-021 = go)
- Scope: SamsungHealthSource, mappers, priority table, Health Connect Samsung-origin filtering, diagnostics counters (`skipped_duplicate`).
- AC: US-05 full; no double-counted steps compared with Samsung Health app's own total (±2% tolerance on a sample day).
- Tests: dedupe policy unit tests; device comparison checklist.

### T-024 🔧👤 Doctor 360 connector
- Prereq: owner delivers spec per INTEGRATION §5.2 (OD-04) including golden vectors.
- Scope: BleTransport, decoder, calculator, `ScaleConnector` implementation, weigh-in flow, persistence with provenance, sync.
- AC: US-03; golden vectors pass exactly; measurement immutable after profile change; failure states handled (BT off, permission denied, timeout, disconnect).
- Tests: decoder/calculator unit tests from golden vectors; hardware session checklist.

## M7 — Release

### T-025 Historical charts and comparisons
- Scope: Trends page (metric explorer, compare, min/avg/max with counts), sleep/heart/activity pages, table fallback.
- AC: ranges 7/30/90/365/custom correct across timezone; compare period aligns by local_date.
- Tests: aggregation tests with DST-free but offset-change fixtures; Playwright.

### T-026 Export and data management
- Scope: export builder (JSON + CSV + manifest), download, purge with re-auth, audit logs, export verification script (counts vs DB).
- AC: US-08; manifest counts match; export contains provenance and revisions; purge removes all rows (verified by test).
- Tests: integration test comparing export against seeded dataset; purge test.

### T-027 Operational hardening
- Scope: encrypted backup script + schedule (GitHub Actions or owner machine per OD-09), restore drill script/runbook, sync diagnostics polish, dead-letter handling UI, rate limits tuning, CSP review, dependency audit CI, uptime check, change-log compaction script.
- AC: restore drill documented and successful to a fresh Neon branch/project; backup failure alerts; security checklist items closed.
- Tests: restore verification (row counts + checksums on synthetic data).

### T-028 Production deployment
- Context: DEPLOYMENT.
- Scope: Vercel project, env vars, Neon production branch, DNS for `health.goutamprusty.com`, migration run, owner bootstrap in production, smoke tests, release checklist, rollback rehearsal, free-tier limit review.
- AC: HTTPS valid; sign-in works; Android pointed at production; smoke tests pass; PROJECT_STATUS updated.
- V: checklist in DEPLOYMENT §10.

---

## Task dependency table

| Task | Depends on | Gated |
|---|---|---|
| T-001 | OD-01 | |
| T-002 | T-001 | |
| T-003 | T-002 | Neon project |
| T-004 | T-003 | OD-05 |
| T-005 | T-004 | |
| T-006–T-008 | T-005 | |
| T-009 | T-007, T-008 | |
| T-010 | T-005 | |
| T-011 | T-007, T-010 | |
| T-012 | T-008, T-011 | |
| T-013 | T-002, T-004 | OD-03 |
| T-014 | T-009, T-013 | |
| T-015 | T-014 | |
| T-016 | T-005 | |
| T-017 | T-016, T-010 | |
| T-018 | T-016, T-014 | |
| T-019 | T-005 | |
| T-020 | T-019, T-010 | |
| T-021 | T-013 | 🔧 phone |
| T-022 | T-014 | 🔧 |
| T-023 | T-021, T-022 | 🔧 |
| T-024 | T-014 | 🔧👤 |
| T-025 | T-012, T-008 | |
| T-026 | T-007, T-008, T-016, T-019 | |
| T-027 | T-009 | OD-09 |
| T-028 | all MVP tasks | |

## First recommended task
**T-001**, after the owner answers OD-01 (hosting plan) and confirms the monorepo layout.
