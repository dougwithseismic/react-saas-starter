---
title: Public docs
summary: The docs at /docs as a feature. Each doc shows its last change on main, /docs/changes and its RSS feed list every change, and each doc declares what it covers and the code it describes, so Admin → Docs → Coverage, pnpm docs:coverage and the docs_coverage agent tool can say what no doc covers yet and which docs fell behind their code.
area: Product
order: 47
---

## What it does

The public docs (`docs/public`, served at `/docs`; see [Search engines](seo-and-crawlers) for
the pages themselves) know when they changed and what they cover (PRD 117).

- **Real dates.** Each doc's date is its last commit on main, not the file's time on the server
  or a date typed into the frontmatter. `/docs` shows when the docs as a whole last changed, and
  each doc shows "Updated" with its own date and uses it as `dateModified` in its JSON-LD and as
  `lastmod` in the sitemap.
- **What changed.** `/docs/changes` lists every change to a doc that's still there, newest first,
  grouped by day: the doc, its section and the change's line (the commit's subject, without PRD
  and pull request numbers or a `docs:` prefix). The commit that added a doc is marked
  "New page". The same changes go out as RSS at `/docs/changes/rss.xml`, which every docs page
  links in its head. Both are in the sitemap and llms files once there's a change to list.
- **Coverage.** Each doc declares, in its frontmatter, the keys it covers of six registries the
  code already has, and the source files it describes. Coverage compares the declarations with
  the registries, so nobody keeps a list:

  | Kind | Frontmatter | Read from |
  | --- | --- | --- |
  | Features | `covers-features` | the feature catalogue's live features (`featureIndex`) |
  | Screens | `covers-screens` | the app's, sign-in's and admin's routes in the design manifest (see [Design workspace](design-workspace)) |
  | Settings | `covers-settings` | each `…SettingsSchema` the contracts export, by name (`store`, `sso`, `event-platform`) |
  | Agent tools | `covers-tools` | the agent tool registry, the buyer's own tools included |
  | API areas | `covers-api` | the OpenAPI document's tags, Better Auth's included |
  | Server settings | `covers-env` | the server's environment schema (`apps/server/src/config/env.ts`) |

- **Stale docs.** A doc is stale when a commit on main changed one of its `sources` after the
  doc's own last commit. The report lists each stale doc with those changes: date, line and
  files, the stalest first. Staleness is work to do, never a failed build.
- **Admin → Docs → Coverage** (`/admin/docs/coverage`, next to the Handbook tab) shows a tile per
  kind with covered of total, the uncovered items of the kind picked (`?kind=` in the address),
  the stale docs with their changes, and docs that name keys or sources that aren't there.
  Admins and read-only accounts open it; the server checks the role.
- **`pnpm docs:coverage`** prints the same report, with staleness read live from git (this
  branch's own changes to a doc's sources included, as "Changed on this branch").
  `pnpm verify` runs it with `--check`. `--next` answers with the one piece of docs work to do
  next, the way the docs autopilot picks it.
- **`docs_coverage`**, an admin agent tool that reads only, returns the same gaps and stale docs
  for an agent picking docs work (see [Agent tools](agent-tools)).

## How it works

**The docs history.** Production has no `.git`, so the dates are read from git ahead of time and
committed: `pnpm docs:history` writes `apps/server/src/modules/docs/history.json` with, for each
doc file (translations too), its git blob hash, its last commit on main and that commit's date;
every change to a doc that's still there (up to 500); and the stale docs with what changed in
their sources. It reads main's first-parent history (`git log --first-parent`), so a squash merge
counts as one change on the day it merged. On a branch it reads from where the branch left main:
a doc this branch changed takes this branch's last commit date (or now, while uncommitted) until
the history is read again on main.

The server reads the committed file (`history.ts`). A doc the history doesn't have, like one in a
folder outside the repo, falls back to the file's time. `public-docs.test.ts` fails when a doc's
blob hash doesn't match the history's, so a changed doc can't ship with a stale date. The hash
compares contents, so it holds across a squash merge.

**Declarations.** One line per kind, comma-separated, and `sources` as globs over repo-relative
paths (`**` crosses folders, `*` and `?` don't, as in git's `:(glob)`):

```md
---
title: Plans and billing
summary: …
section: Billing
covers-features: billing
covers-screens: /organisation/billing
covers-api: Billing
covers-env: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET
sources: apps/server/src/modules/billing/**, packages/contracts/src/billing.ts
---
```

Declarations never leave the server: the docs' API returns the doc, not its frontmatter.
`docDeclarations` (`packages/contracts/src/docs-coverage.ts`) reads them; a translation's are
ignored, since coverage counts the original.

**The report.** `createDocsCoverage` (`modules/docs/coverage.ts`) reads the registries each time
it's asked (the OpenAPI document and the tool registry from the running app, the screens from
the design manifest) and `coverageReport` compares them with the docs' declarations. A key no
registry has is a problem; without a design manifest, screen keys can't be called wrong, and the
screens' total reads 0. On the server, staleness is the committed history's, as of the main
commit it was read at (shown as "as of"); the script reads it live.

**The check.** `pnpm docs:coverage --check` fails only on regressions (`coverageFailures`):

- a live feature whose catalogue `docs` page isn't in `docs/public`, or that no doc declares in
  `covers-features`;
- a doc that declares a key its registry doesn't have, or a source glob that matches no file;
- a kind whose covered count dropped below `coverage-baseline.json`.

It builds the app without a database for the OpenAPI document and the tools, and rebuilds the
design manifest when the code changed since it was written. `public-docs.test.ts` also checks
that each live feature's page declares the feature.

**The next work.** `nextDocsWork` (`coverage.ts`) turns the report into one piece of work, in
this order: `fix` (the problems), `cover` for live features no doc declares (they fail the
check too), `refresh` (the stalest doc, with its changes), `declare` (a doc
that declares nothing), `cover` (the kind with the most uncovered items, with the items), and
`done` when coverage is complete and nothing is stale. `pnpm docs:coverage --next` prints it,
and `--json` prints it as data.

**The docs autopilot.** The project skill `.claude/skills/docs-autopilot/` runs rounds on that
answer: pick, research from code and screens, write the doc with its `covers-*` and `sources`,
run the docs checks, commit and open a pull request with a changelog-style note. It stops at
`done`, and never merges or publishes. `writing.md` beside it holds the docs' voice and a page's
shape.

## Where it lives

- Contracts: `packages/contracts/src/docs.ts` (`docsChangesPath`, `docsChangesFeedPath`,
  `docChangeSchema`, `reservedDocSlugs`), `packages/contracts/src/docs-coverage.ts` (kinds,
  declarations, the report's schema, the tool's input).
- Server: `apps/server/src/modules/docs/` — `history.ts` and `history.json` (the committed
  history), `git-history.ts` (reading it from git), `service.ts` (dates, `changes()`,
  `declared()`), `public-routes.ts` (`GET /api/docs/changes`), `rss.ts` (the feed),
  `coverage.ts` and `coverage-baseline.json` (the report), `admin-routes.ts`
  (`GET /api/admin/docs/coverage`). The tool is in `modules/agent-tools/tools.ts`.
- Scripts: `apps/server/scripts/docs-history.ts`, `apps/server/scripts/docs-coverage.ts`.
- The autopilot: `.claude/skills/docs-autopilot/SKILL.md` (its round, checks and stop rule) and
  `writing.md` (voice, page shape, sections, numbering).
- Web: `apps/web/src/features/docs/changes-page.tsx` (`/docs/changes`), the date and links on
  `index-page.tsx`, `apps/web/src/features/admin/docs-coverage.tsx` (Admin → Docs → Coverage and
  the tabs).
- The feed is served at the site's address like the other feeds: the Caddy `@backend` list, the
  Vite proxy and `backendPath` in `packages/contracts/src/site.ts`.

## Change it

### Write or change a doc

1. Write the doc in `docs/public/NN-slug.md` with `title`, `summary` and `section`.
2. Declare what it covers (`covers-<kind>` lines) and its `sources`. Take the keys from
   `pnpm docs:coverage --kind <kind>`, which lists what no doc covers. Declare what the doc
   explains, not what it mentions in passing.
3. Run `pnpm docs:history` and commit `history.json` with the doc.
4. Run `pnpm docs:coverage` to see the gaps close, then `pnpm docs:coverage --write-baseline`
   to hold coverage at the new counts.

### After changing code a doc describes

`pnpm docs:coverage` lists the doc under stale docs with your change as "Changed on this
branch". Update the doc in the same pull request, or leave it for the docs autopilot (ask an
agent to "run the docs autopilot"). Merging
without the doc is allowed: the doc shows as stale on main until someone updates it.

### Accept a drop in coverage

Removing a feature, screen or tool covered by a doc drops the count; so does removing a key from
a doc. If it's meant, run `pnpm docs:coverage --write-baseline` and commit the baseline.

## Rules

- A doc's date is git's. Don't add an `updated` line to the frontmatter: it's ignored.
- Every doc change comes with `pnpm docs:history`; the test fails otherwise.
- The history goes by file name, so renaming or renumbering a doc starts it again: it shows as
  a new page on `/docs/changes`, dated at the rename.
- Declare honestly: a key counts as documented, so a doc that only names it leaves it uncovered
  where the report would have shown it.
- The registries are read from the code. Never add a hand-kept list of what should be documented.
- `api`, `search` and `changes` are reserved slugs under `/docs`; the handbook has no
  `coverage` page, since `/admin/docs/coverage` is the coverage tab.

## Check it

- `pnpm docs:coverage` prints covered of total per kind, the uncovered items, the stale docs and
  any problems; `--check` exits non-zero on a regression; `--next` prints the next work;
  `--json` prints the report, or the next work with `--next`.
- `apps/server/tests/unit/docs-coverage.test.ts` covers the history read from a temporary git
  repo (dates, changes, staleness, live changes), the registries, the report, the admin route's
  role check, the `docs_coverage` tool, the feed, the check's failures and the next work's
  order. `public-docs.test.ts` covers the dates,
  `/api/docs/changes`, the sitemap entry, the committed history against the repo's docs and the
  features' declarations.
- Open `/docs`: "Last changed" shows the newest doc's date and links to `/docs/changes` and its
  feed. Admin → Docs → Coverage shows the tiles, the uncovered list and the stale docs.
