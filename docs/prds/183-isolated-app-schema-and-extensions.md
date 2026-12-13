# PRD 183: Isolated Custom App Database (`pgSchema("app")`), Dual Drizzle Migrator & Full-Stack Extension Surface

## Goal

Give buyers a clean, zero-conflict home for their own database tables, migrations, and custom Admin/App pages—so upstream Core updates never collide with a buyer's schema or UI hub files.

Implements the solved Drizzle + PostgreSQL dual-schema pattern (`public` for Core/Starter, `pgSchema("app")` + `packages/db/drizzle-app/` + `app.__app_migrations` for Buyer App tables), Medusa-style core entity extension helpers, `defineWebApp()` for custom web routes & Admin sidebar sections, and `pnpm check:boundaries` wired into `pnpm verify`.

## Locked decisions

- **Core tables stay in `public`:** Zero breaking schema rename or migration on existing production databases. Core migrations remain in `packages/db/drizzle/` with Drizzle's default `drizzle.__drizzle_migrations` journal.
- **Buyer custom tables live in `pgSchema("app")`:**
  - Defined under `packages/db/src/schema/app/` (with `schema.ts` exporting `appSchema = pgSchema("app")` plus `orgExtensionColumns()` and `userExtensionColumns()` helpers, and `index.ts` as the buyer's protected barrel export).
  - Generated via `packages/db/drizzle.app.config.ts` (`pnpm db:app:generate`) into `packages/db/drizzle-app/`, tracked in `migrationsTable: "__app_migrations"`, `migrationsSchema: "app"`.
  - `migrateDatabase()` runs Core migrations first, then checks if `packages/db/drizzle-app/meta/_journal.json` exists (with >=1 entry); if so, executes `CREATE SCHEMA IF NOT EXISTS "app"` and applies App migrations using the isolated tracking table.
- **Typed DB access & introspection:** `@repo/db` exports `appSchema`, `appTables`, `listAppTables()` (returns `{ name, schema, columns }` for every table defined in `packages/db/src/schema/app/index.ts`), and passes `{ ...schema, ...appTables }` into `createDatabase()`.
- **Live Admin visibility:** `GET /api/admin/developers/platform` and `/admin/developers?tab=platform` display every custom `app` schema table detected via `listAppTables()` (with an empty-state guide showing `pnpm db:app:generate` when none are defined yet).
- **Full-stack web extensions (`apps/web/src/app/extensions.tsx`):**
  - Export `defineWebApp({ adminPages, appPages })` inside the buyer's protected `apps/web/src/app/` zone.
  - Custom admin pages mount at `/admin/app/$slug` and automatically register under an `"App"` section in the Admin sidebar (`nav.ts`) when present—zero edits to `nav.ts` or `router.tsx`.
  - Custom member pages mount at `/app/$slug` inside the signed-in App shell—zero edits to `router.tsx`.
- **Boundary enforcement (`pnpm check:boundaries`):**
  - Wired into `pnpm verify`.
  - Fails fast if: (1) any table exported from `packages/db/src/schema/app/index.ts` is not in the `"app"` Postgres schema, (2) any Core server/web/contracts file imports deep internals of `app/` outside the documented entry points (`apps/server/src/app/index`, `packages/contracts/src/app/blocks`, `packages/contracts/src/app/modules`, `packages/db/src/schema/app/index`, `apps/web/src/app/blocks`, `apps/web/src/app/extensions`), or (3) the optional module dependency graph contains unknown IDs or cycles.

## Acceptance criteria

- WHEN `migrateDatabase()` runs against a fresh PostgreSQL database with both Core migrations and sample `drizzle-app` migrations, the system SHALL apply Core migrations to `drizzle.__drizzle_migrations` and App migrations to `app.__app_migrations` without error, and running `migrateDatabase()` a second time SHALL be an idempotent no-op.
- WHEN `pnpm db:app:generate` runs, drizzle-kit SHALL target only `packages/db/src/schema/app/index.ts` and write migrations exclusively to `packages/db/drizzle-app/`, never touching `packages/db/drizzle/`.
- WHEN a buyer defines a custom table in `packages/db/src/schema/app/` using `appSchema.table(...)` (including using `orgExtensionColumns()` / `userExtensionColumns()`), `listAppTables()` SHALL return its name, `"app"` schema, and column metadata, and `Admin → Developers → Platform` SHALL display it.
- WHEN a buyer accidentally defines a table in `packages/db/src/schema/app/` in the `public` schema instead of `appSchema`, `pnpm check:boundaries` SHALL fail with a clear message naming the offending table.
- WHEN a buyer registers an admin page or member page in `apps/web/src/app/extensions.tsx` via `defineWebApp(...)`, `/admin/app/<slug>` and `/app/<slug>` SHALL render it inside the Admin/App shell, and custom admin pages SHALL appear in the Admin sidebar without editing `nav.ts` or `router.tsx`.
- WHEN `pnpm verify` runs, `pnpm check:boundaries` SHALL execute and pass.

## Tasks

1. **Dual Drizzle Schema & Migrator (`packages/db`):**
   - Create `packages/db/src/schema/app/schema.ts` (`appSchema = pgSchema("app")`, `orgExtensionColumns`, `userExtensionColumns`, `listAppTables`) and `packages/db/src/schema/app/index.ts` (documented buyer zone).
   - Create `packages/db/drizzle.app.config.ts`, `packages/db/drizzle-app/.gitkeep`, and scripts `db:app:generate` / `db:app:migrate` in `packages/db/package.json` and root `package.json`.
   - Update `packages/db/src/migrate.ts` to run Core migrations then optional App migrations (`appMigrationsFolder`), ensuring `CREATE SCHEMA IF NOT EXISTS "app"`.
   - Update `packages/db/src/index.ts` to export `appSchema`, `appTables`, `listAppTables`, `orgExtensionColumns`, `userExtensionColumns`, and merge `appTables` into Drizzle's `schema` object.
2. **Full-stack Web Extension Surface (`apps/web/src/app/extensions.tsx`):**
   - Create `apps/web/src/features/app-extensions/define.ts` (`defineWebApp`, `AppAdminPage`, `AppMemberPage`) and buyer-owned `apps/web/src/app/extensions.tsx`.
   - Add `/admin/app/$slug` and `/app/$slug` wildcard extension routes to `apps/web/src/app/router.tsx` and wire custom admin pages into `apps/web/src/features/admin/layout.tsx` / `nav.ts`.
3. **Wire `listAppTables()` into `Admin → Developers → Platform`:**
   - Update `apps/server/src/modules/platform/service.ts` and `apps/web/src/features/admin/developers-platform.tsx` to surface real detected custom `app` schema tables + `defineWebApp` registered pages.
4. **Boundary Guard (`scripts/check-boundaries.ts` + `pnpm check:boundaries`):**
   - Implement fast static + runtime boundary verification script and add `pnpm check:boundaries` to root `pnpm verify`.
5. **Tests & changelog:**
   - Real Postgres integration test in `packages/db/tests/dual-migrate.test.ts` testing dual Core + App migrations, `app.__app_migrations` isolation, idempotency, and `orgExtensionColumns()` FK cascade.
   - Unit tests for `defineWebApp`, `listAppTables`, and `check-boundaries` failure modes.
   - Changelog entry in plain value-first language.

## Implementation Notes

- **Shipped:** PR #406 (`6c584b2ca`), 2026-12-13, no Core migration.
- **Built:** Isolated `pgSchema("app")` in `packages/db/src/schema/app/{schema,index}.ts` (`appSchema`, `orgExtensionColumns`, `userExtensionColumns`, `listAppTables`, `validateAppTables`), `packages/db/drizzle.app.config.ts` & `packages/db/drizzle-app/`, dual Core + App migrator in `packages/db/src/migrate.ts` (`drizzle.__drizzle_migrations` + `app.__app_migrations`), `defineWebApp` & `apps/web/src/app/extensions.tsx` mounting `/admin/app/$slug` + `/app/$slug` with automatic Admin sidebar `"App"` group, and `apps/server/scripts/check-boundaries.ts` (`pnpm check:boundaries`) wired into `pnpm verify`.
- **Verified locally & live on https://starter.withseismic.com:** Real Postgres dual-migration test (`dual-migrate.test.ts`) verified isolated journals, FK cascade from `public.organization` to `app.organization_profiles`, and idempotent re-runs; `pnpm check:boundaries` green; Railway `server` + `web` `SUCCESS`; live `/admin/app/example` renders cleanly inside Admin shell with 0 console/network errors.
- **Open:** None.
