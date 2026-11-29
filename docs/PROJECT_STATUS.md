# Project Status

**Last updated:** 2026-11-29  
**Updated by:** Google Antigravity (T-007 Blood Pressure and Glucose API)

## 1. Current phase

**Milestone 1 — Foundation (Completed & Accepted).**
- Task **T-001 (Repository and tooling)** is complete and accepted.
- Task **T-002 (Contracts package and OpenAPI generation)** is complete and accepted.
- Task **T-003 (Database foundation and core schema)** is complete and accepted.
- Task **T-004 (Authentication foundation and owner bootstrap)** is complete and accepted.
- Task **T-005 (API Foundations)** is complete and accepted.

**Milestone 2 — Core Data APIs (In Progress).**
- Task **T-006 (Profile and devices API)** is complete and accepted.
- Task **T-007 (Blood pressure and glucose API)** is complete:
  - Blood pressure endpoints implemented: PUT `/api/v1/blood-pressure-readings/{id}`, GET `/api/v1/blood-pressure-readings/{id}`, GET `/api/v1/blood-pressure-readings` (keyset pagination + date/session filters), PATCH `/api/v1/blood-pressure-readings/{id}` (`base_version` concurrency control), DELETE `/api/v1/blood-pressure-readings/{id}` (soft-delete 204 tombstone), and GET `/api/v1/blood-pressure-readings/summary` (aggregates by `day` or non-null `session`).
  - Glucose endpoints implemented: PUT `/api/v1/glucose-readings/{id}`, GET `/api/v1/glucose-readings/{id}`, GET `/api/v1/glucose-readings` (keyset pagination + date/context filters), PATCH `/api/v1/glucose-readings/{id}` (`base_version`), DELETE `/api/v1/glucose-readings/{id}` (soft-delete 204 tombstone).
  - Glucose canonical conversion logic: factor 18.0156 for mmol/L, 1.0 for mg/dL, 2-decimal half-up rounding (5.6 mmol/L -> 100.89 mg/dL satisfying 100.9 ±0.05 mg/dL acceptance criterion). Hard canonical bounds (10-1500 mg/dL).
  - Soft warnings implemented for BP (FR-BP-3: systolic < 50 or > 300, diastolic < 30 or > 200, pulse > 250 bpm); glucose warnings always `[]`.
  - Concurrency & Transactions: writes serialized under workspace advisory transaction locks `pg_advisory_xact_lock(hashtext(workspaceId))`. Identical PUT replay returns 200 OK without writing revisions or sync change log. Differing PUT returns 409 Conflict without overwriting. Soft-deleted PUT returns 409 Conflict. Missing/foreign ID returns 404 without leaking existence.
  - Revisions recorded atomically on edit (`reason: 'user_correction'`). Sync changes recorded atomically (`op: 'upsert'` or `'delete'`).
  - OpenAPI 3.1.0 registry updated with 7 new operations; validated cleanly with `@redocly/cli` (0 errors, 0 warnings).
  - Automated tests: 289 total tests passing across monorepo (121 contracts + 168 web), including 49 new integration tests for T-007 (27 BP + 22 glucose).
  - Next.js production build, ESLint, Prettier, and TypeScript typechecking pass with 0 errors.

## 2. Reality check (what is NOT done)

- Tasks T-008 through T-028 are not started.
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

## 4. Proposed (awaiting owner approval)

Decisions ADR-001, 004, 006, 009, 010, 011, 014, 015 and provisional ADR-010-A/B, ADR-013 (see ARCHITECTURE_DECISIONS). MVP scope split in PRODUCT_REQUIREMENTS §6. Task plan T-005 – T-028.

## 5. Pending decisions (owner)

OD-02 devices · OD-03 minSdk/distribution · OD-04 Doctor 360 spec · OD-06 object storage · OD-07 OFF · OD-08 Room encryption · OD-09 backups · OD-11 heart-rate granularity · OD-12 RLS · OD-13 retention · OD-14 error tracking · OD-15, OD-16 minor. Details and recommended defaults: ARCHITECTURE_DECISIONS §3. (OD-05 Android auth and OD-10 rate-limit storage resolved in T-004).

**Blocking the next task (T-005):** Coordinator review and formal acceptance of T-004.

## 6. Documentation completed

README; PLANNING_ANALYSIS; PROJECT_OVERVIEW; PRODUCT_REQUIREMENTS; SYSTEM_ARCHITECTURE; DATABASE_DESIGN; API_SPECIFICATION; ANDROID_ARCHITECTURE; WEB_ARCHITECTURE; INTEGRATION_SPECIFICATION; SECURITY_AND_PRIVACY; UI_UX_SPECIFICATION; DEVELOPMENT_ROADMAP; IMPLEMENTATION_PLAN; TESTING_STRATEGY; DEPLOYMENT_AND_OPERATIONS; ARCHITECTURE_DECISIONS; DEVELOPMENT_WORKFLOW; DEVELOPMENT_HANDOVER_TEMPLATE; PROJECT_STATUS; TECH_VERSIONS.

Technical facts checked 2026-11-28 (see PLANNING_ANALYSIS §1 and TECH_VERSIONS).

## 7. Implementation status

| Milestone | Status | Details |
|---|---|---|
| **M1 Foundation (T-001–T-005)** | **Complete** | **T-001 accepted**; **T-002 accepted**; **T-003 accepted**; **T-004 accepted**; **T-005 accepted**. |
| **M2 Core data APIs (T-006–T-009)** | **In Progress** | **T-006 accepted**; **T-007 complete (289 tests passing, BP & Glucose API, PUT idempotency, PATCH concurrency, DELETE 204, BP summary, revisions & change-log, OpenAPI 3.1 updated)**. Ready for coordinator review. |
| M3 Web MVP (T-010–T-012) | Not started | |
| M4 Android offline (T-013–T-015) | Not started | |
| M5 Nutrition + labs (T-016–T-020) | Not started | |
| M6 Device sources (T-021–T-024) | Not started (gated) | |
| M7 Release (T-025–T-028) | Not started | |

## 8. Known issues / risks

See PLANNING_ANALYSIS §3 (R1–R14). Top three: Samsung SDK access (R1), cross-source duplicates (R2), sync correctness (R9).

## 9. Backlog (not scheduled)

Phase 2/Future items per PRODUCT_REQUIREMENTS §6 and ROADMAP §6–7.

## 10. Next action

1. Coordinator review and formal acceptance of **T-007 Blood Pressure and Glucose API**.
2. Upon approval, proceed to **T-008 Observations API**.
