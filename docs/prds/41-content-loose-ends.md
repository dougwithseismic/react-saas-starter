# PRD 41: Content loose ends

## Goal

Close the gaps PRDs 33–38 left on the content roadmap checklist.

## Locked decisions

- A published answer, topic or author whose slug changes keeps a 301 from the old address, as pages
  already do.
- The changelog gets an RSS feed next to the answers feed, linked from the changelog page head.
- Stale pages also show when a page's new visitors fell against the previous window, not only age.
- Every answer page ends in a next step (tool, download or plan) chosen in the answer editor, with a
  sensible default.
- Handbook: a Search Console DNS (TXT) recipe; a monthly recipe for checking whether ChatGPT and
  other assistants name the product, with a prompt list; and a page mapping the content roadmap
  checklist to the Admin screens.

## Acceptance criteria

- WHEN a published answer's slug changes THEN the old address SHALL answer 301 to the new one.
- WHEN a feed reader opens the changelog feed THEN it SHALL list every entry, newest first.
- WHEN a page's new visitors fall by half or more against the previous window THEN the content report
  SHALL flag it.
- WHEN an answer is published THEN its page SHALL end in a next step.

## Implementation Notes

Built 2026-11-29 by the lead.

- Redirects: `answer_redirects` (migration `0019_answer-redirects`, exactly one of answer, topic or
  author per row, cascading) written by `moveAddress` in `modules/answers/service.ts` on rename;
  creating or renaming into an address clears it. `answers.redirectMap()` joins the current slugs
  (answers only while published) and `publishedRedirects([pages, answers])` merges it with page
  redirects, so both the server's 301 and `/api/pages/moved` follow it.
- Changelog feed: `modules/changelog/rss.ts` at `changelogFeedPath` (`/changelog/rss.xml`),
  routed to the API by Caddy and the Vite proxy; the changelog page's head links it
  (`features/site/head.ts`).
- Falling pages: `contentReport` counts `earlierVisitors` in the window before and sets `falling`
  at half or fewer from at least 10 (`contentLimits.fallingShare`, `fallingFrom`); the table shows
  a "Falling · N% fewer" badge and the sort is now "Needs a look" (stale, then falling).
- Next step on answers was already there (PRD 34: `nextStep` with `defaultNextStep`), so no change.
- Handbook: `33-content-roadmap.md` (the checklist mapped to Admin, Search Console by meta tag or
  DNS, the monthly assistant check), plus notes in 13, 25 and 26.
- Tests: `tests/integration/answers.test.ts` (301s and no loop), `tests/unit/changelog.test.ts`
  (feed), `tests/integration/measuring-content.test.ts` (falling), `e2e/content-report.spec.ts`.
- Production (2026-11-29, 3d36b17): 20 migrations applied, `answer_redirects` present (empty: no
  renames yet). `/changelog/rss.xml` answers 200 `application/rss+xml` with 33 items, newest first;
  the changelog page's server-rendered head carries the `rel="alternate"` link;
  `/answers/rss.xml` still 200; `/api/admin/analytics/content` 401 signed out.
- Open: a real answer rename in production is covered only by the integration test.
