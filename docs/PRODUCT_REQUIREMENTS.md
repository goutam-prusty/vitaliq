# Product Requirements

Legend: **[C]** confirmed by owner brief, **[A]** assumption pending approval. Tiers: **MVP**, **P2** (Phase 2), **F** (Future). Requirement IDs are stable; reference them in tasks and tests.

## 1. Users and roles

One role: **Owner**, authenticated. No anonymous access to any health data endpoint.

## 2. Functional requirements

### 2.1 Authentication and access (FR-AUTH)

| ID | Requirement | Tier |
|---|---|---|
| FR-AUTH-1 | Owner signs in with email + password on web; Android obtains an authenticated session/token. [A] | MVP |
| FR-AUTH-2 | Public self-registration is disabled once the owner account exists. [A] | MVP |
| FR-AUTH-3 | Every health-data endpoint verifies session and workspace ownership. [C] | MVP |
| FR-AUTH-4 | Sessions can be listed and revoked; password change revokes other sessions. [A] | MVP |
| FR-AUTH-5 | Rate limiting on sign-in and import endpoints. [C: "rate limiting"] | MVP |
| FR-AUTH-6 | Second factor (TOTP or passkey). [A] | P2 (recommended early; see OD-05) |

### 2.2 Dashboard (FR-DASH)

| ID | Requirement | Tier |
|---|---|---|
| FR-DASH-1 | Overview cards: latest weight, BMI, body fat %, available body-composition metrics. | MVP |
| FR-DASH-2 | Trends: BP, glucose, resting HR, heart rate, steps, sleep duration, weight. | MVP |
| FR-DASH-3 | Also (when data exists): HRV, distance, floors, sleep stages, exercise duration/calories, SpO2. | MVP (render-if-present) |
| FR-DASH-4 | Date range filter (7/30/90/365 days, custom) and "compare with previous period". | MVP |
| FR-DASH-5 | Missing data rendered as gaps with "no data" labels; never as zero. [C] | MVP |
| FR-DASH-6 | Each card shows source and last-updated time. | MVP |
| FR-DASH-7 | BMI is computed from weight and the height valid at that time; labelled as calculated. | MVP |

### 2.3 Samsung Health and Health Connect (FR-SH)

| ID | Requirement | Tier |
|---|---|---|
| FR-SH-1 | Read-only integration via Samsung Health Data SDK where a verified access path exists. [C] | MVP (gated by T-021 spike) |
| FR-SH-2 | Read via Health Connect as a separate source. [C] | MVP |
| FR-SH-3 | Initial MVP metric set: steps, exercise sessions, heart rate, sleep sessions/stages, weight/body composition (when present), SpO2, BP, glucose (if recorded in those apps), floors, distance (Health Connect). Other metrics only after verification. | MVP |
| FR-SH-4 | Each stored record keeps source, data origin (app/package or device), external ID if any, sync timestamp. | MVP |
| FR-SH-5 | Duplicate prevention across Samsung SDK and Health Connect per metric priority rules. | MVP |
| FR-SH-6 | Incremental sync using change tokens/read-changes; deletions in source mark records as source-deleted (not silently removed). | MVP |
| FR-SH-7 | Permission revocation and partial history handled with visible status per data type. | MVP |
| FR-SH-8 | Retry with backoff on SDK/API errors; error visible in sync diagnostics. | MVP |
| FR-SH-9 | Stress, respiratory rate, sleep score, energy score, IHRN, sleep apnea, skin/body temperature, water intake. | P2 (verify first) |

### 2.4 Smart scale: Doctor 360 (FR-SCALE)

| ID | Requirement | Tier |
|---|---|---|
| FR-SCALE-1 | Android connects to the scale over BLE, receives packets, decodes via owner-supplied protocol. [C] | MVP (hardware-gated) |
| FR-SCALE-2 | Runs owner-supplied algorithm; shows results; persists locally first; syncs later. [C] | MVP |
| FR-SCALE-3 | Provenance per measurement: manufacturer/model, timestamp, source, algorithm version, protocol version, profile inputs used, method. [C] | MVP |
| FR-SCALE-4 | Past measurements never change when the algorithm changes; recomputation creates a new versioned result, user-initiated. [C] | MVP |
| FR-SCALE-5 | Connector interface so another scale can be added without changing the domain model. [C] | MVP (interface), other scales F |
| FR-SCALE-6 | Body composition from scale labelled `estimate`. [C] | MVP |

### 2.5 Blood pressure (FR-BP)

| ID | Requirement | Tier |
|---|---|---|
| FR-BP-1 | Manual entry on Android (offline) and web: systolic, diastolic, optional pulse, timestamp, arm, position, device, notes, optional session ID. [C] | MVP |
| FR-BP-2 | Every reading stored individually; averages are computed at read time only. [C] | MVP |
| FR-BP-3 | Validation: systolic > diastolic; plausible ranges (soft warnings, not blocks) e.g. 50–300 / 30–200 mmHg; pulse 20–250. [A] | MVP |
| FR-BP-4 | Session grouping: readings sharing `session_id` can be viewed together with computed average. | MVP |
| FR-BP-5 | Edit/delete via supersession and soft delete. | MVP |

### 2.6 Blood glucose (FR-GLU)

| ID | Requirement | Tier |
|---|---|---|
| FR-GLU-1 | Manual entry: value, original unit (mg/dL or mmol/L), timestamp, context, minutes after meal, device, notes. [C] | MVP |
| FR-GLU-2 | Store original value + unit and canonical mg/dL value (conversion factor 18.0156 documented; stored with enough precision). [C] | MVP |
| FR-GLU-3 | Contexts: fasting, before_meal, after_meal, random, bedtime, other. | MVP |
| FR-GLU-4 | Chart in user-preferred display unit without altering stored values. | MVP |

### 2.7 Nutrition and food (FR-NUT)

| ID | Requirement | Tier |
|---|---|---|
| FR-NUT-1 | Food catalogue with per-100 g nutrient data (nullable; missing ≠ 0), serving sizes with gram weights, source and verification status. | MVP |
| FR-NUT-2 | User-created foods and custom meals with user-estimated values (flagged `user_estimated`). | MVP |
| FR-NUT-3 | Search/import from USDA FoodData Central (CC0) as a "database" source. | MVP |
| FR-NUT-4 | Meal logging by category: breakfast, lunch, dinner, snacks; portion in grams or serving units. | MVP |
| FR-NUT-5 | Calculation: `nutrient_amount = nutrient_per_100g × portion_grams / 100`; null stays null; totals report "partial" if any item lacks that nutrient. | MVP |
| FR-NUT-6 | Each logged item stores a **nutrition snapshot** (per-100 g values and computed values used) so later catalogue edits never alter history. | MVP |
| FR-NUT-7 | Value provenance classes: `database`, `recipe_calculated`, `label`, `user_estimated`. | MVP |
| FR-NUT-8 | Daily and range summaries of macros and tracked micronutrients. | MVP |
| FR-NUT-9 | Recipes from ingredients with serving calculation (yield grams, cooked-weight factor). | P2 |
| FR-NUT-10 | Original curated Indian food catalogue (owner-authored). | P2 |
| FR-NUT-11 | Open Food Facts barcode lookup with ODbL attribution. | P2 (OD-07) |
| FR-NUT-12 | Imports of IFCT or other Indian composition data. | F (licensing) |
| FR-NUT-13 | Samsung Health nutrition/water read-in. | P2 |

Nutrient set tracked in the schema (nullable each): energy_kcal, protein_g, carbohydrate_g, fat_g, saturated_fat_g, trans_fat_g, fibre_g, sugars_g, cholesterol_mg, sodium_mg, potassium_mg, calcium_mg, iron_mg, magnesium_mg, zinc_mg, vitamin_a_mcg_rae, vitamin_b12_mcg, vitamin_c_mg, vitamin_d_mcg, folate_mcg_dfe. A `nutrient_definitions` table makes adding others a data change.

### 2.8 Laboratory import (FR-LAB)

| ID | Requirement | Tier |
|---|---|---|
| FR-LAB-1 | Generate versioned extraction prompt for external AI; no in-app AI/OCR. [C] | MVP |
| FR-LAB-2 | Accept pasted JSON (schema v1), validate with Zod, show structured errors. [C] | MVP |
| FR-LAB-3 | Review screen listing every extracted test with confidence, warnings, flags; user can edit values/units/names, exclude rows. [C] | MVP |
| FR-LAB-4 | Detect suspicious values: unit/value mismatch, missing numeric result, reference range inversions, dates in future/far past, duplicate tests in same report (kept, flagged), implausible magnitude vs prior results. | MVP |
| FR-LAB-5 | Import requires explicit confirmation; whole import is one transaction. | MVP |
| FR-LAB-6 | Preserve original test name, unit, reference range text, flag, page; optional LOINC code with mapping confidence; never force a mapping. | MVP |
| FR-LAB-7 | Corrections after import use supersession; originals retained. | MVP |
| FR-LAB-8 | Optional private retention of the original PDF/image; short-lived signed URLs. | P2 |
| FR-LAB-9 | Trend view per test across reports (grouped by LOINC if mapped, else normalized name chosen by owner). | MVP (basic) |
| FR-LAB-10 | Privacy warning shown before the prompt is copied. [C] | MVP |

### 2.9 Profile (FR-PRO)

| ID | Requirement | Tier |
|---|---|---|
| FR-PRO-1 | Fields: date of birth, sex (for algorithms/reference use), height, timezone, dietary preferences, goals, display units. | MVP |
| FR-PRO-2 | Profile values that affect calculations (height, DOB, sex) are versioned with `effective_from`; body-composition records snapshot the inputs used. [C] | MVP |

### 2.10 Synchronization (FR-SYNC)

| ID | Requirement | Tier |
|---|---|---|
| FR-SYNC-1 | Android writes locally first; outbox uploads idempotently. [C] | MVP |
| FR-SYNC-2 | Incremental pull of server changes (web edits, other devices) via change cursor. | MVP |
| FR-SYNC-3 | Retry with exponential backoff; resumable. | MVP |
| FR-SYNC-4 | Conflict policy defined per record class (see API spec §9). | MVP |
| FR-SYNC-5 | Sync diagnostics screen: last success, pending count, last error, per-source status. | MVP |
| FR-SYNC-6 | Late-arriving records accepted and placed by measurement time, not arrival time. | MVP |

### 2.11 Data management and export (FR-EXP)

| ID | Requirement | Tier |
|---|---|---|
| FR-EXP-1 | Export all data as a ZIP of JSON (full fidelity incl. provenance) and CSV (per domain). | MVP |
| FR-EXP-2 | Account/data deletion: purge workspace data with typed confirmation. | MVP |
| FR-EXP-3 | Backup and restore UI/tooling (restore tested via runbook). | MVP: runbook; P2: UI |
| FR-EXP-4 | Import of a Vitaliq export into a clean instance. | P2 |

### 2.12 Additional modules classification

| Module | Tier | Reason |
|---|---|---|
| Medication tracking | P2 | Useful, but adds scheduling/adherence model. |
| Supplement tracking | P2 | Shares medication model. |
| Water intake | P2 | Simple; may arrive via Samsung/Health Connect. |
| Waist/hip measurements | P2 | Trivial observation metrics; add via `observations` catalogue. |
| Health journal | P2 | Free text + tags. |
| Illness / health events; travel notes | P2 | Annotate charts; depends on charts. |
| Data export | MVP | Core principle. |
| Backup and restore | MVP (runbook) / P2 (UI) | |
| Data quality / sync dashboard | MVP (basic) | Required for trust in sync. |
| AI / MCP | F | |

## 3. Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-1 Performance | Dashboard first load < 3 s on warm database (excluding Neon cold start); API p95 < 500 ms for list queries over 1 year of data. |
| NFR-2 Offline | Android can record BP, glucose, meals, scale measurements with no connectivity; no data loss on app kill. |
| NFR-3 Reliability | Sync is idempotent: replaying any upload batch yields identical server state. |
| NFR-4 Integrity | No silent rewriting of history (see DATABASE_DESIGN §9). |
| NFR-5 Privacy | No health values in logs, URLs, analytics or error reports. |
| NFR-6 Security | See SECURITY_AND_PRIVACY.md baseline. |
| NFR-7 Cost | Target $0/month beyond domain on free tiers; documented upgrade triggers. |
| NFR-8 Portability | Standard Postgres + standard Next.js; no vendor-only APIs in core logic. |
| NFR-9 Maintainability | Modules with explicit boundaries; contract-first API; tests for each acceptance criterion. |
| NFR-10 Accessibility | WCAG 2.2 AA targets for web; TalkBack-usable Android screens; charts have table alternatives. |
| NFR-11 Compatibility | Web: current evergreen browsers. Android: minSdk to be set (OD-03). |
| NFR-12 Observability | Structured logs without PII/health data; sync diagnostics; basic uptime check. |

## 4. User stories with acceptance criteria (MVP)

**US-01 Record BP offline.** As the owner, I record a BP reading with no connectivity.
- Given airplane mode, when I save systolic 128 / diastolic 82 at 08:05, then the reading appears in history immediately marked "pending sync".
- When connectivity returns, then within one sync cycle it uploads once; re-running sync creates no duplicate; the status becomes "synced".
- Systolic ≤ diastolic is rejected with a field error.

**US-02 Record glucose in mmol/L.** 
- Given I enter 5.6 mmol/L fasting, then stored original is 5.6 mmol/L and canonical mg/dL ≈ 100.9; charts in mg/dL show ≈ 101 while the detail view still shows 5.6 mmol/L.

**US-03 Weigh in.** 
- Given the scale is connected, when I step on it, then results show with "estimate" labels, are saved locally with algorithm/protocol versions and the profile inputs used, and sync to the backend.
- Changing my height in the profile later does not change this record's stored values.

**US-04 See my dashboard.** 
- Given 90 days of mixed data, when I pick "Last 30 days", then each chart covers that range; days without data show gaps; no zero-filling.

**US-05 Import samsung data.** 
- Given permissions granted, when sync runs, then new steps/HR/sleep records appear tagged with source; a record present in both Samsung and Health Connect appears once, attributed per priority rules.
- When I revoke a permission, the sync screen shows that data type as "permission revoked" and historical data remains.

**US-06 Log a meal.** 
- Given a food with protein 20 g/100 g and no calcium value, when I log 150 g, then protein = 30 g and calcium shows "unknown" (not 0); daily calcium total shows "incomplete".
- When I later edit the food's protein to 25 g, then the previously logged meal still shows 30 g.

**US-07 Import a lab report.** 
- Given valid schema-v1 JSON, when I paste it, then a review screen lists all tests with warnings; nothing is saved until I confirm.
- Given invalid JSON, then I see precise path-level errors and nothing is saved.
- Given two rows for the same test name in one report, then both are preserved and flagged.

**US-08 Export.** 
- When I request an export, then I receive a ZIP containing JSON and CSV files for every domain with provenance fields; record counts in a manifest match the database.

**US-09 Private access.** 
- When an unauthenticated client calls any `/api/v1` health endpoint, then it receives 401 and no data.
- When registration is attempted after the owner exists, it is refused.

## 5. MVP definition

MVP is complete when milestones M1–M6 in `DEVELOPMENT_ROADMAP.md` pass their acceptance criteria and the production release checklist is done. Doctor 360 (FR-SCALE) and Samsung Direct SDK (FR-SH-1) are in MVP but **hardware/permission-gated**: if blocked, the MVP can ship with Health Connect-only and the scale marked "pending", documented in PROJECT_STATUS.

## 6. MVP vs later (summary)

| MVP | Phase 2 | Future |
|---|---|---|
| Auth, profile, BP, glucose, observations, body composition, dashboard, Samsung/HC core metrics, scale, nutrition basics, labs import, export, sync diagnostics, runbook backups | TOTP/passkey, recipes, Indian catalogue, OFF, lab file retention, medications, supplements, water, waist/hip, journal, health events, extra Samsung metrics, backup/restore UI, export import | multi-user, MCP/read-only tool API, AI summaries, other scales, clinician sharing |
