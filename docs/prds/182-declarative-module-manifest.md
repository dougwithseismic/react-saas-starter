# PRD 182: Declarative Module Manifest & Core/Optional Enforcement

## Goal

Give every fork of the starter a single, battle-tested, code-first way to pick which parts of the platform are active (Django `INSTALLED_APPS` / Strapi `config/plugins.ts` pattern) without splitting the monorepo into 40 npm packages or breaking future upgrades.

Core (auth, organisations, billing/payments, email, outbox/hooks, analytics, admin shell, audit, security, flags, notifications, agent tools, site foundation) is always on. Optional domain modules are toggled in one buyer-owned file (`packages/contracts/src/app/modules.ts`) using presets (`all`, `saas`, `creator`, `commerce`, `minimal`) or per-module flags, enforced across server API routes, background tasks, MCP tools, Admin navigation, and `⌘K` command search.

## Locked decisions

- **Default preset is `"all"`** in the starter repo so `starter.withseismic.com` and existing clones keep 100% of existing features active with zero behaviour change.
- **Buyer-owned config path:** `packages/contracts/src/app/modules.ts` is inside the protected `app/` zone and never overwritten by upstream upgrades.
- **Dependency resolution:** Optional modules declare their prerequisites (e.g. `courses` depends on `store` and `paywalls`; `reviews` depends on `store`; `affiliates` depends on core billing). `resolveModules()` resolves presets + overrides + dependency closure deterministically and exposes why a module is enabled (preset, explicit, or required-by).
- **Server enforcement:** Disabled modules return `404` with `{ error: { code: "MODULE_DISABLED", message, module } }` on their registered API prefixes, skip their scheduled tasks, and omit their tools from MCP/WebMCP discovery & invocation.
- **Admin UI enforcement:** `Admin` sidebar (`nav.ts`) and `⌘K` search (`admin-search/registry.ts`) hide items belonging to disabled modules. `Admin → Developers → Platform` shows the active preset, enabled/disabled modules (`DataTable`), protected buyer zones, and detected custom `app` schema tables.
- **Zero migrations:** Pure code + runtime registry; no database migration required.

## Acceptance criteria

- WHEN `resolveModules({ preset: "minimal" })` runs, the system SHALL enable only Core (zero optional modules), and WHEN `resolveModules({ preset: "saas" })` runs, it SHALL enable SaaS essentials (`forms`, `experiments`, `support`, `roadmap`, `credits`, `automations`, `links`, `affiliates`) while keeping creator/commerce modules (`courses`, `community`, `events`, `bookings`, `newsletter`, `store`) disabled.
- WHEN a module with prerequisites is explicitly enabled (e.g. `{ preset: "minimal", modules: { courses: true } }`), the system SHALL either auto-enable its required dependencies (`store`, `paywalls`) and record `enabledBy: "dependency"` in the resolved manifest, AND WHEN a module is explicitly set to `false` while a dependent module is explicitly `true`, `resolveModules` SHALL throw a clear configuration error naming both modules.
- WHEN an HTTP request hits an API route belonging to a disabled optional module (e.g. `/api/bookings/*` or `/api/admin/bookings/*` when `bookings` is disabled), the server SHALL respond `404` with `code: "MODULE_DISABLED"` before the module handler runs.
- WHEN `GET /api/platform/modules` is called, the server SHALL return `{ preset, enabled: string[], modules: ... }` (public, safe metadata with no secrets) so the web shell and admin UI know which modules are active.
- WHEN `GET /api/admin/developers/platform` is called by an admin or viewer, the server SHALL return the full platform manifest (preset, every core and optional module with status/category/dependencies/routePrefixes, protected buyer zones, and starter version metadata); signed-out callers SHALL get `401` and non-admin users SHALL get `403`.
- WHEN a module is disabled, its scheduled background jobs SHALL be skipped by `TaskScheduler`, its MCP tools SHALL be omitted from `tools/list` and refused if invoked, and its sections SHALL be hidden from the Admin sidebar and `⌘K` search.
- WHEN an admin opens `/admin/developers?tab=platform`, the UI SHALL render KPI cards (`Preset`, `Optional modules`, `Custom app tables`, `Protected zones`), a searchable `DataTable` of all Core & Optional modules (10 rows/page default), and a Protected Buyer Zones card.

## Tasks

1. **Contracts (`packages/contracts/src/modules.ts` & `packages/contracts/src/app/modules.ts`):**
   - Define `coreModuleCatalogue` and `optionalModuleCatalogue` (20 coarse-grained optional modules with id, label, category, description, dependencies, apiPrefixes, adminPaths, mcpToolPrefixes, schedulerPrefixes).
   - Implement `modulePresets` (`all`, `saas`, `creator`, `commerce`, `minimal`), `defineModules()`, `resolveModules()`, `isModuleEnabled()`, `moduleForApiPath()`, `moduleForAdminPath()`, `moduleForToolName()`, `moduleForTaskName()`, and Zod DTO schemas for `GET /api/platform/modules` and `GET /api/admin/developers/platform`.
   - Export buyer config from `packages/contracts/src/app/modules.ts` (default `preset: "all"`) and re-export from `packages/contracts/src/index.ts`.
2. **Server enforcement (`apps/server/src/modules/platform/` & wiring):**
   - Add `apps/server/src/modules/platform/service.ts` and `routes.ts`: public `GET /api/platform/modules` and admin `GET /api/admin/developers/platform` (behind `requireAdmin`).
   - Add `moduleGuard` middleware in `apps/server/src/app.ts` using the resolved `PlatformModules` (injectable via `AppOptions` for clean testing without mutating global config!).
   - Wire optional module gating into `apps/server/src/lib/scheduler.ts` (skip tasks whose module is disabled) and `apps/server/src/modules/agent-tools/registry.ts` (hide/block tools belonging to disabled modules).
3. **Web enforcement & `Admin → Developers → Platform` UI:**
   - Add `apps/web/src/features/platform/queries.ts` (fetches `/api/platform/modules` and `/api/admin/developers/platform`).
   - Update `apps/web/src/features/admin/nav.ts`, `apps/web/src/features/admin/layout.tsx`, and `apps/web/src/features/admin-search/registry.ts` to filter sections and search results by enabled modules.
   - Add `Platform` tab to `Admin → Developers` (`apps/web/src/features/admin/developers-platform.tsx` and `developers.tsx`) using `KpiGrid`, `KpiCard`, and `DataTable`.
4. **Tests & docs:**
   - Unit tests for `resolveModules()`, dependency conflicts, presets, and path/tool/task matchers in `packages/contracts`.
   - Server integration tests verifying `404 MODULE_DISABLED`, MCP tool hiding, scheduler skipping, and `GET /api/admin/developers/platform` RBAC (401/403/200).
   - Playwright e2e test covering `/admin/developers?tab=platform` on desktop & mobile.
   - Changelog entry in plain value-first language.

## Implementation Notes

- **Shipped:** PR #405 (`c7ca47738`), 2026-12-13, no migration.
- **Built:** `packages/contracts/src/modules.ts` (8 Core + 20 Optional modules, 5 presets `all|saas|creator|commerce|minimal`, transitive DAG dependency resolver, path/admin/tool/task matchers, `protectedBuyerZones`), buyer-owned `packages/contracts/src/app/modules.ts`, `apps/server/src/modules/platform/{service,middleware,routes}.ts`, scheduler & MCP tool gating, `filterAdminGroups` in `apps/web/src/features/admin/nav.ts`, and `Admin → Developers → Platform` (`developers-platform.tsx`).
- **Verified live on https://starter.withseismic.com:** Railway `server` + `web` `SUCCESS`, `GET /api/platform/modules` 200 (`preset: "all"`, 20/20 optional enabled), `GET /api/admin/developers/platform` 401 signed out, `/admin/developers?tab=platform` renders 4 KPI cards (`All modules`, `20 / 20`, `0`, `7`), 28-module searchable `DataTable` (`Showing 1–10 of 28`), Custom app tables & Protected buyer zones cards with 0 console/network errors.
- **Open:** None.
