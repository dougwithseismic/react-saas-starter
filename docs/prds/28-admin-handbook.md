# PRD 28: Handbook for builders and their agents

## Goal

The user asked for "an admin/docs section that talks through all the parts of the site so agents
can assist with building by seeing instructions … the aim here is that we'll be able to spin up
businesses fast". Someone who clones the starter for a new business should find, in one place,
how every part works and how to change it. So should the coding agent working beside them, and a
browser agent driving the admin panel.

## Locked decisions

- **One source.** The handbook is Markdown in `docs/handbook/NN-slug.md`, with frontmatter
  (`title`, `summary`, `order`, `area`). The repo's agents read the files directly (`AGENTS.md`
  points there). The admin panel and the API serve the same files, so nothing is written twice.
- **Each page follows the same shape:** what the part does for the business; how it works; where
  it lives (paths); how to change it (common recipes); rules that mustn't be broken; how to check
  it (the exact commands). Agents rely on that shape.
- **Reference sections are generated, not typed:** the API routes (from the OpenAPI document),
  environment variables (from the server's env schema), site blocks (from the editor's block
  registry) and, once PRD 29 lands, the agent tools. They can't drift from the code.
- **Serving.** The server reads `docs/handbook` at start-up (`HANDBOOK_DIR` overrides the path;
  the server Dockerfile copies the folder). It caches the pages and serves them:
  - `GET /api/admin/handbook`: the list of pages;
  - `GET /api/admin/handbook/{slug}`: one page's Markdown and headings;
  - `GET /api/admin/handbook.md`: every page joined, for pasting into an agent.
  All three are admin-only, because the handbook describes internals.
- **Admin UI.** `/admin/docs` and `/admin/docs/$slug` follow the Framer admin's style:
  - a sidebar of pages grouped by area;
  - the rendered page, with "On this page" headings;
  - search across pages (the query lives in the URL);
  - "Copy as Markdown" and "Copy all for an agent".
  Markdown is rendered without raw HTML.
- No new database tables.

## Acceptance criteria

- WHEN an admin opens Admin → Docs THE SYSTEM SHALL list every handbook page by area and open
  the first one ("Start here").
- WHEN an admin opens a page THE SYSTEM SHALL render it with headings, code blocks and tables,
  show "On this page" links, and link the paths it mentions to nothing executable.
- WHEN an admin searches THE SYSTEM SHALL show matching pages with the matching line, and keep
  the query in the URL.
- WHEN an admin copies a page or the whole handbook THE SYSTEM SHALL copy plain Markdown.
- THE handbook SHALL cover at least:
  - start here, and a guide to spinning up a new business from the starter;
  - architecture and conventions;
  - auth and organisations;
  - billing;
  - affiliates;
  - the admin panel;
  - the site editor and site pages;
  - experiments;
  - analytics;
  - email;
  - deployment;
  - testing and gates;
  - agent tools (WebMCP and MCP, after PRD 29);
  - a generated reference.
- THE reference page SHALL list the API routes, environment variables and site blocks from the
  code at request time.
- The handbook API SHALL return 401 signed out and 403 for a non-admin.
- `AGENTS.md` SHALL point agents at `docs/handbook` in one line.

## Tasks

1. Write the handbook pages (in this session, from the code as it is).
2. Server: a `handbook` module that loads, parses frontmatter, caches and serves pages, plus the
   generated reference.
3. Web: `features/admin/docs.tsx`, routes, the nav item and search params.
4. Tests: an integration test for auth and content; a unit test for frontmatter and headings;
   e2e for the docs page with the API stubbed.

## Implementation Notes

Built on 2026-11-28 in the lead session.

### What was built

- **Pages.** 14 written pages in `docs/handbook/`, with the shape above:
  - start here and the new-business checklist;
  - architecture;
  - auth and organisations, email, analytics;
  - billing, affiliates;
  - admin panel, site editor, experiments;
  - deployment, testing.
  They were drafted from the code by three agents, each checking every path it names. The agent
  tools page waits for PRD 29.
- **Server.** `apps/server/src/modules/handbook`:
  - `service.ts` loads `NN-slug.md` files, parses the frontmatter and headings (skipping code
    fences), searches, and joins everything into one Markdown document;
  - `reference.ts` builds the generated reference from the merged OpenAPI document (now
    `openApiDocument()` in `modules/docs/routes.ts`), the env schema (names and whether each
    is required, never values) and `pageComponentNames`;
  - `routes.ts` serves `GET /api/admin/handbook`, `/admin/handbook.md`,
    `/admin/handbook/search?q=` and `/admin/handbook/{slug}`, all behind `requireAdmin`.
  It's mounted in `app.ts` rather than `routes/index.ts`, because the reference needs the
  top-level app's OpenAPI document. Files are re-read on every request in development and read
  once otherwise. A missing folder logs one warning and serves an empty handbook.
- **Shared contracts.** `packages/contracts/src/handbook.ts`, including `headingId()`: the
  server's headings list and the browser's rendered anchors use the same function.
- **Web.** `features/admin/docs.tsx`:
  - routes `/admin/docs` and `/admin/docs/$slug`, with `?q=` validated by `docsSearch`;
  - a sidebar grouped by area (a select on phones), "On this page" with the active section;
  - search results that link to the matching section;
  - "Copy as Markdown" per page, "Copy all for an agent", and copy buttons on code blocks.
  Markdown renders with `react-markdown` + `remark-gfm` with no raw HTML. Heading ids are set in
  a rehype pass, because ids assigned inside the heading components were renumbered by React's
  development double render.
- **Deployment.** `deploy/server.Dockerfile` copies `docs/handbook`; `HANDBOOK_DIR` overrides the
  folder.
- **Agents.** `AGENTS.md` points agents at the handbook and asks them to update the page when they
  change how a part works.

### Tests

- Unit (`tests/unit/handbook.test.ts`): frontmatter, headings and repeats, page parsing, search
  ranking and excerpts, listing with generated pages, a missing folder, and the reference tables.
- Integration (`tests/integration/handbook.test.ts`): 401/403 on all five routes, reading the
  real `docs/handbook`, the reference containing routes and a required variable without its
  value, search, the joined Markdown, 404 and 400.
- e2e (`tests/e2e/docs.spec.ts`): reading, cross-page and section links, search into a section,
  the generated reference, and an unknown page.

### Open

- Done after PRD 29 merged: `32-agent-tools.md`; the admin tools `list_handbook_pages`,
  `read_handbook_page` and `search_handbook` (`modules/agent-tools/tools.ts`, fed the handbook
  through `apiRoutes`' options); and an "Agent tools" table on the generated reference, built
  from the registry. The reference's block list now names the layout primitives (PRD 23).
- The page writers found places where the code is thinner than the brief assumed. The pages
  state what the code actually does:
  - email isn't logged in development: without Loops the sender refuses;
  - entitlements are defined but not enforced yet;
  - verification isn't required to sign in.
