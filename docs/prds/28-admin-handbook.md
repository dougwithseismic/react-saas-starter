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

_To fill in after shipping._
