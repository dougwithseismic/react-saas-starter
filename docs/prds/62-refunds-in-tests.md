# PRD 62: Refunds take revenue back out of tests

## Goal

PRD 53's known limit: a refunded or disputed first payment still counts as revenue for the
variant that won it, so revenue bandits can be gamed by refunds. Take it back out.

## Locked decisions

- Billing's refund and dispute listeners (Stripe's webhook stays the only writer of
  subscription state) subtract the refunded net amount from the credited assignment's revenue,
  floored at zero, idempotently per refund id.
- Results and the bandit posterior read the net figure. The results page notes refunds when any
  exist.
- Tests use signed fixtures only; never call Stripe.

## Acceptance criteria

- WHEN a credited first payment is fully refunded THEN the assignment's revenue SHALL return to
  zero and the variant's totals SHALL drop by that amount.
- WHEN the same refund event arrives twice THEN revenue SHALL change only once.

## Implementation Notes

Built on `autopilot/62-refunds-in-tests`, migration 0033 (`0033_refunds-in-tests`): table
`experiment_payments` (one row per booked invoice: `amount_paid`, `net`, `currency`,
`refunded`, `disputed`, `paid_at`, `refunded_at`) and `experiment_assignments.revenue_invoice_id`
with a partial index. Additive only.

- Billing already turns `charge.refunded` and lost `charge.dispute.closed` into
  `invoiceRefunded` hooks; nothing in billing changed. The experiments module adds an
  `invoiceRefunded` listener next to its `invoicePaid` one, in a savepoint that never throws, so
  Stripe's webhook stays the only writer of subscription state and experiments can't fail it.
  The affiliate listener is untouched; the rules are mirrored in `experiments/refunds.ts`
  (`afterRefund`, `netAfterRefunds`) rather than shared.
- Booking: `creditRevenue` now stamps the invoice id on the assignments it books and writes the
  invoice's `experiment_payments` row. A refund sets every assignment booked by that invoice to
  `net × (amount_paid − taken) / amount_paid`, floored at zero, where taken is
  `min(amount_paid, refunded + disputed)`. Refunds include tax, so a full refund leaves 0, not
  minus the tax.
- Idempotency: the webhook already drops a redelivered event id (`billing_events`). On top of
  that, Stripe reports a charge's refunds as a running total, so the ledger keeps the largest
  refunded total and the largest disputed amount seen: the same refund under another event id,
  or an older event arriving late, changes nothing, and a second partial refund takes only its
  own part. Stripe allows one dispute per charge, so the per-charge running total covers the
  "per refund or dispute id" rule.
- Order: a lock per invoice (`pg_advisory_xact_lock(62, …)`) serialises paid and refunded
  events. A refund before its payment is held with `paid_at` null and its currency, unless the
  organisation is known and none of its members has an assignment a first payment could still
  book (the same "assigned before subscribing" rule as `creditRevenue`): a renewal, or a
  customer never in a revenue test, writes nothing. The payment books what is left (a held
  chargeback in another currency counts as the whole payment); a payment that books nothing,
  or has nothing left after tax, deletes the held row.
- Payer decision: a payer is an assignment with revenue above zero (`sumsOf` and `segments`).
  A fully refunded payment leaves 0 and counts as a visitor who didn't pay, so refunds can't
  inflate the payment rate or pull the order-value prior. The row stays booked (non-null), so a
  later payment from that customer doesn't book the test again, and its payment still counts
  towards the test's currency (now ranked by booked payments), so refunds never switch it. The
  conversion stays.
- Results and the bandit read the net figure with no extra work (both go through `sumsOf`).
  `results.refunds` (`payments`, `amount`, in the test's currency) feeds the line "Refunds and
  chargebacks took $49.00 (after tax) back out of 2 payments. The revenue shown is what's
  left." under the revenue explanation, shown only when the amount isn't zero. Revenue results
  now carry each arm's `payers` as well.
- Known limits:
  - Payments booked before this migration have no invoice id, so their refunds can't be matched
    (production had no experiments when PRD 53 shipped).
  - A refund that later fails isn't given back: the ledger keeps the largest refunded total
    Stripe has reported, and a smaller one afterwards changes nothing.
  - The partial index on `experiment_assignments.revenue_invoice_id` is built inside the
    migration's transaction, not concurrently. That's fine while the column is new and the
    index empty.
  - Segment results don't break refunds down per audience; their revenue is net all the same.

### In production (2026-11-29)

- Live at 5894028 (PR #42). Migration 0033 applied: production has 34 migrations, the
  `experiment_payments` table and `experiment_assignments.revenue_invoice_id`.
- Admin → Experiments and the results API serve the demo's sample test (an events goal) with the
  new code. Production has no revenue test and no Stripe key yet, so the refunds note can't show
  with live data until both exist.
