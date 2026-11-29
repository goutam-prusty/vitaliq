# API Specification

Contract-first REST. The OpenAPI 3.1 document is generated from Zod schemas in `packages/contracts` (ADR-004) and published at `/api/v1/openapi.json` (authenticated in production; committed copy in repo). This document defines conventions and the endpoint inventory; the OpenAPI file is the machine contract. Examples are illustrative.

## 1. Base and versioning

- Base path: `/api/v1`. Breaking changes → `/api/v2`; additive changes (new optional fields, new endpoints) stay in v1. Clients must ignore unknown response fields.
- Android sends `X-Client-Version` and `X-Client-Id` (UUID generated at install). Server may return `426 Upgrade Required` problem if the client is below a supported minimum.
- JSON only (`application/json; charset=utf-8`). Timestamps ISO 8601 UTC with `Z`; local context sent as separate fields.

## 2. Resource naming

Plural nouns, kebab-case: `/blood-pressure-readings`, `/glucose-readings`, `/observations`, `/body-composition-measurements`, `/sleep-sessions`, `/exercise-sessions`, `/foods`, `/meal-logs`, `/lab-imports`, `/lab-reports`, `/lab-results`, `/devices`, `/profile`, `/sync/*`, `/exports`, `/dashboard/*` (read models).

Sub-resources only when ownership is strict: `/meal-logs/{id}/items`, `/foods/{id}/servings`.

## 3. Authentication

| Client | Mechanism |
|---|---|
| Web | Better Auth cookie session (`HttpOnly`, `Secure`, `SameSite=Lax`), CSRF protection for state-changing cookie-auth requests (Origin check + token per Better Auth defaults). |
| Android | `Authorization: Bearer <token>` obtained from Android auth endpoints (OD-05). Implements 15-minute access tokens signed with HMAC-SHA256 (`BETTER_AUTH_SECRET`), 30-day rotating refresh tokens with token family reuse detection (stored hashed in `android_refresh_tokens`), and server-side revocation on logout/password change. Stored in Android Keystore-backed encrypted storage. (Better Auth `bearer()` plugin is also active for direct session bearer tokens). |

Auth endpoints (`/api/auth/*`) are handled by Better Auth (`/api/auth/sign-in/email`, `/api/auth/sign-out`, `/api/auth/get-session`, `/api/auth/ok`). Public sign-up is disabled server-side once the initial owner exists. Vitaliq-specific authentication and session endpoints:
- `POST /api/v1/auth/android/token`: Exchange owner credentials for short-lived access token + rotating refresh token.
- `POST /api/v1/auth/android/refresh`: Rotate refresh token and issue a new access token.
- `POST /api/v1/auth/android/revoke`: Revoke an Android refresh token family.
- `GET /api/v1/me/sessions`: List active web and mobile sessions for the authenticated user.
- `POST /api/v1/me/sessions/revoke`: Revoke a specific session or all other sessions.
- `POST /api/v1/me/password`: Update password and revoke all other active sessions and refresh token families.

## 4. Authorization

Every handler: resolve session → user → workspace via guard; reject with `401` (no/invalid session) or `403` (no membership). Workspace ID is **never** accepted from the request body/query. Cross-workspace access returns `404`, not `403`, for entity IDs to avoid existence leaks.

## 5. Request/response conventions

### 5.1 Envelope
Single resource: the object itself. Collections:
```json
{
  "data": [ { "...": "..." } ],
  "page": { "next_cursor": "opaque", "has_more": true }
}
```

### 5.2 Pagination
Cursor-based: `?limit=50&cursor=…` (max `limit` 200). Cursors are opaque, encode `(sort_key, id)`. Default order: newest first by measurement time unless endpoint states otherwise.

### 5.3 Filtering
`from`, `to` (ISO instants) or `local_date_from`, `local_date_to` (dates); `source`, `device_id`, `include_deleted=false`; resource-specific filters (e.g. `context=fasting`, `metric=steps`).

### 5.4 Errors (RFC 9457 problem details)
```json
{
  "type": "https://health.goutamprusty.com/problems/validation-error",
  "title": "Validation failed",
  "status": 422,
  "detail": "One or more fields are invalid.",
  "instance": "/api/v1/blood-pressure-readings",
  "request_id": "01JXYZ…",
  "errors": [ { "path": "systolic_mmhg", "code": "must_exceed_diastolic", "message": "Systolic must be greater than diastolic." } ]
}
```
Problem types: `validation-error` 422, `unauthenticated` 401, `forbidden` 403, `not-found` 404, `conflict` 409 (version conflict; includes current server version), `idempotency-mismatch` 422, `rate-limited` 429 (with `Retry-After`), `payload-too-large` 413, `upgrade-required` 426, `internal` 500. Messages must never echo health values from other records; field messages may reference the submitted field only.

### 5.5 Validation
Zod at the edge; unknown fields rejected (`strict`) on writes. Hard bounds (DB) are wider than soft warnings; soft warnings are returned as `warnings[]` in 2xx responses (not errors).

### 5.6 Idempotency
- Sync writes: each operation carries `client_op_id` (UUIDv7) tracked in the sync `idempotency_keys` table — see §9.
- Non-sync POSTs that create things (e.g. `/lab-imports`, `/exports`): optional `Idempotency-Key` header (string up to 255 characters). Handled via the dedicated `http_idempotency_keys` table and transactional advisory locks `pg_advisory_xact_lock(hashtext(workspace_id), hashtext(key))` (ADR-017):
  - Workspace scoping is derived strictly from server-side authentication context (`resolveAuthContext`); client-supplied workspace identifiers are never trusted.
  - Same key + same body replays the original cached HTTP status and response body with header `X-Idempotent-Replay: true`.
  - Same key + different body (or method/path) returns RFC 9457 `422 idempotency-mismatch`.
  - Concurrent requests presenting the same key are serialized by the advisory lock within a transaction so exactly one request executes creation and others replay the cached response.
  - Transaction rollback on service errors removes in-flight uncommitted keys, allowing clean retries.
  - Keys are retained for 30 days (`expires_at`); expired keys may be reused as fresh requests.
  - **Developer Guidance — Transaction Propagation**: Handlers performing database writes inside an idempotent route (`createRoute` with `idempotent: true`) must use the transaction context supplied via `ctx.tx` (e.g. `ctx.tx.insert(...)`) for all participating database writes. This is necessary to preserve atomicity between resource creation and idempotency response persistence: if an error occurs during handler execution or idempotency persistence, all writes roll back together cleanly.
- Entity creation with a client-supplied `id` (UUIDv7) is idempotent by design: `PUT /{resource}/{id}` creates or returns the existing equal record.

### 5.7 Concurrency
Updates require `base_version`; mismatch → `409` with `current` representation. `PATCH` for partial updates.

### 5.8 Rate limits (initial)
Sign-in: 5/min/IP and 10/hour/account. Import validate: 20/hour. General authenticated: 600/min. Implemented via PostgreSQL-backed atomic counter table `rate_limits` (OD-10) using upsert with atomic window reset (`CASE WHEN expires_at <= now() THEN 1 ELSE count + 1 END`), returning HTTP 429, RFC 9457 problem details, and `Retry-After` header.

## 6. Endpoint inventory (MVP)

### 6.0 Authentication and session management
| Method | Path | Notes |
|---|---|---|
| POST | `/api/auth/sign-in/email` | Better Auth web sign-in (email/password, rate-limited: 5/min/IP, 10/hr/account) |
| POST | `/api/auth/sign-out` | Better Auth web sign-out (revokes session cookie) |
| GET | `/api/auth/get-session` | Better Auth session introspection |
| POST | `/api/v1/auth/android/token` | Android sign-in (credentials → 15-min access token + 30-day refresh token, rate-limited) |
| POST | `/api/v1/auth/android/refresh` | Android token rotation (refresh token → new pair; invalidates prior family on reuse) |
| POST | `/api/v1/auth/android/revoke` | Android sign-out (revokes active refresh token family) |
| GET | `/api/v1/me/sessions` | List all active sessions with `is_current`, `device_name`, `created_at`, `expires_at` |
| POST | `/api/v1/me/sessions/revoke` | Revoke a specific session (`session_id`) or all other sessions (`revoke_others: true`) |
| POST | `/api/v1/me/password` | Change password, verifies current password, revokes other sessions and Android tokens |

### 6.1 Profile and devices
| Method | Path | Notes |
|---|---|---|
| GET | `/profile` | current profile + latest profile version |
| PATCH | `/profile` | preferences (timezone, units, dietary prefs, goals) |
| GET | `/profile/versions` | list |
| POST | `/profile/versions` | new version with `effective_from` (height, DOB, sex) |
| GET/POST/PATCH | `/devices`, `/devices/{id}` | owner-managed device list |

### 6.2 Blood pressure
| Method | Path | Description |
|---|---|---|
| GET | `/blood-pressure-readings` | Collection with keyset pagination (`limit`, `cursor`) and filters (`from`, `to`, `session_id`) |
| GET | `/blood-pressure-readings/{id}` | Read active reading by UUID |
| PUT | `/blood-pressure-readings/{id}` | Create (`201`) or idempotent replay (`200`). Differing payload returns `409 Conflict`. Soft-deleted returns `409`. Foreign ID returns `404`. |
| PATCH | `/blood-pressure-readings/{id}` | Update mutable fields requiring `base_version`. Stale version returns `409 Conflict`. Snapshots revision and appends sync change log. |
| DELETE | `/blood-pressure-readings/{id}` | Soft delete returning `204 No Content`. Sets `deleted_at`, increments version, appends delete sync change log. Repeated DELETE is idempotent `204`. |
| GET | `/blood-pressure-readings/summary?from&to&group=day\|session` | Computed averages across date range (`from` inclusive, `to` exclusive). `group=day` aggregates by `local_date`; `group=session` aggregates by non-null `session_id`. |

Example create / idempotent PUT:
```json
PUT /api/v1/blood-pressure-readings/0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001
{
  "systolic_mmhg": 128,
  "diastolic_mmhg": 82,
  "pulse_bpm": 71,
  "measured_at": "2026-11-28T02:35:00Z",
  "tz_offset_minutes": 330,
  "tz_id": "Asia/Kolkata",
  "local_date": "2026-11-28",
  "arm": "left",
  "body_position": "sitting",
  "device_id": "0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0099",
  "session_id": "0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0100",
  "session_index": 1,
  "notes": "after breakfast"
}
```
Response `201 Created` (or `200 OK` on identical replay):
```json
{
  "id": "0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001",
  "version": 1,
  "systolic_mmhg": 128,
  "diastolic_mmhg": 82,
  "pulse_bpm": 71,
  "map_mmhg": 97.33,
  "pulse_pressure_mmhg": 46,
  "arm": "left",
  "body_position": "sitting",
  "session_id": "0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0100",
  "session_index": 1,
  "is_manual": true,
  "measured_at": "2026-11-28T02:35:00.000Z",
  "tz_offset_minutes": 330,
  "tz_id": "Asia/Kolkata",
  "local_date": "2026-11-28",
  "status": "active",
  "source": { "id": "...", "kind": "manual_entry", "name": "Manual Entry" },
  "device": { "id": "0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0099", "manufacturer": "Omron", "model": "Evolv" },
  "warnings": [],
  "notes": "after breakfast",
  "created_at": "2026-11-28T02:36:00.000Z",
  "updated_at": "2026-11-28T02:36:00.000Z"
}
```

Soft Warnings (FR-BP-3):
Non-blocking validation warnings returned in `warnings: string[]`:
- Systolic below 50 mmHg or above 300 mmHg.
- Diastolic below 30 mmHg or above 200 mmHg.
- Pulse above 250 bpm.

### 6.3 Glucose
| Method | Path | Description |
|---|---|---|
| GET | `/glucose-readings` | Collection with keyset pagination (`limit`, `cursor`) and filters (`from`, `to`, `context`) |
| GET | `/glucose-readings/{id}` | Read active reading by UUID |
| PUT | `/glucose-readings/{id}` | Create (`201`) or idempotent replay (`200`). Differing payload returns `409 Conflict`. Soft-deleted returns `409`. Foreign ID returns `404`. |
| PATCH | `/glucose-readings/{id}` | Update mutable fields requiring `base_version`. Recomputes `value_mg_dl`. Snapshots revision and appends sync change log. |
| DELETE | `/glucose-readings/{id}` | Soft delete returning `204 No Content`. Sets `deleted_at`, increments version, appends delete sync change log. Repeated DELETE is idempotent `204`. |

Create / idempotent PUT body: `original_value`, `original_unit` (`mg_dl` | `mmol_l`), `measured_at`, `tz_offset_minutes`, `tz_id`, `local_date`, `context` (`fasting` | `before_meal` | `after_meal` | `random` | `bedtime` | `other`), `minutes_after_meal?` (permitted only when `context === 'after_meal'`), `value_mg_dl?`, `device_id?`, `notes?`.

Canonical Conversion and Hard Sanity:
- Conversion factor: `18.0156` for `original_unit: 'mmol_l'`, `1.0` for `'mg_dl'`.
- Canonical value stored at 2 decimal places (standard half-up rounding). Example: `5.6 mmol/l` converts to `100.89 mg/dL` (satisfying `100.9 ±0.05 mg/dL`).
- Client-supplied `value_mg_dl`, if present, must match server conversion within `0.05 mg/dL` or return `422 Unprocessable Entity`.
- Hard canonical sanity bounds: `10 <= value_mg_dl <= 1500`. Values outside this range are rejected with `422 Unprocessable Entity`.
- `warnings`: always `[]` (no unapproved speculative clinical warning thresholds).

### 6.4 Observations and Metric Catalogue
| Method | Path | Notes |
|---|---|---|
| GET | `/metrics` | Seeded global metric catalogue returning `data: [{ code, canonical_unit, kind, min_plausible, max_plausible, aggregation }]`. Workspace-independent. |
| POST | `/observations/batch` | Ingest up to 500 observation items. Deterministic dedupe key construction: `{source}:{data_origin}:{external_id}` when external ID exists, else SHA-256 (`h1:` prefix). Concurrency-safe deduplication via unique partial index `(workspace_id, dedupe_key)`. Returns `{ inserted_count, duplicate_count, results: [{ id, dedupe_key, status: 'applied' \| 'duplicate' }] }`. |
| GET | `/observations?metric={code}&from&to&group={interval}` | Query observations. Default `group=none` returns raw observations with keyset pagination (`data: [...]`, `page: { next_cursor, has_more }`). `group` ∈ `hour\|day\|week\|month` aggregates using metric rule (`sum`, `avg`, or `latest`) returning `{ metric, unit, aggregation, group, data: [{ bucket, value, count }] }`. Missing buckets are **absent**, never zero-filled. |

### 6.5 Body composition
`/body-composition-measurements` (GET list, PUT by id, GET by id, DELETE by id):
- Supported body composition metrics (10 codes): `weight_kg` (kg), `bmi` (kg_m2), `body_fat_pct` (percent), `muscle_mass_kg` (kg), `skeletal_muscle_pct` (percent), `body_water_pct` (percent), `bone_mass_kg` (kg), `visceral_fat_level` (level), `bmr_kcal` (kcal), `protein_pct` (percent).
- Keyset-paginated collection (`GET /body-composition-measurements`) with filters: `method`, `is_estimate`, `from`, `to`, `cursor`, `limit`.
- PUT by ID create/replay semantics: identical payload returns `200 OK` (replay); differing payload on existing active ID returns `409 Conflict`.
- When `method = bia_scale`, algorithm metadata (`algorithm_id`, `algorithm_version`, `protocol_version`) and non-empty `input_snapshot` are strictly required (returns 422 if omitted). For `method = manual` or `imported`, snapshot is optional and algorithm fields are nullable.
- DELETE by ID soft-deletes the record (`deleted_at` timestamp set, status preserved) and appends a tombstone entry to `sync_changes` (`op = delete`).

### 6.6 Sleep and exercise
#### Sleep sessions (`/sleep-sessions`)
- GET collection with keyset pagination (`limit`, `cursor`, `page: { next_cursor, has_more }`) and filters: `from`, `to`, `local_date`.
- PUT by ID for create/replay semantics. Requires `start_at`, `end_at` (`end_at > start_at`), `tz_offset_minutes`, `tz_id`, `local_date` (wake-up calendar date `(end_at + tz_offset_minutes)::date`), `total_sleep_minutes`, `awake_minutes`, optional `sleep_score` (0-100), and optional embedded `stages: [{ stage, start_at, end_at }]`.
- Stages validation: stage enum ∈ `awake|light|deep|rem|unknown`, stage `end_at > start_at`, and stages must lie within parent session boundaries (`start_at >= session.start_at`, `end_at <= session.end_at`).
- Atomic transactions: parent session and embedded stages are written or rolled back together.
- GET by ID returns full session representation with embedded stages sorted deterministically by `start_at ASC`.
- DELETE by ID performs soft delete returning `204 No Content` and records tombstone sync change.

#### Exercise sessions (`/exercise-sessions`)
- GET collection with keyset pagination and filters: `exercise_type`, `from`, `to`, `cursor`, `limit`.
- PUT by ID for create/replay semantics. Requires `exercise_type`, `start_at`, `end_at` (`end_at >= start_at`), `tz_offset_minutes`, `tz_id`, `local_date`, `duration_seconds`.
- Null-preservation: nullable metrics (`active_energy_kcal`, `distance_m`, `avg_heart_rate_bpm`, `max_heart_rate_bpm`) remain `null` when not tracked; null values are **never** converted to zero.
- Replay: identical payload returns `200 OK`; differing payload returns `409 Conflict`.
- DELETE by ID performs soft delete returning `204 No Content` and records tombstone sync change.

### 6.7 Nutrition
| Method | Path | Notes |
|---|---|---|
| GET | `/foods?q=&category=&source_kind=` | own catalogue |
| POST/PUT/PATCH/DELETE | `/foods`, `/foods/{id}` | user foods; nutrients map `{ "protein_g": 20.1 }` (absent key = unknown) |
| GET | `/foods/{id}/servings`, POST | serving definitions |
| GET | `/food-sources/usda/search?q=` | proxy to USDA FDC; returns candidate foods (not saved) |
| POST | `/food-sources/usda/import` | `{ fdc_id }` → creates a `database` food with attribution |
| PUT | `/meal-logs/{id}` | create/replace with items: `{food_id, portion_grams | serving_id+count}`; server computes + snapshots |
| GET | `/meal-logs?local_date_from&local_date_to` | includes items and computed per-item/total nutrients with `incomplete_nutrients[]` |
| DELETE | `/meal-logs/{id}` | soft |
| GET | `/nutrition/summary?from&to&group=day` | totals, per-meal-type, `incomplete` markers |

Example item computation response:
```json
{ "food_name": "Paneer", "portion_grams": 150,
  "nutrients": { "protein_g": 30.0, "energy_kcal": 396 },
  "unknown_nutrients": ["calcium_mg","iron_mg"],
  "source_kind": "label" }
```

### 6.8 Laboratory
| Method | Path | Notes |
|---|---|---|
| GET | `/lab-imports/schema` | current JSON Schema (versioned) |
| GET | `/lab-imports/prompt?schema_version=1` | prompt text generated server-side |
| POST | `/lab-imports` | body `{ "schema_version": "1", "payload": { … } }` → validates, creates `draft` batch, returns normalized preview, `errors`/`warnings`, `suspicious[]` |
| GET | `/lab-imports/{id}` | draft state |
| PATCH | `/lab-imports/{id}` | edit rows (values, units, names, exclusions) |
| POST | `/lab-imports/{id}/commit` | transactional; requires `{ "confirm": true }` |
| DELETE | `/lab-imports/{id}` | discard draft |
| GET | `/lab-reports`, `/lab-reports/{id}` | |
| GET | `/lab-results?loinc=&name=&from&to` | trend queries |
| PATCH | `/lab-results/{id}` | correction via supersession |

Maximum payload 1 MB (413 otherwise). Pasted JSON is parsed server-side only.

### 6.9 Dashboard read models
`GET /dashboard/overview?from&to` returns latest values per metric (value, unit, measured_at, source, `is_estimate`), series for trend cards (downsampled), and `availability` flags per metric (`available`, `no_data`, `permission_revoked`, `unsupported`). Reasons for a server read-model: one round-trip for the web, consistent BMI logic.

### 6.10 Sync (see §9)
`POST /sync/push`, `GET /sync/pull`, `POST /sync/clients/register`, `GET /sync/status`, `POST /sync/source-state`.

### 6.11 Data management
| Method | Path | Notes |
|---|---|---|
| POST | `/exports` | start export (synchronous build for MVP volumes; returns download URL or streams ZIP) |
| GET | `/exports/{id}` | |
| POST | `/data/purge` | body `{ "confirm_text": "DELETE ALL MY DATA" }`; audit-logged; requires recent re-authentication |
| GET | `/audit-log?limit=` | owner-visible security events |
| GET | `/health` | unauthenticated liveness `{status:"ok"}` (no DB detail) |

## 7. Response conventions for measurements

Always include: `id`, `version`, `source` (`{type, display_name}`), `device` (nullable), `measured_at`, tz fields, `is_estimate` where relevant, `status`. Soft-deleted records appear only with `include_deleted=true` and in sync pulls as tombstones.

## 8. Calculated values

Backend-authoritative: glucose canonical conversion, nutrition portion calculations/summaries, BP session averages, BMI display. Android may compute for offline display but treats server results as final after sync (recalculation stability is protected by snapshots).

## 9. Synchronization protocol

### 9.1 Principles
- Server authoritative; client keeps an outbox.
- All ops idempotent by `(client_id, client_op_id)`.
- Pull is cursor-based on `sync_changes.seq`.
- Device-sourced records (Samsung, HC, scale) are **append-only** from the client's perspective; the client can only create or soft-delete them. Manual entries can be edited from either client.

### 9.2 Register
`POST /sync/clients/register` `{ client_id, platform:"android", label, app_version }` → `{ server_time, min_supported_version }`.

### 9.3 Push
```json
POST /api/v1/sync/push
{
  "client_id": "…",
  "ops": [
    { "client_op_id": "…", "entity_type": "blood_pressure_reading", "entity_id": "…",
      "op": "upsert", "base_version": null, "client_created_at": "2026-11-28T02:35:01Z",
      "data": { "...": "same fields as the REST body" } },
    { "client_op_id": "…", "entity_type": "glucose_reading", "entity_id": "…",
      "op": "delete", "base_version": 2 }
  ]
}
```
Rules: max 200 ops/request; processed **in order** within one request, each in its own savepoint so one failure does not abort the rest; unknown `entity_type` → op `rejected`.
Response:
```json
{
  "results": [
    { "client_op_id": "…", "status": "applied", "entity_version": 1, "seq": 10231 },
    { "client_op_id": "…", "status": "duplicate", "entity_version": 1, "seq": 10231 },
    { "client_op_id": "…", "status": "conflict", "current": { "...": "server record" } },
    { "client_op_id": "…", "status": "rejected", "problem": { "type": "…validation-error", "errors": [ ] } }
  ],
  "server_time": "…"
}
```
Client behaviour: `applied`/`duplicate` → remove from outbox; `conflict` → apply conflict policy (§9.5); `rejected` → move to **dead-letter** with the error and show in diagnostics (never silently dropped, never retried unchanged); transport/5xx/429 → retry with exponential backoff and jitter (base 5 s, ×2, cap 15 min).

### 9.4 Pull
`GET /sync/pull?cursor=<seq>&limit=500&entity_types=…` → 
```json
{ "changes": [ { "seq": 10240, "entity_type": "blood_pressure_reading", "entity_id": "…", "op": "upsert", "version": 3, "data": { } },
               { "seq": 10241, "entity_type": "glucose_reading", "entity_id": "…", "op": "delete", "version": 4 } ],
  "next_cursor": 10241, "has_more": false }
```
Client applies changes in `seq` order in one Room transaction, then stores `next_cursor`. Own changes echo back and are applied idempotently (version compare).

**Compaction horizon and 410 evaluation rules (ADR-018)**:
- Persistent horizon: Evaluated against `sync_compaction_horizons.horizon_seq` for the authenticated workspace. A missing horizon row strictly means `horizon_seq = 0`.
- 410 condition: Server returns HTTP `410 Gone` with `{ "action": "full_resync" }` **only** when `cursor < horizon_seq`. When 410 is received, the client runs a full pull by resource (paginated GETs) and resets its cursor to the latest server cursor.
- Valid cursors: A cursor equal to or greater than `horizon_seq` is never expired. A cursor ahead of the workspace's latest change remains valid and returns an empty changes page (`{ "changes": [], "next_cursor": cursor, "has_more": false }`).
- No gap inference: Because `seq` is global across all workspaces, compaction must never be inferred from global sequence gaps or `MIN(sync_changes.seq)`. Fresh workspaces with changes starting at high sequence numbers never return 410 to new clients with `cursor = 0`.
- Snapshot-consistent pull: Pull operations must evaluate `horizon_seq` and fetch `sync_changes` rows from **one consistent PostgreSQL snapshot** (using a single SQL query / CTE or an explicit transaction snapshot). Executing separate, non-transactional `READ COMMITTED` queries is strictly prohibited to prevent race conditions with concurrent compaction.
- Filtered pulls: Android clients maintaining a single unified `pull_cursor` must omit `entity_types` during regular sync cycles to prevent skipping interleaved changes of other entity types. Filtering by `entity_types` is reserved for diagnostic inspection.

### 9.5 Conflict policy per record class
| Class | Policy |
|---|---|
| Manual BP/glucose/meal logs edited on two clients | Version check. On conflict the client keeps the server version as the main record and presents the user's local edit as a pending "your change differs" item (manual resolve); no silent last-write-wins for health values. |
| Device-sourced (scale, Samsung, HC) | No client edits; creates are idempotent (UUID/dedupe key); deletes win; server `source_deleted` marks come from client reports. |
| Foods | Last-writer-wins on non-nutrient fields; nutrient edits version-checked. |
| Lab data | Web-only in MVP; no sync conflict. |
| Profile | Versioned append-only; no conflict. |

### 9.6 Late-arriving records
Accepted at any time; ordering is by measurement time. Dashboard queries never depend on arrival order. A record older than any previously summarised range just appears.

### 9.7 Timezone correctness
Client sends instant + offset + tz id + local_date computed from the device/entered timezone at measurement time. Server verifies local_date consistency; mismatch → 422.

### 9.8 Permission changes and source state
`POST /sync/source-state` reports `{source, data_type, permission_state, last_success_at, last_error_code}` so the server-side diagnostics screen reflects the phone. Revoked permission never deletes data.

### 9.9 Diagnostics
`GET /sync/status` → per client: last push/pull times, cursor, counts of applied/duplicate/rejected in last 7 days, dead-letter count (reported by client at push time via an optional `diagnostics` field).

## 10. Webhooks
None in MVP.

## 11. OpenAPI strategy

1. Zod schemas in `packages/contracts` are the single source for request/response shapes (including `PUT` bodies used by sync `data`).
2. A script generates `openapi.json` (library choice, e.g. `zod-to-openapi`, is a T-002 decision; **Needs verification** of Zod v4 compatibility).
3. CI fails if the committed `openapi.json` is stale.
4. Android uses the OpenAPI document to generate Kotlin DTOs (generator choice made at T-013; hand-written DTOs verified by contract tests are an acceptable alternative).
5. Shared JSON fixtures in `packages/contracts/fixtures` are used by backend tests and Android tests to prove both sides agree.
