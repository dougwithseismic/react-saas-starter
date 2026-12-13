# Research: Solved Patterns for Forkable Software (Feature Picking, Core/Custom Separation & Clean Upgrades)

**Date:** 2026-12-13  
**Context:** Evaluating how proven open-core, source-available, and forkable software platforms solve two problems without fragile git cherry-picking or 40-package sprawl:
1. Letting buyers pick only the parts of the platform they want **and** upgrade cleanly when upstream ships security fixes or improvements.
2. Separating **Core** tables/logic from **Optional Modules** and **Buyer Custom** tables/logic inside a TypeScript + Postgres/Drizzle + React/Hono monorepo.

---

## 1. Why PRD Cherry-Picking (`pnpm starter:take`) Fails at Scale

The starter previously shipped `pnpm starter:take` (PRD 136), which grouped commits in `upstream/main` by PRD number and cherry-picked individual PRDs onto a buyer's fork while regenerating Drizzle migrations.

In practice, cherry-picking features out of a linear git history breaks down for three structural reasons:
- **Hidden cross-PRD dependencies:** If PRD 110 refactors a shared helper or adds a column to `organizations`, and a buyer skips PRD 110, taking PRD 145 months later fails with conflicts or type errors.
- **Combinatorial explosion (`2^N` states):** Upstream cannot test arbitrary subsets of cherry-picked PRDs. Every fork becomes a snowflake.
- **Wrong mental model:** Buyers do not shop through internal PRD numbers. They want two clear operations:
  1. **Choose which modules are active** (and turn unused ones off cleanly).
  2. **Upgrade Core linearly** (`v1.x -> v1.y`) for security patches, dependency updates, and bug fixes without touching their custom code.

---

## 2. How Proven Platforms Solve Feature Picking & Upgrades

| Platform | Feature Picking Pattern | Custom Tables & Migrations | Upstream Upgrade Pattern |
| :--- | :--- | :--- | :--- |
| **Django** | Declarative `INSTALLED_APPS` array in one config file | Per-app isolated models & migrations | Linear package/core upgrades (`pip` + `migrate`) |
| **Strapi** | `config/plugins.ts` toggles optional domain modules; disabled modules don't mount routes or admin UI | Core tables + plugin tables + custom content types | Linear semver upgrades; custom code stays in `src/api/` |
| **Better Auth** | Explicit `plugins: [...]` array on server & client | Plugin schemas merged cleanly; CLI migration alignment | Linear package upgrades + `migrate` |
| **Medusa v2** | Domain modules (Product, Cart, Order, Pricing) wired into Core; custom modules extend via **Module Links** (1:1 FK tables, never mutating core tables) | Isolated module models + per-module migrations | Linear core upgrades; custom modules live outside core |
| **Payload CMS v3** | Config-driven plugins wrapping one typed `PayloadConfig` | Code-first collections + CLI migration tracking | Linear semver upgrades + codemods |
| **Odoo / Cal.com** | Coarse-grained domain modules inside one modular monolith, enabled/disabled via one registry | Isolated per-module tables; in-process calls/events | Linear monolith releases; custom modules in dedicated addons dir |
| **Craft CMS / Statamic / Laravel Spark** | Core + optional first-party modules/editions | Separate custom tables; core never edited directly | Linear upgrades; source-available licensing gated at update/registry level (perpetual fallback, no runtime kill-switches) |
| **Makerkit / Supastarter** | Monorepo with strict core vs. app isolation | Drizzle/Supabase schemas; conflict-prone if core edited | Linear `upstream/main` merge onto an upgrade branch |

### Key Takeaway
Nobody in production ships a durable platform by cherry-picking arbitrary feature commits out of git history, **and** nobody splits a cohesive starter into 40 tiny npm packages (which creates version-matrix and migration-ordering hell).

The solved industry pattern for a forkable TypeScript + Drizzle + Postgres modular monolith is **three clean layers inside one monorepo**:

1. **Declarative Module Manifest (Django `INSTALLED_APPS` + Strapi `config/plugins.ts`):**
   - **Core** is always enabled (Auth, Organisations, Billing/Payments, Email, Outbox/Hooks, Analytics, Admin Shell, Audit, Security, Feature Flags, Notifications, Agent Tools, Public Docs/Site Foundation).
   - **Optional Modules** are coarse-grained domain packs (`store`, `courses`, `community`, `events`, `bookings`, `newsletter`, `affiliates`, `answers`, `glossary`, `support`, `links`, `experiments`, `forms`, `automations`, `roadmap`, `credits`, `reviews`, `audience`, `paywalls`, `overlays`) configured in one buyer-owned file: `packages/contracts/src/app/modules.ts` (`defineModules({ preset: "saas", ... })`).
   - Built-in presets (`all`, `saas`, `creator`, `commerce`, `minimal`) plus explicit per-module booleans and dependency validation (a DAG — enabling `courses` ensures `store` / `paywalls` prerequisites are satisfied or clearly reported).
   - Disabled modules: return `404` (`MODULE_DISABLED`) on their API prefixes, skip scheduled background jobs, omit their tools from MCP/WebMCP, and disappear from the Admin sidebar and `⌘K` command search.

2. **Isolated Custom App Layer (Medusa Extension Tables + Drizzle Dual Migrator + Protected `app/` Zones):**
   - **Database:** Core & starter module tables stay in Postgres `public` schema with migrations in `packages/db/drizzle/` (`drizzle.__drizzle_migrations`). Buyer custom tables live in **`packages/db/src/schema/app/`** inside a dedicated Postgres schema **`pgSchema("app")`** with their own Drizzle config (`packages/db/drizzle.app.config.ts`), their own migration folder (`packages/db/drizzle-app/`), and their own tracking table (`app.__app_migrations`).
   - **Result:** Upstream can ship 100 new Core migrations and they will **never** collide with the buyer's custom tables or migration numbers. `migrateDatabase()` runs Core migrations first, then App migrations automatically.
   - **Extending Core Entities:** Buyers never alter Core tables (`user`, `organization`). They define 1:1 extension tables in `app` schema referencing `organization.id` or `user.id` with `onDelete: "cascade"` (using `orgExtensionColumns()` / `userExtensionColumns()` helpers).
   - **Full-Stack Protected Zones:**
     - `packages/contracts/src/app/` — module manifest (`modules.ts`) & custom editor blocks (`blocks.ts`).
     - `packages/db/src/schema/app/` & `packages/db/drizzle-app/` — custom Postgres `app` schema tables & migrations.
     - `apps/server/src/app/` — `defineApp({ hooks, guards, jobs, routes, tools, analytics })`.
     - `apps/web/src/app/` — custom editor block views (`blocks.tsx`) & custom Admin/App pages (`extensions.tsx` via `defineWebApp`).
   - **Automated Boundary Guard (`pnpm check:boundaries`):** Runs in `pnpm verify` to guarantee Core never imports buyer `app/` internals directly, buyer tables always use `pgSchema("app")`, and the module dependency graph stays valid.

3. **Linear Release Upgrades (`pnpm starter:upgrade`, replacing `pnpm starter:take`):**
   - Deprecate and remove `packages/starter-take` (PRD cherry-picking).
   - Replace with `packages/starter-upgrade` (`pnpm starter:upgrade`):
     - Tracks linear upstream releases (`v*` tags or `upstream/main`) in `.starter/release.json`.
     - Reports what changed upstream since the fork's current release **and** a **Core Drift Report** (any Core files the buyer modified outside protected `app/` zones).
     - Merges upstream linearly onto an `upgrade/<target>` branch while automatically preserving all buyer-owned `app/` zones and excluding upstream's internal planning files (`docs/prds/`, `docs/BACKLOG.md`, etc.).
     - Zero migration renumbering/regeneration hacks: Core migrations land cleanly in `packages/db/drizzle/` while buyer migrations stay untouched in `packages/db/drizzle-app/`.
     - Runs `pnpm install`, `pnpm docs:history`, and `pnpm verify`, with clean `--continue` / `--abort` recovery if a buyer intentionally modified a Core file.

---

## 3. Implementation Plan (PRDs 182–184)

- **PRD 182 — Declarative Module Manifest & Enforcement:** `packages/contracts/src/modules.ts`, buyer `packages/contracts/src/app/modules.ts` (default `preset: "all"` so existing deployments keep 100% parity), server route/scheduler/MCP enforcement, Admin sidebar & `⌘K` search filtering, and `Admin → Developers → Platform` console.
- **PRD 183 — Isolated Custom App Database (`pgSchema("app")`), Dual Migrator, `defineWebApp` & `check:boundaries`:** Separate `app` Postgres schema & `drizzle-app/` migration track, core-entity extension helpers, `apps/web/src/app/extensions.tsx` for custom Admin/App routes without editing Core hub files, and `pnpm check:boundaries` wired into `pnpm verify`.
- **PRD 184 — Linear Release Upgrades (`pnpm starter:upgrade`) & Removal of `starter:take`:** Remove `packages/starter-take`, ship `packages/starter-upgrade` with full fixture-repo test suite, and update handbook & public docs.
