# Technical Versions & Tooling Baseline

**Verification Date:** 2026-11-28  
**Environment:** Windows (Development Host), Vercel Serverless (Target Web/API), Neon Serverless PostgreSQL (Target Database), Android (Target Mobile)  
**Verification Method:** Official npm registry metadata (`npm view`), Node.js release index, and package peer-dependency inspection.

---

## 1. Core Runtime and Tooling

| Technology | Selected / Pinned Version | Status / Channel | Verification Date | Official Source | Compatibility & Notes |
|---|---|---|---|---|---|
| **Node.js** | `v24.22.3` (or `v26.13.1`) | Active/Maintenance LTS ("Krypton" / "Lithium") | 2026-11-28 | `nodejs.org/dist/index.json` | Host machine currently runs `v24.22.3` (Maintenance LTS, released 2026-11-10). Satisfies Next.js 16 (`>=20.9.0`), pnpm 12 (`>=18`), and TypeScript 5.9 (`>=16.20.0`). |
| **pnpm** | `12.23.0` | Stable (`latest`) | 2026-11-28 | `registry.npmjs.org/pnpm` | Released 2026-11-22. Node engine: `>=18`. Installed globally on host and pinned in `packageManager` field of root `package.json`. |
| **Git** | `2.56.1.windows.1` | Stable | 2026-11-28 | Local environment | Git is installed and initialized on branch `main`. |

---

## 2. Web Application & Backend Framework

| Technology | Selected / Pinned Version | Status / Channel | Verification Date | Official Source | Compatibility & Notes |
|---|---|---|---|---|---|
| **Next.js** | `16.4.6` | Stable (`latest`) | 2026-11-28 | `registry.npmjs.org/next` | Released 2026-11-09. Peer dependencies: `react: "^18.2.0 || ^19.0.0"`, `react-dom: "^18.2.0 || ^19.0.0"`. Node engine: `>=20.9.0`. Full App Router, Route Handlers, and Server Components support. |
| **React** | `19.3.1` | Stable (`latest`) | 2026-11-28 | `registry.npmjs.org/react` | Released 2026-10-14. Fully compatible with Next.js 16.4.6 peer dependencies. |
| **React DOM** | `19.3.1` | Stable (`latest`) | 2026-11-28 | `registry.npmjs.org/react-dom` | Released 2026-10-14. Peer dependency: `react: "^19.3.1"`. |
| **TypeScript** | `5.9.3` | Stable (`latest 5.x`) | 2026-11-28 | `registry.npmjs.org/typescript` | While TypeScript 7.0.2 is published, `typescript-eslint` (bundled with `eslint-config-next@16.4.6`) strictly requires `typescript: ">=4.8.4 <6.1.0"` and aborts on TS 7.0. Therefore, TypeScript is pinned to `5.9.3` to ensure a completely clean, zero-warning linter and typecheck pipeline. Strict mode enabled (`noUncheckedIndexedAccess: true`). |
| **server-only** | `0.0.1` | Stable | 2026-11-28 | `registry.npmjs.org/server-only` | Enforces server-only boundary pattern preventing server utilities/secrets from leaking into client bundles. |

---

## 3. Database & ORM (Evaluated for T-003)

| Technology | Selected / Pinned Version | Status / Channel | Verification Date | Official Source | Compatibility & Notes |
|---|---|---|---|---|---|
| **Drizzle ORM** | `0.45.4` | Stable (`latest`) | 2026-11-28 | `registry.npmjs.org/drizzle-orm` | Released 2026-10-08. Avoids unstable `1.0.0-rc.6`. Fully compatible with `@better-auth/drizzle-adapter@1.7.28` (which accepts `^0.45.2 || >=1.0.0-rc.1 <2.0.0`). |
| **Drizzle Kit** | `0.31.11` | Stable (`latest`) | 2026-11-28 | `registry.npmjs.org/drizzle-kit` | Released 2026-09-21. Satisfies Better Auth peer dependency requirement (`>=0.31.4`). CLI tool for migration generation and schema prototyping. |
| **Neon Serverless Driver** | `1.2.2` (`@neondatabase/serverless`) | Stable (`latest`) | 2026-11-28 | `registry.npmjs.org/@neondatabase/serverless` | Satisfies `drizzle-orm` peer dependency (`>=0.10.0`). Provides WebSocket/HTTP pooled querying for Vercel Serverless Functions. |

---

## 4. Authentication (Evaluated for T-004)

| Technology | Selected / Pinned Version | Status / Channel | Verification Date | Official Source | Compatibility & Notes |
|---|---|---|---|---|---|
| **Better Auth** | `1.7.29` (previously evaluated as `1.7.28`) | Stable (`latest`) | 2026-11-30 | `registry.npmjs.org/better-auth` | Installed in `apps/web`. Peer dependencies explicitly verified: `next: "^14.0.0 || ^15.0.0 || ^16.0.0"`, `react: "^18.0.0 || ^19.0.0"`, `drizzle-orm: "^0.45.2 || >=1.0.0-rc.1 <2.0.0"`, `drizzle-kit: ">=0.31.4"`. Built-in dependency: `zod: "^4.5.4"`. |
| **Better Auth Drizzle Adapter** | `1.7.29` (`@better-auth/drizzle-adapter`) | Stable (`latest`) | 2026-11-30 | `registry.npmjs.org/@better-auth/drizzle-adapter` | Peer dependencies: `drizzle-orm: "^0.45.2 || >=1.0.0-rc.1 <2.0.0"`, `@better-auth/core: "^1.7.29"`. Verified drop-in compatibility with Drizzle ORM `0.45.4`. |

---

## 5. Validation & OpenAPI Generation

| Technology | Selected / Pinned Version | Status / Channel | Verification Date | Official Source | Compatibility & Notes |
|---|---|---|---|---|---|
| **Zod** | `4.6.7` | Stable (`latest`) | 2026-11-28 | `registry.npmjs.org/zod` | Released 2026-10-12. Avoids `4.1.13-beta.0`. Required by Better Auth (`^4.5.4`). Standard validation library for edge contracts and environment variables. Uses `error.issues` for error traversal in Zod 4. |
| **Zod to OpenAPI** | `9.1.0` (`@asteasolutions/zod-to-openapi`) | Stable (`latest`) | 2026-11-28 | `registry.npmjs.org/@asteasolutions/zod-to-openapi` | Released 2026-07-19. Peer dependency: `zod: "^4.0.0"`. Resolves previous open question regarding Zod v4 compatibility. Generates OpenAPI 3.1 specifications directly from Zod schemas in `packages/contracts` (T-002). |

---

## 6. Code Quality & Tooling Pipeline

| Tool | Selected / Pinned Version | Purpose |
|---|---|---|
| **Prettier** | `3.10.1` | Automated code formatting across all JS/TS/JSON/YAML/MD files. |
| **ESLint** | `9.22.0` | Pluggable linting engine. |
| **eslint-config-next** | `16.4.6` | Next.js flat configuration integrating Core Web Vitals and TypeScript rules. |
| **Vitest** | `5.1.2` | Fast, lightweight TypeScript unit test runner. |
| **Redocly CLI** | `2.84.0` | OpenAPI 3.1 specification validator and linter (`@redocly/cli`). |

---

## 7. Web UI & Testing Tooling Baseline (T-010)

| Tool / Library | Selected / Pinned Version | Purpose & Notes |
|---|---|---|
| **Tailwind CSS** | `4.3.5` (`tailwindcss`) | Modern CSS framework. |
| **@tailwindcss/postcss** | `4.3.5` | PostCSS plugin for Tailwind CSS v4. |
| **PostCSS** | `8.5.34` | CSS transformation engine. |
| **clsx** | `2.1.1` | Class name combination utility. |
| **tailwind-merge** | `3.7.1` | Conflict-free Tailwind class merger. |
| **lucide-react** | `1.83.0` | Accessible SVG icon suite. |
| **Radix UI Primitives** | `@radix-ui/react-dialog: 1.3.1`, `@radix-ui/react-dropdown-menu: 2.2.1`, `@radix-ui/react-slot: 1.5.0`, `@radix-ui/react-tooltip: 1.4.1` | Unstyled accessible primitives compatible with React 19. |
| **@testing-library/react** | `16.3.3` | React 19-compatible component testing utilities. |
| **@testing-library/dom** | `10.4.2` | DOM testing utilities for React Testing Library. |
| **happy-dom** | `21.0.4` | Lightweight DOM environment for Vitest component tests. |
| **vitest-axe** | `0.1.0` | Vitest matchers for automated axe accessibility assertions. |
| **axe-core** | `4.14.1` | Accessibility engine for WCAG 2.2 AA testing. |
| **@playwright/test** | `1.65.1` | End-to-end browser smoke test runner. |
| **@axe-core/playwright** | `4.14.1` | Automated axe accessibility testing integration for Playwright. |
| **@vitejs/plugin-react** | `6.3.0` | Vite plugin enabling React 19 JSX transformation in Vitest. |

---

## 8. Compatibility Matrix Summary

```
Node.js v24.22.3 (Host) / v26.13.1 (LTS)
  └── pnpm 12.23.0
       ├── Next.js 16.4.6
       │    ├── React 19.3.1 + React DOM 19.3.1 (peer satisfied: ^19.0.0)
       │    ├── TypeScript 5.9.3 (strict mode enabled; satisfies typescript-eslint <6.1.0)
       │    └── server-only 0.0.1 (server boundary guard)
       ├── Drizzle ORM 0.45.4 + Drizzle Kit 0.31.11
       │    └── @neondatabase/serverless 1.2.2
       ├── Better Auth 1.7.29
       │    ├── Next.js peer satisfied (^16.0.0)
       │    ├── React peer satisfied (^19.0.0)
       │    ├── Drizzle ORM peer satisfied (^0.45.2)
       │    └── Drizzle Kit peer satisfied (>=0.31.4)
       ├── Tailwind CSS 4.3.5 + Radix UI Primitives (React 19 compatible)
       ├── Playwright 1.65.1 + axe-core 4.14.1 (E2E smoke & accessibility)
       └── Zod 4.6.7
            ├── Better Auth runtime dependency satisfied (^4.5.4)
            └── @asteasolutions/zod-to-openapi 9.1.0 peer satisfied (^4.0.0)
```

No peer dependency conflicts, canary packages, or unreleased betas exist in this baseline.
