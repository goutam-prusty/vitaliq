# UI/UX Specification

## 1. Design principles

1. **Honest data**: missing shown as "—/No data", estimates badged, provenance one tap away.
2. **Fast capture**: logging BP, glucose, meals ≤ 3 taps/fields on Android; sensible defaults (now, last device, last context).
3. **Calm, clinical-neutral visuals**: no alarmist reds or diagnoses; reference ranges shown only where the lab/owner supplied them.
4. **Time clarity**: every chart states range and timezone; consistent date range control.
5. **Same mental model on both apps**: same names, same metric cards, same colors per metric.
6. **Not medical advice**: footer/about disclaimer (PROJECT_OVERVIEW §9).

## 2. Navigation

### Web (desktop-first)
Left sidebar: Overview · Trends · Blood pressure · Glucose · Body · Activity · Nutrition · Labs · Data · Settings. Top bar: date range selector (7D/30D/90D/1Y/Custom + "Compare to previous"), unit toggle where relevant, user menu. Responsive: sidebar collapses to a drawer < 1024 px; usable on mobile browsers but not optimized.

### Android
Bottom nav: **Today · Log · Trends · Nutrition · More**. "Log" opens a sheet: Blood pressure, Glucose, Meal, Weigh in (scale), Other (P2). "More": Profile, Devices, Sync status, Data sources/permissions, About.

## 3. Shared UI elements

| Element | Behaviour |
|---|---|
| MetricCard | Title, latest value + unit, timestamp, sparkline (gaps for missing), source badge, estimate badge, availability state (`available`, `no data`, `permission revoked`, `not supported`) |
| ProvenanceSheet | Source, device, method, algorithm/protocol versions, synced time, record id; link to revision history |
| Estimate badge | "Estimate" label + tooltip "Consumer-scale or user-estimated value" |
| Sync chip (Android) | Pending count / Synced / Error; tapping opens Sync status |
| Empty state | Explains what to do ("Connect Health Connect", "Log your first reading") |
| Confirmation dialogs | Destructive actions only (delete, purge) |

Units shown per profile preference (glucose mg/dL | mmol/L); original unit always visible on detail.

## 4. Screens

### 4.1 Overview (Today)
Cards (default order): Weight & BMI, Body fat/composition, Blood pressure (latest + 7-day avg), Glucose (latest + context), Resting HR, Steps (today vs goal if set), Sleep (last night), Exercise, SpO2 (if available), Nutrition today (kcal/protein/carbs/fat with "incomplete" chip). Below: "Recent entries" and "Data freshness" (last sync per source). Missing cards collapse into a "Not available" list rather than showing zeros.

### 4.2 Trends
Metric picker, range, compare toggle, chart + "View as table", min/avg/max summary computed from data present (count shown: "based on 14 readings"). Annotations (illness/travel) P2.

### 4.3 Blood pressure
List (grouped by day/session), add form: systolic, diastolic, pulse, date/time (default now), arm, position, device, notes, "Repeat measurement" (keeps session id, increments index). Session view shows each reading and computed average (labelled computed). Chart: paired systolic/diastolic with pulse optional. Soft warnings inline ("Unusual value—check entry") never block save.

### 4.4 Glucose
Form: value, unit toggle, context chips (fasting, before meal, after meal, random, bedtime, other), minutes after meal (shown for after meal), date/time, device, notes. Chart by context filter; stored original unit shown on detail.

### 4.5 Body
Weigh-in history table; chart for weight and selectable composition metrics; each row has Estimate badge + algorithm version in details. Android "Weigh in" flow: scanning → connected → "Step on the scale" → live weight → results (estimate) → Save/Discard. Failure states: Bluetooth off, permission needed, scale not found, disconnected.

### 4.6 Activity
Steps (daily bars, gaps for no-data), distance, floors, heart rate (daily min/avg/max band, resting HR line), sleep (duration bars + stage breakdown per night), exercise list. Each section header shows source and coverage ("History from 12 Oct").

### 4.7 Nutrition
Diary by date: Breakfast / Lunch / Dinner / Snacks sections; add food (search own catalogue → USDA tab (online) → create custom); portion by grams or servings; day totals with macro bar and micronutrient list; "unknown" shown for missing nutrients with incomplete chip; provenance badge per item (database/label/estimated/recipe). Foods catalogue: list, filters, create/edit (editing shows note "Past meals are not changed").

### 4.8 Labs
Reports list (date, lab, test count). Report detail: table with original names, values, units, ranges, flags (as printed), confidence. Trend view per test with reference band from the report. **Import wizard**:
1. *Privacy notice + prompt*: checkbox "I understand" → "Copy prompt".
2. *Paste JSON*: large textarea; Validate.
3. *Review*: table, warnings, suspicious markers, edit/exclude; blocking errors.
4. *Confirm*: summary counts; Commit.
Errors show JSON path and message. Draft resumes after refresh.

### 4.9 Data
Export (build + download), Sync status (clients, last sync, pending, dead-letter list, per-source state), Devices (manage BP monitor, glucometer, scale), Danger zone (purge with typed confirmation + password).

### 4.10 Settings
Profile (DOB, sex, height with effective date — "Changing height creates a new profile version"), timezone, units, dietary preferences, goals, security (change password, sessions, 2FA when available), About/disclaimer.

### 4.11 Android Sync status
Last success time, pending ops, retry time, error text (no health values), per-source (Samsung Health, Health Connect) permission state and coverage, conflicts list, "Sync now".

## 5. Key workflows

| Workflow | Steps |
|---|---|
| Log BP offline | Log → BP → enter → Save → toast "Saved · pending sync" → appears in history with pending chip |
| Weigh in | Log → Weigh in → connect → measure → review estimate → Save |
| First-time setup (Android) | Sign in → profile (height/DOB/sex) → connect sources (permissions) → first sync/backfill progress → Today |
| Log meal | Nutrition → + → search → choose food → portion → Save; totals update |
| Import lab | Labs → Import → privacy + prompt → paste → review → confirm |
| Resolve sync conflict | Sync status → conflict item → compare → keep server/apply mine |

## 6. Mobile vs desktop behaviour

| Aspect | Android | Web |
|---|---|---|
| Primary use | Capture + glance | Analysis + management |
| Charts | Compact, one per screen, horizontal scroll for ranges | Multi-chart layouts, hover tooltips |
| Lab import | Not in MVP (read-only labs view) | Full wizard |
| Food catalogue editing | Basic create | Full management |
| Export/purge | Not in MVP | Yes |

## 7. Visual design

Neutral light/dark themes following system setting; one accent color; metric color mapping consistent across apps with sufficient contrast; typography with tabular numerals for values; spacing grid 4/8 px; icons paired with text labels.

## 8. Accessibility

WCAG 2.2 AA (web); TalkBack labels on all controls, value/unit read together; minimum 48 dp touch targets; no color-only meaning (patterns/labels for series); charts offer table view; focus order logical; text scales to 200 %; reduced motion; error messages associated with fields.

## 9. Microcopy rules

Use "estimate", "no data", "pending sync". Avoid "normal/abnormal/healthy" judgments except printing lab-supplied flags verbatim. Dates in user locale with explicit timezone on detail screens.
