# Project Status

**Last updated:** 2026-12-01
**Updated by:** Google Antigravity (T-012 Owner Acceptance)

## 1. Current phase

**Milestone 1 — Foundation (Completed & Accepted).**
- Task **T-001 (Repository and tooling)** is complete and accepted.
- Task **T-002 (Contracts package and OpenAPI generation)** is complete and accepted.
- Task **T-003 (Database foundation and core schema)** is complete and accepted.
- Task **T-004 (Authentication foundation and owner bootstrap)** is complete and accepted.
- Task **T-005 (API Foundations)** is complete and accepted.

**Milestone 2 — Core Data APIs (Completed & Accepted).**
- Task **T-006 (Profile and devices API)** is complete and accepted.
- Task **T-007 (Blood pressure and glucose API)** is complete and accepted.
- Task **T-008 (Observations, Body Composition, Sleep, & Exercise API)** is complete and accepted.
- Task **T-009 (Sync and Change-Log Ingestion API)** is complete and accepted.

**Milestone 3 — Web MVP (Complete & Accepted).**
- Task **T-010 (Web Foundation & Shell)** is complete and accepted.
- Task **T-011 (Web Blood Pressure & Glucose Screens)** is complete and accepted.
- Task **T-012 (Dashboard v1 & Overview Screen)** is complete and owner-accepted (2026-12-01; planned visual review deferred, pending commit/merge to `main`):
  - Dashboard Read Model & Route:
    - Route `GET /api/v1/dashboard/overview?range&from&to&compare` fully implemented with workspace scoping, RFC 9457 problem details, and `Cache-Control: private, no-store`.
    - Typed domain schemas registered in `@vitaliq/contracts` with OpenAPI specification generated.
    - Read model composes existing domain services (`profile`, `bodyComposition`, `bloodPressure`, `glucose`, `observations`, `sleep`, `exercise`, `source_sync_state`) without duplicating queries.
  - Historical BMI Correctness:
    - Calculated exclusively by backend read model using profile version height in effect on measurement date (`local_date`).
    - Measurement preceding earliest profile version produces `null` BMI without future backfilling.
    - Distinct `Calculated` badge rendered alongside BMI values in the UI; strictly clinical-neutral without classification or risk scores.
  - UI Specification §4.1 Content & Cards:
    - Overview cards in exact default order: Weight & BMI, Body fat/composition, Blood pressure (latest + 7-day avg), Glucose (latest + context), Resting HR, Steps (today vs goal), Sleep (last night completed session), Exercise, SpO2, and Nutrition today (unsupported placeholder scheduled for T-016/T-017).
    - Availability states: `available`, `no_data`, `permission_revoked`, `unsupported`. Missing cards collapse under a "Not Available" section rather than showing fabricated zeros.
    - Strict `null ≠ 0` policy enforced across all cards and displays.
  - Gap-Aware Trends & Charts:
    - Native SVG segmented path rendering preserving absent days as true visual gaps without zero-filling or synthetic interpolation.
    - Accessible semantic table fallback with em-dash (`—`) for missing days (`WCAG 2.5.3` Label in Name compliant).
  - Period-over-Period Comparison:
    - `calculatePreviousDateBounds` ensures equal duration, non-overlapping bounds across month and leap-year boundaries.
    - Safe percentage delta calculations showing `No baseline` when previous value is missing or zero.
  - Bottom Sections:
    - Chronological Recent Entries across multiple health domains.
    - Data Freshness card presenting connected sources and sync timestamps.
  - Automated Tests & Verification:
    - Contracts: 8 new unit tests in `dashboard.test.ts`.
    - Web: 14 database integration tests in `dashboard.integration.test.ts`, 7 component tests with Axe checks in `dashboard-components.component.test.tsx`, 13 date-range calculation tests.
    - Playwright E2E: 8 comprehensive end-to-end tests in `dashboard.spec.ts` (12 total in web suite).
    - Monorepo test suite: All 497 automated tests pass across 50 test files (173 contract + 324 web).

## 2. Reality check (what is NOT done)

- **Task T-013 (Android Foundation):** `complete` (owner_accepted, CI run `46813301599` passed)
  - **Implemented:** Gradle multi-module project (`:app`, `:core:model`, `:core:common`, `:core:network`) with AGP 8.9.1 / Gradle 8.11.1 / `compileSdk 36` / `targetSdk 36` / `minSdk 28`, Hilt, Compose Material 3 theme, navigation shell, sign-in screen, Retrofit/OkHttp with OD-05 single-refresh `TokenAuthenticator`, DataStore + Tink AES256-GCM token storage, RFC 9457 Problem Details parsing, contract fixture & unit tests, and `android-foundation` CI job.
  - **Locally tested:** Clean debug build (`:app:assembleDebug`) and unit tests (`testDebugUnitTest :core:model:test`, including `AuthRepositoryAndRefreshTest` covering refresh rotation and concurrent 401 serialization) pass locally.
  - **Device-verified (Galaxy A55):** Live sign-in (`POST /api/v1/auth/android/token` 200), encrypted session persistence across `am force-stop` and cold relaunch, server sign-out/revocation (`POST /api/v1/auth/android/revoke` 200), and signed-out state after cold relaunch verified. Live refresh was not triggered on-device (no protected-endpoint UI in T-013).
  - **Owner acceptance:** Accepted (2026-12-02).
  - **CI verified:** Pending remote GitHub Actions execution (`android-foundation`).
- No production deployment completed. Domain `health.goutamprusty.com` is not configured.
- No hardware integration verified (Doctor 360, Samsung Health, Health Connect, BLE).
- **Doctor 360 protocol and algorithm are awaiting owner-provided implementation details** (OD-04).
- Samsung Health Data SDK production access path is unverified (T-021 spike pending).

## 3. Confirmed decisions (from the owner's brief & approvals)

- Native Android (Kotlin, Compose, Room, Health Connect, Samsung Health Data SDK, BLE) + Next.js/TypeScript web app, one shared backend and database.
- PostgreSQL (Neon) is the single source of truth; Room is local persistence/sync only.
- Normalized data; no raw vendor payload store; provenance on every record.
- Workspace-oriented ownership; single owner at launch.
- Samsung Health integration read-only.
- Lab import via pasted JSON from external AI; no built-in OCR/AI; versioned schema; review before import.
- No AI/MCP/RAG in MVP.
- REST + OpenAPI; modular monolith; low-cost infrastructure.
- Production domain `health.goutamprusty.com`.
- Workflow: ChatGPT coordinator → Google Antigravity → ChatGPT; Claude generates handovers.
- **Owner Approval (2026-11-28):** OD-01 approved (Vercel Hobby plan for personal, non-commercial MVP).
- **Owner Approval (2026-11-28):** Monorepo layout confirmed (`apps/web`, `apps/android`, `packages/contracts`, `docs`, `scripts`).
- **Owner Approval (2026-11-28, T-002 / ADR-016):** BP `arm` and `body_position` optional in create requests (default `unknown`), required in response.
- **Owner Approval (2026-11-28, T-002 / ADR-016):** `notes` unconstrained nullable text across measurements.
- **Owner Approval (2026-11-28, T-002 / ADR-016):** `device` always present and nullable in measurement responses; represented as open object when non-null pending detailed nested specification.
- **Owner Approval (2026-11-28, T-002 / ADR-016):** `session_index`, `minutes_after_meal`, and `tz_offset_minutes` use full PostgreSQL `smallint` range (-32768 to 32767).
- **Owner Approval (2026-11-28, T-002 / ADR-016):** Glucose `minutes_after_meal` optional, permitted only when `context === 'after_meal'`.
- **Owner Approval (2026-11-28, T-002 / ADR-016):** Glucose request semantics require `original_value` and `original_unit`; canonical `value_mg_dl` optional on create (no `value_mmol_l`); server conversion logic deferred to T-006.
- **Owner Approval (2026-11-28, T-002 / ADR-016):** Time model validated as `local_date` against `measured_at + tz_offset_minutes` with `tz_id` independent; no `measured_at_local`.
- **Owner Approval (2026-11-28, T-002 / ADR-016):** Pagination default limit 50, maximum limit 200 (`?limit=50&cursor=...`).
- **Owner Approval (2026-11-28, T-002 / ADR-016):** OpenAPI scope restricted to documented BP and glucose PUT-by-ID operations (`/api/v1/blood-pressure-readings/{id}`, `/api/v1/glucose-readings/{id}`). Detailed contract ADR recorded in ADR-016.
- **Owner Approval (2026-11-29, T-005 / ADR-017):** Dedicated Non-Sync HTTP Idempotency Store (`http_idempotency_keys` table) for non-sync POST creation endpoints.
- **Owner Approval (2026-11-29, T-009 / ADR-018):** Dedicated Per-Workspace Compaction Horizon Store (`sync_compaction_horizons` table) as the persistent source of truth for synchronization compaction boundaries. Required correctness rules: `horizon_seq = 0` default for missing row; HTTP 410 returned only when `cursor < horizon_seq`; snapshot-consistent horizon and change reading; no inference of compaction from global sequence gaps or `MIN(sync_changes.seq)`. OD-13 remains Proposed/Open (operational retention durations and automated background compaction schedulers remain unapproved).

## 4. Proposed (awaiting owner approval)

Decisions ADR-001, 004, 006, 009, 010, 011, 014, 015 and provisional ADR-010-A/B, ADR-013 (see ARCHITECTURE_DECISIONS). MVP scope split in PRODUCT_REQUIREMENTS §6. Task plan T-005 – T-028.

## 5. Pending decisions (owner)

OD-02 devices · OD-04 Doctor 360 spec · OD-06 object storage · OD-07 OFF · OD-08 Room encryption · OD-09 backups · OD-11 heart-rate granularity · OD-12 RLS · OD-13 retention (remains Proposed/Open; ADR-018 defines the compaction horizon mechanism, but the operational retention duration and automated background pruning remain unapproved) · OD-14 error tracking · OD-15, OD-16 minor. Details and recommended defaults: ARCHITECTURE_DECISIONS §3. (OD-03 minSdk 28 & personal sideloading resolved in T-013; OD-05 Android auth and OD-10 rate-limit storage resolved in T-004).

**Blocking the next task (T-005):** Coordinator review and formal acceptance of T-004.

## 6. Documentation completed

README; PLANNING_ANALYSIS; PROJECT_OVERVIEW; PRODUCT_REQUIREMENTS; SYSTEM_ARCHITECTURE; DATABASE_DESIGN; API_SPECIFICATION; ANDROID_ARCHITECTURE; WEB_ARCHITECTURE; INTEGRATION_SPECIFICATION; SECURITY_AND_PRIVACY; UI_UX_SPECIFICATION; DEVELOPMENT_ROADMAP; IMPLEMENTATION_PLAN; TESTING_STRATEGY; DEPLOYMENT_AND_OPERATIONS; ARCHITECTURE_DECISIONS; DEVELOPMENT_WORKFLOW; DEVELOPMENT_HANDOVER_TEMPLATE; PROJECT_STATUS; TECH_VERSIONS.

Technical facts checked 2026-11-28 (see PLANNING_ANALYSIS §1 and TECH_VERSIONS).

## 7. Implementation status

| Milestone | Status | Details |
|---|---|---|
| **M1 Foundation (T-001–T-005)** | **Complete** | **T-001 accepted**; **T-002 accepted**; **T-003 accepted**; **T-004 accepted**; **T-005 accepted**. |
| **M2 Core data APIs (T-006–T-009)** | **Complete** | **T-006 accepted**; **T-007 accepted**; **T-008 accepted**; **T-009 accepted**. |
| **M3 Web MVP (T-010–T-012)** | **Complete** | **T-010 accepted**; **T-011 accepted**; **T-012 accepted (visual review deferred; pending commit/merge to `main`)**. |
| M4 Android offline (T-013–T-015) | In progress (T-013 complete, T-014 starting) | T-013 implemented, device-verified, owner-accepted, and CI-verified (`46813301599`). |
| M5 Nutrition + labs (T-016–T-020) | Not started | |
| M6 Device sources (T-021–T-024) | Not started (gated) | |
| M7 Release (T-025–T-028) | Not started | |

## 8. Known issues / risks

See PLANNING_ANALYSIS §3 (R1–R14). Top three: Samsung SDK access (R1), cross-source duplicates (R2), sync correctness (R9).

## 9. Backlog (not scheduled)

Phase 2/Future items per PRODUCT_REQUIREMENTS §6 and ROADMAP §6–7.

## 10. Next action

1. Await owner review and formal acceptance of **T-012 Dashboard v1 & Overview Screen**.
2. Authorize **T-013 Android foundation** upon acceptance of T-012.
