# Architecture Decisions

Status values: **Proposed** (needs owner approval), **Accepted** (owner confirmed), **Provisional** (accepted pending a verification task). At the end of the planning phase everything is Proposed unless the owner's brief stated it (marked [C]).

## 1. Stack evaluation (baseline from the brief)

| Layer | Proposed | Assessment | Recommendation |
|---|---|---|---|
| Android | Kotlin + Compose [C] | Standard, required for Samsung SDK and Health Connect | Keep |
| Local DB | Room [C] | Standard | Keep |
| Samsung | Data SDK [C] | Current SDK; production access unverified | Keep, gate with T-021 spike |
| Health Connect | Jetpack client [C] | Mature; 30-day default window | Keep |
| BLE | Android BLE APIs [C] | Direct GATT sufficient; no third-party BLE lib required initially (Nordic/Kable optional) | Keep; evaluate a library at T-024 if raw GATT proves flaky |
| Web | Next.js + TS [C] | Fine | Keep |
| Backend | Next.js route handlers | Simplest; Vercel limits acceptable for single-user | Keep (ADR-001) |
| DB | Neon Postgres | Free tier suits volume; cold starts | Keep; plain Postgres portability |
| ORM | Drizzle | Good TS types, SQL-like; migrations via Drizzle Kit | Keep |
| Auth | Better Auth | Fits Next.js + Drizzle; bearer-token for mobile unverified; v1.8 beta exists | Keep, pin stable, isolate behind `auth` module; fallback custom token module |
| Validation | Zod | Standard | Keep; verify OpenAPI generator compatibility |
| API | REST + OpenAPI | Fine | Keep |
| Hosting | Vercel | Hobby is non-commercial only; cron limited | Keep for personal use; revisit if commercial |
| Storage | S3-compatible | Not needed until P2 (lab files) except backups | Defer; pick provider at P2/T-027 |
| Background | low-cost worker | Not needed in MVP | Remove from MVP (ADR-011) |

Changes vs brief: none to the core stack; additions are shadcn/ui, TanStack Query, Playwright, Hilt (all provisional). **Dropped from MVP**: background worker, object storage for lab files.

## 2. ADRs

### ADR-001 Modular monolith in Next.js route handlers — Proposed
- **Context**: single user, free tiers, AI-assisted solo development.
- **Alternatives**: separate Node/Fastify service; Kotlin/Ktor backend; serverless functions per endpoint.
- **Decision**: One Next.js app serves UI and `/api/v1`; code organized as modules with service interfaces.
- **Trade-offs**: Vercel function duration/cold starts; coupling of web and API deployment.
- **Consequences**: Easy extraction to a separate service later because handlers are thin; long-running jobs need a different home if ever required.

### ADR-002 PostgreSQL authoritative; Room is cache + outbox — Accepted [C]
- **Alternatives**: Room authoritative with backup sync; CRDT/peer sync.
- **Consequences**: Server decides versions/conflicts; Android can rebuild from server; local-only data is vulnerable until synced (mitigated by frequent sync).

### ADR-003 Workspace-scoped ownership — Accepted [C]
Every user-owned table has `workspace_id`; membership table exists; no multi-user UI. Optional RLS (OD-12).

### ADR-004 Contract-first REST with Zod → OpenAPI — Proposed
- **Alternatives**: tRPC (not usable by Android), GraphQL, hand-written OpenAPI.
- **Status note (T-002)**: Generator compatibility verified using `@asteasolutions/zod-to-openapi` and `@redocly/cli`. Shared contracts package established at `@vitaliq/contracts`. Detailed domain contract invariants recorded in ADR-016.
- **Consequences**: Zod library/generator compatibility verified in T-002; shared fixtures enforce Android/web agreement.

### ADR-005 Typed domain tables + narrow observations table; no raw payload store — Accepted [C partially]
- **Alternatives**: single generic EAV/JSON table; one table per metric.
- **Consequences**: BP/glucose/body/sleep/exercise/nutrition/lab have rich constraints; simple series share `observations` with a metric catalogue. Provenance as repeated columns, not payload blobs.

### ADR-006 Client UUIDv7 + idempotent push/pull sync with server change log — Proposed
- **Alternatives**: last-write-wins by timestamp; CRDTs; polling full tables.
- **Decision**: Outbox ops with `client_op_id`; server `sync_changes.seq` with per-workspace advisory lock when appending so commit order = seq order; tombstones; 410 full resync after compaction.
- **Trade-offs**: Advisory lock serializes writes per workspace (fine for one user); more server code than LWW.
- **Consequences**: Dedicated sync test matrix required (TESTING §7).

### ADR-007 Immutable history via supersession, revisions and snapshots — Accepted [C intent]
Edits create new versions with prior values in `revisions`; deletes are tombstones; nutrition and body composition store snapshots; recalculation never rewrites old rows.

### ADR-008 Better Auth, owner-only, registration disabled — Accepted [T-004 verification]
- **Alternatives**: Auth.js (now part of Better Auth per its site), Clerk/Auth0 (external dependency, cost), custom.
- **Decision & Details (T-004)**:
  - Better Auth (`better-auth@1.7.29`) integrated with Drizzle PostgreSQL adapter using plural table naming (`users`, `accounts`, `sessions`, `verifications`).
  - Strict owner-only registration enforced: once an owner exists in the database, registration is disabled server-side (`ALLOW_SIGNUP=false` and Better Auth `before` hook rejecting sign-up attempts).
  - Web authentication uses HttpOnly, SameSite=Lax, Secure session cookies with Origin validation.
  - Native Android authentication uses OD-05 token architecture (short-lived HMAC-SHA256 access tokens, rotating refresh tokens with atomic conditional claim under concurrency and token family reuse detection, and server-side revocation) alongside Better Auth `bearer()` plugin.
  - Session revocation and password change endpoints revoke other sessions and associated Android refresh token families.
- **Consequences**: No email service in MVP; password recovery is owner-operated CLI/database procedure.

### ADR-009 Scale algorithm runs on device; results versioned — Proposed
Reason: device owns raw frames and profile snapshot; offline-first. Backend stores results and inputs; it does not recompute in MVP.

### ADR-010 Food data policy — Proposed
USDA first (CC0); OFF on-demand only with attribution (P2); no bulk import of share-alike or unlicensed Indian datasets; owner-authored catalogue.
- **ADR-010-A Samsung SDK access (Provisional)**: outcome of T-021 spike; until then Samsung support is "unverified"; Health Connect is the guaranteed baseline.
- **ADR-010-B Cross-source dedupe policy (Provisional)**: priority table + ignore Health Connect Samsung-origin records when Samsung SDK is active; revisit after T-022/T-023 observations.

### ADR-011 No background workers or queues in MVP — Proposed
Client-initiated sync; manual maintenance scripts; GitHub Actions for scheduled backups. Revisit if imports or jobs exceed request limits.

### ADR-012 Monorepo — Proposed
Contracts, docs, web and Android versioned together. Android Gradle build is independent of pnpm workspaces.

### ADR-013 UI stack: shadcn/ui + Tailwind + TanStack Query/Table + RHF — Provisional
Low runtime weight, accessible primitives; chart library chosen at T-012.

### ADR-014 Heart-rate storage granularity — Proposed (see OD-11)
5-minute min/avg/max buckets by default to bound storage on free tier.

### ADR-015 Source priority and unavailable metrics — Proposed
Dashboard shows `unsupported`/`no_data` instead of guessing; no metric is displayed unless a verified access path or manual entry exists.

### ADR-016 Contract Design and Schema Constraints (T-002) — Accepted [C owner approvals 2026-11-28]
- **Context**: T-002 implements `@vitaliq/contracts` as the single source of truth for REST endpoints, Zod validation, shared synthetic fixtures, and deterministic OpenAPI 3.1 generation.
- **Decisions**:
  1. **Blood Pressure arm and body position**: Optional in create requests, defaulting to `unknown`; required in stored response representations.
  2. **Notes text**: Preserved as unconstrained nullable text across measurements (no arbitrary character limit).
  3. **Device response representation**: Always present and nullable in measurement responses (`device: z.record(z.string(), z.unknown()).nullable()`), remaining an open object pending hardware integration specs.
  4. **PostgreSQL smallint bounds**: Applied to `session_index`, `minutes_after_meal`, and `tz_offset_minutes` (-32768 to 32767).
  5. **Glucose meal timing**: `minutes_after_meal` is optional; permitted only when `context === 'after_meal'`.
  6. **Time model & local date**: Calendar date validation strictly via `validateLocalDateConsistency(measured_at + tz_offset_minutes)` for `local_date`; `tz_id` independent of offset calculations; no alternative field such as `measured_at_local`.
  7. **Glucose request semantics**: Client submits `original_value` and `original_unit`; canonical `value_mg_dl` is optional on create and required on response; no undocumented alternative fields (e.g. `value_mmol_l`); server conversion calculation is deferred to backend service logic (T-006).
  8. **Pagination**: Cursor-based (`?limit=50&cursor=...`), default limit 50, maximum limit 200.
  9. **OpenAPI Operation Scope**: Strictly limited to documented PUT-by-ID operations (`PUT /api/v1/blood-pressure-readings/{id}` and `PUT /api/v1/glucose-readings/{id}`).
- **Consequences**: Contracts in `packages/contracts` and generated `openapi.json` adhere to these invariants without drift.

### ADR-017 Dedicated Non-Sync HTTP Idempotency Store (Option A) — Accepted [C owner approval 2026-11-29]
- **Context**: During T-005 implementation, an architectural conflict was identified between the existing sync `idempotency_keys` table (composite primary key `(workspace_id, client_id, client_op_id)` tailored to sync outbox tracking per OD-13 / ADR-006) and non-sync HTTP creation endpoints (`API_SPECIFICATION.md` §5.6) which use an optional client-supplied `Idempotency-Key` header without a `client_id` or `client_op_id`.
- **Decisions**:
  1. **Option A Approved**: Create a dedicated `http_idempotency_keys` table strictly for non-sync HTTP creation endpoints (`/lab-imports`, `/exports`, etc.).
  2. **Preserve Sync Table**: Leave `idempotency_keys` intact and unchanged, dedicated exclusively to mobile sync operations in T-009.
  3. **Schema Invariants**: Composite primary key `(workspace_id, key)`; foreign key to `workspaces(id)` on delete cascade; index on `expires_at`; check constraint `http_idempotency_keys_state_check` enforcing consistent response status and body; 30-day retention.
  4. **Advisory Lock Concurrency**: Serialized using PostgreSQL transactional advisory locks `pg_advisory_xact_lock(hashtext(workspace_id), hashtext(key))` to guarantee that concurrent requests with identical keys execute creation exactly once.
  5. **Transactional Rollback**: When an operation throws an error or aborts, transaction rollback automatically clears in-progress state, preventing orphaned records and permitting clean retries.
  6. **Security & Redaction**: Client-supplied `workspaceId` is strictly ignored; workspace scoping is strictly derived from server-side authentication context (`resolveAuthContext`). Request hashes use SHA-256 without persisting plaintext payloads or credentials.
- **Consequences**:
  - Non-sync HTTP idempotency and sync engine outbox idempotency are cleanly decoupled at the database and application layers.
  - Future modifications to mobile sync protocols will not risk breaking general HTTP API endpoints, and vice versa.

### ADR-018 Dedicated Per-Workspace Compaction Horizon Store — Accepted [C owner approval 2026-11-29]
- **Context**:
  - In `API_SPECIFICATION.md` §9.4 and `DATABASE_DESIGN.md` §8, synchronization pull operations evaluate whether a client's `cursor` is older than the server's compaction horizon, returning HTTP `410 Gone` with `{"action":"full_resync"}` when historical changes have been pruned.
  - In `DATABASE_DESIGN.md` §4.11 and schema `sync_changes`, `seq` is defined as a PostgreSQL `bigserial PK`. As a result, `seq` is generated from a single global sequence (`sync_changes_seq_seq`) across all workspaces.
  - An investigation identified that naive cursor expiration checks relying on `MIN(sync_changes.seq)` scoped to a workspace are fundamentally flawed:
    1. **Global sequence gaps cause false 410 errors on fresh workspaces**: A new workspace's first-ever change may receive a high sequence number (e.g. 1000) because other workspaces generated prior changes. An uncompacted workspace with changes starting at 1000 would falsely return 410 to a new client presenting initial `cursor = 0`, triggering an infinite full-resync loop.
    2. **Compacted workspaces cannot be distinguished from fresh workspaces**: If compaction prunes all historical changes for a workspace down to 0 rows, and a new change later arrives at sequence 5000, `MIN(seq)` returns 5000. It is mathematically impossible from `sync_changes` alone to distinguish this compacted state (where a client at cursor 0 or 2500 must receive 410) from an uncompacted workspace whose first change was 5000 (where a client at cursor 0 must receive 200 OK).
    3. **Total compaction causes silent missed history**: If an entire workspace change log is pruned to 0 rows, `MIN(seq)` returns `NULL`. A client presenting an expired cursor would receive `{ changes: [], next_cursor: cursor }`, silently missing all purged history.
- **Decisions**:
  1. **Dedicated Horizon Table Approved**: Add a dedicated table `sync_compaction_horizons` as the persistent source of truth for the highest sequence boundary through which a workspace's change history is guaranteed to have been pruned:
     - `workspace_id`: `uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE`.
     - `horizon_seq`: `bigint NOT NULL DEFAULT 0` (non-negative sequence marker).
     - `compacted_at`: `timestamptz NOT NULL DEFAULT now()` (timestamp recording the latest successful compaction).
     - `last_pruned_count`: `integer NOT NULL DEFAULT 0` (operational metadata recording rows removed in the latest compaction pass).
  2. **Required Correctness Rules**:
     1. **Default Horizon**: A missing horizon row for a workspace strictly means `horizon_seq = 0`. Uncompacted workspaces require no pre-populated rows.
     2. **410 Condition**: The pull endpoint returns HTTP `410 Gone` with `{"action":"full_resync"}` **only** when `cursor < horizon_seq`.
     3. **Actual Deletion Invariant**: Rows with `seq <= horizon_seq` must have been permanently removed from `sync_changes` by the corresponding successful compaction pass.
     4. **Atomic Advancement**: Deleting pruned `sync_changes` rows and advancing `horizon_seq` must execute in the same atomic database transaction under per-workspace advisory lock `pg_advisory_xact_lock(hashtext(workspace_id))`.
     5. **Monotonicity**: `horizon_seq` must never decrease. Updates must use `horizon_seq = GREATEST(sync_compaction_horizons.horizon_seq, EXCLUDED.horizon_seq)`.
     6. **No Phantom Advancement**: Do not advance the horizon when no rows were actually deleted.
     7. **No Gap Inference**: Never infer compaction from global sequence gaps or `MIN(sync_changes.seq)`.
     8. **Snapshot-Consistent Pull**: Pull operations must evaluate `horizon_seq` and fetch `sync_changes` rows from **one consistent PostgreSQL snapshot** (using a single SQL query / CTE or an explicit transaction snapshot). Executing separate, non-transactional `READ COMMITTED` queries is strictly prohibited to prevent race conditions with concurrent compaction.
     9. **Cursor at or Beyond Horizon**: A cursor equal to or greater than `horizon_seq` is not expired. If `cursor >= horizon_seq`, the server returns changes `WHERE seq > cursor`.
     10. **Cursor Ahead of Latest Change**: A cursor ahead of the latest workspace change remains valid and returns an empty changes page (`{ changes: [], next_cursor: cursor, has_more: false }`).
- **Explicit Boundaries & Exclusions**:
  - **OD-13 Status Unchanged**: OD-13 remains Proposed / Open. This decision establishes the tracking mechanism and protocol invariants; it does **not** approve 30-day idempotency retention or 180-day change-log retention as operational policy.
  - **No Background Compaction Daemon in T-009**: T-009 implements the schema table, pull 410 enforcement, and a manual/programmatic compaction helper for testing (e.g. S9). Automated background cron/worker scheduling is deferred until retention policies are formally resolved.
- **Alternatives Considered & Rejected**:
  - *Option 1: Scoped `MIN(sync_changes.seq)` without dedicated table*: Rejected as mathematically unsound in multi-tenant databases with global sequences. Causes false 410 errors on initial sync and silent data loss on total compaction.
  - *Option 2: Add `compaction_horizon_seq` column to `workspaces` table*: Rejected because it leaks sync-specific replication concerns into the core tenancy module, violating domain boundary separation (ADR-005, DATABASE_DESIGN §4).
  - *Option 3: Synthetic sentinel/tombstone row in `sync_changes`*: Rejected because it pollutes the client replication stream, violates `op` CHECK constraints, and fails to handle total compaction cleanly.
- **Consequences**:
  - T-009 implementation requires a database migration creating `sync_compaction_horizons`.
  - Guarantees zero false 410 responses for new workspaces and new clients starting from `cursor = 0`.
  - Guarantees snapshot-isolated, race-free replication during concurrent compaction and pull requests.

## 3. Open decisions requiring owner approval

| ID | Question | Options | Recommended default |
|---|---|---|---|
| OD-01 | Hosting: accept Vercel Hobby (non-commercial) and which DNS/registrar manages `goutamprusty.com`? | Hobby; Pro $20/mo; other host | Hobby while personal; confirm registrar/DNS access |
| OD-02 | Exact devices: phone model, Android version, Samsung Health version, Galaxy Watch/Ring model | — | Provide before T-021 |
| OD-03 | Android minSdk and distribution (sideload APK vs Play Store) | minSdk 28 or higher; sideload or internal/Play | Sideload personal build; minSdk 28 (or 30+ if owner device allows, to simplify Health Connect/BLE) |
| OD-04 | Doctor 360: when will protocol, algorithm and golden vectors be delivered; is the algorithm shareable with an AI coding tool? | — | Before T-024; share via private docs with synthetic example frames |
| OD-05 | Android auth mechanism and 2FA timing | Better Auth bearer plugin; custom access/refresh tokens; pull TOTP/passkey into MVP | **Resolved in T-004**: 15-min HMAC-SHA256 access tokens + 30-day rotating refresh tokens with token family reuse detection and server-side revocation. Better Auth bearer plugin active for native session bearer. TOTP/passkey deferred to P2. |
| OD-06 | Object storage provider for backups (and later lab files) | Cloudflare R2; Backblaze B2; AWS S3 | R2 or B2 free tier (verify terms) |
| OD-07 | Open Food Facts use and ODbL stance | skip; on-demand only; bulk import | P2, on-demand only, keep DB private |
| OD-08 | Android Room encryption | rely on device encryption; SQLCipher | Device encryption + no cloud backup; revisit |
| OD-09 | Backup cadence and tooling | daily Actions; weekly; owner machine | Daily GitHub Actions, age-encrypted, 14 daily + 12 monthly |
| OD-10 | Rate-limit storage | Better Auth built-in + Postgres counters; Upstash Redis; in-memory | **Resolved in T-004**: PostgreSQL-backed atomic counters with `rate_limits` table (`CASE WHEN expires_at <= now() THEN 1 ELSE count + 1 END`). Enforces 5 req/min per IP and 10 req/hour per account on sign-in, returning HTTP 429 and `Retry-After`. No external Redis in MVP. |
| OD-11 | Heart-rate granularity and retention | per-sample; 5-min buckets; 1-min for recent days | 5-min buckets |
| OD-12 | Postgres RLS | app-level only; add RLS | App-level in MVP; add RLS before any multi-user |
| OD-13 | Retention of idempotency keys and `sync_changes` | 30 d / 90 d / indefinite | idempotency 30 d; change log compaction after 180 d with 410 full-resync |
| OD-14 | Error tracking | none (Vercel logs); scrubbed Sentry-like tool | none in MVP |
| OD-15 | Lab report date of birth/name matching, e.g. verify report belongs to owner | none; fuzzy name check on-device only | none (privacy); user confirms |
| OD-16 | Glucose reference thresholds/targets display | none; user-set targets only | user-set targets only |

OD-15 and OD-16 are minor; defaults apply if unanswered.
