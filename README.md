# Vitaliq

**Personal Health Intelligence Platform**  
_Your health. Your data. Your insights._

Production domain (planned): `health.goutamprusty.com`

> **Status: Web MVP Phase (T-011 Complete).** Milestone 1 (Foundation) and Milestone 2 (Core Data APIs) are complete and accepted. Task T-010 (Web Foundation & Shell) and Task T-011 (Web Blood Pressure & Glucose Screens) are implemented with responsive navigation shell, Better Auth sign-in/out, authenticated layout guard, typed API client, clinical-neutral theme tokens, shared health components, date-range URL state, CSP/security headers, Blood Pressure capture/history/sessions/charts, Glucose capture/history/charts/unit conversion, and Playwright E2E journeys. See [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md).

---

## 1. What Vitaliq is

Vitaliq is a single-owner personal health data platform. It collects, normalizes, stores and visualizes health information that is currently scattered across Samsung Health, a Bluetooth smart scale, offline blood pressure and glucose meters, food diaries, and periodic laboratory reports.

Guiding principle: **The user owns the health data. Vitaliq organizes it. The user controls how it is collected and used.**

Vitaliq is a tracking and information tool. It is **not** a medical device and does not diagnose, treat, or give medical advice.

## 2. Applications

| App         | Stack                                                                       | Role                                                                                                                                 |
| ----------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Android app | Kotlin, Jetpack Compose, Room, Health Connect, Samsung Health Data SDK, BLE | Central **data collection** client. Offline-first. Also shows dashboards. (Reserved in `apps/android`, implementation starts T-013). |
| Web app     | Next.js, TypeScript, React                                                  | Desktop-first dashboards, nutrition, lab import, data management, export (`apps/web`).                                               |
| Backend     | Next.js route handlers (modular monolith), REST + OpenAPI                   | Single API shared by both apps (`apps/web/src/app/api/v1/*`).                                                                        |
| Database    | Neon PostgreSQL (Drizzle ORM)                                               | The one authoritative store. Room is a local cache/outbox only. (Implementation starts T-003).                                       |

## 3. Feature summary

| Area                                                           | MVP                  | Later                                     |
| -------------------------------------------------------------- | -------------------- | ----------------------------------------- |
| Auth (single owner, private)                                   | Yes                  | Multi-user UI                             |
| Manual blood pressure and glucose                              | Yes                  |                                           |
| Doctor 360 smart scale (BLE)                                   | Yes (hardware-gated) | Other scales                              |
| Samsung Health + Health Connect (read-only)                    | Yes (core metrics)   | Wider metric coverage                     |
| Dashboard and history charts                                   | Yes                  | Advanced analytics                        |
| Nutrition (custom foods, USDA search, meal logging, snapshots) | Yes                  | Recipes, Indian catalogue, OFF barcode    |
| Lab report import via pasted JSON                              | Yes                  | Original file retention                   |
| JSON/CSV export                                                | Yes                  | Backup/restore UI                         |
| Medications, supplements, journal, water                       | No                   | Phase 2 / future                          |
| AI chat, MCP, RAG                                              | No                   | Future (architecture is AI-friendly only) |

Authoritative scope: [`docs/PRODUCT_REQUIREMENTS.md`](docs/PRODUCT_REQUIREMENTS.md).

## 4. Technology stack (evaluated baseline)

Next.js + TypeScript (web and API), Drizzle ORM, Neon PostgreSQL, Better Auth, Zod, OpenAPI, Vercel (hosting), S3-compatible private storage only when file retention is built, Kotlin + Jetpack Compose + Room for Android. Full version details: [`docs/TECH_VERSIONS.md`](docs/TECH_VERSIONS.md).

## 5. Documentation index

| #   | Document                                                               | Purpose                                                                 |
| --- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| 0   | [PLANNING_ANALYSIS](docs/PLANNING_ANALYSIS.md)                         | Risks, ambiguities, verified facts, what was postponed (extra document) |
| 1   | [PROJECT_OVERVIEW](docs/PROJECT_OVERVIEW.md)                           | Vision, goals, non-goals, principles, glossary                          |
| 2   | [PRODUCT_REQUIREMENTS](docs/PRODUCT_REQUIREMENTS.md)                   | Requirements, stories, acceptance criteria, MVP split                   |
| 3   | [SYSTEM_ARCHITECTURE](docs/SYSTEM_ARCHITECTURE.md)                     | Components, boundaries, data flows                                      |
| 4   | [DATABASE_DESIGN](docs/DATABASE_DESIGN.md)                             | Entities, keys, constraints, history strategy                           |
| 5   | [API_SPECIFICATION](docs/API_SPECIFICATION.md)                         | REST conventions, endpoints, sync protocol                              |
| 6   | [ANDROID_ARCHITECTURE](docs/ANDROID_ARCHITECTURE.md)                   | Kotlin app structure, Room, sync, BLE, health SDKs                      |
| 7   | [WEB_ARCHITECTURE](docs/WEB_ARCHITECTURE.md)                           | Next.js structure, data fetching, auth                                  |
| 8   | [INTEGRATION_SPECIFICATION](docs/INTEGRATION_SPECIFICATION.md)         | Samsung, Health Connect, Doctor 360, food sources, lab JSON schema      |
| 9   | [SECURITY_AND_PRIVACY](docs/SECURITY_AND_PRIVACY.md)                   | Threats, controls, privacy of third-party AI use                        |
| 10  | [UI_UX_SPECIFICATION](docs/UI_UX_SPECIFICATION.md)                     | Navigation, screens, workflows, accessibility                           |
| 11  | [DEVELOPMENT_ROADMAP](docs/DEVELOPMENT_ROADMAP.md)                     | Phases and milestones                                                   |
| 12  | [IMPLEMENTATION_PLAN](docs/IMPLEMENTATION_PLAN.md)                     | Ordered, verifiable tasks (T-xxx)                                       |
| 13  | [TESTING_STRATEGY](docs/TESTING_STRATEGY.md)                           | Test layers, sync tests, hardware tests                                 |
| 14  | [DEPLOYMENT_AND_OPERATIONS](docs/DEPLOYMENT_AND_OPERATIONS.md)         | Environments, DNS, migrations, backups, costs                           |
| 15  | [ARCHITECTURE_DECISIONS](docs/ARCHITECTURE_DECISIONS.md)               | ADRs and open decisions                                                 |
| 16  | [DEVELOPMENT_WORKFLOW](docs/DEVELOPMENT_WORKFLOW.md)                   | ChatGPT ↔ Antigravity workflow                                          |
| 17  | [DEVELOPMENT_HANDOVER_TEMPLATE](docs/DEVELOPMENT_HANDOVER_TEMPLATE.md) | Conversation-to-conversation handover                                   |
| 18  | [PROJECT_STATUS](docs/PROJECT_STATUS.md)                               | Live status, decisions, next action                                     |
| 19  | [TECH_VERSIONS](docs/TECH_VERSIONS.md)                                 | Pinned technical versions and compatibility matrix                      |

## 6. Development workflow (short form)

`ChatGPT (coordinator) → Google Antigravity IDE (implementer) → ChatGPT (reviewer) → …`

1. ChatGPT reads `docs/PROJECT_STATUS.md` and `docs/IMPLEMENTATION_PLAN.md`, picks the next task, writes an Antigravity prompt.
2. Antigravity implements that one task, runs tests, returns a summary.
3. ChatGPT reviews against acceptance criteria and architecture, then updates docs.
4. When a conversation gets long, Claude produces a handover using `docs/DEVELOPMENT_HANDOVER_TEMPLATE.md`.

Details: [`docs/DEVELOPMENT_WORKFLOW.md`](docs/DEVELOPMENT_WORKFLOW.md).

## 7. Conventions used across all documents

- **Confirmed** = stated by the owner. **Assumption** = proposed here, not yet approved. **Needs verification** = external fact not verified against official sources. **Open decision** = requires owner approval (`OD-xx`, listed in `docs/ARCHITECTURE_DECISIONS.md`).
- Technical documentation facts were checked on **2026-11-28** unless marked otherwise.
- Terminology is defined in `docs/PROJECT_OVERVIEW.md` §8. Use those terms exactly.

---

## 8. Local Development

### Prerequisites

- **Node.js**: `v24.22.3` (Maintenance LTS) or `v26.x` (Active LTS).
- **pnpm**: `12.23.0` (required package manager).
  - Install via npm: `npm install -g pnpm@12.23.0`
- **Git**: `2.x+`.

### Quick Start

1. **Install dependencies:**

   ```bash
   pnpm install
   ```

   (Or with frozen lockfile: `pnpm install --frozen-lockfile`)

2. **Environment configuration (optional for T-001):**

   ```bash
   cp apps/web/.env.example apps/web/.env.local
   ```

   Default fallback values work out of the box in development.

3. **Start the local development server:**

   ```bash
   pnpm dev
   ```

   The web application will be accessible at `http://localhost:3000`.

4. **Verify the health endpoint:**
   ```bash
   curl http://localhost:3000/api/v1/health
   # Returns: {"status":"ok"}
   ```

### Quality Tooling Commands (Currently Available)

- **Run all unit tests:**
  ```bash
  pnpm test
  ```
- **Run TypeScript typecheck across all packages:**
  ```bash
  pnpm typecheck
  ```
- **Run ESLint checks:**
  ```bash
  pnpm lint
  ```
- **Check formatting (Prettier):**
  ```bash
  pnpm format:check
  ```
- **Auto-format files:**
  ```bash
  pnpm format
  ```
- **Generate OpenAPI 3.1 specification:**
  ```bash
  pnpm openapi:generate
  ```
- **Validate OpenAPI 3.1 specification (Redocly):**
  ```bash
  pnpm openapi:validate
  ```
- **Generate Drizzle SQL migration:**
  ```bash
  pnpm db:generate
  ```
- **Apply Drizzle SQL migrations (uses DATABASE_URL_UNPOOLED):**
  ```bash
  pnpm db:migrate
  ```
- **Seed reference metric catalogue and default data sources:**
  ```bash
  pnpm db:seed
  ```
- **Production build:**
  ```bash
  pnpm build
  ```

### Database Setup (T-003)

Vitaliq uses PostgreSQL (Neon in production/preview, with local PostgreSQL container support for development and CI).

1. **Local PostgreSQL Test Container:**

   ```bash
   docker run -d --name vitaliq-postgres-test --restart unless-stopped -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=vitaliq_test -p 5433:5432 postgres:17-alpine
   ```

2. **Environment Configuration (`apps/web/.env.local`):**

   ```env
   # Pooled connection for Next.js server runtime:
   DATABASE_URL=postgresql://user:password@endpoint-pool.neon.tech/neondb?sslmode=require
   # Unpooled connection for migration runner:
   DATABASE_URL_UNPOOLED=postgresql://user:password@endpoint-direct.neon.tech/neondb?sslmode=require
   ```

3. **Running Migrations and Seeds:**
   ```bash
   pnpm db:migrate
   pnpm db:seed
   ```

### Future Commands (Will exist after T-004)

The following commands are documented for future milestones:

- `pnpm bootstrap:owner` — Bootstrap initial owner workspace (T-004).
