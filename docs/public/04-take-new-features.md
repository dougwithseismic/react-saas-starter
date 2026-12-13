---
title: Pick modules, customise cleanly and upgrade linearly
summary: Your fork is yours. Pick only the modules you want in one config file, keep your own tables and screens in protected app zones, and pull upstream Core updates cleanly with pnpm starter:upgrade.
section: Get started
sources: package.json, packages/contracts/src/modules.ts, packages/contracts/src/app/modules.ts, packages/db/src/schema/app/**, packages/db/drizzle.app.config.ts, apps/server/src/app/**, apps/web/src/app/extensions.tsx, packages/starter-upgrade/**
---

A fork of the starter belongs completely to you. Nobody can push breaking changes behind your back
or lock you into a rigid SaaS box. Instead of fragile git cherry-picking, the platform uses three
clean boundaries so you can take only what you want, build custom software on top, and upgrade
Core safely whenever upstream ships security fixes or improvements.

## 1. Pick only the modules you want

Open `packages/contracts/src/app/modules.ts`. Core (authentication, organisations, billing and
payment providers, transactional email, hooks/outbox, analytics, site builder and admin security)
is always active. Pick a starting preset (`"all"`, `"saas"`, `"creator"`, `"commerce"`, or
`"minimal"`) and toggle individual optional modules on or off:

```ts
import { defineModules } from "../modules.js";

export const platformModules = defineModules({
  preset: "saas",
  modules: {
    affiliates: false,
    roadmap: true,
  },
});

export default platformModules;
```

Anything switched off disappears automatically from the Admin sidebar and `⌘K` search, skips its
background workers, hides its AI tools, and returns `404` (`MODULE_DISABLED`) on its API paths.
Inspect your active modules any time at **Admin → Developers → Platform**.

## 2. Keep custom tables and screens in protected `app/` zones

Every customisation point lives inside a dedicated buyer-owned folder that upstream upgrades never
overwrite:

- **Database tables (`packages/db/src/schema/app/`):** Define tables with `appSchema.table(...)`
  so they live in their own PostgreSQL `app` schema with an independent migration journal
  (`packages/db/drizzle-app/`). Generate and run your own migrations with:

  ```bash
  pnpm db:app:generate --name projects
  pnpm db:app:migrate
  ```

  To add fields to Core users or organisations without modifying Core tables, spread
  `orgExtensionColumns()` or `userExtensionColumns()` into a 1:1 extension table in `app`.
- **Server logic (`apps/server/src/app/index.ts`):** Register hooks, guards, cron jobs,
  `/api/app/*` routes, and `app_*` MCP tools via `defineApp(...)`.
- **Web screens (`apps/web/src/app/extensions.tsx`):** Register custom Admin pages
  (`/admin/app/<slug>`) and signed-in member pages (`/app/<slug>`) via `defineWebApp(...)` without
  touching Core navigation or router files.
- **Boundary guard (`pnpm check:boundaries`):** Runs inside `pnpm verify` to ensure custom tables
  stay in `app`, module dependencies stay valid, and Core never imports your custom internals.

## 3. Upgrade Core linearly with `pnpm starter:upgrade`

Check what shipped upstream and see your **Core Drift Report** (protected `app/` files carry zero
upgrade risk; any edits to Core files are listed up front):

```bash
pnpm starter:upgrade
```

Preview an upgrade without touching git:

```bash
pnpm starter:upgrade latest --dry-run
```

Apply a linear upgrade onto a new `upgrade/<target>` branch (your current branch never moves):

```bash
pnpm starter:upgrade latest
```

You can also target a specific release tag such as `pnpm starter:upgrade v1.2.0`. Along the way:

- **Protected buyer zones stay untouched** (`packages/contracts/src/app/`,
  `packages/db/src/schema/app/`, `packages/db/drizzle-app/`, `apps/server/src/app/`,
  `apps/web/src/app/blocks.tsx`, `apps/web/src/app/extensions.tsx`).
- **Core migrations land directly in `packages/db/drizzle/`** without colliding with your custom
  migrations in `packages/db/drizzle-app/`.
- **Upstream internal planning records** (`docs/prds/`, `docs/BACKLOG.md`, `CHANGELOG.md`) stay
  out of your copy.
- **Dependencies and checks** run automatically (`pnpm install` and `pnpm verify`), and
  `.starter/release.json` records the upgrade.

If you edited a Core file that also changed upstream, the command pauses cleanly and lists the
conflicting file(s). Resolve them, `git add`, and finish with:

```bash
pnpm starter:upgrade --continue
```

Or cancel and return cleanly to your original branch:

```bash
pnpm starter:upgrade --abort
```
