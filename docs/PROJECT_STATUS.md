# Project Status

**Last updated:** 2026-11-30
**Updated by:** Google Antigravity (T-011 Web Blood Pressure & Glucose Screens)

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

**Milestone 3 — Web MVP (In Progress).**
- Task **T-010 (Web Foundation & Shell)** is complete:
  - Responsive desktop-first shell layout with collapsible mobile drawer below 1024px.
  - Public sign-in page (`/sign-in`) with credential form, generic authentication errors, and PostgreSQL rate-limit cooldown awareness.
  - Server-side authenticated layout guard (`(app)/layout.tsx`) resolving session and workspace context via `resolveAuthContext` and redirecting unauthenticated requests to `/sign-in`.
  - Typed API client (`apps/web/src/lib/api-client.ts`) with contract parsing, RFC 9457 Problem Details error mapping, and typed validation errors.
  - Clinical-neutral theme baseline (CSS variables, light/dark neutral palette) and tabular numerals for metric displays.
  - Shared health components (`MetricCard`, `ProvenanceBadge`, `ProvenanceSheet`, `EstimateBadge`, `MissingDataNote`, `EmptyState`) strictly enforcing `null ≠ 0` (rendering `"—"` with tooltip/accessible label).
  - Date-range control with URL search params persistence (`7D`, `30D`, `90D`, `1Y`, `custom`) and "Compare to previous".
  - Security headers and CSP enhancement in `next.config.ts` (strict CSP, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `frame-ancestors 'none'`).
  - Automated tests: 27 new tests (6 health component tests with Axe checks, 4 date-range picker tests with Axe checks, 6 API client tests, 9 date-range parsing tests, 2 security header tests) and 1 comprehensive Playwright E2E smoke test covering sign-in, navigation, accessibility, and sign-out. All 433 monorepo tests pass (165 contract + 268 web).
- Task **T-011 (Web Blood Pressure & Glucose Screens)** is complete:
  - Blood Pressure Screen per UI/UX spec §4.3:
    - History list grouped by calendar day and sessions with computed session averages prominently labeled.
    - Add / edit / repeat measurement form dialogs with client-generated RFC 9562 UUIDv7 IDs, inline non-blocking soft warnings, optimistic concurrency handling (`base_version`), and duplicate submission prevention.
    - Session repeat workflow: automatically pre-populates session ID and increments session index according to contract rules.
    - Session detail dialog presenting individual readings and computed session averages.
    - Reading detail dialog displaying calculated hemodynamics (MAP, pulse pressure) and provenance metadata.
    - Paired systolic/diastolic SVG trend line chart with optional pulse and accessible table fallback (`WCAG 2.5.3` compliant).
    - Soft delete workflow with confirmation modal.
  - Glucose Screen per UI/UX spec §4.4:
    - History list and trend line chart with context filtering (`all`, `fasting`, `before_meal`, `after_meal`, `bedtime`, `other`) and accessible table fallback.
    - Add / edit dialog supporting mg/dL and mmol/L input with live canonical conversion preview (18.0156 factor, half-up rounding to 2 decimals) and conditional `minutes_after_meal` field for after-meal context.
    - Detail dialog displaying both original entered value & unit and authoritative canonical value in mg/dL.
    - Screen display unit toggle (mg/dL vs mmol/L) utilizing user's profile display unit preference where available without mutating stored values.
    - Edit and soft-delete workflows.
  - Timezone Correctness:
    - Timezone-aware date and time handling across local/UTC boundaries (verified across `Asia/Kolkata`, `America/New_York`, and `UTC`).
    - Consistent `local_date`, `tz_offset_minutes`, and UTC ISO-8601 timestamps passing strict contract validation.
  - Automated tests & Verification:
    - 31 new unit and component tests (10 BP component tests with Axe checks, 8 Glucose component tests with Axe checks, 2 UUID tests, 6 Timezone boundary tests, and 5 UI primitives/shared components).
    - 4 Playwright E2E tests covering all 9 required journeys: complete BP lifecycle (create, repeat session, detail, edit, delete, axe), complete Glucose lifecycle (create in mmol/L, canonical detail, unit toggle, edit, delete, axe), validation/soft warnings/timezone boundary handling, and strict CSP smoke test.
    - Monorepo test suite: All 464 tests pass across 47 test files (165 contract + 299 web).

## 2. Reality check (what is NOT done)

- Tasks T-012 through T-028 are not started.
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

OD-02 devices · OD-03 minSdk/distribution · OD-04 Doctor 360 spec · OD-06 object storage · OD-07 OFF · OD-08 Room encryption · OD-09 backups · OD-11 heart-rate granularity · OD-12 RLS · OD-13 retention (remains Proposed/Open; ADR-018 defines the compaction horizon mechanism, but the operational retention duration and automated background pruning remain unapproved) · OD-14 error tracking · OD-15, OD-16 minor. Details and recommended defaults: ARCHITECTURE_DECISIONS §3. (OD-05 Android auth and OD-10 rate-limit storage resolved in T-004).

**Blocking the next task (T-005):** Coordinator review and formal acceptance of T-004.

## 6. Documentation completed

README; PLANNING_ANALYSIS; PROJECT_OVERVIEW; PRODUCT_REQUIREMENTS; SYSTEM_ARCHITECTURE; DATABASE_DESIGN; API_SPECIFICATION; ANDROID_ARCHITECTURE; WEB_ARCHITECTURE; INTEGRATION_SPECIFICATION; SECURITY_AND_PRIVACY; UI_UX_SPECIFICATION; DEVELOPMENT_ROADMAP; IMPLEMENTATION_PLAN; TESTING_STRATEGY; DEPLOYMENT_AND_OPERATIONS; ARCHITECTURE_DECISIONS; DEVELOPMENT_WORKFLOW; DEVELOPMENT_HANDOVER_TEMPLATE; PROJECT_STATUS; TECH_VERSIONS.

Technical facts checked 2026-11-28 (see PLANNING_ANALYSIS §1 and TECH_VERSIONS).

## 7. Implementation status

| Milestone | Status | Details |
|---|---|---|
| **M1 Foundation (T-001–T-005)** | **Complete** | **T-001 accepted**; **T-002 accepted**; **T-003 accepted**; **T-004 accepted**; **T-005 accepted**. |
| **M2 Core data APIs (T-006–T-009)** | **Complete** | **T-006 accepted**; **T-007 accepted**; **T-008 accepted**; **T-009 accepted**. |
| **M3 Web MVP (T-010–T-012)** | **In progress** | **T-010 complete**; **T-011 complete**; T-012 ready to start. |
| M4 Android offline (T-013–T-015) | Not started | |
| M5 Nutrition + labs (T-016–T-020) | Not started | |
| M6 Device sources (T-021–T-024) | Not started (gated) | |
| M7 Release (T-025–T-028) | Not started | |

## 8. Known issues / risks

See PLANNING_ANALYSIS §3 (R1–R14). Top three: Samsung SDK access (R1), cross-source duplicates (R2), sync correctness (R9).

## 9. Backlog (not scheduled)

Phase 2/Future items per PRODUCT_REQUIREMENTS §6 and ROADMAP §6–7.

## 10. Next action

1. Await owner review and formal acceptance of **T-011 Web Blood Pressure and Glucose Screens**.
2. Authorize **T-012 Web Dashboard & Overview Screen** upon acceptance of T-011.
