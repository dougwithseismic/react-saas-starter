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

Part A, 2026-12-10, migration `0171_checkout-recovery` (after `0169_license-keys`; 0170 is
held for PRD 147 part C2). The handbook's [Store](../handbook/39-store.md#abandoned-checkouts)
page has how it works; the public doc is `docs/public/73-abandoned-checkouts.md`.

Decided here, where the PRD left it open or a locked decision met the code:

- **Tickets are left out.** An event's tickets are bought from its own form, with no cart to
  fill again, so a checkout without a cart isn't recorded. Store products, downloads, courses,
  bundles and payment plans sold through the cart are in. Plan checkouts are out, as locked.
- **The emails are designs, not a template in `packages/emails`.** Both are automation emails
  with a `design` (`recoveryFirstDesign`, `recoverySecondDesign`), drawn by the same
  renderers as every email. The cart goes in the email's message block as inline Markdown
  (`checkoutRecoveryMessage`), and the canvas, previews and tests draw an example cart there.
- **Consent.** The box ticked, or a confirmed newsletter subscription. A subscriber who leaves
  the box unticked can still be asked back: the box starts unticked, so leaving it so takes
  nothing back. The emails always count as marketing.
- **Stripe accounts outside the US** refuse `consent_collection`. The session is opened again
  without it, and the server stops asking in that mode until it restarts. On those accounts
  only subscribers can be asked back.
- **Bought since** means a placed order (`processing`, `paid`, `partially_refunded`,
  `refunded`) after the abandoned one, by the same address or from the same cart. It's checked
  when the row is recorded and before every step.
- **The week's limit** is per address, across every automation with the trigger.
- **A link per email.** Each email makes its own link (and code), so the second works after the
  first was used. One paid order per link counts as recovered.
- **The code** is a store discount `COMEBACK-XXXXXXXX` (`maxRedemptions: 1`, expiring with the
  link), listed in Store → Discounts. With discount codes off, or no Stripe, the email goes
  without one and the step's detail says why.
- **The email is priced when it's sent.** It shows today's prices and what's left out ("the
  email says so"), and isn't sent when nothing in the cart can be bought.
- **Opening the link reads only.** The page shows what comes back; the button takes it (one
  atomic update), and gives it back if filling the cart fails.
- **The Orders numbers.** Abandoned counts distinct carts whose expired order closed in the last
  30 days with no later placed order. May be emailed counts the rows recorded. The 5 newest
  are listed, masked for read-only accounts. They're shown on page 1, not while searching or
  filtering.

Fixed after review (PR #334), 2026-12-10:

- **Resume tokens kept out of logs and analytics.** The request log's `loggedPath` keeps
  `/api/store/checkout/resume/:token` and `/checkout/resume/:token`, and analytics'
  `analyticsPath` keeps `/checkout/resume/:token` (first-party pageviews and PostHog's
  `$current_url`), so a working link is never stored. Tests: `store-recovery-paths.test.ts`
  and `analytics.test.ts`.
- **Late webhooks still start a run.** `store_abandoned_checkouts.created_at` is when the row is
  written (`BillingOptions.now`), not Stripe's event time. An expiry delivered more than the
  trigger's 10-minute overlap late was otherwise behind its cursor and never started. No
  column keeps the event's time: nothing reads it.
- **An order bump comes back only as itself.** `restart` ticks the bump only when the cart's
  offer is the same variant the order had; otherwise it's left out with a notice. `todayOf`
  prices lines with the cart's `priceRows`, so the bump is at its bump price while it's still
  the bump, and noted as no longer offered when it isn't.
- **Bundles keep their picks and their items' stock.** The picks are read back from the
  order's item rows (`picksOf`, now shared with a failed payment's put-back) and passed to
  `cart.add`. Through `priceRows`, `todayOf` makes the same bundle checks as the cart: one with
  an item gone or sold out is left out of the email and marked on the page.
- **A link closes once they've bought since.** `view` answers `bought`, and `claim` answers
  `bought` (410) before taking the link. Both use `paidSince` with the kept address (or the
  order's) or the same cart. The resume page says they've ordered since.
- **Prices in the store's currency now.** The email and the page format today's prices in
  `readStoreSettings().currency`. "The price has changed" is said only when the order was in
  that currency, so a currency change shows neither the old symbol nor a false change.
- **Stripe's docs, checked.** Stripe's "Recover abandoned carts" guide covers a full embedded
  page (`ui_mode: embedded_page`, which the store uses) and says the feature needs
  `after_expiration.recovery` enabled, setting it beside `consent_collection.promotions`.
  Stripe's sample handler says an expired session carries the customer's email only when they
  gave promotional consent. So store sessions now ask for both. Stripe's recovery URL isn't
  used, and `allow_promotion_codes` stays off. A refusal of either opens the session without
  both, as before. Two limits remain, now in the handbook:
  - consent is collected only where the business and its customers are in the US;
  - without consent, the address comes from the order (signed-in or typed before checkout).

  Stripe's embedded form (`ui_mode: form`) supports neither consent nor `after_expiration`, and
  isn't used.

### In production (2026-12-10, 8e0ccbc17, #334)

- Gates on the rebased head: lint, types, web unit 1668, build; e2e 100 passed across
  store-recovery, store-orders, store-checkout, store-bundles, automation-flows and email-editor;
  server integration 45/45 (36 files) on a fresh database; server unit 1427/1427.
- A review before merging found one blocker and four should-fix bugs, all fixed before merge:
  resume tokens recorded whole in analytics and the request log; a late webhook's row stamped
  behind the automations' cursor; the bump restored as whatever it is now; bundles losing their
  picks; a link still working after the buyer bought on their own. Today's prices now show in
  the store's current currency.
- Store sessions now ask Stripe for `after_expiration.recovery` with `consent_collection.promotions`,
  as Stripe's abandoned cart guide does. If Stripe refuses either, the session opens without both.
- Checked live as the demo viewer:
  - the starter shows in Admin → Automations → For people, and says nobody can check out until
    Stripe keys are added;
  - the abandoned checkouts strip shows on Orders, at 0 abandoned and 0 recovered;
  - `/checkout/resume/<token>` with a well-formed unknown token renders "We couldn't find that
    link", and the API answers `{"status":"missing"}`.
- Fixed after deploy (cc3605d71): with nothing recovered, the strip showed "$0.00" on a GBP
  store, because the empty case was hard-coded to USD. The summary now carries the store's
  currency.
- Open:
  - Production has no Stripe keys, so no real checkout has expired through it.
  - Stripe test mode hasn't confirmed that an expired embedded session carries
    `consent.promotions` and the email with recovery turned on. Check this once keys are in.

