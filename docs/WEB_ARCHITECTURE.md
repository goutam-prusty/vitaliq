# Web Architecture

Next.js (App Router) + TypeScript + React. Same deployable also hosts the REST API (SYSTEM_ARCHITECTURE §3). Versions pinned at T-001 (**Needs verification**: current Next.js/React/Drizzle/Better Auth stable versions).

## 1. Goals

Desktop-first, responsive dashboard; fast reads; safe forms; no direct DB access from client code; shared contracts with the backend.

## 2. Stack choices

| Concern | Choice | Notes |
|---|---|---|
| Framework | Next.js App Router | Server Components for data-heavy pages; client components for interactive forms/charts. |
| Language | TypeScript strict | `noUncheckedIndexedAccess` on. |
| UI components | shadcn/ui (Radix primitives + Tailwind CSS) | Copy-in components, no heavy runtime library, good accessibility defaults. Alternative: Mantine. Decision ADR-013 (provisional). |
| Charts | Recharts or visx/uPlot (decide at T-012) | Needs: gaps for missing data, dual units, accessible table fallback. Avoid libraries that interpolate nulls to zero by default. |
| Forms | React Hook Form + Zod resolver | Zod schemas from `packages/contracts`. |
| Server state | TanStack Query for client-side fetching/mutations | Server Components fetch initial data; client mutations invalidate queries. |
| Client state | URL search params for filters (date range); React state locally; no global store | Avoid Redux/Zustand unless needed. |
| Tables | TanStack Table | History tables with sorting/pagination. |
| Dates | date-fns / Temporal polyfill-free approach with `Intl` | Always format with the record's stored offset/local date for history. |

## 3. Routing (App Router)

```
app/
  (public)/sign-in
  (app)/layout.tsx                 authenticated shell (sidebar, header, date-range control)
  (app)/page.tsx                   Overview dashboard
  (app)/trends/                    metric explorer (?metric=&range=)
  (app)/blood-pressure/            list + add + session view
  (app)/glucose/
  (app)/body/                      weight & composition history
  (app)/activity/                  steps, sleep, exercise, heart
  (app)/nutrition/                 diary (?date=), summary
  (app)/nutrition/foods/           catalogue + create/edit, USDA search
  (app)/labs/                      reports list, trends
  (app)/labs/import/               prompt → paste → review → confirm
  (app)/data/                      export, devices, sync status, purge
  (app)/settings/                  profile, preferences, security (sessions, password)
  api/auth/[...all]/route.ts       Better Auth handler
  api/v1/**/route.ts               REST API
```
Route protection & security: `(app)/layout.tsx` performs server-side session and active-workspace validation via `resolveAuthContext` and redirects unauthenticated or unauthorized users to `/sign-in`. Request-level dynamic Content-Security-Policy (CSP) with per-request nonce generation and baseline security headers are handled by Next.js 16 `src/proxy.ts`. Coarse proxy-level checks are not an authorization boundary; **authorization must always be enforced in the data layer/API handlers.**

## 4. Data fetching

| Case | Approach |
|---|---|
| Initial page data | Server Components call **service functions** from `server/modules/*` directly (same code the API uses) with the session's workspace — no HTTP self-call. |
| Mutations from the UI | Client components call the REST API (`/api/v1/...`) through a typed client (generated from OpenAPI or thin wrapper around fetch with Zod-parsed responses). This keeps the web app a real API consumer and avoids Server Action divergence. |
| Charts | Client components fetch aggregated series via `/observations?group=` and `/dashboard/overview`. |
| Caching | Dynamic by default for health data (`no-store`); no shared/CDN caching of authenticated responses; `Cache-Control: private, no-store` on API responses. |
| Cold start | Skeleton states; retry once on connection timeout (Neon wake). |

Server Actions are **not** used for writes in MVP (one mutation path = API). Revisit via ADR if it reduces code materially.

## 5. Component structure

```
src/
  components/ui/            shadcn primitives
  components/charts/        TrendChart, BpScatter, SleepStagesBar, DataGapAware wrappers
  components/health/        MetricCard, ProvenanceBadge, EstimateBadge, MissingDataNote, UnitToggle
  features/<domain>/        domain-specific forms, tables, hooks
  lib/                      api-client, formatters (units, dates), query keys
  server/                   (see SYSTEM_ARCHITECTURE) never imported by client components (enforced by `server-only` import + lint rule)
```
Shared display rules: every metric value component takes `{value|null, unit, source, isEstimate, measuredAt}`; `null` renders "—" with tooltip "No data"; estimate badge for scale composition and user-estimated nutrition.

## 6. Authentication (web)

Better Auth (Next.js integration, Drizzle adapter) with email+password; cookie session; sign-up route disabled after the owner exists (server-side check + env flag). Sign-in page has rate limiting and generic error messages. Session revalidation on privileged actions (export, purge) via recent-auth requirement (re-enter password within 5 minutes). Auth lives behind `server/auth` so a change of library is local (ADR-008, R14).

## 7. API integration

- Typed client in `lib/api-client` using Zod schemas from `packages/contracts` for parsing.
- Problem-details errors mapped to form field errors and toasts.
- Idempotent PUT with client-generated UUIDv7 for creates (so double-submit is harmless).
- Optimistic UI only for low-risk toggles; health entries confirm after server response.

## 8. Key screen behaviours (technical)

| Screen | Behaviour |
|---|---|
| Overview | Single `/dashboard/overview` call; per-card availability states; date range in URL. |
| BP/Glucose entry | Defaults to now in profile timezone; computes `local_date`/offset from selected timezone; soft warnings from API surfaced inline; mmol/L ↔ mg/dL toggle without losing typed value. |
| Nutrition diary | Date navigation; add item dialog with search (own catalogue first, USDA tab); totals show "incomplete" chips for unknown nutrients. |
| Lab import | 4-step wizard state held server-side as a `draft` batch (survives refresh); review table with inline edit; commit button disabled until all blocking errors resolved. |
| Data page | Export request, download; purge requires typed confirmation + recent auth. |

## 9. Performance

Server-render shells; stream sections with Suspense; paginate lists (cursor); chart series downsampled server-side (e.g. max ~500 points); avoid loading entire histories.

## 10. Security specifics

Strict CSP (no inline scripts except nonce'd Next scripts), `X-Content-Type-Options`, `Referrer-Policy: no-referrer`, `frame-ancestors 'none'`, HSTS. No third-party scripts/analytics/fonts from external CDNs (self-host fonts). Health values never placed in URLs. Lab JSON pasted via textarea posted to API (not stored in localStorage). Clear sensitive form state on unmount.

## 11. Accessibility

WCAG 2.2 AA target; keyboard operable forms and tables; focus management in dialogs; charts provide a "View as table" toggle; color not sole signal; reduced-motion respected.

## 12. Testing hooks

`data-testid` conventions; Playwright E2E against a seeded synthetic dataset; component tests with Testing Library; Zod contract tests shared with backend.

## 13. Limitations

Vercel Hobby (non-commercial, function duration/cron limits — verify at deploy); Neon cold starts; no offline web support (no PWA in MVP; installable PWA is a Phase 2 consideration).
