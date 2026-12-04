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
