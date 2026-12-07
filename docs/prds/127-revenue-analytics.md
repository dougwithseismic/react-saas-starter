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
  status, plan, price or quantity, with before and after, four dates off the overwritten row,
  and one index, on `(at, recorded_at)`) and `cancellation_feedback` on `subscriptions`.
  Migration `0141_revenue-analytics`, generated with drizzle-kit after #268's
  `0140_media-replacements` (made again, under the same name, for the review's changes: it has
  never been deployed). The new text columns are listed as not searched in
  `media/usage-sources.ts`, which that file's test requires.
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
- **Churn** on the tile is the last whole month's churned MRR over the MRR it began with. It's
  a dash when that opening MRR is known to be short (below).
- **ARR** is the rounded MRR times twelve (the tile says "MRR times twelve"), not each yearly
  price added up: a £190 yearly plan is £15.83 of MRR and £189.96 of ARR.

What the view shows where history can't be rebuilt:

- `subscriptions` keeps only the latest state, so there was no record of past plan, seat or
  price changes. From this part on the webhook keeps each one in `subscription_changes`, and
  the page says from which day ("Plan, seat and price changes are on record from …").
- Before that day a subscription is drawn from its row: at the price it had when it was first
  recorded, from its row's `created_at` (after its trial) until it stopped. A canceled one
  stopped at `ended_at`; an unpaid one at the earliest of its failed payment, its period's end
  and Stripe's last word; a paused one never paid. So earlier upgrades and downgrades show as
  nothing, never as invented expansion or contraction; a subscription that had been cheaper is
  overstated for those months and one that had been dearer understated.
- The first change recorded for an older subscription doesn't rewrite that past: the change
  keeps what the overwritten row said (when it ended, Stripe's last word, its failed payment,
  its period's end), and the months before it are drawn from that. A subscriber who went
  unpaid in November and pays again in December still churns in November and is a
  reactivation in December.
- A subscription with no price on record (no event since PRD 125 added the columns, which
  came with the currency) counts as nothing and is the usual currency's. The page warns with
  how many, in place of "No paid subscriptions yet". Its next event that keeps the plan (a
  renewal, a seat change, a cancellation) says what it pays, and its past is then counted at
  that price from the month it started: it isn't new on its first renewal. A change of plan
  as the first event leaves the old plan's stretch unpriced.
- A subscription that ended before any price was recorded never gets another event. The page
  says so beside the recorded-since note ("Months before … leave out subscriptions that ended
  before then with no price on record"), and the churn tile shows a dash, with why, while a
  subscription with no price was paying as the last whole month began.
- If the webhook couldn't keep a change (it logs and carries on), the `subscriptions` row has
  the last word: where it differs from the last recorded change, its state counts from
  Stripe's last event.
- A deleted organisation takes its subscription rows with it. Those with no recorded change
  vanish from past months. Those with changes keep them, but the row's `trial_end` is gone,
  so a trial before the first change is drawn as paid. Not built: keeping `trial_end` on the
  change would close the second.
- Cancellation reasons are the portal's `feedback`, stored from this part on. Earlier
  cancellations show Stripe's own reason (payment failed, payment disputed) or "No reason
  given", until a later event for the same subscription carries the feedback. Ones with no
  currency on record are counted in the usual currency's report.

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
- **The demo login** gets totals and charts only. It isn't listed a real customer's movement
  at all, named or not (a day, a plan and an amount point at a customer on a small site): only
  the demo seed's `sample_` organisations', decided on the server, for the route and the agent
  tool alike. Nothing else in the answer names a person. The demo seed writes no
  subscriptions (only the webhook may), so the demo shows whatever the site really has.
- **The newsletter's per-post report** (PRD 100, part B) now takes refunds off invoice revenue
  too, closing that PRD's "invoice revenue is before refunds".
- **The cancellation comment isn't stored**: it's free text from a customer.

### Review fixes (2026-12-07)

From the review of #269, each with a test that fails on the code before it:

1. Subscriptions with no price have no currency either, so they matched no report: the
   warning never fired and their cancellations were dropped. They're now the usual currency's.
2. An older subscriber's first renewal made them "new". The renewal's price now counts back to
   their start; what can never be priced is named on the page and takes the churn rate away.
3. A first recorded change could erase a drawn past. The change now keeps the overwritten
   row's dates (four columns on `subscription_changes`), and the past is drawn from them.
4. A change the webhook couldn't keep left the report disagreeing with the row for good. The
   row now has the last word.
5. `drawn` ended an unpaid subscription at Stripe's last word, which every event moves on, and
   counted a paused one as having paid. Earliest sign of the stop; paused never paid.
8. `subscription_changes` is indexed on `(at, recorded_at)`, the order its only reader takes
   it in, in place of `(subscription_id, at)`, which nothing used.
9. A viewer was sent each real customer's movement with the name taken off. It's now listed
   the demo seed's only.

Open:

- A first change's "before" keeps a cleared `payment_failed_at` as cleared: when Stripe's
  `invoice.paid` reaches the webhook before the subscription's own update, an unpaid spell's
  start falls back to the period's end or Stripe's last word, which can be a few days off
  what the closed month read.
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
