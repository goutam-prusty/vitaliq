# Development Workflow

AI-assisted, documentation-driven, iterative.

```
ChatGPT (coordinator) → Google Antigravity IDE (implementer) → ChatGPT (reviewer) → Antigravity → …
         ▲                                                       │
         └──────── Claude (handover generation when a ChatGPT conversation gets too long)
```

## 1. Source of truth

The `/docs` directory in the repository is the memory of the project. Conversations are disposable; documents are not. Key files: `PROJECT_STATUS.md` (live state), `IMPLEMENTATION_PLAN.md` (tasks), `ARCHITECTURE_DECISIONS.md` (decisions and open questions).

## 2. Roles and responsibilities

### ChatGPT — development coordinator
1. At the start of a conversation: read the docs (or the handover + docs); restate current state and next task.
2. Select the next task from IMPLEMENTATION_PLAN respecting dependencies and gates (hardware, owner input).
3. Produce an **Antigravity prompt** (template §4) that is self-contained: task ID, objective, doc references, constraints, acceptance criteria, tests, verification steps, summary format.
4. Review Antigravity's summary and diffs against: acceptance criteria, architecture rules (SYSTEM_ARCHITECTURE §3.2), data principles (immutability, null ≠ 0, provenance), security rules, test coverage.
5. Identify defects, missing tests, scope creep; request fixes via follow-up prompts.
6. Update docs (or draft doc diffs) and PROJECT_STATUS after each accepted task.
7. Raise ambiguities as questions to the owner rather than guessing; never silently convert an assumption into a requirement.
8. Never ask for or accept real health data in the conversation.

### Google Antigravity — implementer
1. Implement exactly the requested task; no extra features.
2. Read referenced docs before coding; stop and report on contradictions.
3. Write/update tests; run them; report real results (never claim a test passed without running it).
4. Keep commits small and conventional (`feat(bp): …`, `docs: …`).
5. Update docs touched by the change.
6. Return a summary in the required format.

### Owner
Approves open decisions, supplies hardware/owner-only inputs (Doctor 360 spec, devices, credentials), runs device tests, performs manual verification, merges, deploys.

### Claude — handover and planning support
Produces/updates handover documents from the latest docs and conversation history using DEVELOPMENT_HANDOVER_TEMPLATE; may also do deep documentation reviews.

## 3. The cycle (per task)

1. **Select**: ChatGPT picks task T-xxx; confirms prerequisites done.
2. **Prompt**: ChatGPT outputs the Antigravity prompt.
3. **Implement**: Antigravity changes the repo, runs tests, produces a summary.
4. **Return**: Owner pastes the summary (and relevant diffs or file excerpts — synthetic data only) to ChatGPT.
5. **Review**: ChatGPT checks AC, tests, architecture, security; verdict: accept / accept with follow-ups / rework.
6. **Verify**: Owner performs manual verification steps listed in the task (and device tests for 🔧 tasks).
7. **Record**: Update PROJECT_STATUS (completed task, decisions, known issues, next action); update affected docs; record ADR if a decision was made.
8. **Repeat**.

## 4. Antigravity prompt template

```
TASK: T-xxx <title>
Project: Vitaliq (read README.md, docs/PROJECT_STATUS.md first)
Read before coding: <doc sections>
Objective: …
Scope (do): …
Out of scope (do not): …
Constraints: follow SYSTEM_ARCHITECTURE §3.2; synthetic data only; no secrets in code; null ≠ 0; contract-first.
Requirements: …
Acceptance criteria: …
Tests to add/run: …
Verification steps: …
Docs to update: …
Return format: files changed; decisions; commands run + real results; deviations; follow-ups.
If the docs conflict or something is unclear: stop and ask instead of guessing.
```

## 5. Documentation update requirements

| Trigger | Update |
|---|---|
| Task accepted | PROJECT_STATUS (completed/next/known issues) |
| Schema change | DATABASE_DESIGN + migration + contracts + OpenAPI |
| API change | API_SPECIFICATION + contracts + OpenAPI + fixtures |
| Decision made | ARCHITECTURE_DECISIONS (new/updated ADR; close OD-xx) |
| Integration finding | INTEGRATION_SPECIFICATION (+ verification date) |
| Scope change | PRODUCT_REQUIREMENTS + ROADMAP + IMPLEMENTATION_PLAN |
| Security-relevant change | SECURITY_AND_PRIVACY |
| New verified external fact | record source URL + date checked |

Rule: a task is not done until the docs agree with the code.

## 6. Code review and verification

- Review checklist: AC met; tests meaningful (not only happy path); no cross-workspace leaks; no health data in logs; error handling; migrations backward compatible; contract and fixtures updated; no unnecessary dependencies; naming matches glossary.
- Required evidence in summaries: command output for typecheck, lint, tests; list of new tests mapped to AC.
- For high-risk areas (sync, auth, migrations, nutrition snapshots, dedupe) ChatGPT requests a second review pass focused on failure modes.
- Transaction propagation: handlers performing database writes inside an idempotent route (`createRoute` with `idempotent: true`) must use the supplied transaction (`ctx.tx`) for all participating database writes to preserve atomicity between resource creation and idempotency response persistence.

## 7. Incremental implementation rules

1. One task per prompt; tasks ≤ ~1 day of human-equivalent work.
2. Never start a task whose prerequisites or gates are unmet.
3. Hardware/permission tasks (🔧) begin with owner confirming the device state and supplying inputs.
4. No refactors mixed with features; refactors get their own task.
5. Stop on ambiguity; ask.
6. Keep `main` releasable; feature branches per task; squash-merge with the task ID.
7. Pin dependency versions; upgrades are separate tasks.
8. Don't expand the MVP: new ideas go to a backlog section in PROJECT_STATUS, tagged Phase 2/Future.

## 8. Context-limit management and handover

When a ChatGPT conversation approaches its context limit (or becomes unwieldy):
1. Owner asks ChatGPT to summarize state or simply exports the conversation.
2. Owner gives Claude: latest docs, conversation history, recent diffs/summaries.
3. Claude fills DEVELOPMENT_HANDOVER_TEMPLATE (store as `docs/handovers/YYYY-MM-DD-handover-NN.md`).
4. Owner starts a new ChatGPT conversation with: README, docs, the handover, and the instruction "Act as Vitaliq development coordinator per DEVELOPMENT_WORKFLOW.md".
5. New conversation confirms understanding by restating status and next task before proceeding.

## 9. Standard opening prompt for a new ChatGPT conversation

> You are the development coordinator for the Vitaliq project. Read the attached README, docs, and the latest handover. Do not write application code yourself. Your job: pick the next task from IMPLEMENTATION_PLAN respecting dependencies and gates, write precise Antigravity prompts, review returned summaries against acceptance criteria and architecture, update documentation, and ask me about open decisions instead of guessing. First reply: summarize current status, list open decisions blocking the next task, and propose the next task.

## 10. Safety rules for AI tools

No real health data, credentials, or production URLs with secrets in any prompt; use synthetic fixtures; never paste `.env` contents; treat AI-suggested dependencies as untrusted until reviewed.
