# Integration Specification

Documentation checked **2026-11-28**. "Needs verification" = not confirmed against official documentation.

## 1. Integration catalogue

| Integration | Direction | Runs on | MVP | Status |
|---|---|---|---|---|
| Samsung Health Data SDK | read | Android | Yes (gated) | Partially verified (type list, requirements); production access **Needs verification** |
| Health Connect | read | Android | Yes | Verified (permissions, windows) |
| Doctor 360 scale | read (BLE) | Android | Yes (hardware-gated) | Awaiting owner protocol/algorithm |
| USDA FoodData Central | read (HTTP) | Server | Yes | Verified |
| Open Food Facts | read (HTTP) | Server | P2 | Verified licensing |
| Indian composition data (IFCT etc.) | import | — | Future | Licensing unknown |
| Lab report JSON import | manual paste | Web | Yes | Schema defined here |

## 2. Samsung Health Data SDK

### 2.1 Verified
- Current SDK (older SDK deprecated 31 Jul 2025). Requires Samsung Health 6.30.2+ and Java 17+ (page lists v1.1.0).
- Data types: blood glucose, blood oxygen, blood pressure, body composition, body temperature, energy score, exercise, floors climbed, heart rate, irregular heart rhythm notification, nutrition, skin temperature, sleep, sleep apnea, steps (aggregate), water intake, plus goal/summary types.
- Operations: read, aggregate (some), read associated data (e.g. sleep with SpO2/skin temp), read changes (updated points and deleted ids).
- Data is for fitness/wellness, "not for diagnosis or treatment" per Samsung; Vitaliq repeats that stance.
- Insert/update/delete exist but only for data the app inserted; Vitaliq requests **read permissions only**.

### 2.2 MVP mapping (to be confirmed per type in T-021/T-023)

| Samsung type | Vitaliq target | Notes |
|---|---|---|
| Steps (aggregate) | `observations` metric `steps` (daily total, interval) | No raw samples; day boundary uses local date |
| Floors climbed | `observations` `floors` | |
| Heart rate | `observations` `heart_rate_bpm` (5-min buckets min/avg/max) | Resting HR not in verified list |
| Sleep | `sleep_sessions` + stages | Sleep score only if exposed (**Needs verification**) |
| Exercise | `exercise_sessions` | |
| Blood oxygen | `observations` `spo2_pct` | |
| Blood pressure | `blood_pressure_readings` (`source=samsung_health`, `is_manual=false`) | Only if user records in Samsung Health |
| Blood glucose | `glucose_readings` | Same caveat |
| Body composition | `body_composition_measurements` (`method=imported`) | |
| Nutrition, water | P2 | |
| Energy score, IHRN, sleep apnea, skin/body temperature | P2 | |

### 2.3 Unverified / do not promise
Resting heart rate, HRV, standalone distance, respiratory rate, stress, sleep score, production-distribution approval, behaviour on non-Samsung phones, background access. First task (T-021) is a **feasibility spike** with a developer build on the owner's phone; its written findings update this document and ADR-010-A before further Samsung tasks.

### 2.4 Failure handling
SDK not installed / version too old → source `unavailable` with reason; permission denied/revoked → `permission_revoked`; SDK exceptions → retry with backoff, mark last error; never delete existing data.

## 3. Health Connect

### 3.1 Verified
- Permissions per data type; extra `READ_HEALTH_DATA_HISTORY` and `READ_HEALTH_DATA_IN_BACKGROUND`.
- Default read window: 30 days before first grant (reinstall resets); history permission removes the limit; reading older data without it errors.
- Foreground reads by default; background reads need the extra permission.
- Samsung Health syncs into Health Connect (since Samsung Health 6.22.5); the synced scope depends on Samsung Health version.
- Data types page lists record families including active calories, exercise, distance, blood pressure, blood glucose, body fat, body water, bone mass, basal metabolic rate, etc. (full list: official page).

### 3.2 MVP types
Steps, distance, floors climbed, exercise sessions, heart rate, resting heart rate, heart rate variability, sleep sessions/stages, weight, body fat, lean body mass/bone mass/body water (where present), SpO2 (oxygen saturation), blood pressure, blood glucose, active calories. **Record class names and availability must be confirmed in the official data-types reference at T-022.** Anything unavailable on the owner's phone shows `unsupported`/`no_data`.

### 3.3 Incremental sync
Per record type: obtain a changes token, persist it **after server acknowledgement**, process upserts and deletions. Expired/invalid token → fall back to time-range re-read from last coverage and rely on dedupe keys. Token lifetime **Needs verification**.

### 3.4 Data origin
Each record's `metadata` (data origin package, recording method, device, client record id/version) feeds `data_origin`, `recording_method`, `external_id`, `external_updated_at`. Exact field names to be confirmed at T-022.

## 4. Duplicate prevention (Samsung SDK vs Health Connect)

### 4.1 Problem
Samsung Health writes into Health Connect; reading the same measurement through both sources would double count (steps especially).

### 4.2 Policy (provisional, ADR-010-B; refine after T-021/T-022 on-device observation)
1. **One preferred source per metric** (a priority table in config):

| Metric | Preferred | Fallback |
|---|---|---|
| steps, floors | Samsung SDK (if verified) | Health Connect filtered to non-Samsung origins, or all if Samsung unavailable |
| heart rate, sleep, exercise, SpO2, body composition | Samsung SDK | Health Connect |
| BP, glucose | Samsung SDK | Health Connect |
| resting HR, HRV, distance, BMR | Health Connect (not verified in Samsung) | — |

2. When both sources are active for a metric, **Health Connect records whose data origin is Samsung Health are ignored** (they duplicate the Samsung SDK read). Health Connect records from *other* origins (e.g. another app, a different device) are kept as separate-source records.
3. When Samsung SDK is unavailable for a metric, Health Connect Samsung-origin records are accepted as `source=health_connect`, `data_origin=<package>`.
4. Steps from multiple origins in Health Connect (phone + watch + third-party) can double count at aggregation time. Aggregation uses Health Connect's own aggregate API (which applies Android's priority/deduplication rules — **Needs verification**) rather than summing raw records, for daily steps.
5. Server-side partial unique index on `dedupe_key` catches exact replays.
6. Every ignored record is counted in sync diagnostics (`skipped_duplicate`) so behaviour is auditable.

### 4.3 Owner control
Settings → "Preferred source per metric" (simple list) can override the table (P2 UI; MVP: config constants).

## 5. Doctor 360 smart scale

### 5.1 Status
Protocol and algorithm are **owner-provided and not yet received**. Nothing here assumes their content.

### 5.2 Information required from owner (OD-04)
BLE service/characteristic UUIDs, advertisement/name filter, packet formats (frames, endianness, checksum, stabilised-weight marker, impedance fields), unit handling, handshake/commands, timestamp semantics, algorithm source (formulas and constants), required profile inputs, algorithm version label, sample captured frames with expected outputs (golden vectors), known quirks, supported metric list.

### 5.3 Integration contract
See ANDROID_ARCHITECTURE §9. Domain model receives only: weight, impedance-derived metrics, provenance, versions, input snapshot. Protocol bytes never reach the domain layer or the backend.

### 5.4 Versioning rules
- `protocol_version`: owner-defined label of the decoder spec.
- `algorithm_version`: semantic version; any formula/constant change increments it.
- Stored results are immutable; recalculation (P2) produces new records.

### 5.5 Hardware test requirements
Documented in TESTING_STRATEGY §10 (physical scale session checklist, repeat-weigh variance, disconnect cases).

## 6. Food data sources

### 6.1 USDA FoodData Central (MVP)
- Public domain (CC0 1.0); free api.data.gov key; default limit 1,000 requests/hour/IP; attribution requested not required; key must not be exposed publicly (server-side only). Data types: Foundation, SR Legacy, Survey (FNDDS), Branded, Experimental (verify current list).
- Use: server proxy search → user picks → import creates a `foods` row with nutrients mapped from FDC nutrient numbers to `nutrient_definitions`, `source_kind=database`, `source_ref=usda_fdc:<fdcId>`, attribution string "U.S. Department of Agriculture, FoodData Central".
- Mapping table FDC nutrient number → Vitaliq code is maintained in `server/modules/nutrition/usda-mapping` and unit-tested. Nutrients absent in FDC remain absent (not zero). Per-100 g basis assumed per FDC reporting; branded foods may report per serving — handle by FDC label nutrient fields (**Needs verification** of field semantics at T-016).
- Limitation: USDA content is US-centric; Indian dishes sparsely covered.

### 6.2 Open Food Facts (P2)
- ODbL (attribution + share-alike), data contents DbCL, images CC BY-SA; custom User-Agent required; rate limits per endpoint.
- Policy: on-demand barcode lookup only; no bulk import; store the user's chosen product as `label`/`database` food with attribution "© Open Food Facts contributors" and a link; share back improvements is encouraged (their guidance). Whether storing OFF-derived rows in Vitaliq's private DB triggers share-alike obligations for the database if it is ever published is a legal question — OD-07 (default: keep Vitaliq's DB private; do not redistribute).

### 6.3 Indian food data
- Original curated catalogue authored by owner from labels, home recipes and measured portions (`source_kind=label|user_estimated|recipe_calculated`). No scraping of HealthifyMe or other proprietary catalogues.
- IFCT 2017 (NIN) licensing **Needs verification**; do not import without written permission or confirmed open license.
- A CSV import template for the owner's own catalogue is a Phase 2 task.

### 6.4 Provenance classes
`database`, `recipe_calculated`, `label`, `user_estimated` (+ `verification_status`). UI shows badges; summaries can filter "exclude user-estimated".

## 7. Laboratory JSON import

### 7.1 Workflow
Per PRD FR-LAB. Steps: privacy notice → copy prompt → external AI → paste JSON → validate → review → confirm → commit.

### 7.2 Privacy implications (shown in UI and in SECURITY_AND_PRIVACY §8)
Uploading a lab report to a third-party AI service sends sensitive personal data (names, ID numbers, results) to that provider under its own terms (retention, training use, jurisdiction). The user should: prefer providers/settings that disable training and retention, redact name/ID/address before upload when possible, avoid shared devices/accounts, and delete the conversation afterwards. Vitaliq never stores the patient name from the JSON.

### 7.3 JSON schema v1 (informal; formal JSON Schema generated from Zod)

Top level:
| Field | Type | Req | Notes |
|---|---|---|---|
| `schema_version` | string `"1"` | yes | |
| `report` | object | yes | below |
| `tests` | array of test | yes | may be empty only with a warning |
| `warnings` | array of string | no | extractor-level ambiguities |
| `extraction` | object | no | `{ "tool": "free text", "overall_confidence": "high|medium|low" }` |

`report`: `laboratory_name` (string, req), `report_date` (YYYY-MM-DD, req), `collection_date` (YYYY-MM-DD|null), `report_id` (string|null), `patient_name_present` (bool, optional; the prompt tells the AI **not** to return the name), `page_count` (int|null).

`test`: `original_name` (string, req), `panel` (string|null; section heading as printed), `value_type` (`numeric|qualitative|text`), `value_numeric` (number|null), `comparator` (`<|<=|>|>=|null`), `value_text` (string|null; as printed e.g. "Positive", "Trace"), `unit` (string|null as printed), `reference_range_text` (string|null verbatim), `reference_low` (number|null), `reference_high` (number|null), `flag` (string|null only if explicitly printed), `page` (int|null), `confidence` (`high|medium|low`), `loinc` (`{code, confidence}`|null), `notes` (string|null), `warnings` (array of string).

Validation rules:
- Dates valid, `report_date` ≥ `collection_date` when both present, not in future, not before 1990 (warning).
- Each test needs `original_name` and at least one of `value_numeric` / `value_text`; else blocking error.
- `value_type=numeric` requires `value_numeric`.
- `reference_low` ≤ `reference_high`.
- Unknown extra fields: stripped with warning (not blocking).
- Max 500 tests, payload ≤ 1 MB.
- Duplicate `original_name` within one report: kept (`occurrence_index` increments), flagged.
- Suspicious: numeric value outside 10× the reference range, unit mismatch vs previous results with same normalized name, `confidence=low`, comparator with unit missing, value_text that looks numeric.
- LOINC code must match pattern `^\d{1,5}-\d$`; mapping with confidence `low` is stored but flagged; never auto-confirmed.

Example (illustrative, synthetic):
```json
{
  "schema_version": "1",
  "report": { "laboratory_name": "Example Diagnostics", "report_date": "2026-11-20",
              "collection_date": "2026-11-19", "report_id": "ED-12345", "page_count": 4 },
  "tests": [
    { "original_name": "Glycosylated Hemoglobin (HbA1c)", "panel": "Diabetes",
      "value_type": "numeric", "value_numeric": 5.6, "comparator": null, "value_text": null,
      "unit": "%", "reference_range_text": "4.0 - 5.6", "reference_low": 4.0, "reference_high": 5.6,
      "flag": null, "page": 1, "confidence": "high",
      "loinc": { "code": "4548-4", "confidence": "high" }, "notes": null, "warnings": [] },
    { "original_name": "Urine Protein", "panel": "Urine routine",
      "value_type": "qualitative", "value_numeric": null, "comparator": null, "value_text": "Absent",
      "unit": null, "reference_range_text": "Absent", "reference_low": null, "reference_high": null,
      "flag": null, "page": 3, "confidence": "medium", "loinc": null, "notes": null, "warnings": [] }
  ],
  "warnings": [],
  "extraction": { "tool": "external AI", "overall_confidence": "medium" }
}
```

### 7.4 Extraction prompt (v1 draft, generated server-side; stored in code, versioned with the schema)

> You are extracting laboratory results from the attached medical report into JSON for a personal health tracker. Follow these rules strictly.
> 1. Output **valid JSON only** — no markdown, no commentary — matching the schema below, `schema_version` "1".
> 2. Extract **every** laboratory test, including repeated tests and qualitative results. Do not skip tests.
> 3. Preserve the **original test name exactly as printed**. Do not rename or translate.
> 4. Preserve units exactly as printed. Do not convert units.
> 5. Preserve the laboratory's own reference range text verbatim in `reference_range_text`; fill `reference_low`/`reference_high` only if numerically unambiguous.
> 6. For results like "<5" or ">100" set `comparator` and the number separately.
> 7. Set `flag` only if an abnormal marker (e.g. H, L, "High", "*") is explicitly printed next to the result. Never infer flags.
> 8. Include `collection_date` and `report_date` (YYYY-MM-DD). If a date is missing or ambiguous, use null and add a warning.
> 9. Include the page number of each result when visible.
> 10. Give each test a `confidence` (high/medium/low). Use low if text is blurry, cut off or you guessed any character.
> 11. Add a `warnings` entry for anything ambiguous (illegible digits, merged cells, values that seem inconsistent).
> 12. **Never invent** values, units or reference ranges. Use null when absent.
> 13. Suggest a LOINC code only if you are highly confident; otherwise `null`.
> 14. **Do not include the patient's name, ID, phone, address or doctor names.**
> [schema follows]

Prompt text is part of the contract; changes bump `prompt_version` (stored on the batch).

### 7.5 Review screen requirements
Table of tests with: name, value+unit, reference text, flag, confidence badge, warning icons, duplicate marker, include checkbox; row edit drawer; filter "needs attention"; summary counts; blocking errors listed; Confirm disabled until resolved; "Discard" available.

### 7.6 LOINC policy
Optional; stored with confidence; original name always kept; owner may set a grouping `normalized_test_name` for trends when LOINC absent. Redistribution of LOINC content requires accepting LOINC license (**Needs verification**) — Vitaliq stores only codes, not the LOINC table, in MVP.

## 8. Limitation register

| Integration | Limitation |
|---|---|
| Samsung SDK | Access path unverified; steps aggregate only; limited metrics; requires Samsung Health version |
| Health Connect | 30-day default window; foreground reads unless extra permission; token expiry; availability varies by device |
| Dedupe | Priority policy provisional until on-device observation |
| Doctor 360 | Entirely dependent on owner-supplied spec |
| USDA | US-centric; branded data quality varies; rate limit 1,000/h |
| OFF | ODbL share-alike; crowd-sourced quality |
| Lab import | Accuracy depends on external AI + user review; privacy cost of third-party upload |
