# PRD 151: Win back abandoned checkouts automatically

## Goal

Planned 2026-12-10 from a gap scan, for the wave "the home for software sellers after Lemon
Squeezy".

Kajabi extended its abandoned-checkout emails to anyone who starts a checkout (2026-05-11). Here
a store checkout already holds stock for 31 minutes in a pending order, and Stripe's
`checkout.session.expired` already marks the order `expired` (`billing/webhook.ts`,
`store/checkout.ts`). Then nothing happens: the person who got as far as the card form is never
asked back, and Admin → Store → Orders lists them only as abandoned.

Done means anyone selling on the site can:
- turn on a ready-made automation, **Win back an abandoned checkout**, in Automations, and have
  people who left a checkout get up to two emails with a link that reopens their cart;
- optionally include a single-use discount code in the second email;
- see on the Orders page how many checkouts were recovered and the revenue they brought.

## Locked decisions

### Who gets asked back

- Only store checkouts (products, tickets, courses sold in the store). Plan checkouts are left
  out for now.
- Only people who can be emailed about it. The checkout asks: store Checkout Sessions turn on
  Stripe's promotional-email consent (`consent_collection.promotions: "auto"`, which shows the box
  only where the law needs one). Anyone who ticked it, or who is already a subscriber who agreed
  to marketing, can be asked back; nobody else.
- Never someone who bought since: a paid order by the same email after the abandoned one stops
  the automation for them, as does unsubscribing.
- One run per person per 7 days, however many checkouts they leave.

### The trigger and the link

- A new automation trigger, `checkout_abandoned`, with an optional product filter, fired by the
  expired-session handler after it marks the order `expired`. It never fires for a session that
  was paid or is still open.
- The link reopens the same cart: a new checkout from the expired order's lines (prices and stock
  as they are now; an item that's gone is left out and the email says so), at
  `/checkout/resume/<token>`, a single-use, 30-day token. Not Stripe's recovery URL, so ticket
  holds and stock work as for any checkout.
- The optional code is a new single-use promotion from the store's own promos, made when the
  email is sent, for the percentage the admin chose, expiring with the token.

### The ready-made automation

- Wait 1 hour → email "You left something in your cart" (the lines, the total, the link) → wait
  1 day → email with the code if one is set, otherwise a reminder → stop.
- Both emails are real emails that open on the email canvas like every other (no samples, no
  settings-like forms), in the site's email styles.

### Reporting

- On Admin → Store → Orders: "Recovered" (orders paid through a resume link in the last 30 days)
  with their revenue, beside the abandoned count. A recovered order says so on its page.

## Parts

- **Part A** (all of it): consent at checkout, the trigger, the resume link, the optional code,
  the ready-made automation and its two emails, the Orders numbers, demo masking of the
  abandoned people's emails, the handbook pages (store, automations, emails), a public doc and
  the changelog.

## Lanes

Part A owns a new `apps/server/src/modules/store/recovery.ts` and its route, the
`checkout_abandoned` trigger (an entry in `packages/contracts/src/automation-flows.ts` and
`automations/flow-engine.ts`), one template in `packages/emails`, and a one-line call in the
expired-session path of `billing/webhook.ts`. In `store/checkout.ts` it adds the consent option
and a "start from these lines" entry for the resume link. It runs beside PRD 150 (a new licenses
module) and PRD 147 part C (events).

## Implementation notes
