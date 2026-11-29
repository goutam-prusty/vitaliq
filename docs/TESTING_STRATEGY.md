# Testing Strategy

Principle: every acceptance criterion maps to at least one automated test, except hardware steps which map to a manual checklist. **All test data is synthetic.**

## 1. Test pyramid

| Layer | Scope | Tools (provisional) |
|---|---|---|
| Unit | Pure logic: unit conversion, nutrition math, BP session averages, BMI, local_date/offset, validation schemas, dedupe key builders, decoders | Vitest (TS), JUnit (Kotlin) |
| Integration (backend) | Services + real Postgres | Vitest + Postgres (Neon branch or container) |
| API/contract | HTTP handlers, auth, problem details, OpenAPI conformance | Vitest + supertest-style requests, OpenAPI validator |
| Database | Constraints, migrations, indexes, cascade/purge | Integration tests with real DB |
| Android unit | ViewModels, repositories, mappers, sync engine with fake server | JUnit, Turbine, MockWebServer |
| Android instrumented | Room, migrations, Compose UI | AndroidX Test, Compose test |
| Sync | Cross-client matrix (§7) | Backend + MockWebServer/emulator |
| E2E web | Critical journeys | Playwright |
| Manual hardware | BLE scale, Health Connect, Samsung | Checklists (§10) |
| Security | AuthZ, headers, dependency scan | Automated + review |

## 2. Unit testing

- Glucose: table of (mmol/L → mg/dL) including boundary rounding; round-trip stays within stated tolerance; original value untouched.
- BP: validation, session average (computed, not stored), soft warning thresholds.
- Nutrition: `per100g × grams / 100`; null stays null; explicit zero stays zero; partial-total `incomplete` logic; rounding rules; snapshot builder.
- Time: `local_date` from instant + offset for edge hours (23:30 offset +05:30), travel offset change, month/year boundaries.
- Lab JSON: validation matrix (≥ 25 cases): missing fields, bad dates, comparator handling, qualitative-only values, reference inversion, duplicates, LOINC pattern, oversized payload, unknown fields, patient-name stripping.
- Dedupe key builders: stable across runs; differences in any component change key.
- Scale decoder/calculator: golden vectors (owner-supplied).

## 3. Contract tests

- Shared fixtures in `packages/contracts/fixtures`: each fixture parses with the Zod schema (TS) and with the Android DTO decoder; response fixtures produced by the backend tests are re-read by Android tests.
- OpenAPI document validated; CI fails on staleness; server responses validated against schema in tests.

## 4. API tests

Per endpoint: auth required (401), cross-workspace id (404), validation (422 with path-level errors), happy path, replay idempotency, version conflict (409), pagination (cursor stability when new rows insert), filtering, rate-limit headers (where applicable), problem details never echo other users' values, response `Cache-Control: no-store`.

## 5. Database testing

- Migrations apply on empty DB and on a DB seeded with the previous schema version (expand/contract safety).
- Constraint tests (each CHECK, partial unique indexes, FK actions).
- Workspace purge cascades everything (row counts zero per table).
- Query plans spot-checked for main list queries on a 1-year synthetic dataset (≈ 400k observations) to confirm indexes used and NFR-1 met.
- Concurrency: simultaneous change-log appends produce strictly ordered `seq` per workspace.

## 6. Android testing

| Area | Tests |
|---|---|
| Repositories | write → Room + outbox atomic; failure injection mid-transaction leaves neither |
| Sync engine | with MockWebServer: applied/duplicate/conflict/rejected/5xx/429/timeouts; backoff schedule; single-flight |
| Room | migration tests for every schema version; DAO queries by local_date/range |
| Mappers | Health Connect/Samsung synthetic records → domain; unknown/missing fields → nulls; unit conversions |
| UI | Compose tests: BP form validation, offline pending state, missing-data rendering, Sync status states |
| Permissions | state machine: granted/denied/revoked/partial history |
| Accessibility | Accessibility Test Framework checks + manual TalkBack pass |

## 7. Synchronization test matrix

Run against backend integration (TS) and Android engine (Kotlin) with the same scenarios:

| # | Scenario | Expected |
|---|---|---|
| S1 | Push 1 new op | applied; pull echoes; no duplicate |
| S2 | Replay same batch | all `duplicate`; server unchanged |
| S3 | Batch with 1 invalid op among 5 | 4 applied, 1 rejected → dead-letter; others unaffected |
| S4 | Update with stale `base_version` | conflict; local edit preserved as conflict item |
| S5 | Delete (tombstone) on web, pull on Android | record removed locally; delete wins |
| S6 | Edit on web while Android offline edits same manual BP | conflict surfaced; no silent overwrite |
| S7 | Network drop mid-push | outbox ops remain pending; retry idempotent |
| S8 | App killed between server ack and local `done` | next cycle gets `duplicate`; consistent |
| S9 | Pull with cursor behind compaction horizon | `cursor < horizon_seq` returns `410 Gone` with `{"action":"full_resync"}` → full resync → cursor reset; data equal (ADR-018) |
| S9a | Fresh workspace with global sequence gap | First change has global seq > 1 (e.g. 1000); client with `cursor = 0` receives change without 410 |
| S9b | Cursor equal to or immediately before earliest retained change | Uncompacted: `cursor = 0` receives all changes; Compacted: `cursor = horizon_seq` receives `seq > horizon_seq`; no 410 in either case |
| S9c | Total compaction (all changes pruned) | Change log has 0 rows; client with `cursor < horizon_seq` returns 410; client with `cursor >= horizon_seq` returns empty page with `next_cursor = cursor` |
| S9d | New change arriving after total compaction | Client with `cursor < horizon_seq` returns 410; client with `cursor >= horizon_seq` receives new change with `seq > horizon_seq` |
| S9e | Cursor ahead of latest workspace change | Client presenting cursor ahead of workspace's highest sequence returns empty page with `next_cursor = cursor`; no 410 |
| S9f | Concurrent pull and compaction | Pull reads horizon and changes from single consistent snapshot; receives either pre-compaction data or post-compaction 410/data; never partial or corrupt state |
| S10 | Late-arriving Samsung record (older timestamp) | stored, appears in correct day |
| S11 | Two Android clients | both converge after pulls |
| S12 | 200-op batch / 5,000 backlog | batched; order preserved; memory bounded |
| S13 | Token expired mid-cycle | refresh once or pause; no data loss; resumes |
| S14 | Permission revoked between syncs | state reported; existing data intact; no deletions |
| S15 | Clock skew on phone (±5 min, ±1 day) | server validates local_date; skewed time accepted but flagged if future > 24 h |
| S16 | Concurrent push from two clients | `seq` ordered, no gaps skipped by pullers |
| S17 | Timezone change while offline | stored offsets correct per record |
| S18 | Full reinstall | full pull restores state; pending ops from old install lost (documented) |

## 8. End-to-end (web, Playwright)

Journeys: sign-in/out; add BP & glucose; dashboard with gaps; meal logging and edit-food-doesn't-change-history; lab import wizard (valid, invalid, duplicate rows); export download + manifest check; purge flow with typed confirmation; unauthenticated redirect. Run against a seeded synthetic dataset; CI on pull requests (smoke subset) and nightly (full).

## 9. Security tests

- Authorization suite hitting every route with: no auth, other workspace id, tampered ids.
- Header checks (CSP, HSTS, no-store, nosniff).
- Rate limit tests on sign-in.
- Log redaction test: execute requests containing sentinel health values and assert none appear in captured logs.
- Dependency audit in CI (fail on high severity without documented exception).
- Manual review checklist before release (SECURITY §13).

## 10. Manual hardware and device testing

### Doctor 360 scale 🔧
Pre: golden vectors passing in unit tests. Checklist: first connect; reconnect; stable-weight detection; 5 repeated weigh-ins (variance noted); barefoot vs socks flag (note only); low battery behaviour; Bluetooth off; permission denied path; walk away mid-measure; two scales nearby (wrong device); phone locked mid-measure; result persisted offline then synced; changing profile height afterward leaves record unchanged; algorithm version visible in details.

### Health Connect 🔧
Fresh install with 30-day window only; grant history permission; deny permission; revoke later; reinstall; compare daily steps with Samsung Health app; observe Samsung-origin records; change-token expiry (manual wait or simulated); background read permission behaviour.

### Samsung SDK 🔧
Developer-mode build (T-021 findings); per-type data presence; compare against Samsung Health UI; verify steps aggregate; verify deleted-data handling.

### Device matrix
Owner's phone (primary). Optional second device/emulator for UI/Room only (emulators cannot test BLE or Samsung SDK).

## 11. Test data

`packages/contracts/fixtures/` + a synthetic seed generator producing 1 year of plausible data with deliberate gaps, timezone change, duplicates, and edge values. Never export from a real account into tests.

## 12. CI gates

Pull request: typecheck, lint, unit, integration (DB), contract, OpenAPI freshness, secret scan, dependency audit; Android: build + unit tests (instrumented on demand/nightly). Release: full E2E + migration test on schema snapshot.

## 13. Definition of "verified" per task

Task summary lists commands run and results; any skipped test is explained; coverage is a signal not a target (aim ≥ 80 % lines on domain modules: conversions, nutrition, sync, validation).
