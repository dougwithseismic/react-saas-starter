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
- WHEN the map is opened on a 390 px phone THEN it SHALL be usable as a pan-and-zoom canvas, with
  no page-level overflow.

## Parts

- **Part A:**
  - the manifest, covering site blocks, UI kit and app routes;
  - Admin → Design with Components and Pages, using live renders from PRD 108A;
  - site pages from the database;
  - `get_design_map`;
  - docs (`docs/handbook/45-design-workspace.md`) and the changelog.
- **Part B:**
  - the Map graph with "renders" and "links to" edges;
  - feature components;
  - remembered layout;
  - developer extras (git-status borders, Open in editor).

Part A needs PRD 108 part A for live cards. Until it lands, the cards show names and kinds only.

## Implementation Notes

(Filled in as each part ships.)
