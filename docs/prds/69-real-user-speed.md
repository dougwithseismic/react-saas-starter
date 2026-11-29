# PRD 69: Real-user speed, per page and per variant

## Goal

Our wedge says tests run "without flicker", and on 2026-11-29 production quietly painted every
site page unstyled for half a second without anyone noticing. Measure what visitors actually get
(Core Web Vitals) and alert when it regresses, so the claim is backed by numbers and regressions
are caught the day they ship.

## Locked decisions

- Collect LCP, CLS, INP and TTFB from real visitors with the `web-vitals` library, batched
  through the existing analytics beacon; sampled (default 25%), no cookies, consent rules as for
  analytics.
- Admin → Analytics → Speed: p75 per metric for the site, per page and per experiment variant,
  with the Good/Needs work/Poor bands Google uses, over 7 and 28 days.
- An alert (existing alerts module) when a page's p75 LCP or CLS crosses into Poor for a day.
- A results-page line on each experiment: whether a variant is slower than control.
- A Playwright guard on the production build: a server-rendered page links every stylesheet it
  needs before first paint (the 2026-11-29 bug), and its first painted frame is styled.

## Acceptance criteria

- WHEN visitors load site pages THEN p75 LCP, CLS, INP and TTFB SHALL appear per page in Admin →
  Analytics → Speed within a few minutes.
- WHEN a variant's p75 LCP is meaningfully worse than control THEN its results SHALL say so.
- WHEN a page's p75 crosses into Poor for a day THEN admins SHALL get an alert.
- WHEN a build would serve a site page without one of its stylesheets THEN CI SHALL fail.

## Implementation Notes

Live 2026-11-29 as c077478 (PR #55). Migration `0042_web-vitals` creates `web_vitals` (one row
per metric per page load: metric, value, path, device, experiments, occurred_at; no visitor id;
kept 90 days).

- Collection: `lib/web-vitals.ts` samples one site-page load in four (`web-vitals` 6.2.3) and
  sends LCP, CLS, INP and TTFB in one beacon on hide. `POST /api/vitals` is public and
  rate-limited; only path and numbers come from the browser, the device from the user agent and
  each variant from the stored assignment. Bots, admins, impersonations and app paths are
  skipped; no cookie is set.
- Reading: Admin → Analytics → Speed (own 7/28-day `range`, device filter) shows p75 per metric
  for the site and the most sampled pages; experiment results show each variant's LCP and CLS
  against control. An hourly `speed.poor` alert fires when a page's p75 is poor.
- Stylesheet guard: `pnpm verify` ends with `check:site-styles`, which renders a real page and
  fails if any built stylesheet is not linked (the late-CSS flash fixed in #51).
- Gate: verify green (319 server tests, 125 web), 109 Playwright passed. Production: 43
  migrations; a signed-out Chrome visit with sampling forced posted one beacon (204) and stored 4
  samples; the Speed view renders.

Open:
- The PRD's first-styled-frame Playwright check was replaced by the build-time guard.
- `path` is any site-shaped path; junk paths are bounded by the rate limit and only the most
  sampled pages are listed.
