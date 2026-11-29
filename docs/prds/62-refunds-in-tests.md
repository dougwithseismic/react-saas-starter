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

(after shipping)
