# Development Handover Template

Copy to `docs/handovers/YYYY-MM-DD-handover-NN.md`, fill every section (write "None" rather than deleting), and give it, together with README and `/docs`, to the next ChatGPT conversation. Facts only: no real health data, no secrets. Mark anything uncertain as **Unverified**.

---

# Vitaliq Development Handover — NN

- **Date**:
- **Prepared by**: Claude (from documents and conversation history supplied by owner)
- **Previous handover**: (file or "none")
- **Repository state**: branch / latest commit hash / tag
- **Documents provided with this handover**: (list with versions/dates)

## 1. Current project state
- **Phase / milestone**:
- **One-paragraph summary**:
- **What works now** (verified by tests or manual check — say which):
- **What exists but is unverified**:
- **Environments**: local / preview / production status (deployed? migrated? which Neon branch?)

## 2. Completed work
| Task ID | Title | Accepted on | Evidence (tests/commands/manual) | Notes |
|---|---|---|---|---|

## 3. Pending work
| Task ID | Status (not started / in progress / blocked) | Blocker or gate (🔧 hardware, 👤 owner input, OD-xx) |
|---|---|---|

**In-progress task details** (if any): what was done, what remains, uncommitted changes, last Antigravity prompt, last summary received.

## 4. Important decisions
| Decision | Date | Where recorded (ADR/OD) | Rationale (one line) |
|---|---|---|---|

**Open decisions still needed** (OD-xx, owner question, default if unanswered):

**Assumptions in force** (not confirmed):

## 5. Architecture and design deltas
Differences between the documentation and the code as built (schema changes, API changes, deviations approved/unapproved). Docs already updated? yes/no, which ones need updating:

## 6. Changed files (since previous handover)
| Path | Change type | Summary |
|---|---|---|

## 7. Known issues and defects
| ID | Description | Severity | Area | Repro / evidence | Planned fix task |
|---|---|---|---|---|---|

## 8. Outstanding risks
| Risk | Status change since last time | Mitigation / next step |
|---|---|---|

## 9. Tests and verification
- **Commands to run** (typecheck, lint, unit, integration, e2e, Android):
- **Latest results** (pass/fail counts, date, environment):
- **Not yet covered**:
- **Manual / hardware verification status** (Doctor 360, Health Connect, Samsung): 
- **Sync test matrix status** (S1–S18):

## 10. Integration and external-fact status
Samsung SDK findings (T-021 outcome), Health Connect observations, Doctor 360 spec received? (yes/no, where stored), versions pinned, free-tier limit checks (date), verification dates:

## 11. Documentation changes
Docs updated in this period (with what changed) and docs known to be stale:

## 12. Security and privacy notes
Any incident, secret exposure, real-data-in-dev concern, logging concern, pending security checklist items:

## 13. Next recommended task
- **Task ID and title**:
- **Why this one** (dependencies satisfied, gates cleared):
- **Prerequisites to confirm with owner**:
- **Draft Antigravity prompt** (optional, using DEVELOPMENT_WORKFLOW §4):

## 14. Conversation context worth preserving
Owner preferences, tone/process rules, recurring pitfalls observed with AI tools, things the owner explicitly rejected:

## 15. Instructions for the next coordinator
1. Read README and `docs/PROJECT_STATUS.md`, then this handover.
2. Restate status and the next task before doing anything else.
3. Ask the owner about any item in §4 "open decisions" blocking the next task.
4. Follow `docs/DEVELOPMENT_WORKFLOW.md`.

---
### Checklist for the person generating the handover
- [ ] All sections filled; unknowns marked Unverified
- [ ] Task statuses match PROJECT_STATUS
- [ ] No secrets or real health data included
- [ ] Commit hash and test results recorded
- [ ] Next task has satisfied prerequisites
