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

## Part A2 in production (2026-12-05)

- Payment plans are live in 826cd144 (#252), with migration `0137_payment-plans` (identical SQL to
  the lane's). Production has `store_order_instalments`, `instalments` and `instalment_price` on
  products, `instalments` on carts, and `instalments`, `instalment_amount`, `instalments_paid`,
  `suspended_at` and `plan_ended_at` on orders. No product has a plan and no order is on one.
- Production has no Stripe keys, so checkout stays a labelled preview and no plan can be bought
  there. `/docs/the-store` (Payment plans) and `/changelog` show it.
- Review fixes before merge: a plan order's upgrade credit counts what's been paid, not the plan's
  total; the bump and the plan coexist (a ticked bump means paid in full); a partial refund keeps
  the plan unless it takes back what was bought; the link-referral window opens at the first
  payment; the subscription is cancelled once N are paid, and a payment past N is flagged to
  refund; the payments must add up to the price. Then, from a second review: a plan Stripe stops
  short stays closed for good (a late payment is recorded and flagged, never reopens, unless it
  completes the plan), its failed invoices are voided after the commit, and the pay-link email
  goes only while Stripe still holds the subscription; a late `unpaid` can't re-pause a paid
  order; a declined first card no longer zeroes the order's tax; a refund retried after a
  partial failure asks only for the rest; a failure on a plan paid in full doesn't pause it.
- Gates at merge: 138 server tests (store, billing, affiliates, paywalls), 1194 web unit tests,
  110 targeted e2e (store payment plans, checkout, orders, bundles, course sales, affiliate
  commissions, store admin) on the merged tree.
- Open: the Stripe schedule, cancel and void calls are covered by the faked gateway only; four
  review nits left. (No sample product had a plan or a bump: closed by the demo below.)

## The demo: a sample with a plan, a sample with a bump (2026-12-07)

- **What's there.** Investor Update Templates (£9.00) has a payment plan of three monthly
  payments of £3.00, which add up to its price, so its page says "or 3 monthly payments of £3.00
  (£9.00 in all)". The Pricing Playbook (£19.00) offers The Retention Field Manual as its order
  bump, at £12.00 instead of £19.00: "Add The Retention Field Manual: why customers leave, and
  what to do before they do". Both are data on the samples in `site-template/store.ts`; no page
  of the template changed, so there's no new template point, and no migration.
- **New stores** get them with the samples (`install`; the bump is set once every product is
  in, as it names another sample). The `store.samples_added` entry lists them in `offers`.
- **Stores that had the samples** get them from the site patch's store step (`addOffers` in
  `modules/store/samples.ts`), each once, with a `store.sample_offers_added` audit entry by
  "Site patch". A product gets its own only while its row is as it was added (fields, variants,
  categories), the audit log doesn't say it has had it, and, for the bump, the product it
  offers is in the store and unedited. An admin who takes one off keeps it off. The patch says
  what it gave, or what it left and why, in the store's line.
- **A sample from before** its plan or bump still counts as a sample (`sampleState`: `added`),
  so a site that updates and hasn't run the patch keeps its Sample badges, and Remove sample
  products still removes them.
- **Without Stripe's keys**, as production is: the plan's line is on the product's page and
  **How to pay** in the cart, and the bump's tick box is in checkout's preview. Neither waits
  for `checkout`. What stays dormant is paying: the preview starts no session, so no plan can be
  bought and no bump charged until the keys are set.
- **Why The Pricing Playbook and not Fit for Business.** Production's Fit for Business has an
  edit (its description ends a paragraph with " :0", saved 2026-12-01), so the patch would
  leave it alone, as it should. Every other sample there matches the template in what the
  pages API shows, the playbook and the manual included.
- Tests: `store-samples.test.ts` (unit and integration, three databases of its own) and
  `store-samples.spec.ts`; see the handbook's Store page, Tests.
