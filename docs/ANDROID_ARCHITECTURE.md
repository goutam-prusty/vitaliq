# Android Architecture

Native Android app: Kotlin, Jetpack Compose, Room, Health Connect, Samsung Health Data SDK, BLE. It is the central **collection client**; PostgreSQL remains authoritative (ADR-002). Facts marked **Needs verification** must be checked against official docs at the relevant task. Versions are pinned at T-013.

## 1. Principles

1. Local-first writes: every user action writes Room + outbox in one transaction.
2. UI reads only from Room (single source for the UI), never from network responses directly.
3. Vendor SDK types never leak past the `integration` layer; domain models are vendor-neutral.
4. Scale protocol/algorithm isolated in a connector module.
5. No health data in logs, crash reports, or backups outside the app sandbox policy (see §11).
6. Missing = null in every model; UI renders "no data".

## 2. Module structure (Gradle modules)

```
apps/android/
  app/                    Application, navigation, DI wiring, WorkManager setup
  core/model/             Domain models (BloodPressureReading, GlucoseReading, Observation, BodyCompositionMeasurement, …), units, time helpers
  core/common/            Result types, dispatchers, UUIDv7 generator, clock abstraction
  core/database/          Room entities, DAOs, migrations, outbox
  core/network/           API client, DTOs, auth interceptor, problem-details parser
  core/sync/              Sync engine (push/pull), outbox processor, conflict handling, diagnostics
  core/datastore/         Preferences (units, sync state markers, onboarding)
  data/<feature>/         Repositories per domain (bp, glucose, body, activity, nutrition, labs-readonly, profile)
  integration/healthconnect/   HC permission, reads, change tokens, mappers
  integration/samsunghealth/   Samsung Data SDK wrapper, mappers
  integration/scale-api/       ScaleConnector interface + BleTransport abstraction
  integration/scale-doctor360/ Protocol decoder + owner algorithm (pending owner input)
  feature/dashboard, feature/bloodpressure, feature/glucose, feature/body, feature/nutrition, feature/settings, feature/syncstatus
```
Dependency rule: `feature → data → (database, network, model)`; `integration → model`; `core/sync → database, network`. `feature` modules never import `integration/*` directly; they use data-layer interfaces.

## 3. Architecture pattern

MVVM with unidirectional data flow: Compose screen ← `StateFlow<UiState>` ← ViewModel ← Repository (Room Flow). Events go up as intents. One-shot effects via a channel. Dependency injection: Hilt (recommended; Koin acceptable — pick at T-013).

## 4. Navigation and UI structure

Bottom navigation: **Today** (dashboard), **Log** (BP, glucose, meal, weigh-in), **Trends**, **Nutrition**, **More** (profile, devices, sync status, export hint, about). Details in UI_UX_SPECIFICATION. Compose Navigation with typed routes. Material 3 theming, dynamic color optional. Large tap targets for manual entry (used one-handed).

## 5. Room (local database)

### 5.1 Role
Cache of server state plus pending local changes. Not authoritative.

### 5.2 Entities (mirror server domain, trimmed)
`bp_reading`, `glucose_reading`, `observation`, `body_composition_measurement` + `body_composition_value`, `sleep_session` + `sleep_stage`, `exercise_session`, `food` + `food_nutrient` + `food_serving` (cache), `meal_log` + `meal_log_item`, `device`, `profile_version`, `profile`, plus infrastructure:

| Table | Purpose |
|---|---|
| `outbox_op` | `client_op_id`, `entity_type`, `entity_id`, `op`, `base_version`, `payload_json`, `created_at`, `attempt_count`, `next_attempt_at`, `status` (`pending`,`in_flight`,`done`,`dead`), `last_error` |
| `sync_state` | `client_id`, `pull_cursor`, `last_push_at`, `last_pull_at`, `last_success_at`, `last_error` |
| `source_state` | per source + data type: `permission_state`, `change_token`/marker, `last_success_at`, `last_error`, `coverage_start/end` |
| `conflict_item` | local edit vs server version awaiting user resolution |

Each syncable entity row carries `sync_status` (`pending`,`synced`,`conflict`,`dead`), `version` (server version known), `deleted_at`.

### 5.3 Rules
- Entity write + outbox insert = **one Room transaction**.
- Migrations are explicit (no destructive fallback in release builds); schema export committed; migration tests required.
- Timestamps as epoch millis UTC plus `tz_offset_minutes`, `tz_id`, `local_date` columns.
- Database protection: see §11.

## 6. Repositories and domain logic

Repository interface per domain exposes `Flow` reads, suspend writes. Writes: validate (shared validation rules mirror the API contract, bounds from contract fixtures) → compute client-derived fields (local_date, glucose canonical for offline display) → Room tx. Server-computed values replace local provisional values after sync ack.

Nutrition offline: food cache + search over cached foods; USDA search requires connectivity (online-only feature). Meal logging offline uses cached foods and computes provisional snapshots using the **same formula** (`per100g × grams / 100`, null stays null); server recomputes and its snapshot wins after sync, with a visible diff if the provisional snapshot differed.

## 7. Synchronization engine

Implements API_SPECIFICATION §9.

### 7.1 Triggers
App foreground, after any local write (debounced 5 s), connectivity regained, user "Sync now", periodic WorkManager job (every 6 h as best effort; not relied on for correctness).

### 7.2 Cycle
1. Ensure registered (`/sync/clients/register`) and authenticated.
2. **Push**: select `pending` ops by `created_at`, batch ≤ 200, send. Handle per-op results (applied/duplicate → `done`; conflict → `conflict_item`; rejected → `dead` with error; transport/5xx/429 → backoff).
3. **Pull**: loop `GET /sync/pull?cursor=` until `has_more=false`; apply in one transaction per page; persist cursor after commit.
4. Report diagnostics (`/sync/source-state`, counters).
Single-flight guarded by a mutex; WorkManager unique work name prevents concurrent cycles.

### 7.3 Backoff
Exponential with jitter: 5 s ×2 up to 15 min; reset after success. `Retry-After` honored.

### 7.4 Idempotency
`client_op_id` generated at op creation (UUIDv7) and persisted; resend of the same op reuses the id.

### 7.5 Conflict handling
Per API §9.5. Manual BP/glucose/meal edits: server version kept as main; local edit stored in `conflict_item`; Sync Status screen lists them with "Keep server / Apply mine as new edit".

### 7.6 Late-arriving data
Health source data may appear hours late; ingestion places records by measurement time; UI queries by `local_date`/instant ranges, not insertion order.

### 7.7 Token expiry and 401
401 → attempt refresh once; else mark `auth_required`, stop sync, keep collecting locally, show a persistent but non-blocking banner.

### 7.8 First install / reinstall
Reinstall: sign in → register new `client_id` → full pull by resource (paginated GETs) → set cursor. Pending local-only data is lost on uninstall (documented to user; outbox flush prompt recommended before uninstall is not possible, so keep sync frequent).

## 8. Health data integrations (read-only)

### 8.1 Source separation
Samsung Health Data SDK and Health Connect are independent `HealthSource` implementations behind one interface:

`HealthSource`: `availability()`, `permissionState(dataTypes)`, `requestPermissions(dataTypes)`, `readChanges(dataType, since) → ChangeBatch(records, deletedIds, newMarker)`, `backfill(dataType, range)`.

Mappers convert to domain records with provenance fields (`source`, `data_origin`, `external_id`, `external_updated_at`, `recording_method`).

### 8.2 Health Connect (verified facts, 2026-11-28)
- Read permissions per data type; extra permissions `READ_HEALTH_DATA_HISTORY` (data older than 30 days before first grant) and `READ_HEALTH_DATA_IN_BACKGROUND`.
- Default window: 30 days before first permission grant; reinstall resets it.
- Reads normally require foreground; background reads need the extra permission and feature availability check.
- Incremental sync via changes tokens (`getChangesToken` / `getChanges`); token expiry handling → re-backfill (expiry duration **Needs verification**).
- Health Connect availability depends on Android version/module install (Samsung page cites Android 9+); check via the client SDK status API at startup.
- Play Store publication requires a Health Connect permissions declaration/privacy policy (**Needs verification**; matters only if published; the owner may sideload a personal build — OD-03).

### 8.3 Samsung Health Data SDK (verified 2026-11-28)
- Requires Samsung Health 6.30.2+, Java 17+; data types per PLANNING_ANALYSIS V3; "read changes" gives changed points and deleted ids.
- Steps: aggregate only (daily totals, not raw samples).
- **Needs verification (gate T-021):** production-access/partner approval, developer mode for testing, behaviour on non-Samsung devices, distance/resting HR/HRV/respiratory rate/stress availability.
- Kotlin/Java 17 toolchain requirement may influence Gradle/AGP version choice.
- Samsung Health Sensor SDK (watch-side, Wear OS companion) is **out of scope**.

### 8.4 Permissions UX
Onboarding screen explains each data type and why; permissions requested per group; denial leaves the group "not connected" without blocking the app. Revocation detected at each sync (permission check) → `source_state.permission_state = revoked`, existing data retained, banner on Sync Status.

### 8.5 Backfill
First sync: Samsung SDK (if available) reads history as far as exposed; Health Connect reads up to 30 days (or full history if the history permission is granted). Backfill runs in chunks (e.g. 7 days), checkpointing coverage; interruption resumes from the last checkpoint.

### 8.6 Deduplication
Local pre-filter per INTEGRATION_SPECIFICATION §4 (priority rules, `data_origin` inspection) then server partial-unique enforcement on `dedupe_key`.

### 8.7 Heart-rate granularity
Per OD-11 default: aggregate into 5-minute buckets (min/avg/max) before upload.

## 9. Bluetooth smart scale

### 9.1 Interfaces (no code here; contract only)
- `ScaleConnector`: identity (manufacturer, model, protocol_version), `scan(filter)`, `connect(device)`, `measurements(): Flow<ScaleEvent>`, `disconnect()`.
- `ScaleEvent`: `Connecting`, `Connected`, `Measuring(liveWeightKg?)`, `Final(RawMeasurement)`, `Error(reason)`.
- `BodyCompositionCalculator` (per connector): `algorithmId`, `algorithmVersion`, `calculate(RawMeasurement, ProfileInputs) → CalculatedMetrics`.
- `BleTransport`: thin wrapper over Android BLE (GATT) so decoders are testable with recorded byte frames.

### 9.2 Flow
User opens "Weigh in" → permission check → scan/connect → user steps on scale → raw frames decoded → on stabilised final frame: fetch effective `profile_version` → run calculator → show results (marked estimate) → user confirms/discards (discard allowed; confirm default) → persist with provenance + outbox.

### 9.3 Provenance stored
Manufacturer/model, measured_at (device clock vs phone clock: phone time authoritative; scale timestamp stored if provided), source `doctor360_scale`, `algorithm_id/version`, `protocol_version`, `input_snapshot` (height, age at measurement, sex, impedance/raw inputs used, `profile_version_id`), method `bia_scale`.

### 9.4 Constraints
- BLE runtime permissions (`BLUETOOTH_SCAN`, `BLUETOOTH_CONNECT` on Android 12+; location permission behaviour on older versions) — **Needs verification** at T-024.
- Foreground, user-initiated sessions only in MVP; no background scanning.
- Handling: Bluetooth off, permission denied, scale not found (timeout 30 s), mid-measurement disconnect (discard partial), multiple people on one scale (out of scope; single profile).
- Golden test vectors (raw frames → expected results) are required from the owner (OD-04).

## 10. Background work

WorkManager for periodic sync and health-source reads where permitted. Treat as opportunistic. No foreground service in MVP (BLE sessions are foreground activity).

## 11. Security on device

| Concern | Approach |
|---|---|
| Auth token storage | Android Keystore-backed encryption (e.g. EncryptedSharedPreferences or DataStore + Tink — choose at T-013; confirm current recommended API **Needs verification**, the Jetpack Security library has deprecation notices). |
| Room encryption | Evaluate SQLCipher vs relying on file-based encryption (default on modern Android) — OD-08; default: rely on device encryption + `allowBackup=false` + app-private storage; revisit if device is rooted/shared. |
| Backups | `android:allowBackup="false"`; explicitly exclude DB and prefs from cloud backup/device transfer rules. |
| Network | HTTPS only; no cleartext; certificate pinning **not** in MVP (breakage risk); Network Security Config enforces TLS. |
| Screenshots | `FLAG_SECURE` optional setting for sensitive screens (off by default). |
| Logging | Release builds log no health values; Timber tree with redaction; no analytics SDKs; crash reporter (if any) configured to exclude data (OD-14). |
| Biometric lock | App-lock with biometrics/device credential — P2 (recommended). |

## 12. Build and tooling

Kotlin, Gradle version catalog, minSdk (OD-03, default 28), target latest stable at T-013, ktlint/detekt, unit tests (JUnit5 or JUnit4 + Turbine for Flows), instrumented tests for Room and UI, Hilt, Retrofit/OkHttp or Ktor client (pick at T-013), kotlinx.serialization. DTO generation from OpenAPI is optional (API §11).

## 13. Release

Personal use: signed debug/release APK installed manually or through internal testing; Play Store publication is a separate decision (privacy policy, Health Connect declaration, Samsung SDK terms) — OD-03.

## 14. Limitations summary

Samsung SDK access unverified; Health Connect 30-day default window; no background BLE; Samsung steps aggregate-only; metrics beyond verified lists marked unavailable.


## T-013 Foundation Implementation (2026-12-01)

- **Toolchain & SDK:** Gradle 8.11.1, AGP 8.7.3, Kotlin 2.0.21, JDK 21, `minSdk = 28`, `compileSdk = 36`, `targetSdk = 36`.
- **Modules:** `:app`, `:core:model`, `:core:common`, `:core:network`.
- **Libraries:** Jetpack Compose BOM `2024.11.00`, Material 3, Hilt `2.52`, Navigation Compose `2.8.4`, Retrofit `2.11.0`, OkHttp `4.12.0`, `kotlinx.serialization` `1.7.3`, DataStore Preferences `1.1.1`, Google Tink `1.15.0`.
- **Token Storage:** `TinkTokenStorage` encrypts serialized `AuthTokens` using Tink `AES256_GCM` AEAD with an Android Keystore-backed master key (`android-keystore://vitaliq_auth_master_key`) and stores the Base64 ciphertext in DataStore Preferences (`vitaliq_auth_prefs`), failing closed (clearing stored material) on key invalidation or corruption.
