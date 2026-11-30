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

(after shipping)
