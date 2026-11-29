# Database Design

PostgreSQL (Neon) via Drizzle ORM. This is a **proposal**: names and types are the contract for the first migration task (T-003), refinements require an ADR note. No migrations exist yet.

## 1. Conventions

| Topic | Rule |
|---|---|
| Table/column names | `snake_case`, plural tables. |
| Primary keys | `id uuid` (UUIDv7, client-generated for syncable entities, server-generated otherwise). |
| Ownership | Every user-owned table has `workspace_id uuid not null` referencing `workspaces(id)`; all unique constraints and indexes lead with `workspace_id`. |
| Timestamps | `created_at`, `updated_at` as `timestamptz`; measurement instants as `timestamptz` plus offset/tz fields (§3). |
| Soft delete | `deleted_at timestamptz null` on syncable entities (tombstone for sync); purge is a separate hard-delete operation. |
| Versioning | Syncable rows have `version int not null default 1` (optimistic concurrency); ordering for sync comes from `sync_changes` (§8). |
| Enumerations | `text` + `CHECK` constraint (easier migrations than PG enums). |
| Missing values | `NULL` means unknown. No default zeros for measured values. |
| Numerics | `numeric(precision, scale)` for stored measurements; avoid float for clinical values. |
| Row-level security | Optional defense in depth (OD-12). Primary enforcement is the application guard + `workspace_id` in every query. |

## 2. Entity overview

```
users ─┬─ workspace_members ─ workspaces ─┬─ profiles ─ profile_versions
       │                                  ├─ devices
accounts/sessions/verifications (Better Auth)
                                          ├─ data_sources
                                          ├─ observations ─ metric_definitions
                                          ├─ blood_pressure_readings
                                          ├─ glucose_readings
                                          ├─ body_composition_measurements ─ body_composition_values
                                          ├─ sleep_sessions ─ sleep_stages
                                          ├─ exercise_sessions
                                          ├─ foods ─ food_nutrients, food_servings
                                          ├─ recipes (P2) ─ recipe_ingredients
                                          ├─ meal_logs ─ meal_log_items
                                          ├─ lab_import_batches ─ lab_reports ─ lab_results
                                          ├─ sync_clients, sync_changes, idempotency_keys, http_idempotency_keys
                                          ├─ source_sync_state
                                          └─ audit_log
nutrient_definitions, metric_definitions, loinc_codes (global reference)
```

## 3. Time model

Every measurement with a wall-clock meaning stores:

| Column | Type | Meaning |
|---|---|---|
| `measured_at` (or `start_at`/`end_at`) | timestamptz | Absolute instant (UTC). |
| `tz_offset_minutes` | smallint | Offset from UTC at the time/place of measurement (e.g. 330). |
| `tz_id` | text null | IANA id if known (`Asia/Kolkata`). |
| `local_date` | date | Calendar date in that offset; used for daily grouping. Computed by the writer, validated by server = `(measured_at + offset)::date`. |

Reason: avoids re-deriving local days from the current timezone (travel), keeps late-arriving data correctly bucketed. Sleep sessions get `local_date` = date of wake-up (documented).

## 4. Core tables

### 4.1 Identity and tenancy

| Table | Key columns | Notes |
|---|---|---|
| `users`, `accounts`, `sessions`, `verifications` | Better Auth generated schema | Names/shape come from Better Auth CLI; do not hand-edit beyond additive fields. |
| `workspaces` | `id`, `name`, `created_at` | One row at launch. |
| `workspace_members` | `workspace_id`, `user_id`, `role` (`owner`) | PK `(workspace_id, user_id)`. Roles beyond owner not implemented. |

### 4.2 Profile

| Table | Columns | Constraints |
|---|---|---|
| `profiles` | `workspace_id` PK/FK, `timezone`, `display_glucose_unit` (`mg_dl`/`mmol_l`), `dietary_preferences` text[], `goals` jsonb (validated by Zod; goals only), `updated_at` | One per workspace. |
| `profile_versions` | `id`, `workspace_id`, `effective_from` date, `date_of_birth` date, `sex` (`female`/`male`/`other`/`unspecified`), `height_cm numeric(5,1)`, `created_at`, `superseded_by` | Append-only; latest by `effective_from`. Calculations pick the version in effect at `measured_at`. |

### 4.3 Provenance

| Table | Columns | Notes |
|---|---|---|
| `devices` | `id`, `workspace_id`, `kind` (`scale`,`bp_monitor`,`glucometer`,`watch`,`phone`,`other`), `manufacturer`, `model`, `serial_hint` null, `notes`, `retired_at` | Reused by records. Manual devices (BP monitor, glucometer) are created by the owner once. |
| `data_sources` | `id`, `workspace_id`, `source_type` (check list: `samsung_health`,`health_connect`,`doctor360_scale`,`manual_entry`,`food_database`,`user_food`,`lab_import`,`system`), `display_name` | Seeded per workspace. Records reference `source_id`. |

Common **provenance columns** repeated on measurement tables (no polymorphic provenance table, to keep queries simple):

| Column | Type | Meaning |
|---|---|---|
| `source_id` | uuid FK data_sources | Origin system. |
| `device_id` | uuid null FK devices | Physical device when known. |
| `data_origin` | text null | For HC/Samsung: originating app package or device id as reported (normalized string). |
| `external_id` | text null | Source-native id (HC `metadata.id`, Samsung data point uid). |
| `external_updated_at` | timestamptz null | Source's last-modified time if exposed. |
| `recording_method` | text null | `manual`, `automatic`, `actively_recorded`, `unknown` (HC vocabulary mapped). |
| `ingested_at` | timestamptz | When Vitaliq stored it. |
| `dedupe_key` | text null | Deterministic key (§7). |
| `client_id` | uuid null FK sync_clients | Which app instance created it. |

### 4.4 Observations (generic series)

`metric_definitions` (global): `code` PK (e.g. `steps`, `distance_m`, `floors`, `heart_rate_bpm`, `resting_heart_rate_bpm`, `hrv_rmssd_ms`, `spo2_pct`, `active_energy_kcal`, `weight_kg`, `waist_cm`, `hip_cm`, `water_ml`), `canonical_unit`, `kind` (`point`/`interval`/`daily_total`), `min_plausible`, `max_plausible`, `aggregation` (`sum`/`avg`/`latest`).

`observations`:

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `workspace_id` | uuid | |
| `metric_code` | text FK metric_definitions | |
| `value_numeric` | numeric(14,4) not null | Value in canonical unit. |
| `original_value`, `original_unit` | numeric / text | If a conversion happened. |
| `start_at`, `end_at` | timestamptz | `end_at = start_at` for point samples. |
| `tz_offset_minutes`, `tz_id`, `local_date` | | §3 |
| provenance columns | | §4.3 |
| `status` | text | `active`, `source_deleted`, `superseded` |
| `superseded_by` | uuid null | |
| `version`, `deleted_at`, `created_at`, `updated_at` | | |

Indexes: `(workspace_id, metric_code, start_at desc)`; `(workspace_id, metric_code, local_date)`; unique partial `(workspace_id, dedupe_key) WHERE dedupe_key IS NOT NULL AND deleted_at IS NULL`.
Check: `end_at >= start_at`.

High-frequency data (continuous heart-rate samples) can be large. MVP policy: store **per-sample heart rate only for the last N days or aggregated per 5-minute bucket** (OD-11; default: store 5-minute min/avg/max buckets as three observations `heart_rate_bpm` interval with `aggregation` meta, plus resting HR where available). This keeps size bounded (§12).

### 4.5 Blood pressure

`blood_pressure_readings`: `id`, `workspace_id`, `systolic_mmhg smallint not null`, `diastolic_mmhg smallint not null`, `pulse_bpm smallint null`, `measured_at`, tz fields, `arm` (`left`/`right`/`unknown`), `body_position` (`sitting`/`standing`/`lying`/`unknown`), `session_id uuid null`, `session_index smallint null`, `notes text`, provenance columns, `is_manual bool`, `status`, `superseded_by`, `version`, `deleted_at`, timestamps.
Checks: `systolic > diastolic`; hard sanity bounds (systolic 40–350, diastolic 20–250, pulse 20–300) — wider than UI warnings so imports never fail on real extremes.
Indexes: `(workspace_id, measured_at desc)`, `(workspace_id, session_id)`.

### 4.6 Glucose

`glucose_readings`: `id`, `workspace_id`, `original_value numeric(6,2) not null`, `original_unit` (`mg_dl`/`mmol_l`), `value_mg_dl numeric(6,2) not null` (canonical), `conversion_factor numeric(8,5)` (stored: 18.0156 when converted, 1 otherwise), `measured_at`, tz fields, `context` (`fasting`,`before_meal`,`after_meal`,`random`,`bedtime`,`other`), `minutes_after_meal smallint null`, `device_id`, `notes`, provenance columns, `status`, `superseded_by`, `version`, `deleted_at`, timestamps.
Checks: `minutes_after_meal` only when `context='after_meal'`; hard bounds 10–1500 mg/dL canonical.
Rounding rule: canonical is stored at 2 decimals; original is never rounded beyond what was entered.

### 4.7 Body composition (scale and other sources)

`body_composition_measurements` (one per weigh-in event): `id`, `workspace_id`, `measured_at`, tz fields, `device_id`, `source_id`, `method` (`bia_scale`,`manual`,`imported`), `is_estimate bool default true`, `algorithm_id text null` (e.g. `doctor360-calc`), `algorithm_version text null`, `protocol_version text null`, `input_snapshot jsonb not null` (height_cm, age_years, sex, impedance/raw inputs actually used, profile_version_id), `recalculated_from uuid null` (if produced by owner-initiated recalculation), provenance columns, status/version/sync fields.
`body_composition_values`: `measurement_id`, `workspace_id`, `metric_code` (check: `weight_kg`,`bmi`,`body_fat_pct`,`muscle_mass_kg`,`skeletal_muscle_pct`,`body_water_pct`,`bone_mass_kg`,`visceral_fat_level`,`bmr_kcal`,`protein_pct`, extensible via catalogue), `value_numeric numeric(8,3)`, `unit`, PK `(measurement_id, metric_code)`.
Reason for split: scale algorithms output variable metric sets; wide nullable columns would force migrations per metric. Raw impedance stays in `input_snapshot` (normalized provenance inputs; not a raw vendor payload).
Weight from Samsung/HC body composition is mapped to the same tables with `method='imported'`.

### 4.8 Sleep and exercise

`sleep_sessions`: `id`, `workspace_id`, `start_at`, `end_at`, tz fields, `local_date`, `total_sleep_minutes`, `awake_minutes`, `sleep_score smallint null` (only if verified available), provenance columns, dedupe/status/version fields. Check `end_at > start_at`.
`sleep_stages`: `session_id`, `workspace_id`, `stage` (`awake`,`light`,`deep`,`rem`,`unknown`), `start_at`, `end_at`. Index `(session_id, start_at)`.
`exercise_sessions`: `id`, `workspace_id`, `exercise_type text` (normalized vocabulary), `start_at`, `end_at`, tz fields, `duration_seconds`, `active_energy_kcal numeric null`, `distance_m numeric null`, `avg_heart_rate_bpm`, `max_heart_rate_bpm`, `title`, provenance, dedupe/status/version fields.

### 4.9 Nutrition

`nutrient_definitions` (global): `code` PK (`energy_kcal`, `protein_g`, …), `display_name`, `unit`, `sort_order`, `group` (`macro`/`mineral`/`vitamin`/`other`).

`foods`: `id`, `workspace_id` null (null = shared reference food, e.g. seeded; MVP uses workspace-owned rows only), `name`, `name_local` null, `category` (check list per brief), `brand` null, `barcode` null, `source_kind` (`database`,`recipe_calculated`,`label`,`user_estimated`), `source_ref` (e.g. `usda_fdc:171705`), `source_attribution` text, `verification_status` (`unverified`,`user_verified`,`source_verified`), `basis_grams numeric default 100` (always 100 for per-100 g), `is_recipe bool`, `version int`, `created_at`, `updated_at`, `archived_at`, sync fields.
`food_nutrients`: `food_id`, `nutrient_code`, `amount_per_100g numeric(12,4) not null`, PK `(food_id, nutrient_code)`. **A missing nutrient = no row** (never 0 placeholder). An explicit zero is a real zero.
`food_servings`: `id`, `food_id`, `label` ("1 katori", "1 roti"), `grams numeric(8,2) not null`, `is_default bool`.
`recipes` (P2): `food_id` PK/FK (a recipe is also a food), `yield_grams`, `servings`, `cooked_weight_factor`; `recipe_ingredients`: `recipe_id`, `ingredient_food_id`, `grams`, `sort_order`, `ingredient_snapshot jsonb`.
`meal_logs`: `id`, `workspace_id`, `meal_type` (`breakfast`,`lunch`,`dinner`,`snack`), `eaten_at`, tz fields, `local_date`, `notes`, sync fields.
`meal_log_items`: `id`, `meal_log_id`, `workspace_id`, `food_id` null (kept for reference; `ON DELETE SET NULL`), `food_name_snapshot`, `portion_grams numeric(8,2) not null`, `serving_label` null, `serving_count` null, `source_kind_snapshot`, `nutrients_snapshot jsonb not null` (map code → computed amount for this portion, only present nutrients), `per100g_snapshot jsonb not null`, `snapshot_taken_at`, `food_version int`. Indexes `(workspace_id, local_date)` via join on meal_logs; denormalize `local_date` and `meal_type` on items for fast daily sums.

Rule: editing a food never touches `meal_log_items`. A user may explicitly "re-log with current values" which creates a superseding item.

### 4.10 Laboratory

`lab_import_batches`: `id`, `workspace_id`, `schema_version text`, `status` (`draft`,`committed`,`discarded`), `payload_normalized jsonb` (normalized review state, **not** the raw LLM response; bounded size), `warnings jsonb`, `extractor_label text null` (user types "Claude", "Gemini" — informational), `created_at`, `committed_at`.
`lab_reports`: `id`, `workspace_id`, `batch_id`, `laboratory_name`, `report_date date`, `collection_date date null`, `reported_patient_name_matches bool null` (never store the patient name), `report_ref text null`, `notes`, `file_object_key text null` (P2), sync-free (web-only entity in MVP; still gets `version`/`deleted_at`).
`lab_results`: `id`, `workspace_id`, `report_id`, `original_test_name text not null`, `normalized_test_name text null` (owner-chosen grouping label), `loinc_code text null`, `loinc_mapping_confidence` (`none`,`low`,`medium`,`high`, `user_confirmed`), `value_numeric numeric null`, `value_text text null`, `comparator` (`<`,`<=`,`>`,`>=`,null), `original_unit text null`, `ref_low numeric null`, `ref_high numeric null`, `ref_text text null` (verbatim), `flag_reported text null` (as printed: H/L/Abnormal…), `page_number smallint null`, `extraction_confidence` (`high`,`medium`,`low`), `warnings jsonb`, `user_edited bool`, `occurrence_index int` (preserves duplicates), `status`, `superseded_by`, timestamps.
Check: at least one of `value_numeric` / `value_text` non-null.
`loinc_codes` (global, optional small seed or lazily filled): `code`, `long_common_name`, `component`, `system`, `property` — **only if licensing for redistribution is confirmed** (LOINC has its own license; **Needs verification**); otherwise store only the code string the owner confirms.

### 4.11 Sync and operations

| Table | Columns / purpose |
|---|---|
| `sync_clients` | `id` (client-generated uuid), `workspace_id`, `platform` (`android`,`web`), `label`, `app_version`, `last_seen_at`, `last_push_at`, `last_pull_cursor bigint`. |
| `sync_changes` | `seq bigserial PK`, `workspace_id`, `entity_type`, `entity_id`, `op` (`upsert`,`delete`), `entity_version int`, `changed_at`, `origin_client_id`. Appended in the same transaction as the entity write. Index `(workspace_id, seq)`. |
| `sync_compaction_horizons` | `workspace_id uuid PK` (FK `workspaces.id` ON DELETE CASCADE), `horizon_seq bigint not null default 0`, `compacted_at timestamptz not null default now()`, `last_pruned_count integer not null default 0`. Persistent record of the highest sequence boundary through which change history is guaranteed to have been pruned (ADR-018). |
| `idempotency_keys` | `workspace_id`, `client_id`, `client_op_id uuid`, `request_hash`, `response_status`, `response_body jsonb` (small), `created_at`; PK `(workspace_id, client_id, client_op_id)`; retained ≥ 30 days (OD-13). Strictly for sync operations. |
| `http_idempotency_keys` | `workspace_id uuid`, `key text`, `request_hash text`, `response_status smallint`, `response_body jsonb`, `created_at timestamptz`, `expires_at timestamptz`. PK `(workspace_id, key)`. FK `workspace_id` → `workspaces.id` (`ON DELETE CASCADE`). B-tree index on `expires_at`. CHECK constraint `http_idempotency_keys_state_check` enforcing consistent in-progress or completed states. Retained 30 days. Dedicated to non-sync HTTP creation endpoints (ADR-017). |
| `source_sync_state` | `workspace_id`, `client_id`, `source` (`samsung_health`,`health_connect`), `data_type`, `permission_state`, `change_token` (opaque text, device-local truth but mirrored for diagnostics), `last_success_at`, `last_error_code`, `last_error_at`, `coverage_start`, `coverage_end`. |
| `audit_log` | `id`, `workspace_id`, `actor_user_id`, `action` (`sign_in`,`sign_out`,`export`,`purge`,`import_commit`,`password_change`,`session_revoke`,`record_delete_bulk`), `target_type`, `target_id`, `ip_hash`, `user_agent_hash`, `at`, `metadata jsonb` (no health values). |

## 5. Relationships (key FKs)

- Every `workspace_id` → `workspaces.id` (`ON DELETE CASCADE` supports full purge, including `sync_compaction_horizons`).
- `*.device_id` → `devices.id` (`ON DELETE SET NULL`).
- `*.source_id` → `data_sources.id` (`ON DELETE RESTRICT`).
- `body_composition_values.measurement_id` → measurements (`CASCADE`).
- `meal_log_items.meal_log_id` → `meal_logs` (`CASCADE`); `food_id` → `foods` (`SET NULL`).
- `lab_results.report_id` → `lab_reports` (`CASCADE`).
- `superseded_by` self-references (no cascade; app-enforced single chain).

## 6. Index and constraint summary

| Table | Indexes / constraints |
|---|---|
| observations | PK; `(workspace_id, metric_code, start_at desc)`; `(workspace_id, metric_code, local_date)`; partial unique dedupe |
| blood_pressure_readings | `(workspace_id, measured_at desc)`; `(workspace_id, session_id)`; checks above |
| glucose_readings | `(workspace_id, measured_at desc)`; `(workspace_id, context, measured_at desc)` |
| body_composition_measurements | `(workspace_id, measured_at desc)` |
| sleep/exercise | `(workspace_id, start_at desc)`; partial unique dedupe |
| foods | `(workspace_id, lower(name))` trigram index later (pg_trgm, check Neon support — **Needs verification**); unique `(workspace_id, source_ref)` where not null |
| meal_log_items | `(workspace_id, local_date, meal_type)` |
| lab_results | `(workspace_id, loinc_code, report_id)`; `(workspace_id, normalized_test_name)` |
| sync_changes | `(workspace_id, seq)` |
| sync_compaction_horizons | PK `workspace_id` |
| all syncable | Ordering for sync comes from `sync_changes`; entity rows keep `version` only. |

## 7. Deduplication keys

Priority of dedupe key construction (first applicable):
1. `"{source}:{data_origin}:{external_id}"` when an external id exists (Health Connect `metadata.id`; Samsung data point id).
2. Else `sha256(workspace_id|metric|start|end|round(value,4)|source|data_origin)` truncated to 32 hex chars, prefixed `h1:`.
3. Cross-source duplicates (Samsung SDK vs Health Connect describing the same measurement) are resolved by **source priority** (INTEGRATION_SPECIFICATION §4), not by a shared key: the lower-priority source's record is stored with `status='superseded'`, `superseded_by` pointing to the preferred record, or not stored at all when the preferred exists (decided per metric; default: keep only the preferred).
Manual and scale records have no external id; their idempotency comes from client-generated UUIDs.

## 8. Change log and versions

- `sync_changes.seq` is a global monotonically increasing bigint. Because transactions can commit out of order, readers pull `seq > cursor` and tolerate gaps; to avoid skipping late-committing lower seqs, the pull endpoint only returns changes with `seq <= (min in-flight)`-safe horizon — simplest approach for single-user volume: **take an advisory lock per workspace when appending changes** (`pg_advisory_xact_lock(hash(workspace_id))`) so commits are serialized per workspace and `seq` order = commit order. Decision recorded in ADR-006.
- Entity `version` increments on each update; clients send `base_version` for updates.
- **Compaction horizon and 410 semantics (ADR-018)**:
  - Sequence numbers are global across all workspaces. A workspace's initial change may have a high sequence number due to prior activity in other workspaces. Never infer compaction from global sequence gaps or `MIN(sync_changes.seq)`.
  - The persistent source of truth for the compaction boundary is `sync_compaction_horizons.horizon_seq`. A missing row strictly means `horizon_seq = 0`.
  - Pull returns HTTP `410 Gone` with `{"action":"full_resync"}` **only** when `cursor < horizon_seq`. A cursor equal to or greater than the horizon is not expired. A cursor ahead of the workspace's latest change returns an empty page.
  - Compaction deletes pruned rows `WHERE workspace_id = $ws AND seq <= $pruneUpToSeq` and updates `sync_compaction_horizons` atomically within `pg_advisory_xact_lock(hashtext(workspace_id))`. The horizon must never decrease, and must not advance if no rows were deleted.
  - Pull endpoints must read `horizon_seq` and change rows from **one consistent PostgreSQL snapshot** (via a single statement/CTE or transaction snapshot) to prevent race conditions with concurrent compaction.

## 9. Historical integrity strategy

| Event | Handling |
|---|---|
| Scale algorithm updated | Old measurements keep `algorithm_version` and values. New measurements use the new version. An owner-initiated recalculation inserts **new** `body_composition_measurements` with `recalculated_from`, marks the old `superseded` only if the owner chooses "replace in charts"; both remain in export. |
| Food catalogue entry edited | `foods.version` increments; existing `meal_log_items` unchanged (snapshots). |
| Profile (height, DOB, sex) changed | New `profile_versions` row; measurements use `input_snapshot`; BMI displayed for a historical weight uses the height valid at that date. |
| Source reinterprets a measurement | Samsung/HC update to an existing external id: apply as `version+1` of the same record only if the owner has not edited it; record prior values in the `revisions` table for measurement edits: `entity_type`, `entity_id`, `version`, `changed_at`, `prior_values jsonb`, `reason` (`source_update`,`user_correction`). Included in export. |
| User corrects a manual entry | New version of the row plus `revisions` entry (small, user-initiated). |
| Delete | Soft delete (tombstone) syncs to clients; purge removes rows and `revisions`. |

Add table `revisions` (`id`, `workspace_id`, `entity_type`, `entity_id`, `version`, `prior_values jsonb`, `reason`, `changed_at`, `changed_by_client_id`).

## 10. Seed data

`metric_definitions`, `nutrient_definitions`, default `data_sources` per workspace, and the lab JSON schema versions (in code, not DB) are seeded by migration scripts; seed data is reference data only.

## 11. Migration considerations

- Drizzle Kit generates SQL migrations committed to the repo; applied by a controlled step (CI or manual) — never at request time.
- Backward-compatible (expand → migrate → contract) changes only, because Android clients in the field may lag the schema (contract versioning in API spec §3).
- Better Auth schema is generated by its CLI then reviewed; keep in a separate Drizzle schema file.
- Every migration task states its rollback path (forward fix preferred; Neon branch restore for disasters).
- Use a Neon branch for risky migrations; test on a branch cloned from production data only via synthetic data (no real health data in dev, see SECURITY §10).

## 12. Size estimate (rough, assumption)

Per year: heart rate buckets 288/day × 3 ≈ 315k rows; steps etc. daily ≈ 3k; sleep/stages ≈ 5k; BP/glucose ≈ 2k; meals ≈ 6k items; labs ≈ 300. Observations rows ≈ 100 bytes + index overhead ≈ 250–300 bytes → heart-rate dominated ≈ 90–100 MB/year. This fits ~1 GB Neon Free for several years but **heart-rate granularity is the main storage lever** (hence OD-11). Re-estimate after real sync tests.

## 13. Multi-user readiness

Adding users later means: more `workspace_members` rows and roles, invitations UI, per-user profile versions, optional RLS. No table redesign is needed because all ownership already flows through `workspace_id`.
