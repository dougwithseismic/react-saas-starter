# PRD 107: The map — every page, layout and component on one canvas

## Goal

The user, 2026-12-02: "https://hexby.ai/ has some interesting ways to showcase the entire app and
all of the pages and the components that they have with maps. In general, they have a fantastic
way of doing stuff where you can even build components in it, with before-and-afters as well, or
even generating. Our coding agent, like Claude, should be able to generate variants of components
so that you can show different ones. We have the baseline and then lots of different components,
so I'm really curious about many PRDs that bring this in like that so we can design all we want
and visually tweak just like the pages."

The site editor lets an owner design pages visually. Everything else, including the blocks those
pages are made of, the app's screens and the UI kit, is only visible by reading code or clicking
through the product. This PRD is the first of the **design workspace** batch (PRDs 107–112). It
gives a buyer, their designer and their agent one canvas that shows the whole product: every
page, the layouts and components each one renders, and how they link.

The batch, in order:
- **107, the map** (this PRD): every page, layout and component on one zoomable canvas.
- **108, the workshop:** any component isolated, at three widths, in all its states, with live
  props and tokens.
- **109, explore:** the buyer's own agent generates variants of a component next to the baseline.
- **110, compare:** before and after, side by side, as a slider or as an overlay.
- **111, annotate:** pin notes on components, queue them, and have the agent fix them.
- **112, ship:** send design changes for review, publish them, or hand them to the agent as a
  pull request.

## Market gaps this aims at

From Hexby's site and docs, read 2026-12-02 (summary in `docs/MARKET.md`, "Design workspaces"):
- Hexby is a desktop app that runs a project's own dev server and draws it on a canvas, with an
  All Components view, a Pages view (a page with everything it renders) and a Component Map (what
  renders what). It drives the user's own coding agent and exposes its tools over MCP. It's free
  in beta, and the paid price isn't announced.
- It works from outside the codebase, so it only knows what it can parse. It doesn't know which
  pages are drafts, which blocks a site editor can place, which pages are locked to members, or
  which components an experiment is changing.

Here the workspace is part of the product. It knows the site's pages and their state, the block
catalogue and its schemas, the app's routes, the UI kit, and the feature modules. It runs in
production for site content, it runs locally for code, and it costs nothing extra.

Design reference: the user's screenshot of Hexby (`docs/parity/hexby/annotations-panel.webp`, kept locally beside the Framer recon and not in git).
Its main elements are a left rail of views, a canvas with zoom, the modes Design, Annotate, Chat
and Explore, an Annotations panel on the right, an Inbox count and a Ship button.

## Locked decisions

### Where it lives

- **Admin → Design** is a new admin section. Its views are Map, Components, Explore (PRD 109) and
  Annotations (PRD 111), in a left rail like the page editor's.
- It uses the page editor's canvas controls: zoom menu and shortcuts (PRD 77A), pan with space or
  the hand tool, fit to screen, and ⌘K search.
- Admin only, checked on the server by `role`. The read-only demo account can look, as everywhere
  else.
- Locally (`pnpm dev`) the same views gain developer extras (below). Production never serves
  source code.

### The design manifest

- `pnpm design:manifest` writes `design-manifest.json` at build time and on change in dev. It uses
  the TypeScript compiler API already installed, with no new dependency. It lists:
  - **App routes** from the TanStack Router route tree;
  - **Site blocks** from the block catalogue in contracts, with their schemas and examples;
  - **UI kit** components from `packages/ui`;
  - **Feature components:** exported React components under `apps/web/src/features/*`;
  - for each one, its id, kind, display name, file path and line, props summary, and edges (what
    it renders, what renders it, and which routes use it).
- The server serves the manifest admin-only. **Site pages** come from the database at request
  time: the pages, their state (draft, published, scheduled, locked, in an experiment), the blocks
  each one uses, and the links between pages from navigation and Link blocks.

### Views

- **Components:** every component on one canvas, filterable by kind (route, layout, site block,
  UI kit, feature) and searchable. Cards show the name, kind and number of uses. Zoomed in past a
  threshold, they render live through the workshop (PRD 108), lazily, a few at a time.
- **Pages:** pick a page, either a site page or an app route, and the canvas draws it with
  everything it renders. A component used twice is one record drawn under each parent.
- **Map:** pages, then layouts, then components, joined by "renders" and "links to" edges, laid
  out automatically and remembered per admin once moved. Site pages show their state as a badge.
- Clicking any card opens its component view (PRD 108). For a site page, it can also open the page
  editor.

### The page map (the user, 2026-12-02, after part A)

Looking at part A next to Hexby's Pages view and Component Map, the user said: "Page view should be
like this with a screengrab or preview, and you can see the components attached it perhaps too.
Having just the list is not good enough at all." And: "I can't click and see any of the
components. … I don't want to have just … cards that say a name and stuff. I need to actually see
all of it and be able to click in and edit and all of that." On where pages are listed: "We have
the list of pages, right, and the pages have a table with a load of folders. That's pretty good,
so maybe it just should be a view of that."

These decisions replace the Pages bullet under Views:

- **Pages is the Pages table.** Design → Pages reuses the site's Pages list
  (`apps/web/src/features/admin/pages.tsx`, with its folders, filters and states) instead of a
  picker. It adds two things:
  - a live preview thumbnail on every row;
  - a **Grid** view showing every page as a large live preview, grouped by the same folders.
  App routes are a second group, **App screens**, with the same previews. Admin → Pages gains the
  same Grid toggle: one component, two places.
- **Previews are the real page, live.**
  - A preview renders the page in a same-origin iframe at 1280 px, scaled down and
    non-interactive.
  - It loads lazily as it scrolls into view, with at most four loading at once.
  - Site pages render their draft through the editor's preview path, so unpublished work shows.
    App screens render as the signed-in admin; the demo viewer stays read-only.
  - There are no server-side screenshots, so nothing is stored or goes stale. A page that fails to
    render shows its name and the error.
- **Opening a page draws its map**, like Hexby's Component Map:
  - On the left, an **Explorer** tree of the page and everything it renders, nested, and kept in
    step with the canvas selection. Site pages use the editor's layer tree; app screens use the
    manifest's `renders`.
  - On the canvas:
    - the page's live preview card on the left;
    - its top-level components to the right as live cards, joined to it by connector lines;
    - nested components branching off their parents.
  - **Each card renders that instance with the props the page gives it**, not catalogue examples.
    - Site blocks render from the page's draft by node id, through the workshop frame (PRD 108A)
      with an `instance` source.
    - A code component renders its workshop `default` if it has a workshop file. If it doesn't,
      it gets a name card saying it has no workshop file yet.
  - Pan, zoom, fit and ⌘K work as in part A. The layout is automatic, and once moved it's
    remembered per admin.
- **Click to see, click to edit.** Selecting a card opens an actions menu beside it:
  - **Edit in page editor** (site blocks) opens `/admin/pages/<id>/edit` with that node selected
    and scrolled into view;
  - **Open in component view** and **Show all states** go to PRD 108A's `/admin/design/c/<id>`;
  - **Show usage** highlights, on the map, every page that uses the component;
  - **Open in editor**, locally only (developer extras).
  - Double-clicking a card opens the component view.
  - The agent actions join this menu with PRD 109 (Generate alternatives, Polish the look, Match a
    screenshot), and Annotate joins with PRD 111. None of them shows until it works.
- **The Components view renders live** through part A's `LiveRender` seam: every card shows its
  component, not just its name.

### Developer extras (local only)

- Cards for files changed against `main` (from git status) get a coloured border.
- **Open in editor** uses the file path and line (`vscode://file/...`, or the path to copy).
- These come from a dev-only server route that's off in production builds and refuses non-local
  requests.

### Agents

- A read-only MCP tool, `get_design_map` (admin), returns the manifest summary and the site's
  pages. An agent can find a component by name, see where it's used, and know which file to open
  before it touches anything.

## Acceptance criteria

- WHEN an admin opens Admin → Design → Components THEN every site block, every UI kit component and
  every app route SHALL be listed. Search SHALL find a component by name in under 100 ms on the
  starter's own codebase.
- WHEN an admin picks the Pricing page in Pages THEN the canvas SHALL show the page and every block
  and component it renders. A block used twice SHALL be one record drawn twice.
- WHEN a new exported component is added under `apps/web/src/features` and the dev server is
  running THEN it SHALL appear in Components without a restart.
- WHEN the app runs in production THEN no route SHALL return source code, and the dev-only route
  SHALL not exist.
- WHEN a viewer or member calls the manifest route or `get_design_map` THEN it SHALL be refused,
  except for the read-only demo account's read access.
- WHEN an admin opens Design → Pages THEN it SHALL show the same folders and pages as Admin →
  Pages, each with a live preview of the page, and Grid SHALL show large previews.
- WHEN an admin opens the Pricing page from Design → Pages THEN the canvas SHALL show:
  - the live page;
  - joined to it, a live render of each block with the props Pricing gives it;
  - nested blocks under their parents.
  The Explorer SHALL list the same tree.
- WHEN an admin selects a block card and chooses Edit in page editor THEN the page editor SHALL open
  with that block selected.
- WHEN an admin selects any card THEN it SHALL offer Open in component view, Show all states and
  Show usage, and Show usage SHALL highlight every page that uses the component.
- WHEN 60 pages are listed THEN no more than four previews SHALL load at once.
- WHEN the map is opened on a 390 px phone THEN it SHALL be usable as a pan-and-zoom canvas, with
  no page-level overflow.

## Parts

- **Part A:**
  - the manifest, covering site blocks, UI kit and app routes;
  - Admin → Design with Components and Pages, using live renders from PRD 108A;
  - site pages from the database;
  - `get_design_map`;
  - docs (`docs/handbook/45-design-workspace.md`) and the changelog.
- **Part B** (next, ahead of PRD 109, at the user's request on 2026-12-02; needs PRD 108A merged):
  - Design → Pages as the Pages table with live previews and a Grid view (Admin → Pages gets the
    Grid too), plus App screens;
  - the page map: Explorer, the live page preview, and live instance cards joined by connectors,
    with nesting;
  - the actions menu: Edit in page editor (opens with the node selected), component view, all
    states, usage;
  - live cards in Components;
  - phone layout, docs and the changelog.
- **Part C:**
  - the whole-product Map graph with "renders" and "links to" edges;
  - feature components;
  - remembered layout;
  - developer extras (git-status borders, Open in editor).

Part A needs PRD 108 part A for live cards. Until it lands, the cards show names and kinds only.

## Implementation Notes

### Part A (2026-12-02)

Where things live:

- **Contracts**: `packages/contracts/src/design.ts` (kinds, the record, manifest and page
  schemas, `designRecordMatches`). `SelectLabel` was added to the UI kit for the page picker's
  groups.
- **Server**: `apps/server/scripts/design-manifest.ts` (the generator, `pnpm design:manifest`);
  `modules/design/` (`manifest.ts` finds, caches and in dev rebuilds it; `service.ts` reads the
  pages; `routes.ts` serves `GET /api/admin/design/manifest` and `/pages`);
  `modules/agent-tools/design-tools.ts` (`get_design_map`); `DESIGN_MANIFEST` in `config/env.ts`;
  `apps/server/turbo.json` (the server build's extra inputs).
- **Web**: `apps/web/src/features/design/` (`page.tsx`, `canvas.tsx`, `card.tsx`, `layout.ts`,
  `queries.ts`, `search.ts`), the `adminDesign` route and the Design nav item under Site.
- **Docs**: handbook page 45, with notes in 00, 22 and 32.
- No migration.

Decisions made while building:

- **Build time, not commit time.** The server's `build` runs the generator after `tsdown`, so
  `apps/server/dist/design-manifest.json` ships in the image the Dockerfile already copies, with
  no manual step and nothing committed. `apps/server/turbo.json` adds the web app, the UI kit and
  the contracts to the server build's inputs, so a component change misses Turbo's cache. In dev
  the server reruns the generator in a child process (checked at most once a second) when those
  folders changed after the file was written.
- **TypeScript 7's native API** (`typescript/unstable/sync`) opens `apps/web/tsconfig.json` and
  walks the syntax trees. It reads the router's `createRoute` calls (addresses built from
  parents, `.map`-made routes expanded, spreads merged), the editor's resolver for blocks (labels
  and groups from the catalogue in contracts) and `packages/ui`'s PascalCase exports. A route's
  `renders` follows static imports from its page module; `uses` counts the web app's files that
  import each UI kit component. Records hold paths, lines, prop names and short type strings.
- **"Viewer" in the access criterion.** `requireAdmin` lets roles `admin` and `viewer` read, as
  every admin screen does, and the read-only demo account is a `viewer`. So "a viewer or member is
  refused, except the demo account" is met as: members (role `user`) and signed-out callers are
  refused on both routes and the tool; `viewer` (the demo) reads. Refusing a viewer who isn't the
  configured demo account would need a new rule the rest of the admin panel doesn't have.
- **A View switch, not a rail.** With two views, Components and Pages sit in a segmented switch in
  the toolbar, which keeps a phone's width for the canvas. The left rail fits when the Map (part
  B), Explore (109) and Annotations (111) make it four.
- **Search hides, never removes.** Every card is drawn once and the search sets `hidden`, so a
  keystroke re-renders only the cards that change. On the starter's 337 records it takes about
  5 ms per keystroke (median; 25 ms at worst) in the dev build, measured from the input event to
  layout in Playwright on desktop Chromium and mobile WebKit.
- **Pages draws the draft.** Site pages list their draft's blocks (depth-first from `ROOT`,
  through linked canvases), with a renamed layer's name. A block used twice is the same record
  under each node id. A block the manifest doesn't know (removed, or from a newer build) gets a
  dashed card.
- **The route-type loop.** A lazy page that calls `useSearch({ from })` and leaves its return type
  inferred makes TypeScript read the route tree while typing the tree, and other routes' search
  params became `any`. `AdminDesignPage(): ReactNode` breaks the loop; the handbook says so.
- **The 108A seam** is `LiveRender` in `card.tsx` (draws nothing yet). Ids are `kind:name`, ready
  for `/admin/design/c/<id>`.

Left for part B and PRD 108A: the Map with "renders" and "links to" edges, feature components,
remembered layout, the dev-only route with git-status borders and Open in editor, links between
site pages, and live card renders and the component view (108A).

### Part A in production (2026-12-02)

Merged as 0c2d1613 (#140) and deployed, with no migration and no site patch. Before merging, the
server image was built locally for linux/amd64 from `deploy/server.Dockerfile`: the manifest step
ran under Alpine with TypeScript 7's native binary and wrote 337 records in 1.5 s. A review found
no blockers and five small web fixes (typed search kept while the URL catches up, ⌘K opens the page
picker after a mouse open, searches capped at 100 characters, no empty-search message with nothing
typed, the manifest fresh for the session outside dev), all made before merge.

Read-only checks as the demo viewer: `/api/admin/design/manifest` answers 200 with 109 routes, 98
blocks and 130 UI kit components, generated at build time. The only code-like text in it is prop
type signatures such as `(open: boolean) => void`; there's no source. `/api/admin/design/pages`
answers 200 with 63 pages, and `/pricing` is published with 15 blocks of 11 kinds. `/admin/design`
answers 200, and `get_design_map` is listed among 79 agent tools (admin, on). PRD 108 part A (live
cards and the component view) is building.

### Part B (2026-12-02)

Where things live:

- **Contracts**: `designDraftSchema` in `packages/contracts/src/design.ts`.
- **Server**: `GET /api/admin/design/pages/{pageId}/draft` (`draft` in
  `modules/design/service.ts`, behind `requireAdmin`, `private, no-store`, 404 for a missing
  page), with its integration test in `tests/integration/design.test.ts`. A page's nodes now list
  linked canvases first, as the editor's Layers panel does.
- **Web**: `features/admin/pages.tsx` (`PagesList`, now shared by Admin → Pages and Design →
  Pages), `pages-grid.tsx`, `page-folders.tsx` (`pageGroups`, `pagesInFolder`);
  `features/design/` `preview.tsx`, `frames.ts`, `screens.tsx`, `draft-frame.tsx`, `instance.ts`,
  `page-map.tsx`, `map-layout.ts`, `map-store.ts`, `shell.tsx`; `lib/frame-session.ts` with
  `sessionOptions` in `features/auth/queries.ts`; `pagesLayout` and `pagesFolder` in
  `features/admin/search.ts`; the screen-frame name in `router.tsx`'s root.
- **Docs**: handbook 45, with notes in 00, 11, 22 and 23.
- No migration: where cards were moved is a Zustand store persisted in the browser (`design-map`,
  version 1, keyed by admin and page, the 50 most recent kept), a UI preference that never reaches
  the server.

Decisions made while building:

- **One table, two places.** Design → Pages renders Admin → Pages' own `PagesList` with `onOpen`,
  `marked` and `screens`, so folders, search, states and the new Grid stay one component. The
  layout and folder are search params in both routes.
- **Previews.** A preview is a same-origin iframe at 1280 × 800, scaled and `inert`. Site pages
  draw their draft through the workshop frame (`?page=<id>`), so unpublished work shows. App
  screens load the route itself in a frame whose name the root route reads: untracked, with no
  toasts, tours, cart or agent panel. App screens leave out routes with a parameter, Admin →
  Design, `/new` routes, and `unscreened` ones that act when opened or send a signed-in admin
  elsewhere (sign-in, onboarding, cart, checkout), and Admin → Pages (below).
- **One budget for every frame, by what can be seen.** Previews, live cards and the component
  view's frames share `frames.ts`. Every frame that can be seen draws; frames only near the screen
  draw ahead of it up to 20 in all and give their places up to one that comes into sight; 4 load
  at once, those in sight first. The first version gave places to frames merely near the screen,
  20 in all, so on a 1080p grid (about 25 cards in sight) or a map of more than 20 cards the last
  ones in sight stayed placeholders until a scroll; the review caught it, and an e2e at
  2560 × 1440 now checks every preview in sight draws. Live cards draw from 30% zoom.
- **Frames draw in the top window only.** Admin → Pages was among App screens, and its rows were
  previews, so its screen preview drew more previews with turns of their own: 4 + 4 loading and up
  to 20 + 20 frames. Now no frame draws in a window that's itself a frame (`isTopWindow`, unit
  tested), Admin → Pages is in `unscreened`, and Admin → Pages' rows have no preview at all (its
  Grid has them; the PRD only gives it the Grid), which also stops it booting a copy of the app
  per row.
- **One time limit.** A live card gave its load turn back after 10 s while still loading, and a
  preview failed at 15 s, so slow frames made a fifth loading. Both now stop at 20 s
  (`tooLong`) and say they couldn't draw; a preview tries again when it's next on screen and a
  component view's frame has Try again.
- **The lead's note on 108A** (a `rootMargin` measured against the window has no effect inside a
  box that clips): `useOnScreen` watches each frame against the nearest `FrameRoot`, the pages
  table's scrolling box or the canvas, so previews (200 px) and live cards (300 px) load ahead of
  the visible part again.
- **Frames borrow the session.** Each frame is a copy of the app, and its session query (stale at
  once) asked the server about four times while booting: 54 requests in 20 s for the Grid's first
  13 frames on the dev stack. Scrolling a grid would reach Better Auth's limit (100 per 10 s per
  IP), and then the admin's own page failed its session check. The e2e suite stubs the API, so
  it didn't show there. Now the page publishes a reader for the session it already holds, and an
  iframe marked `data-session-from-parent` (`lendsSession`) takes it and keeps it while drawn
  (`lib/frame-session.ts`, `sessionOptions`). The Grid then made 2 session requests, the page's
  own, and the Pages e2e asserts that no frame asks.
- **Instances.** `instanceContent` keeps the chain of blocks above the node (a section's
  background, a column's width) with their other children removed, so a card draws the block as
  the page places it, with the props the page gives it. It finds only the page's own nodes
  (`Object.hasOwn`): `?node=constructor` or `__proto__` passed the first version's check.
- **The map pans to a pick.** Clearing the node to reveal right after scheduling the pan ran the
  effect again, and its cleanup cancelled the pan, so neither an Explorer pick of a card off
  screen nor a `?node=` link moved the canvas. It's cleared once the pan has run, and the e2e
  checks the card ends wholly in view on a page taller than the screen. Opening what a selection
  is inside now runs once per selection (and on an Explorer pick), so its parent can be closed
  again.
- **One click on Design's rows.** A row or grid card in Design opens the map on the first click,
  so a double-click could never land; Design leaves it out, and Admin → Pages keeps
  click-to-select, double-click-to-edit. Double-click stays on the map's cards, where a click
  only selects.
- **The editor already read `node`** (`pageEditorSearch`, from the site audit's "Open in
  editor"), so Edit in page editor only links to it; no editor change was needed.
- **Show usage goes to the table**, not the map: it opens Design → Pages with every page and app
  screen that uses the component marked and the rest faded (`?uses=`). The map draws one page at
  a time, and the table is where every page is.
- **No view transition for selection.** The router's default view transition holds hit-testing on
  the document while it runs, so selecting a row, a node or a layout navigates with
  `viewTransition: false`. Card drags take pointer capture on pointerdown.
- **Phones.** The map pans and pinches inside the screen, the Explorer is a sheet and a selected
  card's actions sit along the bottom. Design's rows leave the small preview out (Grid draws them
  large), and Admin → Pages' toolbar shows New page and Install site template as icons so the
  List and Grid switch fits without sideways scroll. That removed a 39 px overflow at 390 px that
  main already had; a page-folders test that relied on it to reach a row under the details sheet
  now closes the sheet first.
- **Rebased onto #144** (PRD 108A): its local frame turns moved into `frames.ts`, and its pan and
  `inert` fixes are kept.

Left: the whole-product Map, feature components, developer extras (Open in editor) and the agent
actions (PRD 109) stay in part C and later PRDs.

### Part B in production (2026-12-02)

Merged as cab6412c (#147) and deployed at 20:32Z, with server and web both SUCCESS. No migration and no site patch.

**Gates.** These ran locally on ee709674, rebased onto 108B, because GitHub Actions is off:
- `pnpm verify`, step by step: lint, types, build and site styles all exit 0.
  - Server: 884 of 884 passed.
  - Web: 895 of 895 passed at a 30 s test timeout. At the default 5 s, the SSR, docs and PostHog files hit load timeouts, with load between 65 and 72.
- The whole e2e suite, desktop and mobile WebKit: 1170 passed and 1 failed.
  - The failure was a timeout in `workshop-live.spec.ts:254`, where the 1280 frame hadn't drawn within 30 s.
  - The spec passed 24 of 24 on its own, two repeats on both projects.

**Checked read-only in production as the demo viewer, with the browser pane tab in front:**
- `/admin/design?view=pages` shows the Pages table with 168 rows, and the 10 previews in view all draw live.
- Clicking About opens `?page=site:about`. Its draft draws with six live component cards: Page hero, Content, About split, Stats, Heading and Cards.
- Selecting a card puts `node=section-2` in the URL and offers:
  - **Edit in page editor**, which links to `/admin/pages/<id>/edit?node=section-2`;
  - **Open in component view**, which links to `/admin/design/c/block:Section?state=default`;
  - **Show all states**.

**Open:**
- Part C: the whole-product Map graph, feature components and dev extras.
- On a very large screen, how many frames are visible at once has no cap.
- Under heavy load the 20 s "taking too long" limit is tight.

### Part C (2026-12-03)

Where things live:

- **Contracts** (`packages/contracts/src/design.ts`): an optional `links` on a record (routes)
  and on a page, and `designChangesPath` with `designChangeSchema` and `designChangesSchema`.
- **Server**: `routeLinks` and `linkTargets` in `scripts/design-manifest.ts`; `pageLinks` in
  `modules/design/service.ts`, on the site audit's `treeLinks` and `bareSitePath` (now exported
  from `modules/automations/audit.ts`); `GET /api/admin/design/changes` (`sourceChanges`)
  in `modules/design/source.ts`, sharing the code dock's gates through `localAdmin`. Tests in
  `tests/unit/design-manifest.test.ts`, `tests/unit/design-source.test.ts` and
  `tests/integration/design.test.ts`.
- **Web** (`features/design/`): `graph.tsx`, `graph-layout.ts`, `dev-extras.ts`; `map-store.ts`
  gains the view (`look`) and `graphKey`; `canvas.tsx` gains `opening` and `onView`;
  `page-map.tsx` exports its card pieces and `CardMenu`; `shell.tsx` gains the Map switch and
  `useSearchBox`; `search.ts` gains `view=map`, `scope` and `edges`. Tests in
  `tests/design-graph.test.ts` and `tests/e2e/design-map.spec.ts`.
- **Docs**: handbook 45, with the summary in 00.
- No migration: the layout and the view live in the page maps' Zustand store, persisted in the
  browser (`design-map`, version 1), under a key per admin and scope (`<user>|graph:app`), the
  fifty maps used last kept.

Decisions made while building:

- **One Map, columns by kind.** Site pages, site blocks, layouts, app screens, feature components
  and the UI kit each get a column, laid out as grids so the whole is about a screen's shape. A
  force layout would move every node whenever one changed and couldn't be remembered as cleanly;
  columns keep a node where the last visit left it. **Show** narrows it to the site or the app.
- **What "links to" means.** A site page links to what the site audit would find in its draft
  (the draft, so unpublished work shows, as everywhere in Design): `pageLinks` reads the audit's
  own walk, so the Map and the broken-link check never disagree about a page's links. A route
  links to the routes its page modules name in a literal `to`; a `to` built at run time can't be read without
  running the code, so it's left out. Links land on a site page first, then an app route, so a
  page linking to `/sign-up` joins the sign-up screen.
- **Live only when it's worth it.** Every live node is a copy of the app in a frame. Nodes draw
  live from 35% zoom and only while no more than thirty are in view; otherwise they show what they
  hold and where they live. They draw through Pages' previews, so `frames.ts` still limits
  places and turns. The Map opens zoomed so about fifteen nodes fill the screen, up to 200% on a
  big one, so it opens live.
- **Panning stays cheap.** The cards are drawn again only when the live set's ids change, a moved
  node gets a new box but the rest keep theirs, and every line of a kind is one SVG path; a drag
  leaves those paths alone and redraws only the dragged node's lines. In a
  run on the real manifest (383 records with 3,532 renders and 148 route links, no site pages),
  30 wheel steps at fit took 1,072 ms on the Map, 1,051 ms with no lines and 1,040 ms on
  Components.
- **Click selects, double-click opens**, as on the page map: one click lights what a node is
  joined to and opens its actions, so the menu has room for Open its map, the editor and the
  developer actions. A route's double-click opens its map; a site page's opens the page editor.
- **Screens that can't draw rest.** App screens with a parameter or that act when opened (the
  `unscreened` list) can't draw in a preview, so they show their component count and "Open its
  map to see it live". Screens that can draw come first in their column.
- **Per admin, per scope.** Moving a node in The app doesn't move it in Everything: the columns
  differ, so a position from one would land somewhere odd in the other. The view is kept with the
  moves, saved 400 ms after it settles; it isn't saved on unmount, since StrictMode's first
  unmount would save the default view over the real one. The page maps' store holds it (one
  store, one rule for what's kept) rather than a second store beside it.
- **Developer extras on the code dock's route.** The changes route is in `source.ts`, so the
  build guard that keeps the code dock out of production keeps it out too, and it has the same
  three gates. It runs `git` with fixed arguments through `execFile` (no shell) and a 5 s limit,
  and answers file names and states only. Changed is the branch's commits since its merge base
  with `main` plus what isn't committed. The web asks only in development as an admin.
- **Search box shared.** Components' debounced search box moved to `useSearchBox` in `shell.tsx`
  so the Map's search behaves the same.

Left: the agent actions (PRD 109) and Annotate (PRD 111) join the Map's menu when they ship.
Visual baselines in the Map belong to PRD 108 part C2.

### Part C in production (2026-12-03)

Merged as 617c088f (#156) and deployed. No migration and no site patch.

- **The Map:** Admin → Design → Map draws 483 nodes and 4,851 lines on Everything, read as the demo
  viewer. The nodes are:
  - 100 site pages;
  - 110 site blocks;
  - 5 layouts;
  - 113 app screens;
  - 25 feature components;
  - 130 UI kit entries.
- **The developer changes route** (`GET /api/admin/design/changes`) answers 404 in production. Its
  build guard keeps it out of production.
- **Follow-up:** a component instance on a site page draws as part of its page node, with no
  "renders" line, because there is no `block:` node for it (the edge is skipped). Once PRD 78 part
  A's components are in, they can become Map nodes of their own.

With feature components shipped in PRD 108 part C1, every part of this PRD is live.
