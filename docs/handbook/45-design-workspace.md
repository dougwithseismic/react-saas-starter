---
title: Design workspace
summary: Admin → Design draws every app route, site block and UI kit component on one pan-and-zoom canvas, searchable and filtered by kind, and draws any site page or app route with everything it renders; it reads a design manifest the server build writes from the code (paths and lines, never source) and the site's pages from the database, admin-only, with `get_design_map` for agents.
area: Platform
order: 45
---

## What it does

Admin → Design (PRD 107, part A) shows the whole product in one place, so you can see what
exists before you change it.

- **Components** draws every app route, site block and UI kit component as a card on one canvas,
  in a column per kind and grouped by area, catalogue group or UI kit file. Filter it by kind
  and search it as you type. A card shows the name, the kind and how often it's used. Hover a
  card to see its file and line.
- **Pages** draws one page with everything it renders. Pick a site page, the header or footer,
  or an app route.
  - A site page shows its state (published or draft, unpublished changes, scheduled, members
    only, password, in an experiment) and every block on its draft, nested as in the editor's
    layers. A block used twice is drawn twice, from the same record.
  - An app route shows the routes it sits inside and the UI kit components it uses.
- Agents get the same map from the read-only `get_design_map` tool.

The canvas works like the page editor's:

- **Zoom:** the zoom menu, ⌘/Ctrl + wheel, pinch, or ⌘+ and ⌘- (⌘0 fits everything, ⌘1 is 100%).
- **Pan:** drag the background, scroll, Space-drag, or middle-drag.
- **Find:** ⌘K jumps to the search, or to the page picker in Pages.

On a phone the canvas pans and pinches inside the screen, and the page itself never scrolls
sideways.

Part B adds the Map (pages, layouts and components joined by edges), feature components, a
remembered layout and the local-only developer extras. PRD 108 part A draws the cards live and
opens a record's own view at `/admin/design/c/<id>`.

## How it works

**The manifest.** `apps/server/scripts/design-manifest.ts` reads the code with the TypeScript
compiler API already installed (`typescript/unstable/sync`), opening the web app's
`tsconfig.json`. It writes `design-manifest.json`, a list of records. Each record has:

- an `id`: `route:/admin/pages`, `block:PricingPlans` or `ui:Button`;
- a `kind`, a display `name`, the `code` name and a `group`;
- the repo-relative `file` and 1-based `line`;
- a summary of the props declared in this repo (up to 40; `moreProps` counts the rest);
- `renders`, which only routes fill in: the UI kit components their module renders, following
  static imports, but not lazy ones (each lazy page is a route of its own);
- `uses`, which only UI kit components fill in: how many of the web app's files import it.

Where each kind comes from:

- **App routes:** every `createRoute` in `apps/web/src/app/router.tsx`. A route's address is
  built from its parents. A `.map` that makes several routes gives one record each. The record
  points at its lazy page component's module.
- **Site blocks:** the editor's resolver (`apps/web/src/features/site/resolver.ts`). Each block's
  label and group come from the catalogue in contracts.
- **UI kit:** every PascalCase value that `packages/ui` exports.

The record schema is `designManifestSchema` in `packages/contracts/src/design.ts`. An id stays the
same across builds, so links to it keep working.

**Getting it to production.** The server's `build` script runs the generator after `tsdown`, so
`apps/server/dist/design-manifest.json` ships with the server. Nobody has to run anything. Turbo's
cache key for the server build includes the web app, the UI kit and the contracts
(`apps/server/turbo.json`), so changing a component rebuilds it. The server looks for the file
next to its bundle (or at `DESIGN_MANIFEST`), reads it once and keeps it. In development
(`pnpm dev`), each request checks (at most once a second) whether the web app, the UI kit or the contracts changed since
the file was written. If they did, the generator runs again in a child process, so a new route
or component shows without a restart. A missing manifest answers 503 with "Run pnpm
design:manifest".

**Site pages** come from the database on each request (`createDesign` in
`modules/design/service.ts`). They are the same pages Admin → Pages lists (not overlays), each
with:

- its draft's blocks, depth-first from `ROOT` through children and linked canvases;
- whether a lock makes it members-only, by its own rule or its folder's;
- the number of its running or paused experiments.

**Access.** `GET /api/admin/design/manifest` and `GET /api/admin/design/pages` sit behind
`requireAdmin`, which checks the session's `role` on the server.

- An admin reads both.
- The read-only demo account (role `viewer`) reads them too, as everywhere in the admin panel.
- A signed-out caller gets 401, and a member (role `user`) gets 403.

`get_design_map` has the admin audience, so the tool registry applies the same rule. The manifest
is served with `cache-control: no-store`.

**The screen.** `apps/web/src/features/design/`:

- `page.tsx` holds the views. The view, kind, search and picked page are in the URL
  (`?view=pages&page=site:pricing`).
- `canvas.tsx` is the pan-and-zoom canvas. It reuses the editor's zoom steps and shortcuts from
  `features/editor/layer-ops.ts` and `shortcuts.ts`.
- `card.tsx` is the card.
- `layout.ts` holds the pure helpers (columns, search, use counts, what a page draws).

Search hides the cards that don't match instead of removing them, so a keystroke never redraws
the canvas. With the starter's roughly 340 records, a keystroke takes about 5 ms.

## Where it lives

- `packages/contracts/src/design.ts`: the kinds and their labels, the record, manifest and page
  schemas, and `designRecordMatches` (the search).
- `apps/server/scripts/design-manifest.ts`: the generator, run by `pnpm design:manifest` and by
  the server build.
- `apps/server/src/modules/design/`:
  - `manifest.ts`: finds, caches and (in dev) rebuilds the manifest;
  - `service.ts`: the site pages with their state and blocks;
  - `routes.ts`: the two admin routes.
- `apps/server/src/modules/agent-tools/design-tools.ts`: `get_design_map`.
- `apps/server/turbo.json`: the server build's extra inputs.
- `apps/web/src/features/design/`: the admin screen (`page.tsx`, `canvas.tsx`, `card.tsx`,
  `layout.ts`, `queries.ts`, `search.ts`).
- `apps/web/src/app/router.tsx` (`adminDesign`) and `apps/web/src/features/admin/nav.ts` (Design,
  under Site).

## Change it

### Add a kind of record

1. Add the kind to `designKinds` and `designKindLabels` in `packages/contracts/src/design.ts`.
2. Read it in the generator: add a `Reader` method that returns drafts with the same fields, and
   add its records in `buildDesignManifest`.
3. Give it a column title in `kindTitles` (`page.tsx`), a badge in `kindBadge` (`card.tsx`) and a
   use count in `usesLabel` (`layout.ts`).
4. Add it to the generator's test and to `tests/design.test.ts`.

### Show something new on a card

1. If the code holds it, add the field to `designRecordSchema` and fill it in the generator. Keep
   it to names, paths, lines and counts: never a file's contents.
2. If the database holds it, add it to `designPageSchema` and `createDesign(...).pages()`.
3. Draw it in `DesignCard` (`card.tsx`). PRD 108A draws the live render in `LiveRender`.

### Add a page to the router

Nothing to do: the next build (or the dev server's next check) adds the route's record. If the
page component calls `useSearch({ from })`, write its return type out (`(): ReactNode`), as
`AdminDesignPage` does. If you don't, TypeScript reads the route tree while working out the
component's type. The loop makes other routes' search params `any`, and type checks stop catching
mistakes there.

## Rules

- **Never serve source code.** The manifest holds paths, lines, names, prop types and counts.
  Production has no route that reads a file. The developer extras in part B run only locally and
  refuse other machines.
- **Authorize on the server.** Both routes go through `requireAdmin`, and the tool has the admin
  audience. Hiding the nav item isn't access control.
- **The manifest comes from the build.** Don't commit it or write it by hand. The server build
  writes it, and Turbo's inputs keep it current.
- **Add no dependency for it.** The generator uses the TypeScript that's already installed.
- **Ids are stable.** Other features link to `kind:name`, so don't rename a kind or change how
  ids are made without migrating those links.

## Check it

```sh
pnpm design:manifest      # writes apps/server/dist/design-manifest.json and prints the counts
pnpm --filter @repo/server exec tsx --test tests/unit/design-manifest.test.ts
TEST_DATABASE_URL=... pnpm --filter @repo/server exec tsx --test tests/integration/design.test.ts
pnpm --filter @repo/web exec vitest run tests/design.test.ts
pnpm --filter @repo/web exec playwright test tests/e2e/design.spec.ts
```

- The generator test builds the manifest from this repo and checks that every catalogue block,
  every UI kit export and the admin routes are listed, with real files and lines.
- The integration test covers access for signed-out, member, demo and admin. It checks that
  Pricing lists a twice-used block twice, with its state, that `get_design_map` finds records and
  where they're used, that no route returns a file, and that a missing manifest answers 503.
- The Playwright spec opens Components and Pages → Pricing as an admin, on desktop and on a phone.
  It times search under 100 ms and checks that the page doesn't scroll sideways at 390 px.
- `pnpm build` writes `apps/server/dist/design-manifest.json`. Open Admin → Design to see it.
