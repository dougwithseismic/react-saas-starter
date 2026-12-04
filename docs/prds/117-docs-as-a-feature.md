# PRD 117: Docs that cover everything and say how current they are

## Goal

The user's call (2026-12-04):

> One thing that we will need is an autopilot that builds out the documentation for the entire
> thing, like how to use it all, so that nothing is left. We should know when documentation was
> last updated and stuff too, so docs should be a feature.

Today the site has 46 public pages at `/docs` (PRD 40), one for each feature in the catalogue
(PRD 91's test makes sure of that), and each page shows an "Updated" date that someone typed
into its frontmatter. Three things are missing:

- **Coverage.** Nothing says what isn't documented. One page per feature leaves most screens,
  settings, agent tools, API areas and server settings out, and nobody can tell which.
- **Real dates.** The date is whatever was typed. It can be wrong in both directions, and
  nothing says when the docs as a whole last changed or what changed.
- **Freshness.** A page that describes code which has changed since shows no sign of it.

Docs become a feature: every page says when it really changed, the site lists what changed,
admins see what's missing and what's fallen behind, and an agent loop (the docs autopilot)
writes and refreshes pages until nothing is left.

## Locked decisions

- Docs stay Markdown in `docs/public/`, shipped with the code (PRD 40). There's no CMS and no
  database table for them.
- Dates come from git history, not from typed frontmatter. A page's date is the last commit on
  `main` that changed it. Production builds may not have `.git`, so a script writes the dates
  into a committed manifest, as `site:versions` does for template points. A test fails when the
  manifest is behind the files. Dates use `main`'s first-parent history, so a squash merge gives
  the merge's date. The typed `updated` field goes away, or survives only as a documented
  override.
- Each page declares what it covers in frontmatter, by registry key: feature catalogue keys,
  admin and app screens (web routes), settings sections, agent tools, API route tags and server
  settings (env vars in `apps/server/src/config/env.ts`). It also declares the source globs it
  describes. Coverage compares those declarations with the registries themselves. Nobody keeps a
  hand-written list.
- A page is stale when a commit on `main` changed one of its sources after the page's own last
  commit. Only admins see staleness; the public sees the date.
- Agents write docs through the repo, as pull requests. There's no model on the server
  (DECISIONS: AI content via agents).
- The docs autopilot ships in the repo as a project skill (`.claude/skills/docs-autopilot/`), so
  a buyer of the starter gets it with the code. It writes and opens pull requests, and it never
  merges or deploys.
- Pages keep the public docs' voice and rules (PRD 40): plain British English, what to click and what happens, no internal names.

## Acceptance criteria

1. WHEN anyone opens a docs page THE SYSTEM SHALL show the date the page last changed on `main`.
   WHEN anyone opens `/docs` THE SYSTEM SHALL also show when the docs as a whole last changed.
   The sitemap's `lastmod` uses the same dates.
2. WHEN anyone opens `/docs/changes` THE SYSTEM SHALL list docs changes newest first: the page,
   the date and a line saying what changed. An RSS feed carries the same list, and `/docs`
   links to it.
3. WHEN an admin opens **Admin → Docs** THE SYSTEM SHALL show coverage for each kind of
   surface (features, screens, settings, agent tools, API areas, server settings) as covered of
   total, the items no page covers, and the stale pages, each with what changed since and when.
   A read-only account sees the same view.
4. WHEN `pnpm docs:coverage` runs THE SYSTEM SHALL print the same report. Its check mode fails
   only on regressions: a feature without a page (as today), a page whose declared keys don't
   exist, or coverage that has dropped below the committed baseline.
5. WHEN an agent calls the `docs_coverage` tool THE SYSTEM SHALL return the uncovered items and
   the stale pages, so agents can pick docs work.
6. WHEN the docs autopilot runs a round THE SYSTEM SHALL:
   - pick the largest gap, or the stalest page;
   - write or refresh the page, with its `covers` and sources, and a screenshot or clip where it
     helps;
   - run the docs checks;
   - open a pull request with a changelog-style note of what it documented.

   WHEN coverage is complete and nothing is stale THE SYSTEM SHALL stop and say so.
7. A translated page (PRD 60) shows its own file's date, and coverage counts the original
   language only.

## Parts

- **Part A, docs as a feature:**
  - git dates and their manifest;
  - `/docs/changes` and its feed;
  - `covers` and sources frontmatter on the 46 existing pages;
  - the coverage and staleness report (`pnpm docs:coverage`);
  - Admin → Docs;
  - the `docs_coverage` tool;
  - a handbook page;
  - a changelog entry.
- **Part B, the docs autopilot:**
  - the project skill, with its round, gates and stop rule;
  - the first rounds, run as a proof.
- **Part C, nothing left:**
  - run the docs autopilot until coverage is complete and nothing is stale;
  - batch pages into a few pull requests rather than one per page.

## Tasks

- Read PRD 40 (`docs/prds/40-public-docs.md`), the docs module (`apps/server/src/modules/docs/`,
  `apps/web/src/features/docs/`), `tests/unit/public-docs.test.ts`, the feature catalogue
  (`packages/contracts/src/feature-catalogue.ts`), the agent tool registry
  (`apps/server/src/modules/agent-tools/registry.ts`) and how `site:versions` builds its
  committed manifest from `main`'s first-parent history.
- The registries coverage reads: the feature catalogue, the web routes for admin and app
  screens, the settings sections, the agent tool registry, the OpenAPI tags and the env schema.
  Where a registry doesn't exist yet, derive it from code in the coverage script. Don't add a
  hand-kept list.
- Admin → Docs follows the admin panel's patterns (TanStack Query, the server checks the role).

## Implementation Notes

### Part A in production (2026-12-04)

- Merged as #218 (fe7b1133); no migration, no template change. The gate passed 1550 browser
  tests; the failures were flakes seen on main too (design-explore's variant files, a WebKit
  "access control checks" error on organisation settings), and the rest passed alone.
- `/docs` shows "Last changed 4 Dec 2026", each doc shows its own "Updated" date, and
  `/docs/changes` lists the changes by day. `/docs/changes/rss.xml` has 50 items and is in the
  sitemap. `/api/admin/docs/coverage` answers 401 signed out.
- Coverage at merge: features 47/47, screens 77/91, settings 16/21, agent tools 63/112, API
  areas 38/46, server settings 51/73, 0 stale. #219 added the events doc right after (features
  48/48).
- Different from the PRD as written: dates count only reader-visible changes (frontmatter edits
  are ignored, so the declarations didn't date every doc today); screens come from the design
  manifest and API areas from OpenAPI tags, so surfaces with no entry there (/partners,
  onboarding, public /courses and /community, the cookie-banner and custom-code settings,
  /api/app, MCP_HOST, VITE_POSTHOG_*) can't be counted yet; the typed `updated:` field is
  ignored; renaming a doc starts its history again.
- Open: `pnpm docs:coverage --check` passed while a live feature had no declaring doc (only
  `public-docs.test.ts` caught it); sent to part B. Every docs edit must run `pnpm docs:history`
  or the docs test fails on the blob hash.

### Part B in production (2026-12-04)

Merged as 807c47d2 (#221) and deployed (server; the web build had no change). No migration, no site
patch. `/docs/whats-in-the-starter`, `/docs/deploy-to-railway` and `/docs/courses` return 200 with
the refreshed text (the outside accounts list names Turnstile; Courses lists `check_course_import`).
Coverage at merge: features 48/48, screens 77/91, settings 16/21, agent tools 69/112, API areas
38/46, server settings 51/73, 0 stale; the baseline holds features 48 and tools 69. The check now
fails on a live feature no doc declares (closing part A's open item).

### Part C in production (2026-12-05)

- Batch 1 merged as e91714fa (#226) and batch 2 as 2c3dc46a (#229), both docs only; the server
  redeployed for the history and baseline files (web skipped). The docs for comments, the design
  workspace, the status page and the docs themselves load in production, and
  `/docs/sign-in-and-accounts` has the password reset steps.
- Coverage at the end: features 48/48, screens 92/92, settings 23/23, agent tools 114/114, API
  areas 47/47, server settings 73/73, 0 stale. The baseline equals every total, so
  `pnpm docs:coverage --check` now fails on any new screen, setting, tool, API area or server
  setting without a doc.
- Found along the way: the "Check your inbox" screen gave every emailed link 15 minutes. Fixed in
  #228 (sign-in links 5 minutes, reset links an hour, both from `@repo/contracts`).

