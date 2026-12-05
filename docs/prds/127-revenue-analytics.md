# PRD 127: Analytics → Revenue

## Goal

The user's brief: "deliver a finished product that I can go to market with … deliver multiple
features for us to go to market with and beat the competition." Planned 2026-12-05 from a gap
scan of competitors' October–December 2026 releases, `docs/MARKET.md` and the open PRD notes.

An owner can't see MRR, churn or revenue per plan today: the admin overview shows counts, and
store, course and newsletter revenue aren't net of refunds (open in PRDs 99 and 100). beehiiv
added revenue per tier on 2026-11-13; Kajabi, Circle and Patreon all show MRR.

## Locked decisions

- Read-only over what the webhook and the store already wrote: no new writer of payment state.
- The read-only demo login sees totals and charts, never a customer's name or email.

## Acceptance criteria

1. WHEN an admin opens Analytics → Revenue THE SYSTEM SHALL show MRR, ARR, new, expansion,
   contraction and churned MRR by month, and by plan.
2. Store, course, gift and newsletter revenue SHALL be net of refunds and shown beside it.
3. WHEN subscribers cancel with a reason in Stripe's portal THE SYSTEM SHALL count the reasons.
4. A yearly price (PRD 125) counts as a twelfth a month in MRR.

## Parts

- **Part A**: the Revenue view, refunds netted, cancellation reasons.

## Tasks

- Depends on PRD 125 part A merged (yearly prices). Read handbook 13-analytics and 20-billing,
  and the revenue notes in PRDs 99 B2 and 100 B.
