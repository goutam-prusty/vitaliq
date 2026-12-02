# Security and Privacy

Baseline for a single-owner, publicly reachable personal health application. **No legal or regulatory compliance is claimed.** No compliance assessment (HIPAA, GDPR, India's DPDP Act or other) has been performed; for personal use the owner is both data subject and controller, but this should be re-assessed if anyone else's data is ever stored.

## 1. Assets and trust boundaries

| Asset | Sensitivity |
|---|---|
| Health records (all domains) in PostgreSQL | High |
| Lab report content / optional original files | Very high |
| Auth credentials, sessions, Android tokens | High |
| Backups and exports (contain everything) | Very high |
| API keys (USDA, storage, DB URL, auth secret) | High |
| Audit log | Medium |

Boundaries: Internet ↔ Vercel; Vercel ↔ Neon; Android device ↔ Internet; Owner ↔ third-party AI chat (outside Vitaliq); developer tools (Antigravity, ChatGPT) ↔ repository (must never receive real health data).

## 2. Threat considerations

| Threat | Mitigation (summary) |
|---|---|
| Credential stuffing / brute force on public login | Rate limiting, strong password policy, lockout/backoff, generic errors, optional TOTP/passkey (P2, recommended early), disabled registration |
| Account takeover via session theft | HttpOnly Secure SameSite cookies, short idle timeout + absolute lifetime, session list/revoke, re-auth for export/purge |
| Broken access control (IDOR) | Workspace guard on every route; `workspace_id` never from client; 404 for foreign ids; integration tests that attempt cross-workspace access |
| Injection (SQL, XSS) | Drizzle parameterization, Zod validation, React escaping, strict CSP, no `dangerouslySetInnerHTML` with user data |
| CSRF | SameSite=Lax cookies + Origin/Host check on state-changing cookie-authenticated requests; bearer-token API immune by design |
| Token theft on phone | Keystore-backed storage, short-lived access tokens, refresh rotation, server-side revocation |
| Data leakage via logs/errors | Logging policy §6; error mapper strips values |
| Malicious/oversized payloads (pasted lab JSON) | 1 MB cap, depth/array limits, strict schema, parsed server-side only |
| Supply chain (npm, Gradle) | Lockfiles, Dependabot/Renovate, `npm audit`/OSV scan in CI, minimal dependencies |
| Secrets leakage | Environment variables only; secret scanning; `.env*` gitignored; rotate on exposure |
| Third-party AI privacy | §8 |
| Lost/stolen phone | Device lock required, token revocation from web, optional app lock (P2), `allowBackup=false` |
| Provider outage/policy change | Own backups, portable stack |
| SSRF via USDA proxy | Fixed upstream host allow-list; no user-supplied URLs |
| Excessive data exposure by future AI/MCP | Separate scoped read-only tokens (future design) |

## 3. Authentication

- Better Auth, email + password, server-side hashing with the library's default memory-hard algorithm (scrypt by default per Better Auth — **Needs verification**); never custom crypto.
- Password policy: length ≥ 12 recommended, breached-password check optional (P2), no composition rules theater.
- Registration disabled once an owner exists (server enforced, not only hidden UI).
- Sessions: cookie (web); bearer token (Android) with Keystore storage. Lifetimes (provisional): web idle 7 days / absolute 30 days; Android access token short-lived with rotating refresh (exact mechanism OD-05).
  - **Refresh-token reuse grace period (10 seconds)**: Concurrent refresh requests for the same token can arrive across instances after the winning transaction commits. If a recently rotated refresh token is presented again within 10 seconds of its `revoked_at` timestamp (evaluated using PostgreSQL `NOW()`), the duplicate is rejected (`401`) without revoking the token family. Replays after 10 seconds revoke the entire token family. Trade-off: an attacker replaying a stolen token within 10 seconds of a legitimate rotation will not trigger family revocation, though they still cannot authenticate or obtain a successor token.
- Password change/reset revokes other sessions. Password reset by email requires an email provider: **MVP uses no email service**; recovery is owner-run via a documented admin script/runbook (reset requires database/CLI access).
- Second factor (TOTP or passkey): P2 but recommended before storing real data publicly (OD-05).
- All auth events (`sign_in`, `sign_out`, `password_change`, `session_revoke`) → `audit_log` with hashed IP/UA.

## 4. Authorization

Single role (owner). Guard resolves session → user → workspace → membership; all service functions require `workspaceId`. Queries include `workspace_id` predicates; unique indexes lead with `workspace_id`. Client-supplied `workspace_id` is strictly rejected; workspace context is always derived server-side. Non-sync HTTP idempotency (`http_idempotency_keys`) strictly partitions keys by `workspace_id` and serializes concurrent calls via PostgreSQL transactional advisory locks (`pg_advisory_xact_lock(hashtext(workspaceId), hashtext(key))`), ensuring cross-workspace operations never block or collide. Optional Postgres RLS as defense in depth (OD-12): if adopted, set `app.workspace_id` per transaction and enable RLS on all user tables; test with a role that lacks `BYPASSRLS`. Database role used by the app has least privilege (no DDL at runtime; migrations use a separate role).

## 5. Data protection

| Layer | Control |
|---|---|
| In transit | HTTPS only, HSTS, TLS to Neon (`sslmode=require`), TLS to object storage |
| At rest (DB) | Provider-managed encryption at rest (Neon — **Needs verification** of exact guarantees); field-level encryption of lab free text/notes **not** in MVP (trade-off: breaks search/indexing; revisit if threat model changes) |
| At rest (Android) | Device file-based encryption + app-private storage; SQLCipher evaluation OD-08; `allowBackup=false` |
| Backups | Encrypted with a key held by the owner (e.g. `age`/GPG) before leaving the database host; stored in private storage; restore tested (see OPERATIONS) |
| Exports | Generated on demand, short-lived download, not stored server-side beyond TTL (default delete after download or 1 h), audit-logged; user warned that exports are unencrypted unless they choose an encrypted ZIP (P2) |
| Minimization | No raw vendor payloads stored; patient name from lab JSON discarded; lab review drafts purged after 7 days |

## 6. Logging and monitoring

- Structured JSON logs with request id (`x-request-id`), HTTP method, normalized route template/path, HTTP status, duration ms, and server-derived workspace and user IDs.
- **Strict Allow-List & Redaction**: The core logger (`apps/web/src/server/core/logger.ts`) enforces an allow-list of metadata fields (`requestId`, `workspaceId`, `userId`, `method`, `path`, `status`, `durationMs`, `errorType`, `ipHash`, `userAgentHash`, `action`, `resourceId`, `entityType`, `count`).
- **Never log**: Request or response bodies, query strings with health measurements, auth tokens, passwords, raw credentials, lab JSON payloads, database connection strings, or full database error messages/stack traces in production.
- **Problem Details Error Masking**: Unhandled server errors (500) are mapped to generic RFC 9457 responses (`https://health.goutamprusty.com/problems/internal`), preventing database connection strings, query text, or stack traces from reaching clients.
- Error tracker (if used, OD-14) must have body/breadcrumb capture off and a scrubbing rule; default: Vercel logs only.
- Audit log: security-relevant events only; no health values (see DB design).
- Alerts: failed-login spikes, 5xx rate, backup job failures (simple email/notification).

## 7. Document and object storage (P2 feature)

Private bucket, no public ACLs, no public listing; server-side access only; **short-lived signed URLs** (≤ 5 minutes) generated after authorization; object keys random (UUID), no PII in keys; optional server-side encryption; lifecycle rule to delete orphaned uploads; deletion of a lab report deletes its object. File retention is optional per import (FR-LAB-8).

## 8. Privacy: third-party AI use for lab extraction

Vitaliq does not call any AI service. The owner manually uploads reports to an external AI chat. Risks: provider retention/training, human review, account sharing, data residency, accidental inclusion of identifiers. Mitigations built into the workflow:
1. A mandatory notice before the prompt is copied (FR-LAB-10) summarizing the above.
2. The prompt instructs the AI not to output patient identifiers.
3. Guidance: redact identifiers from the PDF before upload where practical; disable chat history/training where the provider offers it; delete the conversation afterwards.
4. The pasted JSON is never stored raw; only normalized reviewed values are saved.
5. Record `extractor_label` only as free text (no credentials).

## 9. Rate limiting and abuse

Initial limits in API §5.8; storage mechanism decision OD-10 (options: Better Auth built-in for auth endpoints + a Postgres-backed counter for others; Upstash Redis free tier; in-memory best-effort on serverless is unreliable and not sufficient alone). Vercel's platform-level protections (WAF/firewall rules, **Needs verification** on Hobby) may add IP rules.

## 10. Development hygiene

- **No real health data in the repository, tests, prompts to AI coding tools, screenshots or issues.** Use synthetic fixtures (`packages/contracts/fixtures`).
- Separate Neon branches/projects for dev vs production; production connection string only in Vercel env and the owner's password manager.
- Pre-commit secret scanning; CI dependency audit; signed release builds kept offline.
- Antigravity/ChatGPT prompts reference docs and synthetic data only.

## 11. Account and data deletion; export

- Export: FR-EXP-1; owner-initiated; audit logged; includes provenance and revisions.
- Purge: `POST /data/purge` with typed confirmation and recent re-auth; deletes all rows for the workspace (`ON DELETE CASCADE`) and objects; subsequent Neon backup/branch retention means data may persist in provider history until it expires — document and, if needed, delete old branches/backups (retention window **Needs verification**).
- Account deletion = purge + delete user + sessions.
- Android: uninstall removes local data; "Clear local data" setting.

## 12. Incident response (personal scale)

Runbook in OPERATIONS: rotate secrets (auth secret, DB password, API keys), revoke all sessions, review audit log, restore from known-good backup if tampering suspected, assess exposure, notify affected parties if other people's data was ever involved.

## 13. Security checklist for release (summary; full in OPERATIONS)

HTTPS + HSTS; registration disabled; rate limits on; CSP headers; cross-workspace tests pass; no secrets in repo; logging audit done; backups encrypted + restore tested; Android `allowBackup=false`; dependencies scanned; TOTP decision recorded.

## 14. Residual risks (accepted)

Provider-managed encryption trust; no field-level encryption; unencrypted exports by default; metadata exposure to Vercel/Neon; single-owner password recovery is manual.
