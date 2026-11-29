# Deployment and Operations

Checked 2026-11-28 against vendor pages where noted. Free-tier terms can change at any time; treat all limits as **provisional** and re-check at T-028.

## 1. Deployment architecture

```
Android app ──HTTPS──┐
Browser ───HTTPS─────┼─► health.goutamprusty.com (Vercel, Next.js app + /api)
                     │            │ TLS (pooled)
                     │            ▼
                     │     Neon PostgreSQL (production branch)
GitHub Actions ──────┘     (CI, scheduled encrypted backups → private bucket)
```

## 2. Environments

| Environment | Web/API | Database | Data |
|---|---|---|---|
| Local | `next dev` on laptop | Local Postgres container **or** Neon dev branch | Synthetic only |
| Preview | Vercel preview deployments per PR | Neon branch `dev` (shared) | Synthetic only |
| Production | Vercel production → `health.goutamprusty.com` | Neon `main`/production | Real health data |

Rules: production credentials never used locally or in preview; preview deployments must not be able to reach production DB (separate env var scopes in Vercel); preview URLs require auth like production and contain no real data.

## 3. Local development

Prereqs: Node LTS (version pinned in T-001), pnpm, Docker (optional local Postgres), Android Studio (JDK 17), Samsung phone for device work.
Steps (documented in repo README at T-001): copy `.env.example` → `.env.local`; run local Postgres or set Neon dev URL; `pnpm db:migrate`; `pnpm db:seed`; `pnpm bootstrap:owner` (T-004); `pnpm dev`. Android points to the dev server via LAN/ngrok-style tunnel or the dev deployment (HTTPS required, cleartext disabled even in dev except debug network config for emulator `10.0.2.2` — debug only).

## 4. Configuration and secrets

| Variable | Scope | Notes |
|---|---|---|
| `DATABASE_URL` (pooled) | server | Neon pooled connection string, `sslmode=require` |
| `DATABASE_URL_UNPOOLED` | migration runner only | Direct connection for migrations |
| `BETTER_AUTH_SECRET` | server | ≥ 32 random bytes; rotate invalidates sessions |
| `BETTER_AUTH_URL` / `APP_BASE_URL` | server | `https://health.goutamprusty.com` |
| `ALLOW_SIGNUP` | server | `false` in production (also enforced by owner-exists check) |
| `USDA_FDC_API_KEY` | server | never exposed to clients/repo (FDC deactivates leaked keys) |
| `RATE_LIMIT_*` | server | per OD-10 |
| `OBJECT_STORAGE_*` | server | P2 only |
| `BACKUP_AGE_RECIPIENT` | CI | public key only; private key offline with owner |
| `BACKUP_BUCKET_*` | CI | credentials scoped to write-only for backup bucket |
| `LOG_LEVEL` | server | |

Storage of secrets: Vercel encrypted env vars (production scope), GitHub Actions secrets for CI, owner's password manager for master copies. `.env*` gitignored; `.env.example` has names only. Env schema validated at boot (fails fast).

## 5. Production deployment

1. Vercel project linked to repo (monorepo root directory `apps/web`; build command via pnpm workspace filter).
2. Production env vars set; preview env vars point to the `dev` Neon branch.
3. Neon production project/branch created (region near India users — e.g. Singapore/Mumbai if offered; **Needs verification** of available regions; pick lowest latency to Vercel function region). Set Vercel function region to match.
4. Deploy; run migrations (§7) before promoting.
5. Run `bootstrap:owner` once against production (owner sets a strong password; sign-ups already disabled).
6. Smoke tests (§10).
7. Point Android build at the production base URL.

Release process: trunk-based on `main`; PR → CI green → merge → Vercel creates production deployment (or manual promote). Tag releases `web-vX.Y.Z`, `android-vX.Y.Z`. Android releases are manual signed builds. Keep a **rollback plan**: Vercel instant rollback to previous deployment (valid only if schema is backward compatible — hence expand/contract migrations).

## 6. Domain and DNS

- Domain `goutamprusty.com` is owned by the owner (registrar/DNS provider not specified — **OD-01 sub-question**).
- Add `health.goutamprusty.com` to the Vercel project; create the DNS record Vercel displays (typically a CNAME for a subdomain — use the exact value shown in the Vercel dashboard; **Needs verification** at setup).
- TLS certificate is issued automatically by Vercel after DNS validation.
- Add HSTS (start with a short max-age, raise after verification; avoid `preload` until stable).
- Optional CAA record limiting issuers; optional DNSSEC if the registrar supports it.
- Do not host other sensitive services on sibling subdomains sharing cookies; set cookies host-only (no `Domain` attribute).

## 7. Database setup and migrations

- Neon project (Free plan initially); roles: `owner/migrator` (DDL) and `app` (DML only, least privilege). Store both credentials separately.
- Drizzle Kit generates SQL migrations committed to the repo (`apps/web/drizzle/*.sql`). **Never run migrations at request time or on app boot.**
- Procedure: (1) create a Neon branch of production (or restore point) before risky migrations — note that branches of production contain real data; delete them promptly and treat as production-grade secrets; (2) run `pnpm db:migrate` with the unpooled migrator URL (`DATABASE_URL_UNPOOLED`) from the owner machine or a protected CI job triggered manually; (3) run `pnpm db:seed` to update reference catalogues idempotently; (4) verify; (5) deploy app.
- Expand → migrate → contract only; Android clients may lag by weeks.
- Compaction job for `sync_changes` and expired `idempotency_keys`/lab drafts/exports: manual script initially (T-027), optional daily scheduled workflow later.

### 7.1 Development Rollback and Forward-Fix Procedure

- **Preferred approach (Forward-Fix):** In production and shared branches, always forward-fix by generating a new additive migration (`pnpm db:generate`) and applying it via `pnpm db:migrate`.
- **Development-Only Reset / Rollback:**
  - For local container: `docker rm -f vitaliq-postgres-test` followed by rerunning the container command drops all local ephemeral state cleanly.
  - For Neon development branch (`dev`): If an uncommitted or broken migration was applied during local development, Neon branch restore or creating a new ephemeral branch from parent `main` provides an instant reset without touching production. Never execute destructive drop commands or schema pushes against shared branches.

### 7.2 Owner Bootstrap Procedure (`pnpm bootstrap:owner`)

The initial system owner is created using the dedicated bootstrap CLI:
```bash
pnpm bootstrap:owner
```

**Execution behavior:**
1. **Interactive Prompt:** By default, prompts securely on the console for owner email, password (masked, minimum 12 characters), display name, and initial workspace name. Passwords are never echoed or written to command history.
2. **Environment Variable Mode:** In scripted dev environments, parameters may be supplied via `OWNER_BOOTSTRAP_EMAIL`, `OWNER_BOOTSTRAP_PASSWORD`, `OWNER_BOOTSTRAP_NAME`, and `OWNER_BOOTSTRAP_WORKSPACE_NAME`.
3. **Atomicity:** Operates inside a single PostgreSQL database transaction:
   - Queries `workspace_members` for an existing user with role `owner`. If one exists, transaction aborts immediately with a safe notice.
   - Creates the owner user record in `users` and email/password credentials in `accounts` via the Better Auth adapter.
   - Creates the primary owner workspace in `workspaces`.
   - Links the owner via `workspace_members` with role `owner`.
   - Seeds the 8 mandatory system data sources (`manual`, `doctor360_scale`, `health_connect`, `samsung_health`, `lab_import`, `synthetic`, `omron_ble`, `accuchek_ble`) for the new workspace.
   - Creates initial profile in `profiles` and initial profile version in `profile_versions`.
4. **Idempotency Guarantee:** Re-running `pnpm bootstrap:owner` on an already-bootstrapped database detects the existing owner and safely exits without creating duplicate users, workspaces, or data sources.
5. **Registration Lockout:** Once bootstrapped, all subsequent public registrations are rejected server-side (`403 Forbidden` / `REGISTRATION_DISABLED`).

## 8. Backups and recovery

### 8.1 Layers
| Layer | What | Notes |
|---|---|---|
| Provider restore | Neon point-in-time/branch restore | Free-plan history window **Needs verification**; do not rely on it alone |
| Logical backups | `pg_dump` (custom format) of production, encrypted with `age` to the owner's public key, uploaded to a private bucket | Daily or weekly (OD-09); retention e.g. 14 daily + 12 monthly |
| Exports | User-level JSON/CSV exports | Complementary, not a backup substitute |
| Android | Local DB is a cache; no backup needed | |

Scheduler: GitHub Actions scheduled workflow (free minutes limit **Needs verification**) or owner's machine cron. Vercel Hobby cron (daily, imprecise) is not used for backups because dumps are better run outside serverless time limits.

### 8.2 Bucket
Private S3-compatible bucket (Cloudflare R2 / Backblaze B2 / AWS S3 — free-tier terms **Needs verification**, OD-06); write-only credentials for CI; separate owner-held read credentials; no public access; versioning on if available.

### 8.3 Restore drill (required before MVP release; repeat quarterly)
1. Download latest dump; decrypt with offline key.
2. Create a fresh Neon project/branch.
3. `pg_restore` into it.
4. Run integrity script: per-table row counts vs a manifest recorded at backup time, checksum sample of recent rows, `sync_changes` max seq.
5. Point a staging deploy at it; sign in; spot-check dashboards.
6. Record duration (RTO) and data age (RPO); delete the restored copy.
Targets (personal): RPO ≤ 24 h, RTO ≤ 4 h.

### 8.4 Disaster scenarios
Neon outage → wait or restore dump to alternate Postgres host (portable stack); accidental purge → restore latest dump (client Room caches may still hold recent rows; do a manual re-upload only via a documented script); compromised credentials → §12 runbook.

## 9. Costs, limits and volume

### 9.1 Expected monthly cost (initial)
| Item | Plan | Cost |
|---|---|---|
| Domain | existing | already owned (renewal cost per registrar) |
| Vercel | Hobby (non-commercial, personal use only) | $0 |
| Neon | Free | $0 |
| Object storage (backups; later lab files) | provider free tier | ≈ $0 (low volume) — verify |
| GitHub Actions | free allowance | $0 — verify |
| USDA FDC | free API key | $0 |
| Error tracking / analytics | none | $0 |

### 9.2 Limits that matter (as published; recheck)
| Service | Limit | Effect |
|---|---|---|
| Neon Free | 100 CU-hours/project/month, 1 GB storage/project (another page cited 0.5 GB—verify), 5 GB egress, scale-to-zero after 5 min idle | Exceeding limits suspends compute / blocks writes until next window or upgrade; no overage billing; cold start latency on first request |
| Vercel Hobby | Non-commercial personal use; cron jobs once/day with imprecise timing (legacy cron; newer Schedules beta noted) | Fine for MVP (no required cron); commercial use would require Pro ($20/mo per Vercel pricing page) |
| USDA FDC | 1,000 requests/hour/IP | Ample |
| OFF (P2) | per-endpoint rate limits; custom User-Agent | Cache lookups |

### 9.3 Upgrade triggers
Neon storage > 70 % of cap or CU-hours > 80 %; need for always-on compute (cold starts annoying); Vercel usage warnings or any commercial angle; need for multi-user. Launch plan pricing seen: $0.106/CU-hour compute, $0.35/GB-month storage (pay-as-you-go).

### 9.4 Volume estimate
See DATABASE_DESIGN §12: heart-rate bucketing dominates (~100 MB/year). Compute usage is tiny for one user; CU-hour consumption depends mostly on scale-to-zero behaviour and sync frequency (each sync wakes compute). Monitor in Neon console monthly.

### 9.5 Free tiers are not guaranteed
Portable design: plain Postgres + standard Next.js; documented migration to alternative host/DB (e.g. any managed Postgres; Docker on a small VPS) in ADR-001/002 consequences.

## 10. Production release checklist

- [ ] CI green on release commit; migration applied; app deployed
- [ ] `ALLOW_SIGNUP=false`, owner exists, second signup attempt refused
- [ ] HTTPS valid, HSTS set, security headers verified
- [ ] Unauthenticated `/api/v1/*` health data routes return 401
- [ ] Cross-workspace test suite passed against the release build
- [ ] Rate limiting verified in production
- [ ] Backup job ran; restore drill completed and recorded
- [ ] Logging audit: no health values in Vercel logs (spot check with synthetic entry)
- [ ] Android build points to production, `allowBackup=false`, signed
- [ ] Smoke test: add BP on web → appears on Android after sync → export works
- [ ] Free-tier limit review recorded
- [ ] PROJECT_STATUS and docs updated

## 11. Monitoring

| Signal | Method |
|---|---|
| Uptime | External free uptime checker on `/api/v1/health` (no data) |
| Errors | Vercel logs + (optional) scrubbed error tracker (OD-14) |
| Sync health | In-app Sync status + `GET /sync/status`; owner reviews weekly |
| DB usage | Neon console: storage, CU-hours, monthly review |
| Backups | Workflow failure notification (email) |
| Security | Audit log review; failed-login alerts |

## 12. Runbooks (to be expanded into `docs/runbooks/` during T-027)

- **Reset owner password** (no email service): run admin script against production with migrator role after confirming identity.
- **Credential compromise**: rotate `BETTER_AUTH_SECRET`, DB passwords, API keys; revoke sessions; review audit log; restore from backup if tampering suspected.
- **Neon limit hit**: identify cause; prune/aggregate heart-rate data per OD-11; upgrade plan if needed.
- **Failed migration**: stop deploy; use Neon restore/branch; apply forward fix.
- **Purge verification**: run counts script, confirm zero rows, confirm bucket objects deleted.
- **Rotate Android tokens**: server-side revoke all sessions → app re-authentication.
- **Rollback**: Vercel rollback + verify schema compatibility.
