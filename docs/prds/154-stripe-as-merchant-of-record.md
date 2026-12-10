# PRD 154: Sell worldwide with tax, fraud and disputes handled (Stripe as merchant of record)

## Goal

Planned 2026-12-10 from a gap scan. Six of our comparison pages concede this point ("you're the
seller; Stripe Tax is available"): Gumroad, Patreon, Skool, Teachable, Thinkific and Lovable.
Stripe Managed Payments (in the Checkout Sessions API since 2026-04-22) makes Stripe the merchant
of record for eligible digital sales: it collects and remits tax and handles fraud and disputes.
It covers courses, software and digital media, and excludes physical goods, coaching and in-person
events. With Lemon Squeezy closing, this is what its sellers are being moved to.

Done means plans and eligible store products can be sold with Stripe as the merchant of record,
with a tax code on each product and a fallback to ordinary payments for a cart that mixes in
something ineligible.

## Needs you before building

- Managed Payments always shows buyers their local currency, against the decision to sell in one
  currency (GBP).
- Existing subscriptions can't move over; only new ones would.
- Payment plans (instalments) and usage overage stay on ordinary payments until Stripe confirms
  they work under it.

## Parts

- **Part A:** plans and eligible store products through Managed Payments, tax codes on products,
  the mixed-cart fallback, Admin → Setup's check.
- **Part B:** the six comparison rows, and a "Leaving Lemon Squeezy" guide (a guide, no importer:
  imports are parked).

## Implementation notes
