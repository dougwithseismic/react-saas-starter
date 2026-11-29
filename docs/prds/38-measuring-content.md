# PRD 38: Measuring content

## Goal

Know which content makes money: first touch (landing page, referrer, UTM) kept on the visitor, copied
to the user at sign-up and to the organisation at first payment; paying customers by first page read;
a content report per page (entrances from strangers, next-step clicks, sign-ups, exits); a funnel
from landing page through tool or download to sign-up and paid; and stale-page flags.

## Locked decisions

- Builds on PRD 31's event store and `modules/analytics/metrics.ts`; no new tracking script.
- First touch is its own table, `first_touches`, keyed by the `exp_vid` visitor id and kept past
  the events' 400-day retention. It holds no personal data: a path, a referring host and campaign
  tags.
- The account copy happens in a Better Auth `user.create.after` hook (as experiments do); the
  organisation copy in billing's `invoicePaid` hook, on the first invoice above zero, taking the
  member's first touch with owners first. Neither writes subscription state. Each account and each
  organisation is credited once.
- Sign-ups and payments are credited to the page the customer first landed on, counted in the
  window they happened; new visitors are counted in the window of their first visit.
- "Went on" means an internal link click or a next-step event (tool, booking, download, newsletter,
  enquiry) on the page; an exit is a session's last page view.
- A published page is stale after 180 days without a publish (answers: without an edit).
- The report lives in Admin → Analytics as a second view, with its filter and sort in the URL.

## Acceptance criteria

- WHEN a new visitor's first page view is stored THEN the system SHALL keep its path, referring host
  and `utm_*` tags as the visitor's first touch, and later views SHALL not change it.
- WHEN that visitor signs up THEN the account SHALL take the first touch.
- WHEN the account's organisation pays its first invoice above zero THEN the organisation SHALL take
  the first touch; a free invoice SHALL not count.
- WHEN an admin opens Admin → Analytics → Content THEN the system SHALL list each page with new
  visitors, the share of sessions that went on, the exit rate, sign-ups and paying customers
  credited to it, and when it last changed, with published pages and answers listed even without
  visits.
- WHEN a published page hasn't changed in 180 days THEN the system SHALL flag it as stale with its
  age.
- WHEN an admin chooses a page THEN the funnel (first visits, took a step, signed up, paying) SHALL
  narrow to visitors who first landed there, and the address SHALL keep the choice.
- WHEN an admin opens a user or organisation in the admin THEN the system SHALL show where it first
  came from, or say there's no record.
- WHEN a non-admin calls the report or first-touch endpoints THEN the system SHALL refuse with 401 or
  403.

## Implementation Notes

Built 2026-11-29 by the lead.

- Schema: `first_touches` in `packages/db/src/schema/analytics.ts`, migration
  `0018_measuring-content` (the claim reserved 0019; PRD 37 needed none).
- Server: `modules/analytics/attribution.ts` (capture via the event store's `onRecorded`, sign-up
  copy, the `invoicePaid` hook, reads) and `plugin.ts` (the Better Auth hook);
  `metrics.ts` `contentReport`; routes `GET /api/admin/analytics/content` and
  `GET /api/admin/analytics/first-touch`, both admin only and read-only.
- Browser: `campaignTags` in `lib/analytics-first-party.ts` adds `utm_*` to the first page view;
  `page_viewed` now keeps those properties (`utmKeys`).
- Admin: `features/admin/content-report.tsx` (funnel, page table, sort, row choice scrolls back to
  the funnel) and `first-touch.tsx` in the user and organisation inspectors.
- Tests: `tests/integration/measuring-content.test.ts`, `apps/web/tests/analytics-first-party.test.ts`
  (campaign tags), `apps/web/tests/e2e/content-report.spec.ts`.
- Handbook: `docs/handbook/13-analytics.md`, "First touch and the content report".
- Production (2026-11-29): merged as bf70554 (PR 13), web and server live at 23:58Z/23:59Z, 19
  migrations applied. A tagged visit to `/compare/starter-vs-building-it-yourself?utm_source=autopilot-check&utm_campaign=prd38`
  stored a `first_touches` row with that path and both tags (that row is the check's own visit).
  `GET /api/admin/analytics/content` and `/first-touch` answer 401 signed out. The comparison
  summary reads "The other one is the same on both." The Content view itself was checked in e2e
  only; an admin signed in to production should open Admin → Analytics → Content once.
- Open: visitors who signed up before this shipped, or on a browser the site never stored a page
  view from, have no first touch; the report fills in as new visitors arrive.
