# PRD 138: An affiliate commission cap

## Goal

A program owner can limit what one affiliate earns, so one big customer or one viral month can't
cost more than the program was budgeted for. Ours has rates, months and groups but no ceiling
(planned 2026-12-07 from the gap scan; check which affiliate tools offer one before naming any).

Two caps, each optional:

- **Per referred customer**: the most one referral can ever earn its affiliate, across every
  invoice and course sale it brings.
- **Per month**: the most one affiliate can earn in a calendar month (UTC, by the payment's paid
  time), across all their referrals.

## Locked decisions

- **Caps live on a group's terms**, next to its rate, cookie and months. The default group's caps
  are the program's (the partner page and the program's terms read them from there). An
  affiliate's own rate doesn't change their group's caps. Empty means no cap, which is how every
  existing group starts.
- **Amounts are minor units in the program's currency.** A commission in another currency is
  compared after the conversion the payout views already use. If none exists, the cap applies
  only to commissions in the program's currency, and the docs say so.
- **Only billing's invoice listeners write commissions** (AGENTS.md). The cap is applied inside
  `commissionHooks` and `courseSaleHooks` in `apps/server/src/modules/affiliates/commissions.ts`,
  in the same transaction that writes the commission. Nothing else writes or rewrites
  commissions.
- **A capped commission is written reduced**, to whatever room is left under each cap, which may
  be 0. It stores the uncapped amount and which cap applied, so the affiliate and the admin can
  see why. A commission of 0 because of a cap is still recorded, so referred revenue and the
  history stay complete.
- **No retroactive changes.** A new or changed cap applies to payments made after the change, as
  rates do. A refund that shrinks an earlier commission frees room for later payments but never
  re-credits capped ones. Earlier commissions keep the amount they were written with.
- **Refunds** shrink a capped commission in proportion to the refund of its invoice, using the
  existing refund logic, applied to the capped amount.
- **Concurrent payments can't overshoot.** Two invoices paid at the same moment for the same
  affiliate are serialised: take a per-affiliate lock in the listener's transaction, such as
  `pg_advisory_xact_lock` on the affiliate id or `FOR UPDATE` on its row, before reading the
  month's and the referral's totals.
- **Tests never call Stripe.** Use the event fixtures and signed payloads already in the billing
  and affiliate tests.

## Acceptance criteria

- WHEN an admin opens a group in Admin → Affiliates → Groups, the system SHALL offer "Cap per
  referred customer" and "Cap per month" in the group's currency, both empty by default, and save
  them with the group's rate history (who and when).
- WHEN an invoice for a referred organisation is paid and the referral's earned total plus this
  commission would pass the per-customer cap, the system SHALL write the commission reduced to
  the room left (never below 0) and record the uncapped amount and `cap: "customer"`.
- WHEN the affiliate's commissions this calendar month plus this one would pass the per-month
  cap, the system SHALL write it reduced to the room left and record `cap: "month"`. When both
  caps bind, the smaller room wins, and the record names that cap.
- WHEN two paid invoices for the same affiliate are processed at the same time, the system SHALL
  never let the stored total pass a cap.
- WHEN a capped commission's invoice is partly or fully refunded, the system SHALL shrink the
  capped amount in proportion, as today, and SHALL NOT raise any other commission.
- WHEN a cap is changed, the system SHALL apply it to payments made after the change and leave
  earlier commissions alone.
- WHEN an affiliate opens their dashboard, the system SHALL show their caps with their terms.
  Beside a capped commission it SHALL show the uncapped amount and the reason ("This month's
  limit of £500 was reached").
- WHEN an admin opens an affiliate, the system SHALL show the same reason on capped commissions
  and how much room is left this month and on each referral.
- WHEN no cap is set, commissions SHALL be written exactly as before (existing tests unchanged).
- The partner program page SHALL mention a cap only when the default group has one.
- Course sales sold alone (`courseSaleHooks`) SHALL count toward both caps.

## Parts

One part. S–M. It needs a migration for the group caps, plus the commission's uncapped amount and
cap reason: reserve 0144.

## Status

- [ ] Building (2026-12-07): builder agent, branch `autopilot/138-commission-cap`, ports
  4384/4385, test databases `starter_ac_*`, migration 0144.

## Open

- Caps per affiliate (an own cap beside an own rate) are left out. Add them if a buyer asks.
- Payout-level caps (a ceiling on one payout run) are left out.
