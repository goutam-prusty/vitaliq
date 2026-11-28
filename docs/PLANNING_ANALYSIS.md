# Planning Analysis (extra document)

Produced before writing the other documents, as required by the brief. Technical facts checked **2026-11-28** against official or primary pages where noted.

## 1. Verified technical facts (and what is still unverified)

| # | Fact | Source | Status |
|---|---|---|---|
| V1 | Samsung Health **Data SDK** is the current SDK; the older "Samsung Health SDK for Android" was deprecated 31 July 2025. | developer.samsung.com/health/android | Verified |
| V2 | Data SDK requires Samsung Health 6.30.2+ and Java 17+; page lists SDK v1.1.0. | developer.samsung.com/health/data/overview.html | Verified (version numbers may have moved; recheck at T-start) |
| V3 | Data SDK data types listed: blood glucose, blood oxygen, blood pressure, body composition, body temperature, energy score, exercise, floors climbed, heart rate, irregular heart rhythm notification, nutrition, skin temperature, sleep, sleep apnea, steps, water intake (plus goal/summary types). **Steps support Aggregate only** (no raw read). Energy score is read-only. | developer.samsung.com/health/data/guide/features/data-types.html | Verified |
| V4 | Data SDK supports "read changes" (changed data points and deleted IDs since a point) for most types, enabling incremental sync. | Samsung data-access guide | Verified |
| V5 | Data SDK access to production apps (Samsung approval/partner process, developer mode for testing) | Not found in checked pages | **Needs verification** (potentially a project blocker) |
| V6 | Data SDK exposes **resting heart rate, HRV, distance (standalone), respiratory rate, stress, sleep score** | Not in the type table above | **Not confirmed.** Do not promise. Sleep score is mentioned as non-insertable in the sleep row, which suggests it exists inside sleep data (**Needs verification**). |
| V7 | Samsung Health syncs data into Health Connect (since Samsung Health 6.22.5, Oct 2022); synced scope varies by Samsung Health version; Health Connect needs Android 9 (SDK 28)+ per Samsung's page. | developer.samsung.com blog | Verified (exact synced types: **Needs verification** on device) |
| V8 | Health Connect: by default an app can read only 30 days before first permission grant; `READ_HEALTH_DATA_HISTORY` lifts that; reinstalling resets the window; background reads need `READ_HEALTH_DATA_IN_BACKGROUND`; reads otherwise foreground-only. | developer.android.com Health Connect guides | Verified |
| V9 | Health Connect change tokens (`getChangesToken`/`getChanges`) are separate from the history window. Token expiry duration. | sahha.ai (secondary), Android docs | Expiry duration **Needs verification** in official docs; design must handle expired tokens by re-syncing. |
| V10 | Neon Free: 100 projects, 100 CU-hours/project/month, 1 GB storage/project, 5 GB egress, scale-to-zero after 5 min; exceeding limits suspends compute/blocks writes, no overage billing. Launch is pay-as-you-go ($0.106/CU-h, $0.35/GB-month). | neon.com FAQ pages (updated Nov 2026) | Verified; **one older page says 0.5 GB** → recheck before relying. Point-in-time restore window on Free: **Needs verification**. |
| V11 | Better Auth integrates with Drizzle via the separate `@better-auth/drizzle-adapter` package; Next.js handler via `toNextJsHandler`; docs show a v1.8 beta alongside stable. | better-auth.com docs | Verified; pin to stable, verify bearer/mobile-token plugin availability (**Needs verification**). |
| V12 | Vercel Hobby: free, **non-commercial personal use only**; cron jobs on Hobby limited to once per day with imprecise timing (docs also mention newer "Schedules" in beta with 15-min jitter). | vercel.com/docs | Verified; exact current Hobby limits **Needs verification** at deploy time. |
| V13 | USDA FoodData Central: CC0 public domain; free API key; 1,000 requests/hour/IP; attribution requested not required. | fdc.nal.usda.gov/api-guide | Verified |
| V14 | Open Food Facts: ODbL database license (attribution + share-alike), contents under DbCL, images CC BY-SA; custom User-Agent required; per-endpoint rate limits. | OFF docs/wiki | Verified |
| V15 | Indian Food Composition Tables (IFCT 2017, NIN) licensing | Not checked | **Needs verification**; do not import without written permission. |
| V16 | Android BLE APIs (permissions `BLUETOOTH_SCAN`/`BLUETOOTH_CONNECT` on Android 12+, foreground service constraints) | Not checked in this session | **Needs verification** against developer.android.com at BLE task start. |
| V17 | Next.js current stable major version, Drizzle ORM current version/migration tooling | Not checked | **Needs verification**; versions pinned at T-001. |

## 2. Missing product requirements (resolved provisionally)

| Gap | Provisional resolution | Tracked as |
|---|---|---|
| Which Android phone/wearable/Samsung Health version? | Assume recent Samsung phone and Galaxy Watch. | OD-02 |
| Android minimum SDK | API 28 (Health Connect floor per Samsung page) but Health Connect module is only used where available; recommend minSdk 28 unless owner device is newer. | OD-03 |
| Units/locale | Metric; India; Asia/Kolkata default timezone; glucose input mg/dL or mmol/L. | Confirmed by brief + assumption |
| Dashboard targets/ranges | Display only user-configured goals; no medical thresholds shown as diagnoses. Reference ranges only for labs (from the report). | PRD |
| Lab test catalogue | No prebuilt catalogue; tests created from imports with optional LOINC mapping. | PRD |
| Deletion semantics | Soft delete with tombstones for syncable records; "purge" hard-deletes. | DB doc |
| Single sign-in mechanism for Android | Better Auth session via bearer token (to verify) or app-specific refresh token. | OD-05 |
| Backup responsibility | Owner-run scheduled `pg_dump` to encrypted private storage plus Neon's own restore features. | OD-09 |
| Who can sign up | Registration disabled after the owner account exists. | ADR-008 |
| Recipes in MVP? | No: Phase 2. MVP nutrition = custom foods + USDA lookup + logging. | PRD |

## 3. Technical risks

| ID | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | Samsung Health Data SDK distribution/approval restrictions block real use. | Medium (unverified) | High | Verify first in a spike (T-021) before building around it; Health Connect fallback gives steps, HR, sleep, weight, BP, glucose, SpO2, exercise at minimum if Samsung syncs them. |
| R2 | Samsung↔Health Connect duplicates. | High | Medium | Per-metric source priority + dedupe keys + `data_origin` capture (see INTEGRATION_SPECIFICATION §4). |
| R3 | Health Connect 30-day window and background limits make history incomplete. | High | Medium | Request history permission; first sync is a backfill using Samsung SDK where available; UI shows "history coverage". |
| R4 | Doctor 360 protocol/algorithm not delivered or not reproducible. | Medium | Medium | Hardware tasks last; connector interface isolated; golden-vector tests supplied by owner. |
| R5 | BLE reliability on varied Android versions/OEM battery policies. | Medium | Medium | Foreground-only scale session (user-initiated measurement); no background BLE in MVP. |
| R6 | Neon cold starts (scale-to-zero) add latency to first request. | High | Low | Acceptable for single user; connection pooling; sync client tolerates 5–10 s first-request latency. |
| R7 | Free-tier policy changes (Neon, Vercel). | Medium | Medium | Portable stack (plain Postgres, standard Next.js); documented migration path; regular own backups. |
| R8 | Vercel Hobby cron limits (daily) conflict with desired scheduled jobs. | Low | Low | MVP needs few scheduled jobs; use daily cron or GitHub Actions scheduled workflow. |
| R9 | Sync conflicts and duplicates corrupt history. | Medium | High | Client-generated UUIDs, idempotency keys, server-authoritative versions, immutable device-sourced rows, sync test matrix. |
| R10 | Timezone errors (travel, DST-free India but source records in UTC/offsets). | Medium | Medium | Store instant + offset + tz id + local_date; test fixtures for travel. |
| R11 | Pasted lab JSON wrong or tampered (LLM hallucination). | High | High | Validation, review screen, confidence + warnings surfaced, no auto-import, original-value preservation. |
| R12 | OFF ODbL share-alike contamination of own catalogue. | Medium | Medium | Do not bulk-import OFF; on-demand barcode lookup; attribute; see OD-07. |
| R13 | Health data leaks via logs, error trackers, or AI coding tools. | Medium | High | Logging policy, redaction, no real data in dev prompts/tests; synthetic fixtures. |
| R14 | Better Auth API/plugin churn (v1.x → v1.8 beta). | Medium | Low | Pin stable versions; isolate behind an `auth` module. |

## 4. Database design risks

- **Over-generic EAV** would make queries slow and validation weak. Mitigation: typed tables for rich domains; one narrow `observations` table only for simple quantity series with a controlled `metric_code` catalogue.
- **JSONB sprawl** for nutrients. Mitigation: nutrient *definitions* table + typed rows for foods; JSONB used only for frozen snapshots on meal items.
- **Dedup keys** must be deterministic and stable across SDK versions. Mitigation: source-native ID when available, else hash of (workspace, metric, start, end, value, source) with explicit rules.
- **Sync change log growth**: bounded (single user) but needs compaction policy.

## 5. Security and privacy concerns

Publicly reachable login of a health database; brute force; token theft on phone; third-party AI exposure of lab PDFs; exports containing everything; logging leaks; backups unencrypted; Android local DB readable on rooted device; dependency vulnerabilities. Full treatment in `SECURITY_AND_PRIVACY.md`.

## 6. Synchronization challenges

Two writers (Android, web) plus device-sourced imports; late-arriving Samsung data; deleted source records; permission revoked mid-sync; clock skew on phone; offline edits to a record also edited on web. Resolved in `API_SPECIFICATION.md` §9 and `ANDROID_ARCHITECTURE.md` §7.

## 7. Overengineering watchlist (and decisions)

| Temptation | Decision |
|---|---|
| Separate API service | No. Next.js route handlers in a modular monolith (ADR-001). |
| Event sourcing / CQRS | No. Change log table only for sync. |
| Raw payload lake | No (brief forbids as default). |
| Message queue / workers | No for MVP. Synchronous request handling; daily cron only. |
| Kubernetes, Redis | No. |
| Full multi-user UX | No. Only `workspace_id` columns and membership table. |
| Real-time websockets | No. Pull-to-refresh and sync on open. |
| Analytics warehouse | No. SQL views/queries on Postgres. |
| Generic form-builder for metrics | No. |

## 8. Features postponed

Recipes, Indian curated catalogue, OFF barcode, original lab file retention, backup/restore UI, medication/supplements, water intake, waist/hip, journal/health events, charts annotations, sync diagnostics beyond a basic screen (basic screen is MVP), multi-user, MCP/AI.

## 9. Inconsistencies found in the brief (and handling)

| Brief statement | Tension | Handling |
|---|---|---|
| "Store normalized data rather than raw vendor payloads" and "Handle duplicates between Samsung and Health Connect" | Dedup often wants raw identifiers. | Store **normalized** records plus normalized provenance fields (`external_id`, `data_origin`, `external_updated_at`), not raw payloads. |
| "Offline-first for … smart scale and user-entered data" vs "Android is central collector" vs web also enters BP/glucose | Web entries are online-only. | Allowed: web writes go straight to API; Android pulls them. Documented in sync design. |
| "Backend: Next.js initially" and "Background processing: low-cost worker" | Vercel Hobby cron limits. | MVP has no required background jobs; sync is client-initiated; daily cron optional. |
| "Samsung Health SDK read-only" and SDK also supports write | Fine. | We request only read permissions. |
| Smart-scale metrics "calculated by the owner's algorithm" yet "estimates" | Not contradictory. | Labelled `is_estimate = true`, algorithm version stored. |
| "Do not claim compatibility without evidence" vs "Samsung SDK is primary" | Evidence incomplete (V5, V6). | First task for Samsung integration is a feasibility spike gating the rest. |
| Resting HR, HRV expected on dashboard | Not confirmed in Samsung SDK table. | Health Connect has `RestingHeartRateRecord`/HRV records per its data-types page (the types page lists permission families; exact record names **Needs verification**). Dashboard shows "unavailable" if absent. |

## 10. Decisions needing owner clarification

Consolidated list lives in `ARCHITECTURE_DECISIONS.md` §3 (OD-01 … OD-14).
