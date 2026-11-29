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

(after shipping)
