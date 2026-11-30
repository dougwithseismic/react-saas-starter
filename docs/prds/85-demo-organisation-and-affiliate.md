# PRD 85: A demo organisation and an active affiliate for the demo account

## Goal

The user's words (2026-11-30): "We also need to add a demo organisation for the demo test account
on Withseismic. With affiliates, the account hasn't signed up with the referring arm, but I think
it would be good if we could show that, with a load of demo data as well, it's already an active
affiliate."

The read-only demo account on starter.withseismic.com should show a lived-in product: its own
organisation (members, a plan) and, under Refer and earn, an approved affiliate with clicks,
referred sign-ups, commissions in each state and past payouts.

## Locked decisions

- Extend the demo sample data (`apps/server/src/modules/demo/sample-data.ts`, run through
  `apps/server/scripts/demo-sample-data.ts`): fixed `sample_` ids, a seeded generator, a dry run
  that prints exactly what an apply writes, idempotent, and removable.
- Commissions are written only by billing's invoice listeners (AGENTS.md): the sample data feeds
  sample invoice events for the referred customers through those listeners rather than inserting
  commission rows. Nothing calls Stripe; any subscription state comes from the event fixtures path.
- The demo account stays read-only; the data is applied once by the operator against production
  (the script, not a migration), and the screens label sample rows the way the tour's sample test
  is labelled.

## Acceptance criteria

- WHEN the demo account opens Refer and earn THEN it SHALL see an approved affiliate with a link,
  clicks, referred sign-ups, pending, approved and paid commissions, and payouts.
- WHEN the demo account opens Team THEN it SHALL see a demo organisation with members.
- WHEN the apply runs twice THEN the second run SHALL insert nothing.

## Implementation Notes

Built inline on `autopilot/85-demo-org-affiliate`, no migration.

Live 2026-11-30 as b4f68ab (PR #77); server and web deployed 09:20Z. The script ran in the server
container as an esbuild bundle (dry run, then `--apply`): 13 organisations, 21 sample people, 16
memberships, 453 day/tag visit rows, 18 sign-ups, 12 referrals and 31 sample billing events,
earning 30 commissions, with payouts for 2026-09 and 2026-10 ($62.80 each). Checked as the demo
account: Refer and earn shows the approved account with the sample note, last 30 days 1,842
visits, 4 sign-ups, 2 paying customers and $94.20 earned, and balances of $100.00 pending, $82.60
approved and $125.60 paid. Team shows Northwind Studio with the four members and its note.
Admin → Affiliates lists it with the "Sample data" badge (7,876 visits, 18 sign-ups, 10 paying
customers). Production has billing switched off, so there's no Pro plan: Billing reads "Free,
4 of 1 seat used" with "Billing is off, so invitations aren't limited". Sessions opened before
the apply have no active organisation, so they land on "Choose an organisation" until one is
picked; new demo sign-ins open on Northwind.

- `apps/server/src/modules/demo/sample-affiliate.ts` plans and applies Northwind Studio (the demo
  account as owner, three sample teammates, and Pro from a sample
  `customer.subscription.created` event where a Pro price is set; production has billing
  switched off, so there it has no plan) and the approved affiliate `sample_demo_affiliate` (code `northwind-demo`). The plan
  builds 7,876 visits over 151 days (seeded generator, newsletter spikes on Tuesdays, YouTube
  steady, untagged small), 18 sign-ups, 12 referred organisations and 30 `invoice.paid` events
  for 10 paying customers ($1,777.45), plus one full refund. Applying runs the subscription,
  invoices and refund in date order through `applyStripeEvent` with the affiliates hooks on a
  set-back clock, so the commission listener writes them; any warning or error it logs fails
  the run. Payouts go through `recordPayout` at the 5th of the next month, skipping months
  under the minimum. At the default terms that is 10 pending, 7 approved, 12 paid and 1
  reversed commission, and payouts for 2026-09 and 2026-10 ($62.80 each).
- Reruns: the plan anchors every date to the stored organisation's `createdAt` + 160 days, so a
  later run plans identical rows; inserts skip stored ids, billing skips recorded event ids, and
  payouts skip months already paid. Planning refuses, before the tour's rows are written, when
  the demo account already has a different affiliate account, when stored sample rows belong to
  another account or the sample affiliate was closed, when a real organisation, person,
  affiliate code or short link uses a sample slug, email or `northwind-demo`, or when there is
  no default group. After applying, fewer commissions than planned (billing records an event
  even when its listener failed) fails the run with "Run --remove, then --apply".
- Guards: billing returns no invoices for a `sample_` customer and refuses checkout and the
  portal (409); the affiliates `visit()` counts nothing and sets no cookie for a `sample_`
  affiliate, `liveAffiliate` ignores it (so a hand-written referral cookie credits nobody), and
  coupon codes can't be created for it. Labels on Team, Refer and earn, and Admin → Users, Organisations and Affiliates.
- `apps/server/scripts/demo-sample-data.ts` now reads the server's environment (for the Pro
  price) and prints the affiliate counts; `--remove` takes the sample organisations, people,
  affiliate account, its commissions and payouts, and the sample billing events.
- Tests: `demo-sample-affiliate.test.ts` (dry run, states, payouts, overview and dashboard,
  inert link, a hand-written cookie credits nobody, Stripe never called, idempotent rerun,
  remove and re-apply);
  `demo-sample-data.test.ts` updated for the combined seed.
