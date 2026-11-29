# PRD 40: Public product docs

## Goal

Buyers and customers can read how the product works without signing in: a public docs section on
the site, searchable, server-rendered and in the sitemap and `llms.txt`. Today the handbook is admin
only and `/docs` on the API host is the API reference.

## Locked decisions

- Thin until reached. Docs are Markdown files in the repo (a `docs/public/` folder), so they ship and
  version with the code; the handbook stays internal.
- Served at `/docs` on the site, with a sidebar, search, previous/next and "edit this page" left out.
- Rendered with the same Markdown renderer as answers and articles (PRD 39).

## Acceptance criteria

- WHEN a visitor opens `/docs` THEN the system SHALL list every public doc by section, as HTML in
  the first response, with no sign-in.
- WHEN a visitor searches the docs THEN matching pages SHALL be listed with the matching line.
- WHEN docs change THEN the sitemap and `llms-full.txt` SHALL include them.

## Implementation Notes

Live 2026-11-29: 95f5a96 (PR #16), with fixes e975c49 (PR #17) and 3405a54 (PR #18). No migration.

- 15 docs in `docs/public/NN-slug.md` (frontmatter `title`, `summary`, `section`, optional `updated`),
  in six sections: Get started, Accounts and teams, Billing, Your site, Growth, Operate. Read by
  `apps/server/src/modules/docs/service.ts` (cached; re-read on every request in development) and
  served at `GET /api/docs`, `/api/docs/search?q=` and `/api/docs/{slug}`. Contracts in
  `packages/contracts/src/docs.ts`; `api` and `search` are reserved doc slugs, and `docs` is a
  reserved site page slug.
- Web: `/docs` (numbered section grid, search, lead cards for the API reference, changelog and
  Ask) and `/docs/{slug}` (sidebar, on-this-page, breadcrumbs, previous/next, TechArticle JSON-LD).
  Search shares the handbook's ranking (`rankMatches`); a search is `noindex` with the canonical on
  `/docs`. Search excerpts keep underscores (`STRIPE_SECRET_KEY`) and join table cells with " · ".
- The Scalar API reference moved from `/docs` to `/docs/api`; the API host's `/` redirects there.
- The sitemap and `llms-full.txt` include every doc (`docsSource`). The production header
  (Resources menu) and footer (Resources column) got a Docs link through a guarded patch (both
  were untouched templates).

Fixed after the first deploy:
- `/docs` served the empty app shell: the page renderer's backend-path pattern still excluded
  every `/docs` path from when it was the API reference. Now only `/docs/api` is excluded.
- Pre-existing since PRD 33: pages rendered by path alone, so `?q=` searches (docs, answers) and
  shared calculator links hydrated without their query. Pages now render with their query minus
  tracking and referral parameters (`pageUrl`), and only query-less addresses are cached.

Production checks: `/docs` 200 with the SSR h1 and 16 doc links; `/docs/plans-and-billing` 200
with heading ids, "All docs" nav, "On this page", canonical and TechArticle; `/docs/nope-xyz` 404;
`/docs/api` 200 (Scalar); `https://api.starter.withseismic.com/` 302 to `/docs/api`; sitemap 16
`/docs` entries; `llms-full.txt` holds the doc text.

Open: no "edit this page" link (left out on purpose, per the locked decisions).
