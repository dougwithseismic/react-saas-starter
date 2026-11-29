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

Filled in after shipping.
