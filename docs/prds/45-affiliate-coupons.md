# PRD 45: Affiliate coupon codes

## Goal

Podcasters and creators can't share links in audio or on video. A code like `ADA20` gives their
audience a discount and credits the affiliate, so the program works where links don't.

## Locked decisions

- Thin until reached. An affiliate (or an admin for them) creates a code; the server creates a
  Stripe promotion code on a coupon set per group. Test mode only until live keys exist.
- Attribution comes from the invoice's discount in billing's existing invoice listener, the only
  writer of commissions. A code beats a cookie when both are present.
- Tests use the event fixtures and signed payloads; they never call Stripe.

## Acceptance criteria

- WHEN a customer pays with an affiliate's code THEN the commission SHALL go to that affiliate even
  without a referral cookie.
- WHEN an affiliate is removed THEN their codes SHALL be deactivated in Stripe.

## Implementation Notes

Live 2026-11-29 as 73bf7ac (PR #26), migration 0023.

- **Built.** `affiliate_coupons` (code unique, upper case, 3 to 20 letters and digits, 5 per
  affiliate), `affiliate_groups.coupon_discount` (percent off, months or every payment) and
  `stripe_coupon_id`, `affiliate_referrals.coupon_id` (indexed, source `coupon`). Codes are Stripe
  promotion codes on one coupon per group discount, restricted to first-time customers, with
  idempotency keys that fingerprint every parameter. Billing passes each paid invoice's promotion
  codes to its listeners (fetching the invoice when Stripe sends bare discount ids, before the
  webhook transaction). The commission listener credits the organisation to the code's affiliate
  before its first payment, on $0 invoices too; never the affiliate's own organisation; a
  reversed referral stays reversed; new coupon referrals get the self-referral check after commit.
  A sweep turns off codes of affiliates who aren't approved, after each decision, at boot and
  every 5 minutes. Web: a Coupon codes panel on the affiliate dashboard (suggested code, cards
  with customers and a switch) and on the admin's affiliate page (read-only switch-on when the
  affiliate isn't approved); a coupon discount setting on groups.
- **Review fixes before merge.** Reversed referrals revived by the same affiliate's code; coupon
  referrals skipping fraud checks; a race saving a stale group coupon id (and a deleted Stripe
  coupon blocking creation); renewals of existing customers; $0 invoices not credited; a
  concurrent insert losing a commission; orphan Stripe codes on a failed insert; idempotency keys
  missing parameters.
- **Production.** 24 migrations, table and indexes present, routes answer 401 signed out, the
  panel and group setting are in the live bundle. No group has a discount and no codes exist yet;
  production Stripe is in test mode, so codes can be tried there with test cards.
- **Open.** Turning a group's discount off stops new codes only (documented, on purpose). Not yet
  exercised against real Stripe test mode end to end (tests fake Stripe); first real check: set a
  group discount, make a code, check out with a test card and the code.
