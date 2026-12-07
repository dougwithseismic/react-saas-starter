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
cap reason: 0143 (or the next free number when it merges).

## Status

- [x] Built (2026-12-07): builder agent, branch `autopilot/138-commission-cap`, migration
  `0143_affiliate-caps.sql`. Review fixes in (the lock order, a lost race retried, a capped
  sale still checked). Waiting for merge.

## Implementation notes

- **Where.** Caps are `affiliate_groups.caps` (jsonb `{ currency, perCustomer, perMonth }`) and
  are copied into each `affiliate_group_rate_changes` row with the rate, so the history has who
  and when and `rateAt` reads the caps in force at the paid time. The admin form sends `caps`
  only when one is typed or the group had some, so existing requests are unchanged.
- **The cap.** `underCaps` in `commissions.ts` runs in both listeners after the commission is
  worked out. When a cap applies (`capsFor`: caps set and the commission in their currency) it
  takes `lockAffiliate` (`pg_advisory_xact_lock(138, hashtext(affiliate_id))`), then `capRooms`
  in `caps.ts` sums the affiliate's commission `amount` in the cap currency for the month and
  for the customer, and `capCommission` (contracts) cuts to the smaller room. Ties name the
  customer cap. The commission keeps `uncapped`, `cap` and `cap_limit`. With no cap there's no
  lock.
- **Lock order (review of #281).** The first build took lock 138 for every commission, with the
  affiliate listeners first on `invoice.paid` and after the store's order writer on a store
  session. An invoice then locked the affiliate before the experiments listener booked revenue
  on the buyer's test assignment, while a course sale booked it before locking the affiliate,
  so the two webhooks for one referred buyer in a revenue test could deadlock; `isolate`
  swallowed the `40P01`, both answered 200 and the course commission was lost for good. Fixed
  three ways: the lock only when a cap applies; the affiliate listeners last in `combineHooks`
  (`app.ts`, `index.ts`), so lock 138 is the last lock on every path; and `isolate` rethrows a
  deadlock or serialization failure (`40P01`, `40001`), so the event isn't recorded, the webhook
  answers 500 and Stripe redelivers it. Every listener on those events writes only in the
  transaction and leaves side effects to `afterCommit`, so a retry is safe.
  `tests/integration/affiliate-lock-order.test.ts` is the regression test.
- **Fraud check.** A course sale capped to 0 is still checked for self-referral
  (`flags.checkSale` runs on every course commission written, not only one that earns).
- **0 is reversed.** A commission capped to 0 is written `reversed` with `reversed_at` at the paid
  time (or an early refund's time), like a commission fully refunded before it was written. That
  keeps it out of statements, payouts and the "you earned" email while the history and referred
  revenue stay complete. The dashboard labels it "Capped".
- **Customer.** "One referral" is a person: `affiliate_referrals.referred_user_id` for invoices,
  the buyer for course sales, so both count against one per-customer cap. An organisation
  with no known creator is its own customer.
- **Currency.** No conversion exists in the payout views (they total per currency), so per the
  locked decision the caps apply only to commissions in `planCurrency` (`gbp`); others are
  written uncapped and don't count. The docs say so.
- **Refunds.** Unchanged: `applyTaken` shrinks the capped `earned` in proportion. Because the
  totals use `amount`, a refund frees room for later payments; nothing re-credits a capped
  commission. A refund after payout leaves the paid amount counting.
- **Migration.** `0143_affiliate-caps.sql`, generated with `pnpm db:generate --name
  affiliate-caps` on main's journal (which ends at 0142), at `idx` 143. It also adds an index on
  `affiliate_referrals (referred_user_id)`, which the customer's total reads under the lock. If
  #279 lands first with its own 0143, this one is regenerated as 0144 the same way.
- **Not done.** Caps per affiliate and per payout run stay open (below).

## Open

- Caps per affiliate (an own cap beside an own rate) are left out. Add them if a buyer asks.
- Payout-level caps (a ceiling on one payout run) are left out.
