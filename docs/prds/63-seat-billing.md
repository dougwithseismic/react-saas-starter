# PRD 63: Per-seat billing

## Goal

Seats exist only as plan limits. B2B buyers expect a seat price that follows the team's size
(MARKET gap 6, parked until now). Build it against Stripe test fixtures so it works the day keys
are set.

## Locked decisions

- A plan can be flat or per seat (`packages/contracts/src/billing.ts`). A per-seat plan's
  checkout sends the organisation's member count as the quantity.
- Adding or removing a member updates the subscription's quantity through billing's Stripe
  adapter, prorated. Stripe's webhook stays the only writer of subscription state: the app
  records what Stripe confirms.
- Invites past a seat cap are refused with a clear upgrade path. Owners see seats used and paid
  in Settings → Billing.
- Tests use signed fixtures and a fake adapter; never call Stripe.

## Acceptance criteria

- WHEN a member joins an organisation on a per-seat plan THEN the subscription quantity SHALL be
  requested to increase by one and the confirmed quantity SHALL show in Billing.
- WHEN Stripe keys are unset THEN seat changes SHALL be recorded and nothing SHALL call Stripe.

## Implementation Notes

(after shipping)
