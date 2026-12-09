# PRD 135 — Course revenue you can trust

## Goal

A course's Analytics tab says what the course earned, and where the people who asked for their
money back or cancelled stopped. Today it misses money (a renamed course, a `/<lang>/` page, a
course sold in the store) and counts the team's own test checkouts. No course platform ties the
lesson where students stop to refunds and cancellations (PRD 99's market gap): this is our wedge
for course creators.

Closes PRD 99's open items "refunds and cancellations beside the funnel" and "revenue matches the
course's current address only", and PRD 127's "a course's own Analytics tab still doesn't count its
store sales".

## Locked decisions

- Nothing calls Stripe. Revenue comes from what the webhook already stores: `paywall_converted`
  events, `subscriptions`, store orders and their lines.
- A conversion belongs to a course by the course's **id**, saved when the checkout starts. Events
  from before this PRD have no id, so they still match by path, now including `/<lang>/` paths.
- The team (role `admin` or `viewer`) is left out of revenue, as it already is from the funnel.
- A plan that includes many courses is still never split across them.
- No migration unless one is unavoidable (event properties and subscription metadata are JSON).
- The CSV has no names or email addresses, so the read-only demo can download it too.

## Acceptance criteria

1. WHEN a paywall checkout starts on a course's page or one of its lessons (any language) THE
   system SHALL save the course's id in the checkout's metadata, and the webhook's
   `paywall_converted` SHALL carry `course` (the id) and `subscription` (the Stripe subscription
   id). A paywall's store sale started on the course's pages SHALL carry `course` too.
2. WHEN the funnel counts subscriptions THE system SHALL match `course` = the course's id, or, for
   an event without one, the course's path with or without a `/<lang>/` prefix; and SHALL leave
   out conversions by the team.
3. WHEN the course is sold in the store THE tab SHALL show its paid orders in the window (count,
   and amount less refunds by currency, using the course's share of each order), leaving out the
   team's orders.
4. THE tab SHALL show, of the subscriptions the course started, how many were cancelled and how
   many renewed at least once, and of its store sales how many were refunded (in full or part).
5. THE funnel SHALL show beside each step how many of the people who stopped there (their
   furthest step) cancelled a subscription the course started or had a course order refunded.
6. WHEN an admin or the demo viewer chooses **Download CSV** THE system SHALL send a CSV of the
   course's revenue in the window: one row per subscription started, store sale, refund and
   cancellation, with date, kind, plan or product, amount, currency and the lesson the person
   reached; no names, no emails.
7. THE `course_funnel` agent tool SHALL return the new figures.
8. The handbook's course page, PRD 99's notes and the changelog SHALL say what's counted.

## Tasks

- **Checkout and webhook** (`modules/paywalls`, `packages/contracts/src/paywalls.ts`): a course id
  metadata key; resolve the course from the checkout's path on the server; carry `course` and
  `subscription` on `paywall_converted` (subscriptions and store sales).
- **Funnel** (`modules/courses/funnel.ts`, `courseFunnelSchema` in contracts): match by id or
  path with languages; leave out the team; store sales net of refunds; cancellations, renewals
  and refunds; per-step "stopped here and left".
- **CSV route** beside the funnel route, admin or viewer.
- **Web**: the course's Analytics tab shows the new figures and the CSV button.
- **Tests**: server integration tests with the signed webhook fixtures; web unit for the tab.

## Implementation Notes

**Live 2026-12-09** (#300, fa8b6be11). On production the sample course's Analytics tab shows the
revenue block (subscriptions, new monthly revenue, cancelled, store sales less refunds, refunded)
with its empty states, and Download CSV returns `text/csv` with the six columns and no rows (no
students or sales on the demo yet). Gate: server 1599/1599, web 1551, full e2e 1901 passed.

### Built (2026-12-09)

- **Checkout and webhook.** `courseIdAt` in `modules/paywalls/attribution.ts` reads the course
  from the checkout's page on the server (`/courses/<slug>` or a lesson under it, with or without
  a `/<lang>/` prefix, query and trailing slash ignored; `courseSlugAt` reads it with the
  contracts' `splitLanguage`, `courseAddress` and `lessonAddress`). The paywall's checkout looks
  it up alongside the payer and saves it as `paywallCourse` (`paywallMetadataKeys.course`).
  `paywall_converted` carries `course` and `subscription`. It now also keeps `trial`, which the
  event store's registry had been dropping.
- **Funnel** (`modules/courses/funnel.ts`). Conversions match `course` = id, or, for one from
  before this PRD (neither `course` nor `subscription`), `courseAddressPattern` for each address
  the course had (`legacyAddresses`), while it had it: its current slug
  since it last moved, each former one (from its lessons' `page_redirects`, dated when it
  moved) from the move before, or the course's making, until it moved on. So a course made
  later with an old address, or two that had the same one at different times, don't share
  conversions. Team conversions and orders are left out by role. Cancelled, renewed and
  `unlinked` come from billing's `subscriptions` row (joined on the event's `subscription`),
  with the matched subscriptions' `subscription_changes` read once in a CTE (first heard of,
  and by lateral joins the latest change, for a row deleted with its workspace, and the latest
  switch of billing period). Store sales start from the course's own order lines
  (`store_order_items_course_idx`), each order's course lines totalled once (`lines`);
  `orderSplit` also returns what the order's courses were paid and what came back
  (`coursesPaid`, `coursesRefunded`), and `courseSplit` shares that out (the courses taken back
  first, then the others by share), so the courses add up to Admin → Analytics → Revenue. With
  a window, only what started in it is read, plus the purchases of the people followed (for who
  left), as a union of the two. `conversionsOf`, `salesOf` and the enrolment queries run
  together; one query groups the people by the step they stopped at, and the people who left
  are placed once they're known. Each step has `stopped` and `left`.
- **CSV** at `GET /api/admin/courses/{courseId}/funnel/export?days=`, `requireAdmin` (viewer
  reads), listed in `csvExports.content`. Columns: `date,kind,plan_or_product,amount,currency,
  lesson_reached`. Kinds: subscription, trial, cancellation, sale, refund. Plans are named as
  Admin → Analytics → Revenue names them (`planName`).
- **Web.** Analytics tab: stopped and left under each step, Cancelled, Store sales less refunds,
  Refunded, and Download CSV (an `ExportLink`).
- **Agent tool.** `course_funnel` returns the same figures and `course.csv`.
- **Tests.** `tests/integration/course-revenue.test.ts`, `tests/unit/course-revenue.test.ts`
  (`courseSplit` against `orderSplit`, `renewedOf`), `tests/unit/paywalls.test.ts`,
  `apps/web/tests/course-analytics.test.tsx`, and the e2e fixture in `courses.spec.ts` (not run
  here).
- No migration.

### Decided differently or open

- The CSV and the revenue figures count the subscriptions and sales started in the window, with
  their cancellations and refunds whenever they came (a cohort), not cancellations that happened
  in the window for older subscriptions.
- Refunds of a subscription's invoices aren't tied to the course: `paid_invoices` doesn't record
  which subscription an invoice paid. A cancelled subscription counts toward "left"; a refunded
  subscription invoice doesn't.
- Conversions recorded before this PRD have no subscription id, so their cancellation and renewal
  are unknown; the tab shows them as "from before these were tracked" (`unlinked`).
- A renamed course with no published lessons leaves no redirects, so its old slug isn't known
  for older conversions. A course that came back to an address it had before keeps only its
  latest stay there (its earlier redirects were replaced when it came back).
- **Review fixes (PR #300).** A refund on an order with several courses is shared as above (it
  had come off the other courses first, so most of it was lost). The store query no longer reads
  every paid order, and the first-change lookup runs once. Addresses are matched by time. Id
  lists are one array parameter. A switch of billing period isn't a renewal (billing records it
  as a change of interval). A deleted workspace's cancelled subscription counts as cancelled from
  `subscription_changes`; it's never counted as renewed (its periods went with the row). A trial
  paid since counts its price now (PRD 94's gap), and isn't counted as a trial; one whose first
  payment is failing stays a trial.
- A payment plan's order (PRD 126) is one sale on its first payment's day, for what its order
  says was paid so far; Admin → Analytics → Revenue counts each payment in its own month. The
  two differ for payment plans, by design (the course's figures are a cohort).
- `analytics_events` are kept 400 days, so "all time" means that.
- A paywall's store sale doesn't carry `course` (the spec's criterion 1 asked for it). Nothing
  read it: a course's store sales are its own order lines (`store_order_items.course_id`), and
  the funnel leaves product conversions out. So the store's checkout and its order's JSON
  column are as they were.
- **Cleanup (PR #300).** One revenue rule (`orderSplit` returns the courses' paid and refunded;
  `courseSplit` only shares it out), one course address parser, address matching for older
  events only, fewer and parallel queries, and the CSV's plan names from `planName`.
- PRD 127's open item "a course's own Analytics tab still doesn't count its store sales" is
  handled here too; PRD 127's notes weren't edited (outside this PRD's files).
- The viewer can download this CSV (it names no one), as decided here.

### Open follow-ups

- Index `subscription_changes (subscription_id, at, recorded_at)` and `page_redirects (page_id)`.
  It needs a migration; both tables are small for now, and the funnel reads each once.
- Reuse Admin → Analytics' subscription histories (`histories()` in
  `modules/analytics/revenue.ts`) for cancelled, paid since a
  trial and the monthly figures, rather than reading `subscriptions` and
  `subscription_changes` here.
- Store `subscription_id` and `billing_reason` on `paid_invoices`, so renewals are exact and a
  subscription's refunds can come off its course.
- A one-off backfill of `course` on older `paywall_converted` events, so address matching can
  go.
