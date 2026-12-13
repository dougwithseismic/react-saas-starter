---
title: Forking, modules and linear upgrades
summary: Choose active modules in packages/contracts/src/app/modules.ts, keep custom tables in the isolated PostgreSQL app schema (packages/db/src/schema/app and drizzle-app), register custom Admin and App pages in apps/web/src/app/extensions.tsx, enforce boundaries with pnpm check:boundaries, and upgrade Core linearly with pnpm starter:upgrade.
area: Operate
order: 50
---

## What it does

Forking a starter fails when upgrades rely on cherry-picking arbitrary PRDs out of git history or
when custom code and tables mix directly into Core files. This codebase uses three battle-tested
modular-monolith patterns instead:

1. **Declarative module manifest (`defineModules`)** — pick a preset (`all`, `saas`, `creator`,
   `commerce`, or `minimal`) and toggle optional domain modules in one buyer-owned file
   (`packages/contracts/src/app/modules.ts`). Core (auth, organisations, billing/payments, email,
   hooks/outbox, analytics, site foundation and admin shell) stays always on. Disabled modules
   automatically return `404 MODULE_DISABLED` on their API routes, skip background scheduler
   workers, hide their MCP/WebMCP tools, and disappear from the Admin sidebar and `⌘K` search.
2. **Isolated custom `app` database schema + full-stack `app/` zones** — buyer custom tables live
   in `packages/db/src/schema/app/` inside PostgreSQL `pgSchema("app")` with independent Drizzle
   migrations in `packages/db/drizzle-app/` tracked in `drizzle.__app_migrations`. Custom Admin
   (`/admin/app/<slug>`) and Member (`/app/<slug>`) screens register in
   `apps/web/src/app/extensions.tsx` (`defineWebApp`), beside server hooks, guards, jobs, routes
   and MCP tools in `apps/server/src/app/index.ts` (`defineApp`).
3. **Linear release upgrades (`pnpm starter:upgrade`)** — replaces the old PRD cherry-picker
   (`starter:take`). Upgrades follow linear upstream releases (`v*` tags or `latest`), print a
   **Core Drift Report** before changing anything, automatically preserve all protected buyer
   `app/` zones, exclude upstream planning files, and land Core migrations directly in
   `packages/db/drizzle/` with zero collision against `packages/db/drizzle-app/`.

## How it works

**Module selection (`packages/contracts/src/app/modules.ts`).** `resolveModules()` combines the
chosen preset, explicit `modules` overrides, and each optional module's `dependsOn` prerequisites.
Enforced at:
- HTTP layer: `moduleGuard(modules)` in `apps/server/src/app.ts` answers `404 MODULE_DISABLED`.
- Scheduler: `createTaskScheduler(logger, { modules })` skips workers owned by disabled modules.
- Agent tools: `createAgentTools(..., { modules })` omits disabled modules' tools (buyer `app_*`
  tools are never hidden).
- Admin UI: `filterAdminGroups()` in `apps/web/src/features/admin/nav.ts` filters the sidebar,
  mode menu and `⌘K` command search.
- Live visibility: `Admin → Developers → Platform` (`/admin/developers?tab=platform`) reads
  `GET /api/admin/developers/platform`.

**Isolated buyer database (`packages/db/src/schema/app/`).** Core tables remain in `public` with
migrations in `packages/db/drizzle/` (`drizzle.__drizzle_migrations`). Buyer tables use
`appSchema.table(...)` (or `orgExtensionColumns()` / `userExtensionColumns()` for 1:1 extensions
of Core entities) and generate migrations with `pnpm db:app:generate` into
`packages/db/drizzle-app/`. `migrateDatabase()` runs Core migrations first, then runs App
migrations under `drizzle.__app_migrations` (leaving Core's `drizzle.__drizzle_migrations`
completely independent).

**Boundary checks (`pnpm check:boundaries`).** Runs inside `pnpm verify` and fails if any table
in `packages/db/src/schema/app/` is defined outside the `"app"` schema, if the module dependency
graph has unknown dependencies or cycles, or if Core code imports deep internals of a buyer `app/`
zone outside the documented entry points.

**Linear upgrades (`pnpm starter:upgrade`).**
- `pnpm starter:upgrade` (or `--check`) fetches `upstream`, shows available upstream commits and
  tags since base, and prints the **Core Drift Report** separating protected `app/` edits (0 risk)
  from Core edits outside `app/`.
- `pnpm starter:upgrade latest --dry-run` (or `<tag> --dry-run`) previews the branch, updated Core
  files, Core SQL migrations, and skipped protected/internal paths without touching git.
- `pnpm starter:upgrade latest` (or `v1.x.y`) cuts `upgrade/<target>` from the current branch,
  applies the filtered Core diff via 3-way merge while leaving all protected buyer paths intact,
  runs `pnpm install` if dependency files changed, refreshes `docs:history`, records
  `.starter/release.json`, and runs `pnpm verify`.
- On a conflict in a Core file the buyer modified, it pauses cleanly with state in
  `.git/starter-upgrade.json` and supports `pnpm starter:upgrade --continue` and `--abort`.

## Where it lives

| Path | What it holds |
| --- | --- |
| `packages/contracts/src/modules.ts` | Core & optional module catalogue, presets, dependency resolver, matchers and DTOs. |
| `packages/contracts/src/app/modules.ts` | Buyer-owned active module config (`defineModules`). |
| `packages/db/src/schema/app/` | Buyer-owned custom tables in `pgSchema("app")` and Core extension helpers. |
| `packages/db/drizzle.app.config.ts` | Drizzle Kit config for `packages/db/drizzle-app/` and `drizzle.__app_migrations`. |
| `packages/db/src/migrate.ts` | Dual Core + App migration runner (`migrateDatabase`, `migrateAppDatabase`). |
| `apps/server/src/modules/platform/` | `moduleGuard`, `GET /api/platform/modules` and `GET /api/admin/developers/platform`. |
| `apps/web/src/app/extensions.tsx` | Buyer-owned custom Admin (`/admin/app/$slug`) and Member (`/app/$slug`) pages (`defineWebApp`). |
| `apps/web/src/features/admin/developers-platform.tsx` | `Admin → Developers → Platform` console. |
| `apps/server/scripts/check-boundaries.ts` | `pnpm check:boundaries` verification script wired into `pnpm verify`. |
| `packages/starter-upgrade/` | `pnpm starter:upgrade` CLI, path ownership rules, Core Drift Report and fixture tests. |

## Change it

### Switch presets or disable optional modules

1. Edit `packages/contracts/src/app/modules.ts` (for example `preset: "saas"` and per-module overrides).
2. Run `pnpm check:boundaries` and restart the server and web app.

### Add a custom buyer table

1. Define the table with `appSchema.table(...)` in `packages/db/src/schema/app/index.ts` and add it to `appTables`.
2. Generate and run the isolated migration:
   ```bash
   pnpm db:app:generate --name my-table
   pnpm db:app:migrate
   ```
3. Run `pnpm check:boundaries`.

### Upgrade Core from upstream

1. Check status and Core drift: `pnpm starter:upgrade`.
2. Preview: `pnpm starter:upgrade latest --dry-run`.
3. Run: `pnpm starter:upgrade latest`, review `upgrade/latest`, run `pnpm db:migrate`, and merge.

## Rules

- Never alter Core database tables (`public.*`) for buyer-specific fields; use 1:1 extension tables
  in `packages/db/src/schema/app/` with `orgExtensionColumns()` or `userExtensionColumns()`.
- Never edit Core hub files (`nav.ts`, `router.tsx`, `app.ts`) to register custom buyer screens or
  routes; use `defineApp`, `defineWebApp`, and `defineModules`.
- `pnpm starter:upgrade` never pushes, never moves the starting branch, and never overwrites files
  inside `protectedBuyerPaths`.

## Check it

```bash
pnpm check:boundaries
pnpm --filter @repo/starter-upgrade test
pnpm --filter @repo/server exec tsx --test tests/platform-modules.test.ts tests/app-boundaries.test.ts
```
