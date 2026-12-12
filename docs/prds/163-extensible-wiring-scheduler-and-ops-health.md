# PRD 163 — Extensible Server Wiring, Background Task Scheduler & Ops Health

## Goal

Eliminate brittle hand-wired server composition, timer leaks, and duplicated hook wiring so the API is clean, leak-free, and easy to extend — and surface live background-worker health directly inside **Admin → Developers → Workers**.

## Locked decisions

- Purely additive/backwards-compatible API wiring: `createApp(db, auth, env, options)` supports a typed `AppOptions` object while retaining a positional fallback so existing test suites keep running unchanged.
- Zero schema changes for Part A and Part B.
- Affiliate billing hooks (`affiliates.hooks`, `affiliates.orderHooks`) stay strictly last in `buildBillingHooks` (PRD 138 lock-ordering invariant).
- Viewer roles (`role !== "admin"`) never see raw `lastError` strings on `/api/admin/developers/workers`.

## Acceptance criteria

### Part A — Scheduler, Shared Billing Wiring, AppOptions, Registries, Workers UI & PRD 162 Test Fixes
- WHEN periodic server tasks are registered in `apps/server/src/index.ts`, the system SHALL register all 49 tasks through `createTaskScheduler` (`apps/server/src/lib/scheduler.ts`) with automatic `.unref()`, overlap protection, structured logging, and leak-free `stopAll()` shutdown (fixing all 8 previously leaked intervals).
- WHEN billing is constructed in either `index.ts` or `app.ts`, the system SHALL assemble listeners through one shared `createWiredBilling` / `buildBillingHooks` factory (`apps/server/src/modules/billing/wiring.ts`) — ensuring `paidWelcomeHooks` runs in production and affiliate listeners stay strictly last.
- WHEN `createApp` is called with `AppOptions` or legacy positional arguments, the system SHALL mount middleware and cache invalidation via declarative registries (`apps/server/src/lib/registries.ts`) and inject one shared Pino `logger` into `apiRoutes` (eliminating 29 redundant logger allocations).
- WHEN an admin opens **Admin → Developers → Workers** (`GET /api/admin/developers/workers`), the system SHALL display a searchable, sortable 10/page `DataTable` of all active periodic workers with status, interval, run count, error count, last duration, last run time, and admin-only error details.
- WHEN `pnpm verify` runs across the monorepo, all pre-existing PRD 162 test assertions (`providers.test.ts`, `analytics.test.ts`, `posthog.test.ts`, `feature-catalogue.test.ts`, `admin-search.test.tsx`) SHALL pass green.

### Part B — Modular Route Registrars & Agent Tools Decomposition
- WHEN `apps/server/src/routes/index.ts` (1,751 lines) and `apps/server/src/modules/agent-tools/tools.ts` (2,004 lines) are inspected, each SHALL be split into cohesive domain sub-modules under ~600 lines with thin barrel/coordinator entrypoints and zero behavior regressions.

## Tasks

- **Part A:** `lib/scheduler.ts`, `lib/registries.ts`, `modules/billing/wiring.ts`, `app.ts`, `index.ts`, `routes/index.ts`, `modules/hooks/routes.ts`, `packages/contracts/src/app-events.ts`, `apps/web/src/features/admin/developers-workers.tsx`, unit + e2e tests, PRD 162 test fixes, handbook updates.
- **Part B:** Split `apps/server/src/routes/index.ts` into domain route registrars and split `apps/server/src/modules/agent-tools/tools.ts` into domain tool modules.

## Implementation Notes

- **Part A (LIVE 2026-12-12, `3bb7accf7`, PR #377, no migration):** Built `createTaskScheduler` with live `snapshot()` telemetry (fixing 8 leaked shutdown intervals, trimming `apps/server/src/index.ts` 1,478 → 631 lines), `lib/registries.ts`, `modules/billing/wiring.ts` (fixing missing production `paidWelcomeHooks`), `AppOptions` overload in `app.ts`, shared logger injection in `routes/index.ts` (eliminating 29 redundant logger instances), `GET /api/admin/developers/workers` + `Admin → Developers → Workers` 10/page `DataTable` tab, and fixed all 7 pre-existing PRD 162 test mismatches (`@repo/web` 1,729/1,729, Playwright `developers.spec.ts` 36/36). Verified live on `https://starter.withseismic.com`: Railway `server` + `web` `SUCCESS`, `/health/ready` 200, `/api/admin/developers/workers` 401 signed out, `/admin/developers?tab=workers` renders **49 active workers** (`All healthy`, `Showing 1–10 of 49 · Page 1 of 5`, search filters to `newsletter.tick`, 0 console errors, 0 failed network requests).
- **Part B1 (LIVE 2026-12-12, `b253f45bf`, PR #381):** Decomposed `apps/server/src/modules/agent-tools/tools.ts` (2,004 → 415 lines) into 6 cohesive domain tool modules (`account-tools.ts`, `page-tools.ts`, `answer-tools.ts`, `experiment-tools.ts`, `media-form-tools.ts`, `handbook-site-tools.ts`) preserving exact tool order and zero behavior changes.
- **Part B2 (2026-12-12):** Decomposed `apps/server/src/routes/index.ts` (1,810 → 55 lines) into typed domain route registrars (`types.ts`, `services.ts`, `core-routes.ts`, `site-routes.ts`, `commerce-community-routes.ts`, `developer-routes.ts`), eliminating 4 remaining redundant `createLogger(env)` allocations with zero route or behavior regressions.
