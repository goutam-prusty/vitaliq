# Development Roadmap

Ordered by dependency and risk. Hardware- and permission-gated work is isolated so the rest of the MVP can ship without it. Task IDs (T-xxx) are defined in IMPLEMENTATION_PLAN.md.

## 1. Phases

| Phase | Goal | Contents |
|---|---|---|
| P0 Planning | Documentation foundation | This package (done when owner approves open decisions) |
| P1 Foundation + core data (MVP) | Web + API + auth + manual data | M1–M3 |
| P1b Android + sync (MVP) | Offline capture | M4 |
| P1c Nutrition + labs (MVP) | | M5 |
| P1d Device integrations (MVP, gated) | Samsung, Health Connect, Doctor 360 | M6 |
| P1e Hardening + release (MVP) | Export, backups, deploy | M7 |
| P2 | Enhancements | recipes, catalogue, 2FA, retention, P2 modules |
| Future | | multi-user, MCP/AI read API, other scales |

## 2. Milestones

| ID | Milestone | Tasks | Exit criteria |
|---|---|---|---|
| M1 | Foundation | T-001 – T-005 | Repo, CI, schema migrated on Neon dev branch, owner can sign in locally, API conventions in place, cross-workspace test passes |
| M2 | Core data APIs | T-006 – T-009 | Profile, BP, glucose, observations, body composition, sync endpoints pass contract + integration tests |
| M3 | Web MVP | T-010 – T-012 | Owner can enter BP/glucose on web and see dashboard v1 |
| M4 | Android offline | T-013 – T-015 | Android records BP/glucose offline, syncs, shows dashboard; sync test matrix green |
| M5 | Nutrition + labs | T-016 – T-020 | Meal logging with snapshots on web and Android; lab import end-to-end on web |
| M6 | Device sources | T-021 – T-024 | Samsung feasibility decided; Health Connect (and Samsung if feasible) ingestion with dedupe; Doctor 360 working on real hardware **or** formally deferred |
| M7 | Release | T-025 – T-028 | Charts/comparisons, export, backups tested, diagnostics, production deployed at `health.goutamprusty.com` |

## 3. Dependency graph (summary)

```
T-001 → T-002 → T-003 → T-004 → T-005
T-005 → T-006, T-007, T-008, T-009
T-009 → T-014 (Android sync)
T-005 → T-010 → T-011, T-012
T-002 → T-013 → T-014 → T-015
T-007, T-008 → T-012
T-003 → T-016 → T-017, T-018 (18 also needs T-014)
T-003 → T-019 → T-020
T-014 → T-021 → T-022 → T-023 (T-021 gates Samsung part)
T-014 + owner spec (OD-04) → T-024
T-012, T-022.. → T-025
T-003.. → T-026, T-027 → T-028
```
Parallelizable once T-005 completes: web track (T-010+), Android track (T-013+), nutrition/lab backend.

## 4. MVP release definition

All of the following:
1. M1–M5 and M7 complete; M6 either complete or each gated item has a recorded decision (Health Connect-only; scale deferred).
2. All MVP acceptance criteria in PRODUCT_REQUIREMENTS pass (US-01 … US-09; hardware-gated stories US-03/US-05 excluded only if formally deferred).
3. Security checklist (SECURITY §13) complete; registration disabled; backups restored successfully in a drill.
4. Production runs at `health.goutamprusty.com` with migrations applied by the documented process.
5. PROJECT_STATUS and all docs updated to match reality.

## 5. Risks to schedule

| Risk | Handling |
|---|---|
| Samsung SDK blocked | M6 reshaped to Health Connect-only; ADR-010-A recorded |
| Doctor 360 spec delayed | T-024 deferred; MVP ships without scale; connector interface still delivered |
| Free-tier changes | Review at T-028 |
| Sync complexity | Dedicated test matrix (T-014) before building features on it |

## 6. Phase 2 candidates (ordered by value)

1. TOTP/passkey (could be pulled into MVP: OD-05)
2. Recipes and cooked-weight factor
3. Original lab file retention (private storage)
4. Curated Indian food catalogue + CSV import
5. Open Food Facts barcode lookup
6. Water, waist/hip, medications, supplements
7. Journal and health events on charts
8. Backup/restore UI, export re-import
9. Extra Samsung metrics (after verification)
10. Preferred-source settings UI; owner-initiated scale recalculation
11. App lock (biometric), PWA

## 7. Future roadmap

Multi-user (invitations, roles, RLS), read-only scoped query API + MCP server, AI-assisted summaries with explicit consent and local-only options, additional scale connectors, wearables beyond Samsung, clinician sharing/export formats (FHIR export evaluation).
