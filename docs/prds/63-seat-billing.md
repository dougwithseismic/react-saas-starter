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

- **Plans.** Team is `perSeat` in `packages/contracts/src/billing.ts`: $10 a seat a month, up to
  100 seats. Only the first price id in `STRIPE_PRICE_TEAM` is billed per seat; older Team prices
  keep a quantity of 1, so existing subscribers aren't overbilled. Flat plans with a quantity
  above 1 are reset to 1.
- **Seat changes** (join, removal, accepted invitation, downgrade) are written to `seat_changes`
  in the same transaction. Stripe's quantity is updated after commit. Stripe's webhook stays
  the only writer of subscription state and always applies (the same-second skip was removed in
  review).
- **Sweep.** Retries missed Stripe updates: advisory lock, 50 organisations per run, backoff,
  gives up after 8 failures and sets `gaveUp`, which Billing shows to owners.
- **Caps.** Members and open invitations both take a seat. New invitations past the limit are
  refused (`SEAT_LIMIT_REACHED`) while billing is on; existing invitations are kept. A downgrade
  cancels open invitations past the new limit. Checkout above the plan's cap returns 409.
- **UI.** Billing settings has a Seats panel (used, limit, price per seat, what changes next).
- **Tests.** `apps/server/tests/integration/seats.test.ts` (signed webhook fixtures, no Stripe
  calls), plus the billing and organisations Playwright specs on desktop and mobile.
- **In production** (2026-11-29, fbcc921, PR #47): server 16:09Z, web 16:08Z; 37 migrations and
  `seat_changes` exist. There are no Stripe keys in production, so seat changes are recorded and
  nothing calls Stripe, as the criteria require.
- **Plan prices on site pages** (8700aa3, PR #50, migration 0038_live-plan-prices). The pricing
  page and the home FAQ had plan prices copied in when the template was installed, so production
  showed Team at $49 with 25 seats. Plan cards and `{plan.<id>.price}` tokens now read
  `billing.ts` at render time. Verified in production 2026-11-29: /pricing shows Team "$10
  /seat/month", "Billed per seat, up to 100"; the home FAQ names $0, $19 and $10 a seat.
