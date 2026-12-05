# PRD 121: Gift a membership

## Goal

The user's call (2026-12-04):

> what other features are we possibly missing on the newsletter and community front- did we ever get
> events etc? Start up those subsections with autopilot to start delivery on some of the key
> things that we're missing there. Especially when we've got our competitor pages, we should
> start working on how we make our core product better

Ghost, Substack and Patreon sell gift subscriptions; they're a big seller at Christmas. We sell
plans only to the person paying.

## Locked decisions

- A gift is a prepaid plan term (PRD 93 D2): one, three, six or twelve months, paid once through
  Stripe Checkout in the creator's account. No recurring charge for the recipient.
- Stripe's webhook stays the only writer of subscription and payment state; tests use the event
  fixtures and signed payloads, never Stripe.
- The giver chooses the recipient's email, a message and a send date; the recipient redeems with
  a link and signs in or creates an account through Better Auth.
- At the end of the gift the recipient is invited to subscribe; nothing renews by itself.

## Acceptance criteria

1. WHEN someone chooses **Give as a gift** on a plan THE SYSTEM SHALL take one payment and email
   the recipient on the chosen date.
2. WHEN the recipient redeems THE SYSTEM SHALL give them the plan's access for the gift's term.
3. WHEN a gift is near its end THE SYSTEM SHALL invite the recipient to subscribe.
4. Admins see gifts sold, redeemed and unredeemed in Admin → Billing.

## Parts

- **Part A**: buying, sending, redeeming and ending gifts, for plans and paid newsletters.

## Tasks

- Read PRD 93 D2 (prepaid terms), `apps/server/src/modules/billing` and handbook 20-billing.

## Implementation notes (part A)

- **Plans**: every paid flat plan (`giftPlanIds`), which covers paid newsletter plans. Team isn't
  giftable: its price is a seat's and a gift goes to a whole workspace. The price is the plan's
  monthly Stripe price times the months (`giftAmount`): the first monthly price in the plan's
  list, normally checkout's own. A yearly price is never divided down (a month of it would cost
  less than a month bought monthly), so a plan with no monthly price isn't giftable. Redeeming a
  gift you bought yourself stays allowed: it's prepaying at the full monthly price.
- **Admin → Billing** doesn't exist as one screen, so the gifts list is Admin → Gifts
  (`/admin/gifts`) under Customers, beside Subscriptions.
- **Payment state** is written only by Stripe's webhook: `checkout.session.*` for a session with
  `giftId` marks the gift paid, failed or expired; a full refund or a lost chargeback marks it
  refunded and revokes its term, found by the `giftId` on the charge, so a refund delivered
  before the paid event still wins. The gift's `plan_grants` row (`gift_id`) is written when the
  person with the link redeems a gift the webhook marked paid: a rule extension of PRD 93 D2's
  "only the order writer writes `plan_grants`".
- **Redeeming** names the workspace before the button and lets someone who runs more than one
  choose; the server checks the chosen `organizationId` again (they manage it, no open
  subscription).
- **Ending**: a reminder email a week before the workspace's last term of the plan ends, and,
  in the last week of the terms covering a plan, billing's checkout for it is allowed with the
  first payment deferred to the latest of those terms' ends (`trial_end`, at least 48 hours
  away) instead of being refused as `PREPAID`.
- **Affiliates**: a gift purchase earns no commission. Its payment has no invoice, so no invoice
  listener runs; the recipient's later subscription earns like any other.
- **Dormant**: without Stripe keys `/api/gifts/offers` says `enabled: false` and checkout answers
  503. Without an email provider nothing is sent, and the giver copies the link from `/gifts`.
- Migration `0128_gifts` (the `gifts` table, `plan_grants.gift_id`, `order_id` and
  `order_item_id` nullable, and a check that each `plan_grants` row has an order line or a
  gift). No new settings.

### Part A in production (2026-12-05)

- Merged as 5992cc58 (#227); server and web deployed 01:12Z. Production has 129 migrations, the
  `gifts` table (empty), `plan_grants.gift_id` and the `plan_grants_has_source` check.
- `/api/gifts/offers` answers `enabled: false` (no Stripe keys in production), `/gift` says gifts
  aren't on sale yet, `/api/gifts/mine` and `/api/admin/gifts` answer 401 signed out, and an
  unknown redeem link answers 404 with "This gift link doesn't work".
- Site patch point 66 replaced `/features` and `/features/billing`; the billing page lists plans
  to give as gifts. `/docs/gift-memberships` loads.
- Gate: 1,372 server tests, all e2e but one mobile analytics flake (10/10 on rerun).

## Open

- A plan checkout opened before a redemption and completed after it still subscribes the
  workspace, so the gift's term runs beside a paid subscription for a while. The redemption's
  check for an open subscription can't see a Checkout that hasn't reached the webhook yet. Today
  the fix is a refund of the gift; closing it would mean refusing a redemption while the
  workspace has an open Checkout Session, or deferring the new subscription's first payment.
