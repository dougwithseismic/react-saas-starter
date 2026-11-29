# PRD 53: Bandits that reward revenue, per audience

## Goal

Our bandits reward a conversion. We own the billing data, so let a bandit optimise for first
payment revenue instead, and learn a separate best arm per device and per source (the segments
PRD 44 already records). Rivals reward on events; this is ours alone.

## Locked decisions

- New reward option on bandit tests: conversions (today) or revenue from first invoices.
- Contextual by one dimension at a time (device or source), Thompson sampling per segment with
  the existing warm-up, falling back to the overall posterior for thin segments.
- Results show the winning arm per segment.
- Migration if a column is needed for the reward kind.

## Acceptance criteria

- WHEN a bandit rewards revenue THEN allocation SHALL follow paid amounts, not conversion counts.
- WHEN a bandit is contextual THEN visitors in each segment SHALL be steered to that segment's
  best arm once it has enough data.

## Implementation Notes

Built on `autopilot/53-revenue-bandits`, migration 0028 (`0028_revenue-bandits`):
`experiments.reward` (`conversions` default, or `revenue`) and `experiments.context` (null,
`device` or `source`); `experiment_assignments.source`, `revenue` (bigint, minor units) and
`currency`.

- Reward and context are bandit settings: create refuses them for a fixed split (schema refine,
  400), update refuses explicit ones (400) and switching a draft to a split resets them. Both are
  locked after draft (409) and copied by duplicate. The agent tool `create_experiment` stays a
  split.
- Revenue: the experiments `invoicePaid` listener, in its existing savepoint, books
  `amountPaid − tax` and the currency (`creditRevenue`) on one assignment per organisation and
  running revenue test: the earliest of its members' assignments made before the organisation's
  first stored subscription (none stored yet counts as new). So only a new customer's first
  paid invoice counts (a $0 trial invoice is skipped), a long-standing customer's renewal adds
  nothing, and a team or a visitor on two devices is counted once. The test counts revenue in
  its most common payer currency (ties alphabetically); payers in another currency still convert
  but add no revenue. All per-variant sums come from one grouped query (`sumsOf`), which also
  returns the visitor's audience in the same pass, so a contextual revenue assign costs one
  aggregate query, as a conversions bandit did before.
- Posterior (`stats.ts`): revenue per visitor = Beta(1 + payers, 1 + visitors − payers) × 1/λ,
  λ ~ Gamma(2 + payers, m + revenue), with m the pooled order value (`orderValuePrior`). Thompson
  draws (`sampleRevenuePerVisitor`) drive `chooseArm`, `chances` and `armResults` when the reward
  is revenue; uplift and the suggested winner compare revenue per visitor too, and the dashboard
  uses the same. Conversions draw exactly as before (same random sequence).
- Context (`chooseInContext`): assign uses the visitor's device or stored source; that
  audience splits by weight until every arm has `minVisitors` in it, then samples on its own.
  (Falling back to the whole test while it warmed up would starve it: sampling sends most
  traffic to the overall leader.) Source is stored on every new assignment from the first touch, or the browser's
  `referrer` sent with assign on a first visit (personalisation's rule, `referrerHostOf` now in
  contracts; both use `visitorSource` in `analytics/attribution.ts`). By-audience results prefer the first touch, then the stored source.
- Results: `revenue` and `revenuePerVisitor` per arm and `currency` for revenue tests; each
  readable segment group carries `leaderId`. The detail page shows revenue per visitor, Revenue
  and Per visitor columns, "Best per audience" ("Best for phones: Variant B") for contextual
  tests, and Reward and Learn per in Setup, read-only once started. The New experiment page shows
  both under Traffic when Multi-armed bandit is chosen.
- Summary schemas default `reward`/`context` when absent, so older payloads still parse.
- Known limits: refunds and chargebacks don't remove booked revenue (the hook can't tell which
  booked payment a refund belongs to), and the counting currency is chosen afresh on each read,
  so if another currency's payers overtake it mid-test the count switches with them.
- Production (2026-11-29, 411744f, PR #34): migration 0028 applied before the deploy (29
  migrations; `experiments.reward`/`context` and `experiment_assignments.source`/`revenue`/
  `currency` present). New experiment shows Reward and Learn per for a bandit, no page errors.
  Production has no experiments yet, so revenue results haven't been seen with live data.
