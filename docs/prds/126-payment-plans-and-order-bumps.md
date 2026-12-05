# PRD 126: Payment plans and an order bump

## Goal

The user's brief: "deliver a finished product that I can go to market with … deliver multiple
features for us to go to market with and beat the competition." Planned 2026-12-05 from a gap
scan of competitors' October–December 2026 releases, `docs/MARKET.md` and the open PRD notes.

The store takes one payment per order. Kajabi, Teachable and Podia sell a course or a programme
in instalments, and Circle added order bumps on 2026-11-19; `docs/MARKET.md` lists both as table
stakes for creators selling high-ticket products.

## Locked decisions

- Stripe's webhook stays the only writer of subscription and payment state; tests use the event
  fixtures and signed payloads, never Stripe. Production has no Stripe keys yet (Needs you), so
  this is dormant there until they're set, and shown with test fixtures and the demo.
- A payment plan is a Stripe subscription that ends after N payments (a schedule), not our own
  timer. Access comes with the first paid payment.
- Commissions still come only from billing's invoice listeners: each paid instalment is an
  invoice like any other.
- An order bump is one extra product added to the same Checkout session with one tick box.

## Acceptance criteria

1. WHEN a product offers N payments THE SYSTEM SHALL show the instalment price and the total, give
   access on the first paid payment and stop charging after the Nth.
2. WHEN an instalment's retries fail THE SYSTEM SHALL suspend access until it's paid, and say so
   to the buyer and in Admin → Store → Orders.
3. WHEN a product has a bump THE SYSTEM SHALL offer it at checkout as one tick box, in the same
   payment, and the order SHALL list both.
4. Refunds of a payment plan refund what was paid; the remaining payments are cancelled.

## Parts

- **Part A**: payment plans and the bump, for store products and courses.

## Tasks

- Read PRD 93 and its notes, `apps/server/src/modules/store`, billing's webhook and handbook
  47-store.

## Part A1 in production (2026-12-05)

- The order bump is live in fb11ae29 (#243), with migration `0134_order-bump` (regenerated after
  the rebase, identical SQL). Production has the `bump` columns on cart and order items and
  `bump_product_id`, `bump_price` and `bump_text` on products. No sample product has a bump yet.
- At merge: Admin warns when the bump product has no price, as checkout won't offer it.
- Part A2, payment plans, is next from the commerce lane, with its migration renumbered to 0137.

