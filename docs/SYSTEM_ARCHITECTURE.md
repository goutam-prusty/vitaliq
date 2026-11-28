# System Architecture

## 1. Overview

Vitaliq is a **modular monolith** backend (Next.js route handlers) serving two clients (Android, web) over one REST API, backed by one PostgreSQL database.

```
┌────────────────────────┐        ┌───────────────────────────┐
│ Android app            │        │ Web app (browser)         │
│ Compose UI             │        │ Next.js App Router UI     │
│ Room (cache + outbox)  │        │ (server components + SPA) │
│ HC / Samsung / BLE     │        └─────────────┬─────────────┘
└───────────┬────────────┘                      │ same-origin
            │ HTTPS + bearer token              │ cookie session
            ▼                                   ▼
        ┌──────────────────────────────────────────────┐
        │ Vercel: Next.js app (health.goutamprusty.com)│
        │  /api/v1/*  route handlers (REST, OpenAPI)   │
        │  /api/auth/* Better Auth handler             │
        │  Modules: auth, profile, observations, bp,   │
        │  glucose, body, sleep/exercise, nutrition,   │
        │  labs, sync, export, audit                   │
        └───────────────────┬──────────────────────────┘
                            │ TLS, pooled connection
                            ▼
                ┌───────────────────────┐      ┌─────────────────────────┐
                │ Neon PostgreSQL       │      │ Private object storage  │
                │ (authoritative)       │      │ (P2: lab files, backups)│
                └───────────────────────┘      └─────────────────────────┘
```

External: USDA FoodData Central API (server-side food search). Third-party AI chat (user-operated, outside Vitaliq) for lab extraction.

## 2. Application boundaries

| Component | Owns | Must not |
|---|---|---|
| PostgreSQL | All authoritative health data, change log | Be written directly by clients |
| Backend API | Validation, authorization, normalization, idempotency, sync protocol, calculations that must be consistent (nutrition totals, glucose conversion) | Hold UI logic or vendor-SDK logic |
| Android app | Device/SDK access, BLE, offline capture, outbox, local cache, scale algorithm execution | Be treated as authoritative; skip server validation |
| Web app | Presentation, online entry, imports, management | Talk to the DB directly from the browser; hold its own copy of truth |
| Room DB | Cache of server state + pending outbox | Resolve conflicts on its own |

**Where does the scale algorithm run?** On Android (it owns the BLE packets and the profile snapshot). The backend stores results plus versions and inputs; it does not recompute (it may re-run a versioned algorithm only through an explicit, owner-initiated recalculation that creates new records; P2).

## 3. Backend architecture

### 3.1 Decision: Next.js route handlers, not a separate service (ADR-001)

Reasons: single deployable, shared TypeScript/Zod types with the web UI, free-tier friendly, minimal ops. Constraints and mitigation: Vercel function time limits and cold starts (acceptable for one user); if background processing or long imports are ever needed, extract a worker without changing the API contract. The code is organized so extraction is mechanical (see 3.2).

### 3.2 Module structure (logical, inside one app)

```
apps/web/src/server/
  core/            config, db client, logging, errors, ids, time, units
  auth/            Better Auth setup, session/bearer resolution, workspace guard
  modules/
    profile/       profile + versions
    observations/  generic metric series + metric catalogue
    bloodPressure/
    glucose/
    bodyComposition/
    activity/      sleep sessions, exercise sessions
    nutrition/     foods, servings, nutrients, meal logs, summaries, USDA client
    labs/          import batches, reports, results, prompt/schema versions
    sync/          change log, push/pull, client registry
    export/        export builders
    audit/         audit log writer
  http/            route helpers: parse/validate (Zod), error mapper, pagination, idempotency
apps/web/src/app/api/v1/…   thin route handlers calling module services
```

Rules:
1. Route handlers contain no business logic: parse → authorize → call service → map response.
2. A module exposes a small service interface; other modules call it, never its tables (exceptions: read-only reporting queries documented in DATABASE_DESIGN).
3. Every service function takes an explicit `workspaceId` (derived from the session by the guard, never from client input).
4. All writes of syncable entities go through one helper that also appends to the change log in the same transaction.
5. Zod schemas live in `packages/contracts` and generate/verify the OpenAPI document (ADR-004).

### 3.3 Repository layout (monorepo)

```
vitaliq/
  apps/web/            Next.js (UI + API)
  apps/android/        Kotlin app (Gradle)
  packages/contracts/  Zod schemas, OpenAPI generation, shared fixtures (JSON)
  docs/
  scripts/             ops scripts (backup, export verify) — documented, not app code
```
A monorepo keeps contracts, docs and both clients versioned together, which suits AI-assisted incremental work.

## 4. Integration architecture

- **Health sources** (Samsung SDK, Health Connect) are read **on the phone only** (no server-side vendor APIs). The Android app maps vendor types to the canonical domain model through per-source *mappers* and uploads normalized records with provenance.
- **Scale connector** implements a `ScaleConnector` interface (scan, connect, receive raw frames → decoded measurement → domain measurement). Protocol and algorithm are encapsulated per connector module (`doctor360`).
- **Food data**: server calls USDA FDC with a server-side API key (never shipped to clients); results are imported into the user's catalogue as `database`-sourced foods on explicit user action (not bulk mirrored).
- **Lab import** is a server workflow (validate → review → commit) with a versioned JSON schema; the user bridges to external AI manually.

## 5. Key data flows

### 5.1 Manual BP on Android (offline)
1. Compose form → ViewModel validates → Repository writes `bp_reading` + outbox op in one Room transaction.
2. UI observes Room; shows "pending".
3. SyncWorker runs (on connectivity/app open/manual): POST `/sync/push` batch of ops with `client_op_id`s.
4. Server validates, upserts idempotently, appends change-log rows, returns per-op results.
5. App marks ops done, applies server-assigned `version` and change-log `seq`, then GET `/sync/pull?cursor=` for others' changes.

### 5.2 Health Connect / Samsung ingestion
1. Worker/foreground sync reads changes since token/read-changes marker.
2. Mapper → canonical observation/domain record with `source`, `data_origin`, `external_id`, `dedupe_key`.
3. Local dedupe/priority resolution (pre-filter) then push as above; server enforces uniqueness on `(workspace_id, dedupe_key)`.
4. On success, persist the new token/marker (after server ack, not before).

### 5.3 Meal logging (web)
1. Search foods (own catalogue, then USDA on demand).
2. Choose portion; server computes nutrients, writes `meal_log_item` with snapshot JSON.
3. Response returns computed totals; summaries computed by queries.

### 5.4 Lab import
Prompt screen → (external AI) → paste JSON → `POST /lab-imports` (validate, store as `draft` batch, return normalized preview + warnings) → user edits via `PATCH` → `POST /lab-imports/{id}/commit` (transactional) → results visible.

## 6. Architecture decisions (summary; full ADRs in ARCHITECTURE_DECISIONS.md)

| ADR | Decision |
|---|---|
| 001 | Modular monolith in Next.js route handlers |
| 002 | PostgreSQL authoritative; Room is cache + outbox |
| 003 | Workspace-scoped ownership model |
| 004 | Contract-first REST with Zod → OpenAPI |
| 005 | Typed domain tables + one narrow observations table; no raw payload store |
| 006 | Client-generated UUIDv7 ids + idempotent push/pull sync with server change log |
| 007 | Immutable history via supersession and snapshots |
| 008 | Better Auth, owner-only, disabled registration |
| 009 | Scale algorithm runs on device; results versioned |
| 010 | USDA first; OFF on-demand; no bulk imports of share-alike data |
| 011 | No background workers in MVP |
| 012 | Monorepo |

## 7. Deployment view

Single Vercel project (production + preview), Neon project with `main` branch (production) and a `dev` branch; see DEPLOYMENT_AND_OPERATIONS.md.

## 8. Cross-cutting concerns

| Concern | Approach |
|---|---|
| Time | Instants in UTC (`timestamptz`) plus `tz_offset_minutes`, `tz_id`, derived `local_date`. |
| Units | Canonical units per metric in a catalogue; originals preserved. |
| IDs | UUIDv7 for syncable entities (client-generated); `sync_changes.seq` (bigserial) for sync ordering. |
| Errors | RFC 9457-style problem details (see API spec). |
| Logging | Structured, with request id; allow-list of fields; no body logging. |
| Config | Environment variables validated at boot with Zod. |
| Authorization | Session → user → workspace; single guard used by every route. |

## 9. Future AI/MCP boundary (design only)

A future read-only "health query" module can sit beside the existing modules, exposing scoped endpoints (`/api/v1/query/*`) with a separate token type and scopes (`read:measurements`, `read:labs`, …) and its own audit trail. An MCP server would be a thin adapter calling those endpoints. Nothing in the MVP depends on it; the normalized, provenance-rich schema is the enabler.
