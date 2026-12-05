# PRD 125: Monthly or yearly on every paid plan

## Goal

The user's brief: "deliver a finished product that I can go to market with … deliver multiple
features for us to go to market with and beat the competition." Planned 2026-12-05 from a gap
scan of competitors' October–December 2026 releases, `docs/MARKET.md` and the open PRD notes.

Every paid plan has one price today, so a buyer can't offer the yearly discount that Substack
(annual-upgrade offers, 2026-10-30), Ghost, Kajabi and Circle all sell. Yearly plans bring cash
forward and cut churn.

## Locked decisions

- Stripe's webhook stays the only writer of subscription and payment state; tests use the event
  fixtures and signed payloads, never Stripe. Production has no Stripe keys yet (Needs you), so
  this is dormant there until they're set, and shown with test fixtures and the demo.
- A plan can carry a monthly and a yearly Stripe price; either can be missing. Entitlements are
  the plan's, whichever price is paid.
- Switching from monthly to yearly goes through Stripe (proration as Stripe works it out), never a
  local write.

## Acceptance criteria

1. WHEN a plan has both prices THE SYSTEM SHALL offer Monthly and Yearly on the pricing page,
   paywalls and checkout, with the saving worked out from the two prices.
2. WHEN a monthly subscriber chooses **Switch to yearly** in Billing THE SYSTEM SHALL change the
   subscription through Stripe and show the new state only once the webhook has written it.
3. WHEN a monthly subscriber's renewal is near THE SYSTEM MAY offer the yearly price once, in the
   renewal email and in Billing, never more than once a term.
4. Gifts, affiliates' commissions and usage allowances keep working on either price.

## Parts

- **Part A**: both prices, the toggle, the switch and the offer.

## Tasks

- Read handbook 20-billing ("Prices"), `packages/contracts/src/billing.ts`,
  `apps/server/src/modules/billing` (stripe.ts reads a price's interval already) and PRD 121's
  notes (gifts price from the monthly price).
