# PRD 127: Analytics → Revenue

## Goal

The user's brief: "deliver a finished product that I can go to market with … deliver multiple
features for us to go to market with and beat the competition." Planned 2026-12-05 from a gap
scan of competitors' October–December 2026 releases, `docs/MARKET.md` and the open PRD notes.

An owner can't see MRR, churn or revenue per plan today: the admin overview shows counts, and
store, course and newsletter revenue aren't net of refunds (open in PRDs 99 and 100). beehiiv
added revenue per tier on 2026-11-13; Kajabi, Circle and Patreon all show MRR.

## Locked decisions

- Read-only over what the webhook and the store already wrote: no new writer of payment state.
- The read-only demo login sees totals and charts, never a customer's name or email.

## Acceptance criteria

1. WHEN an admin opens Analytics → Revenue THE SYSTEM SHALL show MRR, ARR, new, expansion,
   contraction and churned MRR by month, and by plan.
2. Store, course, gift and newsletter revenue SHALL be net of refunds and shown beside it.
3. WHEN subscribers cancel with a reason in Stripe's portal THE SYSTEM SHALL count the reasons.
4. A yearly price (PRD 125) counts as a twelfth a month in MRR.

## Parts

- **Part A**: the Revenue view, refunds netted, cancellation reasons.

## Tasks

- Depends on PRD 125 part A merged (yearly prices). Read handbook 13-analytics and 20-billing,
  and the revenue notes in PRDs 99 B2 and 100 B.

## Implementation Notes

### Part A (2026-12-06)

Where things live (handbook 13's "Revenue" has the detail, handbook 20 the change record):

- **Contracts**: `revenue.ts` (`monthlyAmount`, `mrrStatuses`, `mrrMovements`,
  `cancellationReasons`, `revenueWindows`, the report's schema).
- **Database**: `subscription_changes` (one row per Stripe event that changed a subscription's
  status, plan, price or quantity, with before and after) and `cancellation_feedback` on
  `subscriptions`. Migration `0141_revenue-analytics`, generated with drizzle-kit as 0140 and
  renamed (file, snapshot and journal tag), because 0140 is #268's. Its journal entry keeps
  `idx` 140 while it's the last one here (`tests/unit/migrations.test.ts` wants each `idx` to be
  its place in the list): once #268's 0140 sits before it, it becomes 141. The new text columns
  are listed as not searched in `media/usage-sources.ts`, which that file's test requires.
- **Server**: `analytics/mrr.ts` (the maths, no database), `analytics/revenue.ts` (the report),
  `GET /api/admin/analytics/revenue`, `recordChange` in `billing/webhook.ts`,
  `creditedByMonth` in `newsletter/revenue.ts`, and the `revenue_report` agent tool
  (`agent-tools/revenue-tools.ts`; Ads, its sibling view, has `ad_returns`).
- **Web**: `features/admin/revenue-report.tsx`, the Revenue view in `features/admin/analytics.tsx`
  with `months`, `plan` and `currency` in the URL.

The definitions:

- **MRR** is a subscription's plan price a month times its quantity. A yearly price counts a
  twelfth (acceptance 4); a price every N periods is divided by N. Before discounts and tax,
  and without metered usage: none of those is stored on the subscription.
- **Counted**: `active` and `past_due`, as Stripe counts its own MRR. **Not counted**:
  `trialing` (until the first payment is due), `paused`, `unpaid`, `incomplete`,
  `incomplete_expired`, `canceled`. A subscription set to cancel at its period end counts until
  it ends. Stripe's `pause_collection` isn't stored, so a subscription paused that way counts
  while its status is active.
- **Not MRR**: store payment plans (their subscriptions never reach `subscriptions`), one-off
  orders, prepaid plan terms and gifts. They're in "Paid, less refunds".
- **Movements** are per customer (organisation), per currency, netted over each UTC day:
  nothing to something is new the first time and reactivation after; something to nothing is
  churn; a rise or fall while still paying is expansion or contraction. Monthly to yearly at
  a saving is a contraction. A month's MRR is always the month before's plus its movements.
- **By plan**, and with the plan filter, the same maths runs over one plan's subscriptions: a
  customer who changes plan churns from one and is new to the other.
- **Currencies** are never converted or added. The view is in one currency at a time, with a
  switch when the site has sold in more than one.
- **Churn** on the tile is the last whole month's churned MRR over the MRR it began with.

What the view shows where history can't be rebuilt:

- `subscriptions` keeps only the latest state, so there was no record of past plan, seat or
  price changes. From this part on the webhook keeps each one in `subscription_changes`, and
  the page says from which day ("Plan, seat and price changes are on record from …").
- Before that day a subscription counts at the price it had when it was first recorded, from
  its row's `created_at` (after its trial) to its end. So earlier upgrades and downgrades show
  as nothing, never as invented expansion or contraction; a subscription that had been cheaper
  is overstated for those months and one that had been dearer understated.
- A subscription with no price on record (no event since PRD 125 added the columns) counts as
  nothing; the page warns with how many. Its next event records the price, and it then shows
  as new on that day rather than on the day it really started.
- Cancellation reasons are the portal's `feedback`, stored from this part on. Earlier
  cancellations show Stripe's own reason (payment failed, payment disputed) or "No reason
  given", until a later event for the same subscription carries the feedback.

Decisions:

- **The webhook records changes; it's still the only writer.** The locked decision is no new
  writer of payment state. Expansion and contraction can't be shown from a table that
  overwrites itself, so the webhook, already the writer, now also keeps what each event
  changed, in its own transaction. The Revenue view and the tool write nothing.
- **No backfill.** The history before the record is drawn at read time from each row
  (`historyOf`), not written into `subscription_changes`, so the table only ever holds what
  Stripe said and a mistake in the drawing can be fixed without touching stored history.
- **Refunds** come off the month the payment was made in, not the month of the refund: an
  order's and an invoice's refunded amount is a running total with no dates per refund.
- **Courses** are split from store orders the way affiliates' commissions split them
  (`courseSaleOf`): refunds come off the rest of the order first.
- **Tax** is included in "Paid, less refunds", as in Analytics → Store and → Ads.
- **The demo login** gets `organization: null` on every movement (no id, no initials) unless
  the row is the demo seed's. Nothing else in the answer names a person. The demo seed writes
  no subscriptions (only the webhook may), so the demo shows whatever the site really has.
- **The newsletter's per-post report** (PRD 100, part B) now takes refunds off invoice revenue
  too, closing that PRD's "invoice revenue is before refunds".
- **The cancellation comment isn't stored**: it's free text from a customer.

Open:

- Discounts aren't in MRR (coupons aren't stored on the subscription), nor is metered usage.
- No conversion between currencies, so no single total for a site that sells in several.
- A payment plan's order counts whole in the month of its first payment in "From the
  newsletter" (it counts payment by payment under Courses and Store).
- A course's own Analytics tab (PRD 99, part B2) still doesn't count its store sales; they're
  here, under Courses, for all courses together.
- The weekly report's revenue (automations) is still before refunds.
- No per-refund dates, so a refund can't be shown in the month it happened.
- The latest movements don't link to the workspace, and there's no CSV export.
- The report reads every subscription and change on each request and works the months out in
  memory. Fine at a creator's scale; a site with tens of thousands of subscriptions would want
  a monthly rollup.
- Drizzle's journal: #268's `0140_media-replacements` has `when` 1796586110174, earlier than
  0141's 1796597217612. Drizzle's migrator applies only entries later than the last one applied,
  so 0140 must be deployed first, or its `when` raised above 0141's if it lands after.
