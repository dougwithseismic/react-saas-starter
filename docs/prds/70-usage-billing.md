# PRD 70: Usage-based billing

## Goal

AI and API products in 2026 charge for usage, not just seats. Starters that only do flat and
per-seat plans force buyers to wire Stripe meters themselves. Give plans included usage and
metered overage through Stripe Billing Meters, with a usage bar customers can see.

## Locked decisions

- Meters are declared in `packages/contracts/src/billing.ts` next to plans: id, name, unit,
  included amount per plan, overage price per unit (or a hard cap).
- `billing.recordUsage(orgId, meterId, quantity, idempotencyKey)` on the server, stored locally
  first and reported to Stripe meter events off the request path (outbox, retried); the Stripe
  webhook stays the only writer of subscription state.
- Billing shows usage this period against what's included, the projected bill, and a warning at
  80% and 100%; a hard-capped meter refuses past the cap with a clear error.
- An example meter (API calls via access tokens) wired end to end so buyers copy the pattern.
- Tests use fixtures and signed payloads only; no Stripe calls.

## Acceptance criteria

- WHEN usage is recorded THEN it SHALL count once per idempotency key and reach Stripe as a meter
  event, retried until accepted.
- WHEN a workspace passes 80% of an included amount THEN its owners SHALL see a warning (and an
  email if email is set up).
- WHEN a hard-capped meter is exhausted THEN further usage SHALL be refused with 402 and a message
  naming the plan that lifts it.
- WHEN Billing is opened THEN it SHALL show usage, included amount and projected overage per meter.

## Implementation Notes

(after shipping)
