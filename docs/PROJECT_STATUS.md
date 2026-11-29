# Project Status

**Last updated:** 2026-11-29  
**Updated by:** Google Antigravity (T-004 Authentication Foundation and Owner Bootstrap)

## 1. Current phase

**Milestone 1 — Foundation (In Progress).**
- Task **T-001 (Repository and tooling)** is complete and accepted.
- Task **T-002 (Contracts package and OpenAPI generation)** is complete and accepted (all contracts, time validation, OpenAPI 3.1 generation, and ADR-016 recorded).
- Task **T-003 (Database foundation and core schema)** is complete and accepted (all 21 M2 tables, constraints, seeds, and initial migration `0000_flimsy_siren.sql`).
- Task **T-004 (Authentication foundation and owner bootstrap)** implementation is complete:
  - Better Auth `1.7.29` integrated with Next.js App Router (`/api/auth/[...all]`) and Drizzle PostgreSQL adapter with plural tables (`users`, `accounts`, `sessions`, `verifications`).
  - Auth schema migration `0001_chunky_harpoon.sql` generated, committed, and applied to the Neon `dev` branch (`vitaliq-dev`).
  - Owner bootstrap CLI (`pnpm bootstrap:owner`) implemented and verified against Neon `dev`: creates owner identity, primary workspace, owner membership, 8 default data sources, and default profile transactionally; safely halts and refuses duplicate creation on re-run.
  - Workspace guard (`resolveAuthContext`) resolves `session → user → workspace → membership` strictly from authenticated server-side context; enforces cross-workspace resource 404 isolation.
  - Android bearer authentication (OD-05) implemented: short-lived HMAC-SHA256 signed access tokens (15m), atomic conditional rotating refresh tokens with concurrent race protection and token family reuse detection (30d), and server-side revocation on session revoke and password change.
  - PostgreSQL-backed rate limiting (OD-10) implemented: enforces 5 requests/min per IP and 10 requests/hour per account on sign-in, returning HTTP 429, RFC 9457 problem details, and `Retry-After` header.
  - Security audit events recorded to `audit_log` on `sign_in`, `sign_out`, `password_change`, and `session_revoke` with SHA-256 hashed IP and User-Agent, with sensitive payload redaction.
  - Session listing and revocation endpoints (`GET /api/v1/me/sessions`, `POST /api/v1/me/sessions/revoke`) and password change endpoint with session revocation (`POST /api/v1/me/password`).
  - 126 automated tests passing across the monorepo (69 contracts + 57 web), including atomic refresh-token rotation concurrency tests and real-PostgreSQL integration tests covering all 12 acceptance criteria.
- Monorepo skeleton initialized with pnpm workspaces (`apps/web`, `packages/contracts`, reserved `apps/android`).
- Shared contracts package (`packages/contracts`) established with Zod schemas as the single source of truth for primitives, time/local_date consistency validation, RFC 9457 problem details, pagination, and domain contracts for Blood Pressure and Glucose.
- OpenAPI 3.1.0 specification generated deterministically at `packages/contracts/openapi.json` and validated cleanly with `@redocly/cli`.
- Synthetic JSON fixtures authored and verified against schemas.
- CI pipeline in GitHub Actions enforces TypeScript typechecking, linting, formatting, Vitest test suites, production Next.js build, Gitleaks secret scanning, OpenAPI freshness via Git status check, and OpenAPI 3.1 validation via Redocly.

## 2. Reality check (what is NOT done)

- Task T-004 coordinator review and formal acceptance.
- Tasks T-005 through T-028 are not started.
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
| **M1 Foundation (T-001–T-005)** | **In Progress** | **T-001 accepted**; **T-002 accepted**; **T-003 accepted**; **T-004 complete (126 tests passing, real-PostgreSQL verified, atomic refresh rotation concurrency protected, Neon dev branch migrated and bootstrapped)**. Awaiting coordinator review for T-004. T-005 next. |
| M2 Core data APIs (T-006–T-009) | Not started | |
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

1. Coordinator review and formal acceptance of **T-004 Authentication Foundation and Owner Bootstrap**.
2. Upon approval, proceed to **T-005 Core API foundation and middleware** (RFC 9457 problem details response helpers, request ID tracing, logging middleware, CORS, and unified API error handling).
