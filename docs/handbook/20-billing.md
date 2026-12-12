---
title: Billing
summary: Stripe subscriptions per organisation, with plans and entitlements in one file, Checkout and the Customer Portal, and a webhook that is the only writer of subscription state.
area: Product
order: 20
---

## What it does

Each organisation is on a plan. The starter ships an example Free, Pro and Team; Team is priced
per seat, so its bill follows the team's size. Owners and admins pick a paid plan, pay in Stripe Checkout, and later change plan, update the card or
cancel in Stripe's Customer Portal. Paid plans get a 14-day trial on an organisation's first
subscription, once per buyer: not for an organisation that has had one, nor for a buyer who owns
or administers another organisation that has (`hadSubscription` in `billing/queries.ts`; a
deleted organisation's history goes with it). Every member sees the plan, its limits and any failed payment; only owners and
admins can change it or see invoices.

A store bundle can also give a plan (PRD 93, part D2): months of it, prepaid, or its
subscription started at the bundle's checkout. See Plans from the store below and the
[Store](store) page.

A plan can be given as a gift (PRD 121): someone pays once for one, three, six or twelve
months of a flat plan (Pro in the example, or a paid newsletter's plan) at `/gift`, the
recipient gets a link by email on the day the giver picked (or from the giver, while email
isn't set up), and redeeming it puts the plan on their workspace for those months. Nothing
renews: in the term's last week they're invited to subscribe, first billed when it ends. See
Gift memberships below.

A paid plan can be paid monthly or yearly (PRD 125). The pricing page, paywalls and Billing
offer Monthly and Yearly, with the saving worked out from the two prices. Owners and admins of a
monthly subscription can **Switch to yearly** in Billing, through Stripe, and a week before a
monthly renewal the starter offers it once a term, in Billing and by email. The plan's
entitlements are the same whichever price is paid. See Monthly or yearly below.

Plans can also include usage (PRD 70): each plan gets an amount of a meter (API calls in the
example) every billing period, then either pays as it goes past it or is refused until the next
period. Every member sees usage against what's included on the Billing tab, with the projected
overage; owners and admins get a banner at 80% and 100%, and owners an email when email is set
up. See Usage below.

Billing is optional. Without Stripe keys every organisation is on Free and the billing page
says billing is switched off.

## How it works

**Plans and entitlements** are in `packages/contracts/src/billing.ts`, read by both the API and
the web app:

- `planIds` (`free`, `pro`, `team`) and `paidPlanIds` (`pro`, `team`). **Their order is a
  ranking:** each plan must include everything the plans before it give, because `higherPlan`
  picks the later of two plans, and a prepaid term from the store covers its own plan and every
  plan before it (`prepaidCovers`). Put a new plan where it ranks, not at the end.
- `plans`: each plan's `name`, `description`, `pricing` (`flat` or `perSeat`), display `price`
  (a label only; Checkout shows the real amount), `yearlyPrice` (the yearly label, or `null`
  for a plan not sold yearly), `trialDays` and `entitlements`.
- `planCurrency` (GBP, the demo site's currency since 2026-12-03): the currency the plans' Stripe prices charge in, which every `price`
  label is written in (a unit test holds them to its symbol). While billing is on, Billing says
  "Prices are in GBP (£)" under the plans, and Admin → Store → Settings warns when the shop sells in another
  currency, so the site doesn't show two unawares. Changing it means new labels and Stripe prices
  in the new currency.
- `entitlements`: `seats` and `projects` (`null` means no limit) and `features` from
  `featureIds` (`apiAccess`, `prioritySupport`, `auditLog`).
- `entitledStatuses` (`active`, `trialing`, `past_due`) decide which subscription statuses grant
  the plan. `resolvePlan` falls back to `free`. `past_due` keeps the plan while Stripe retries.
- Helpers: `entitlementsFor`, `hasFeature`, `withinLimit`, `isOpen`, `isPaymentFailing`,
  `isPerSeat`, `priceParts` (for an interval), `yearlySaving`, `planYearlySaving`,
  `savingLabel`, `roomierPlan` and `seatLimitMessage`.

The seat limit is enforced (see Seats below). The project limit and features are examples for
your app to apply.

The marketing site reads `plans` when a page renders, never a copy: pricing cards name their
plan and `{plan.team.price}`-style tokens fill in prices, limits and trials in page text (see
[Site editor](site-editor), "Plan prices and limits"). Change a plan here and the pricing page,
the FAQ (on pricing, features, partners and contact) and the pricing JSON-LD follow on the next deploy, with no page edit.
WithSeismic Starter itself is free with its code on GitHub, so the template's pricing page (PRD 133)
opens on "Free. The code is on GitHub" and calls these plans the demo's samples; on your own
site, change that hero's words to sell your plans.

**Seats** (PRD 63, `modules/billing/seats.ts`). A flat plan costs the same for any team up to
its `seats`. A per-seat plan (`pricing: "perSeat"`; Team in the example, £8 a seat up to 100)
charges for each member, and its `seats` is a cap (`null` for none).

- Members and open invitations (pending, not expired) each take a seat. While billing is on,
  `beforeCreateInvitation` in the organisation plugin refuses a new invitation past the limit
  with 403, code `SEAT_LIMIT_REACHED` and `seatLimitMessage(plan)`, which names the next plan
  with more seats ("Upgrade to Pro in Billing...") or, on the roomiest plan, says to remove
  someone. Two invitations sent at the same moment can both pass that check, so
  `afterCreateInvitation` runs `seats.confirmInvite`: under the organisation's lock
  (`cancelInvitationsPastLimit`) it keeps open invitations oldest first up to the limit, cancels
  every one past it, and refuses this one the same way unless it was kept. In that race its
  email may already have gone, but the link no longer works. With billing off nothing is limited: no plan can be bought, and Free's one seat
  would lock every team out.
- Invitations are only checked when they're sent. One sent earlier is accepted even when the
  plan is full now (an organisation that had invitations out before limits applied), so nobody
  holding a link is turned away. New invitations wait until there's room. When the webhook
  records a plan with fewer seats (a downgrade, or a cancellation back to Free),
  `syncSubscription` cancels the open invitations the new plan has no seat for, oldest kept.
- Only the per-seat price follows members: the **first** id in a per-seat plan's
  `STRIPE_PRICE_<PLAN>` (`priceRole` in `config.ts` says `seat`). Older ids after it, such as a
  flat Team price kept for its subscribers, still map to the plan but billing never changes
  their quantity, and the summary shows them as flat with no paid count. Every id of a flat plan
  is `flat`: one seat.
- A per-seat Checkout sends the member count as the line item's quantity (a flat plan sends 1),
  and is refused with 409 and `seatCheckoutMessage` when the members already pass the plan's cap.
- Every member change (`afterAddMember`, `afterAcceptInvitation`, `afterRemoveMember`, and an
  after-hook on `/organization/leave`, which has no organisation hook) calls
  `seats.memberChanged`. Under a per-organisation advisory lock it counts the members and
  commits a `seat_changes` row. Then, outside the transaction, if the organisation's open
  subscription is on the per-seat price (or on a flat price with more than one seat, which goes
  back to one) and the gateway has `updateSeats`, it asks Stripe for that quantity on the plan's
  subscription item only, prorated (`proration_behavior: "create_prorations"`, idempotency key
  `seats-<change id>`). A seat added to a yearly price is invoiced at once (`invoiceNow`,
  `always_invoice`, PRD 125), not at a renewal up to a year away. No lock or connection waits on Stripe. One organisation's changes run
  in turn within a process; a change that a newer row replaced (from another instance) isn't
  sent. The row's `state` is `requested`, `failed` (Stripe refused or was unreachable; logged)
  or `recorded` (nothing sent: keys unset, no subscription to change, replaced, or a fake
  gateway without `updateSeats`). Rows are ordered by `clock_timestamp()`, the time each was
  written. It never throws, so a member change always stands.
- The webhook records what Stripe confirms: `syncSubscription` takes the plan's item
  (`planItem`: the per-seat price's item, else the first on a plan price, so an add-on never
  counts) and writes its id and `quantity` to `subscriptions`. The summary's `seats.paid` is that
  quantity; nothing else writes it. Events go through the usual created-time guard. Stripe
  stamps events to the second, so a same-second pair can land in the wrong order and leave an
  older quantity stored; the sweep sees it differs from the member count once the request is 15
  minutes old and sends the right count again.
- `seats.reconcile()` runs every 15 minutes from `index.ts`. It finds open subscriptions on a
  plan price whose quantity is off (per seat: not the member count; flat: more than one) in two
  queries and sends the count again. It skips a request younger than 15 minutes for that count
  (the webhook is on its way), waits 15 minutes after a failure and doubles the wait after each
  further failure in a row, and gives up on an organisation after eight in a row until a member
  change gets through. It sends for at most 50 organisations a run. An overlapping run in the
  same process returns at once, and `pg_try_advisory_lock` keeps it to one instance at a time.
  It catches failed requests, members who went with their account, a plan switched to per seat
  in the Customer Portal, a switch from per seat to a flat plan that kept the quantity, and
  same-second events applied out of order. The running flag resets even when no connection
  could be had. Once it gives up, the summary's `seats.gaveUp` is true and Billing tells owners
  their bill may not match the team, to check Manage billing or contact support.
- `createBilling` makes `billing.seats` with its own gateway, so keys unset means nothing is
  sent. `index.ts` passes it to `createAuth(..., { seats: billing.seats })`. Without it the
  organisation plugin makes a record-only one.

**Usage** (PRD 70, `modules/billing/usage.ts`). Meters are declared beside the plans in
`packages/contracts/src/billing.ts`: `meterIds` and `meters`, each with a name, its unit, the
Stripe meter's `eventName` and, per plan, an allowance: `included` units a billing period (null
for no limit) and `overage`, the price per `per` units past it as the projection shows it, or
null for a hard cap. The example meter is `apiCalls`: Free none, Pro 10,000 capped, Team
100,000 then £0.50 per 1,000.

- **Recording.** `billing.recordUsage(organizationId, meter, quantity, idempotencyKey)` counts
  in one transaction: it inserts the event into `usage_events` (unique on organisation, meter
  and key, so a repeat key counts nothing and answers `counted: false`), then adds the quantity
  to the period's running total in `usage_periods` with one conditional UPDATE. The row's lock
  lines concurrent recordings up, and on a capped meter the UPDATE only applies while
  `used + quantity <= included`. When it doesn't, the transaction rolls back (so the event isn't
  stored and a retry can try again) and it throws 402 with the code `USAGE_LIMIT_REACHED` and
  `usageLimitMessage`, which names the plan that lifts it ("Pro includes 10,000 calls a billing
  period, and this organisation has used them. Upgrade to Team in Billing for 100,000 calls a
  period and more as you go."; `liftingPlan` picks the first later plan with more included, no
  limit or overage). Without Stripe keys nothing is capped and nothing warns, as with seats:
  no plan can be bought. Usage is still counted and shown.
- **The period** is the live subscription's `current_period_start` to `current_period_end`, as
  the webhook last wrote them, carried forward a period at a time while a renewal's webhook is
  on its way; with no live subscription (Free, ended, or a prepaid term alone) it's the
  calendar month in UTC (`usagePeriod`). A new period starts a new `usage_periods` row at zero.
- **Warnings.** While billing is on, a recording that crosses 80% (`usageWarningShare`) or 100% of `included`
  (`usageCrossed`) inserts a row in `usage_alerts`, keyed by organisation, meter, period and
  level, so each goes once a period. The summary's `level` drives the Billing tab and the
  banner straight away; the email waits for the reporter.
- **Reporting to Stripe, off the request path.** `usage_events` is an outbox. `index.ts` calls
  `billing.usage.report()` every minute. It claims due `pending` rows (`FOR UPDATE SKIP
  LOCKED`, holding each five minutes, so instances don't share one and a crashed reporter's
  claims come back), oldest first, in batches of 100 for up to 45 seconds, and sends each as a
  Stripe meter event through `BillingGateway.reportUsage`: the meter's `event_name`, the
  customer, the quantity, the event's id as Stripe's `identifier` and idempotency key (so a
  retry counts once) and the time it happened. Accepted → `reported`. Refused → it waits a
  minute, doubling to at most six hours, with `last_error`, and is tried again until Stripe
  takes it. Older than 35 days (Stripe's limit) → `failed`. No gateway or keys, no Stripe
  customer, or a `sample_` customer → `local`. The customer is the organisation's latest
  subscription's, which carries the metered price, else the one its checkout made.
- **Emails.** The same run stamps unsent `usage_alerts` (`notified_at`) and emails each owner
  of the organisation a `notice` linking to its Billing tab: "Acme has used 80% of its api
  calls", or at 100% the cap's message naming the plan that lifts it (or, on a pay-as-you-go
  plan, that more is billed). One older than a day, from before email was set up, is stamped
  unsent. Without email nothing is sent.
- **Retention.** The daily prune in `index.ts` calls `billing.usage.prune()`, which deletes
  settled events (`reported`, `local`, `failed`) more than 90 days old, 5,000 at a time;
  pending ones stay until they settle, and `usage_alerts` rows as old. A key reused after that
  counts again. `usage_periods` (one row per organisation, meter and period) is kept.
- **The summary** (`usage` on `GET /api/organizations/:id/billing`, `meterUsageSchema`) has a
  row per meter the plan has (or anything used): used, included, `capped`, `level`, the
  overage so far (pay-as-you-go plans only) and its cost in `planCurrency`, the overage price, the period, and once a day
  of the period has passed `projected`: the period's total at this rate and its overage cost.
  The cost is a label from `overage`: Stripe's metered price charges the real amount.
- **Stripe's side.** Checkout adds the plan's metered prices (`STRIPE_USAGE_PRICE_PRO`,
  `STRIPE_USAGE_PRICE_TEAM`, comma separated, one per meter; `usagePrices` in `config.ts`) as
  extra line items with no quantity. Nothing else changes: `planItem` and `priceRole` never
  take a metered item for the plan, and the webhook stays the only writer of subscriptions.
  See Set up usage in Stripe below.
- **On your own routes** (`apps/server/src/app/`, PRD 105): `meterUsage(meter, quantity = 1)`
  after `requireEntitlement` counts each call before the handler and answers 402 past a cap;
  the OpenAPI document lists the 402. Its key is random per request, never one the client
  sends, so a client can't replay a key to be counted once. `recordUsage(c, meter, quantity,
  key)` in a handler counts once per key of your own (a job id, a document id). The example
  `GET /api/app/hello` is metered on `apiCalls`.

**Prices** are server config. `STRIPE_PRICE_PRO` and `STRIPE_PRICE_TEAM` hold comma-separated
Stripe price ids, and `STRIPE_PRICE_PRO_YEARLY` and `STRIPE_PRICE_TEAM_YEARLY` the yearly ones
(PRD 125). Checkout offers the first of each; the rest still map existing subscribers to the
plan (`planForPrice` in `modules/billing/config.ts`). Either list can be empty: a plan with no
price at all isn't offered. `PlanPrices` is `{ month, year }` for each plan, read with
`checkoutPrice`, `planIntervals` and `priceIdsOf`. On a per-seat plan only the first id of each
list is billed per seat (see Seats).

**Monthly or yearly** (PRD 125, `modules/billing/yearly.ts`).

- **What's sold.** The summary's `checkoutPrices` lists each plan and interval checkout has a
  price for (a yearly one only with a `yearlyPrice` label); Billing shows Monthly and Yearly when
  it sells both somewhere, and a card sold one way only says so. The pricing page and paywalls
  ask `GET /api/billing/plans` (public, `billing.plans()`, no Stripe call) which plans checkout
  sells at all and which yearly: `{ sold: ["pro", "team"], yearly: ["pro"], samples: false }`,
  both lists empty while billing is off (`sold` may be missing from an older server, which reads
  as selling; `samples` is the demo's, below).
  The site's page loader
  fetches it with a page that has pricing cards or a paywall, so the switch is in the server
  render. They offer Yearly only on those plans, so a yearly label without its Stripe price
  never shows "£150 a year". They show the `price` and `yearlyPrice` labels from `plans`, with "Save N%" from
  `planYearlySaving` (`labelAmount` reads "£1,250.50" and "€1.250,50" alike); `yearlySaving`
  rounds down, so a saving is never overstated. Checkout takes `{ plan, interval? }`: monthly when left out, or the plan's
  only interval; an interval the plan isn't sold in is a 400 naming it.
- **A pricing card's plan, kept to checkout.** A paid card whose button goes to sign-up goes to
  Billing instead, with the plan and the period the card shows:
  `/organisation/billing?plan=pro&interval=year` (`planCheckoutPath` in
  `apps/web/src/features/billing/plan-checkout.ts`; `interval` only for yearly). Signed out it
  goes through sign-up first (`/sign-up?redirect=…`), then onboarding's one workspace step, as
  a paywall's plan does; signed in it goes straight there. The read-only demo account counts
  as signed out: its card goes to sign-up, with the plan kept, as it can't buy one. Sign-up
  and sign-in name the plan ("then checkout for Pro, billed yearly"), or, when `sold` leaves a
  card's plan out, say Billing comes next and payments aren't connected. A paywall's plan
  always says checkout: it goes back to its page, not to Billing (`AuthIntent.from`). On
  arrival Billing takes `plan` out of the address (so Back from Stripe doesn't open it again).
  It opens that checkout at that period by itself only when this tab's own flow asked: the
  card's button and onboarding's workspace step leave a mark in `sessionStorage`
  (`markCheckout`, used once and good for an hour, `takeCheckoutMark`), and only where its
  own card would (`checkoutBlocker`: not the read-only demo account, billing on, an owner or
  admin, no open subscription, no prepaid term covering it, the price sold). A link from an
  email or a bookmark, with no mark, gets "You picked Pro, billed yearly. Checkout opens when
  you're ready." and a button, "Continue to checkout: Pro, billed yearly, for Acme", so nobody
  is sent to Stripe unasked or for a workspace they didn't see. Where it can't, it shows the
  plans at that period with "You picked Pro, billed yearly." and why: the demo account is
  read-only, payments not connected, already on the plan, only owners and admins, Manage
  billing for a change, or not sold that way. It never swaps in the other period.
- **The demo's plans are samples.** The starter is free and its code is on GitHub (DECISIONS,
  2026-12-07), so on its own demo the £0, £15 and £8-a-seat plans show how a buyer's product
  bills, and the app says so. What marks the demo is `DEMO_EMAIL` being set on the server (its
  shared read-only login): the server puts the note on Checkout itself, and tells the web app
  with `samples: true` on `GET /api/billing/plans`. With it sign-up reads "Create your account
  to try Pro" with "Sample plan: this is how your customers would subscribe."
  (`samplePlanNote`, `packages/contracts/src/starter-demo.ts`) before the rest, sign-in says
  "Pro, a sample plan", onboarding's workspace step leads with the note, Billing's Plans panel
  says "Sample plans: …" (`samplePlansNote`), the dashboard offers the starter's code, and
  Stripe Checkout shows the note above its pay button (the gateway's `note`, sent as
  `custom_text.submit`). A buyer's own product leaves `DEMO_EMAIL` unset, so it's off by
  default: the words are "Create your account to start Pro" and Checkout is Stripe's own.
- **What's stored.** The webhook writes the plan item's price as it came: `price_interval`,
  `price_interval_count`, `price_amount` and `price_currency` on `subscriptions`. The summary's
  `subscription.interval` is `billedInterval`: that, or on a row no event has written since,
  which of the plan's lists its price is in. Billing's status says "Paid yearly." The demo's
  sample subscriptions have none and fall back to the lists.
- **Metered prices on a yearly subscription.** Stripe Checkout can't put a monthly metered
  price on a yearly subscription, so a yearly checkout sends none. When the webhook writes a
  live yearly subscription on a plan with `STRIPE_USAGE_PRICE_<PLAN>` that lacks them, it asks
  Stripe after the commit to add them (`addYearlyUsagePrices`, `BillingGateway.addPrices`, key
  `usage-prices-<subscription>-<prices>`), and again on its next event until they're there.
- **Switch to yearly.** `POST .../billing/yearly` (`switchToYearly`), for owners and admins.
  Only a subscription `switchable` allows: active or trialing, not set to end, no payment
  failing, monthly, on a plan with a yearly price, and on a per-seat plan paying its per-seat
  price (an older flat Team price counts no seats, and the per-seat year would bill every
  member); anything else is a 409 that says why, and the demo's sample customer is refused. `BillingGateway.switchPrice` reads the subscription from
  Stripe and does nothing when it's already on the yearly price. A trial moves to the yearly
  price with no proration and keeps its trial. A paying month starts the year now
  (`billing_cycle_anchor: now`, `always_invoice`, `error_if_incomplete`): Stripe takes the
  unused part of the month off the first yearly invoice and charges the rest at once, or a
  declined card is a 402 and nothing changes. The idempotency key is per ten seconds, so a
  double request is one switch and a try after updating the card isn't Stripe replaying its
  decline.
  It sends `billing.yearly_switch_requested` and writes nothing: Billing says "Switching to
  yearly" (`?switch=yearly`) and polls until the webhook has written the yearly price.
- **What Billing shows owners.** The summary's `yearly`, for owners and admins of a subscription
  that can switch: Stripe's monthly and yearly amounts (`planPrice`), the seats, the saving and
  the standing offer. It's null when Stripe's two prices aren't one month and one year in one
  currency, or Stripe can't say right now.
- **The yearly offer.** `billing.yearly.sweep()` runs hourly from `index.ts`. It takes active
  monthly subscriptions renewing within `yearlyOfferDays` (7), on a plan sold yearly, not set
  to end, no payment failing, not a per-seat plan's older flat price, not the demo's samples,
  with no offer made in the last
  `yearlyOfferGapDays` (365), soonest renewal first, 100 an hour, and inserts a
  `billing_yearly_offers` row per renewal (unique, so once across instances). Each owner gets a
  `notice` email once, when email is set up ("Pay yearly for Pro and save 16%", key
  `yearly-offer-<offer>-<owner>`); a failed email isn't sent again. Billing shows the offer
  until the renewal or **Not now** (`POST .../billing/yearly-offers/{offerId}/dismiss`). The
  offers aren't subscription state.
- **Usage** allowances stay monthly: on a yearly price `usagePeriod` counts the term a month at a
  time from its start (`monthOfTerm`), the last month running to the term's end.
- **Gifts** are priced from the plan's monthly price only; a yearly price is never divided down,
  and a plan sold only yearly can't be given.
- **Affiliates** earn on what's paid within the commission months from the first payment, so a
  switch-to-yearly invoice inside them earns its share and a yearly renewal after them doesn't.
- **Seats on a yearly price.** A seat added is invoiced at once, prorated for the rest of the
  year (`always_invoice`), so it's paid even if they cancel before the renewal; a seat taken
  off is credited on the next invoice.
- **Known limits.** A Stripe account still on classic billing mode may
  refuse a monthly metered price on a yearly subscription; the webhook's request then fails and
  is logged (asked again under a new key the next hour), and Switch to yearly on a subscription
  with a monthly metered item fails the same way, as a Stripe error. Admin → Analytics →
  Revenue counts a yearly subscription as a twelfth of its price a month in MRR (PRD 127).

**Switched on or off.** `missingBillingSettings` checks `STRIPE_SECRET_KEY` and
`STRIPE_WEBHOOK_SECRET`. Without both, the summary says `enabled: false`, checkout, portal,
invoices and the webhook answer 503, and the server logs which keys are missing. Stored plans
still resolve, so losing the keys doesn't drop paying organisations to Free.

**Routes** (`modules/billing/routes.ts`, all in the OpenAPI document):

| Route | Who | What |
| --- | --- | --- |
| `GET /api/organizations/{organizationId}/billing` | any member | plan, entitlements, subscription, `canManage`, `purchasable`, `seats` |
| `POST .../billing/checkout` `{ plan, interval?, language? }` | owner, admin | a Stripe Checkout URL for the plan's monthly or yearly price; 409 if a subscription is open |
| `POST .../billing/yearly` | owner, admin | 202: Switch to yearly asked of Stripe; 402 when the card is declined; 409 when the subscription can't switch |
| `POST .../billing/yearly-offers/{offerId}/dismiss` | owner, admin | 204: Billing stops showing the yearly offer; 404 for another organisation's |
| `POST .../billing/portal` `{ returnPath?, flow? }` | owner, admin | a Customer Portal URL; 409 with no Stripe customer yet. Optional (PRD 101): `returnPath`, a site page to come back to instead of the Billing tab, and `flow: "cancel"`, Stripe's cancel step for the open subscription (409 with none, or one already ending). [Members' home](members-home) uses both |
| `GET .../billing/invoices` | owner, admin | recent invoices from Stripe |
| `GET .../billing/tax-profile` | owner, admin | organisation B2B legal name, VAT/GST ID, address and Stripe tax flags (PRD 168) |
| `PUT .../billing/tax-profile` | owner, admin | save organisation B2B legal name, VAT/GST ID and address, syncing to Stripe if a customer exists |
| `POST /api/billing/webhook` | Stripe | signed events |

Non-members get 403; signed-out requests get 401.

**Checkout** (`startCheckout` in `service.ts`) reuses or creates the organisation's Stripe
customer (stored in `billing_customers`), then creates a subscription Checkout Session with
`organizationId`, `userId` and `plan` in its metadata. It returns to
`/organisation/billing?organisationId=<id>&checkout=success` or `&checkout=cancelled`, which
makes that organisation the active one again if the buyer switched meanwhile (PRD 90). After
success the page polls every 2 seconds for up to a minute until the webhook has recorded the
plan.

Checkout opens in the visitor's language (PRD 54). The language of the last translated site
page a visitor read (`siteLanguage` in the UI store; a default-language page clears it) goes with
the checkout request as `language`; `stripeLocale` maps it to a Stripe locale (`fr`, `pt-BR`, ...) and the gateway passes
it as the session's `locale`. With no language, or one Stripe doesn't know, the locale is `auto`
and Stripe follows the browser. The Customer Portal isn't localised.

**B2B Stripe Tax & VAT/GST ID collection** (PRD 168, Part B). `STRIPE_AUTOMATIC_TAX` (default
`false`, so test accounts without Stripe Tax stay working) turns on `automatic_tax: { enabled: true }`
on subscription Checkout, and `STRIPE_TAX_ID_COLLECTION` (default `true`) turns on
`tax_id_collection: { enabled: true }`. Whenever either is on, Checkout also passes
`customer_update: { name: "auto", address: "auto" }` so Stripe can store the billing name and
address. Owners and admins can save their company's legal name, VAT/GST/Tax ID (`eu_vat`,
`gb_vat`, `us_ein`, `au_abn`, `ca_gst_hst`, `other`), two-letter ISO billing country and billing
address in **Tax & VAT details** on Organisation → Billing (`billing_tax_profiles`, keyed by
`organization_id` so it works before any Stripe customer exists). When the workspace already has
a non-sample Stripe customer, saving also best-effort syncs those details to Stripe via
`BillingGateway.syncCustomerTax`.

**Checkout from a paywall** (PRD 94; see the site editor page). A members-only page's paywall
calls `POST /api/site/paywall-checkout` `{ plan, interval?, paywall, path, device?, source?, language? }`
(signed in, rate-limited; `paywall` is null for the plain fallback, credited as `default`).
`modules/paywalls` picks the organisation the visitor owns or administers that has no open
subscription, their active one first (`payer`, also `GET /api/site/paywall-payer`), else answers
409 with `NO_WORKSPACE` or `ALREADY_SUBSCRIBED`, and calls the same `startCheckout` with a fourth
argument, `from: { path, metadata }`. The session then returns to the page itself with
`?paywall=done` or `?paywall=cancelled` instead of the billing page, and carries `paywall`,
`paywallPath`, `paywallDevice` and `paywallSource` (`paywallMetadataKeys` in
`packages/contracts/src/paywalls.ts`) next to the usual metadata, on the session and its
subscription. A checkout started on a course's page or one of its lessons, with or without a
`/<lang>/` prefix, also carries the course's id as `paywallCourse` (`courseIdAt` in
`modules/paywalls/attribution.ts`, read on the server; PRD 135), so the course keeps the
subscription whatever its address becomes. `path` must be a page of the site (`/` and no `//`), so it can't send the buyer
anywhere else. Nothing opens from the browser: back on the page, it asks
`GET /api/site/page-access` until the webhook has written the subscription.

Who passes a members-only rule is read from the same table: `plansOf` in
`modules/paywalls/access.ts` takes every organisation the visitor belongs to and its plan by
`planOfSubscriptions`, so `entitledStatuses` (`active`, `trialing`, `past_due`) decide access to
pages as they do entitlements. A running prepaid term from a store bundle raises that plan
(`runningGrants` and `withGrant` in `plan-grants.ts`), so three months of Pro open Pro's pages,
courses and newsletter posts as a Pro subscription does; the newsletter's `viewersByEmail`
reads plans the same way.

**The webhook is the only writer of subscription state.** `receiveWebhook` verifies the
signature on the raw body with the Stripe SDK. `applyStripeEvent` in `webhook.ts` then runs one
transaction: it inserts the event id into `billing_events` and stops if it was already there
(the response says `duplicate: true`). Subscription upserts skip events older than the stored
`stripe_event_at`, so out-of-order delivery can't roll a subscription back. If anything throws,
nothing is recorded, the webhook answers 500 and Stripe retries.

| Stripe event | Effect |
| --- | --- |
| `checkout.session.completed` | a gift (`metadata.giftId`, payment mode): `applyGiftSession` marks it paid and nothing else runs; a store order (`metadata.storeOrderId`): run `storeSession`, which marks it paid (one a paywall's Buy started also sends `paywall_converted` with plan `product` and its `sale`); a store order in subscription mode (a bundle that starts a plan, PRD 93 part D2) is paid with its first invoice's payment, looked up before the transaction (`findPaymentForInvoice`), and also runs the subscription path below; otherwise `billing.subscribed` analytics |
| `checkout.session.async_payment_succeeded`, `.async_payment_failed`, `.expired` | a gift's: `applyGiftSession` (paid, failed, expired); else run `storeSession` for a store order (paid, failed, expired) |
| `payment_intent.succeeded`, `.canceled` | only a store order's manual-capture payment (`metadata.storeOrderId`, an event ticket that needs the host's yes, PRD 147 part B2b): its Checkout Session is read back with `sessionForPayment` and `storeSession` runs as `async_payment_succeeded` (charged on a yes) or `async_payment_failed` (released); anything else is ignored |
| `customer.subscription.created`, `.updated` | upsert `subscriptions`, with the plan item's `quantity` and its price's interval, interval count, amount and currency (PRD 125), and the portal's cancellation reason (`cancellation_feedback`, PRD 127); when the status, plan, price or quantity changed, one `subscription_changes` row with before and after; a live yearly one missing its plan's metered prices gets them asked of Stripe after the commit; a creation whose metadata names a `paywall` also sends one `paywall_converted` (plan, page, device, source, monthly amount, trial, the Stripe subscription's id as `subscription`, and the course as `course` when its metadata names one) |
| `customer.subscription.deleted` | upsert (with its `subscription_changes` row and the cancellation reason), `billing.cancelled` analytics |
| `invoice.paid` | clear `payment_failed_at`, run `invoicePaid` listeners |
| `invoice.payment_failed` | set `payment_failed_at`, `billing.payment_failed` analytics |
| `charge.refunded` | run `invoiceRefunded` listeners (`reason: "refund"`); a charge with no invoice runs `storeRefunded` by its payment intent, and `applyGiftRefund`, which takes a gift paid by it back once it's refunded in full, and one with an invoice runs it too (with the invoice), which a store order paid by that invoice picks up and any other ignores |
| `charge.dispute.closed` | if lost, run `invoiceRefunded` listeners (`reason: "chargeback"`), and `storeRefunded` for a store charge, as for `charge.refunded`; a gift's charge takes the gift back |

The server's Stripe SDK uses API version `2026-10-28.endive`; a hosted endpoint should use it
and send exactly the events above.

**The change record** (PRD 127). `subscriptions` holds only a subscription's latest state, so
`syncSubscription` also keeps what each event changed, for MRR by month: it reads the row the
event is about to overwrite (locked, `for update`), upserts, and when the status, plan, price
amount, interval, interval count, quantity or currency differ (or there was no row), `recordChange`
inserts one `subscription_changes` row: the event id (its key, so a row per event at most), the
subscription, the organisation, the event's time, when the subscription was first seen, the
seven fields before (null for the first event heard) and after, and four dates off the
overwritten row (`previous_ended_at`, `previous_event_at`, `previous_payment_failed_at`,
`previous_period_end`), which say when a subscription older than the record stopped paying. An event the stale-event
guard drops records nothing. The insert runs in a savepoint and never throws: if it fails, a
warning is logged and the subscription is still written. The table has no foreign keys, so the history outlives a deleted
organisation, and one index, on `(at, recorded_at)`, the order its reader takes it in. Because
the insert can fail without failing the event, the reader trusts the `subscriptions` row over
the last change when they differ. `cancellation_feedback` on `subscriptions` is `cancellation_details.feedback`,
the reason picked in the Customer Portal's cancel form (too_expensive, unused and the rest);
the typed comment isn't stored. Only [Analytics](analytics) → Revenue reads either.

**Invoice listeners** (`modules/billing/hooks.ts`) let other modules react to money.
`BillingHooks` has `invoicePaid` (gets `InvoicePaid`: organisation, subscription, plan,
`amountPaid`, `tax`, currency, billing reason, paid time, and the Stripe promotion code ids the
invoice used, `promotionCodes`) and `invoiceRefunded` (gets
`InvoiceRefunded`; `organizationId` is null if the organisation was deleted). A subscription's
first invoice that a store bundle shared (PRD 93, part D2) carries `storeOneTime` on
`InvoicePaid`: the bundle's part of `amountPaid − tax` (`storeOneTimeOf`, from
`storeOneTime` in the subscription's metadata), which the affiliate listener takes off so only
the plan's share earns. Listeners run
inside the webhook transaction with a `tx` and a `context.afterCommit(task)` for side effects.
A listener that throws rolls the whole event back. `combineHooks` joins several modules' sets;
`apps/server/src/index.ts` (and `app.ts`) passes `combineHooks(experiments.hooks, …)` to
`createBilling`, with the store's order writer (`storeOrderHooks`) near the end, then
`affiliates.hooks` and `affiliates.orderHooks` (commissions on courses sold alone, PRD 99 part
C1, which read the order the writer has just marked paid or refunded) last. The affiliate
listeners go last because a capped commission takes a lock per affiliate (PRD 138), which must
be the last lock a webhook takes, or a course sale and an invoice for one buyer can deadlock
(see the affiliates page). The affiliate and experiment listeners wrap their work in a savepoint
and never throw, so billing still commits if they fail, except that the affiliate listeners
rethrow a deadlock or serialization failure, so the event fails and Stripe retries it instead
of a commission being lost. The experiments listener marks the subscribe goal and, for revenue bandits
(PRD 53), copies the first paid invoice's `amountPaid − tax` and currency onto the members'
test assignments; its `invoiceRefunded` listener takes refunds and lost chargebacks back out of
that revenue (PRD 62). It never writes billing state. The app's events (PRD 105, `appEvents.hooks`)
raise `invoice.paid`, `payment.first`, `payment.failed` and, from `planChanged`,
`subscription.started`, `.changed` and `.cancelled` into the hooks outbox, in a savepoint, and
nudge the hooks worker after commit; see [Hooks and guards](hooks). The license keys'
listener (`licenses.hooks`, PRD 150 part B, before `appEvents.hooks`) gives a workspace its
key when `planChanged` moves it onto a plan an admin ticked for keys, and raises
`license.revoked` when it moves off one (`license.reinstated` when a stopped key works again);
it share-locks the plans' `license_plans` rows first. A trial gets its key straight away. A plan's key reads the subscription's status and dates
live and never writes them (see [License keys](licenses)). When Stripe sends an invoice's discounts as bare ids, the service fetches
the invoice once with discounts expanded (`BillingGateway.invoicePromotionCodes`) before opening
the transaction; affiliate coupon codes use it (see the affiliates page).

**Plans from the store** (PRD 93, part D2). A store bundle's plan item is one of two kinds:

- **N months of the plan**: when the order is paid, the store's order writer calls `grantPlan`
  (`billing/plan-grants.ts`) in the webhook's transaction. It writes a `plan_grants` row for the
  workspace (unique per order line, so a redelivery grants nothing more), starting when that
  workspace's last running term of the plan ends, or now. `organizationSubscriptions` puts the
  best running term on top of the subscription's plan (`runningGrants`, `withGrant`), so
  entitlements, paywall access and seats follow it, and it simply ends on its date. A refund,
  a lost chargeback or a cancel revokes it (`revokePlanGrants`, `revoked_at`), and the terms
  queued behind it move up (`rechain`): each that hadn't started begins when the one before it
  ends, or now, and lasts its months again, so the workspace has no gap. Grants and revokes of
  one workspace's plan take a transaction-scoped advisory lock first (`lockChain`), so two paid
  webhooks at once queue one after the other instead of overlapping. `plan_grants` has a CHECK
  that a term ends after it starts. A workspace with an open subscription can't buy one (409
  `ALREADY_SUBSCRIBED`).
- **Never paid twice.** While a prepaid term runs, the workspace can't subscribe to its plan or
  any plan before it, from billing's checkout (`startCheckout`) or from a bundle that starts
  one (`storeSubscription`): both answer 409 `PREPAID`, "Pro is prepaid until 2 Mar 2027.
  Subscribe to Pro once it ends, or choose a higher plan." (`refusePrepaid`, `prepaidMessage`).
  A higher plan is allowed. The billing page shows that line instead of the plan's button, and
  members' home leaves covered plans out of its upgrades. The one exception is the term's last
  `prepaidRenewDays` (7): then billing's checkout for a plan the term covers is allowed, with
  Stripe's first payment put off to the term's end (`deferredBillingStart`: `trial_end` at
  the end, or 48 hours away if that's sooner, Stripe's minimum) and no trial, so nothing is
  paid twice and there's no gap. The term is the one covering the plan that ends last
  (`coveringGrant`), not the highest plan's: a Team term ending before a Pro one doesn't bring
  a Pro subscription's first payment forward. `summary.prepaid.renewable` says so, and the Billing tab
  shows "Keep Pro after 4 Mar 2027" in Current plan.
- **Starts the subscription**: the store's checkout asks billing for the workspace's customer
  and the plan's price (`storeSubscription`: `ensureCustomer`, and `startingSeats`, which is
  one for a flat plan and the workspace's member count for a per-seat one, as billing's own
  checkout charges) and opens Stripe's
  subscription mode with the bundle on the first invoice, no trial (the once-per-buyer trial
  stays unused) and no coupon. The subscription's metadata names the workspace, the plan, the
  order (`storeOrderId`) and the bundle's part (`storeOneTime`). The subscription itself is
  written by `customer.subscription.created` like any other, with `subscriptions.store_order_id`.
  When the order is refunded in full, lost to a chargeback or cancelled, the store asks Stripe
  (`StoreCheckoutGateway.cancelSubscription`, idempotency key
  `store-subscription-cancel-<id>`) to cancel it at once, after the webhook's commit;
  `customer.subscription.deleted` records the end. It never writes `subscriptions` itself.

**Subscriptions moved from elsewhere** (`claims.ts`, PRD 100 part C3). A newsletter's paid
subscribers on Substack, Ghost or beehiiv already pay through the creator's own Stripe
account; the newsletter import names their customers, and `createBilling` returns `claims`:

- `match(people)` reads Stripe (`BillingGateway.liveSubscriptions`: per customer, eight at a
  time, or one pass over the account's live subscriptions past 50 customers) and says, per
  customer, whether its one paying subscription moves (its plan from `planForPrice`, so an old
  price must be in `STRIPE_PRICE_<PLAN>` after a comma) or why not. It writes nothing;
- `record(rows)` keeps each that moves as a `subscription_claims` row, keyed by the Stripe
  subscription id (once), `waiting` for its address;
- a claim is taken when an account with that address is verified and manages a workspace a
  plan checkout would bill (`payingWorkspace`, with no prepaid term giving the plan and no
  other Stripe customer): one
  conditional update marks it `requested`, then the server asks Stripe
  (`claimSubscription`, idempotency key `claim-<subscription>-<workspace>`) to set
  `organizationId`, `userId` and `movedFrom` in the subscription's metadata. The
  `customer.subscription.updated` that follows goes through the webhook like any other: the
  metadata's workspace links the customer in `billing_customers` and the subscription is
  written. `PlanChanged` carries `moved: true` for its first event, so the newsletter's paid
  welcome isn't sent. A refusal is `failed`, asked again after 15 minutes, doubling, eight
  times at most;
- accounts are tried when one is created verified (a Google or GitHub sign-up) or verifies an
  address (Better Auth's `afterEmailVerification`, for a sign-up's or a changed address), when
  a workspace is made (`afterCreateOrganization`), after an import (`attachSource`, its people
  who manage a workspace, 50 at a time) and every 15 minutes (`sweep`, in `index.ts`, the
  same, never-tried first). None of them throws;
- for 15 minutes after asking, until the webhook writes it, checkout and a bundle's
  subscription for that workspace answer 409 `MOVING` (`refuseMoving`), so nobody pays twice;
- `counts(source)` gives linked (a `subscriptions` row with the claim's id), moving, waiting
  and failed, for the import page.

Nothing here writes `subscriptions` or `billing_customers` or charges anyone.

**Gift memberships** (PRD 121, `billing/gifts.ts`, terms in
`packages/contracts/src/gifts.ts`). A gift is a prepaid term (as above) bought by one person
for another:

- **What can be given**: every paid flat plan (`giftPlanIds`); a per-seat plan's price is a
  seat's, and a gift goes to a whole workspace. Terms are 1, 3, 6 or 12 months
  (`giftMonths`), priced from the plan's monthly Stripe price (`BillingGateway.planPrice`,
  cached per price): the first price in the plan's list that bills every month, times the
  months (`giftAmount`). A yearly price is never divided down, so a plan with no monthly price
  isn't given. `GET /api/gifts/offers` lists them; `enabled` is false while billing is
  switched off or no plan's price is set, and `emails` says whether the site can send email.
- **Buying**: `POST /api/gifts/checkout` (signed in) writes a `gifts` row, `pending`, with the
  recipient's address and name, how it's signed (`fromName`), a message (500 characters) and
  when to send it (now, or a day up to `giftSendAheadDays` ahead), then opens Stripe Checkout
  in payment mode for that amount with `giftId` in its metadata (`createGiftCheckout`). It
  comes back to `/gifts?gift=<id>`, or to `/gift?plan&months` if they leave. Without Stripe
  keys it answers 503 and the page says gifts aren't on sale.
- **Paid only by the webhook**: `checkout.session.completed` (paid) or
  `async_payment_succeeded` for a session with `giftId` marks it `paid` with the amount, the
  currency, the payment intent and the buyer's address (`applyGiftSession`), in the webhook's
  transaction and once (only from `pending`); `async_payment_failed` and `expired` mark it
  `failed` or `expired`. A full refund (`charge.refunded` with `refunded`) or a lost chargeback
  marks it `refunded` and, if it was redeemed, revokes its term (`applyGiftRefund`,
  `revokeGiftGrant`); a partial refund leaves it. The refund finds the gift by the `giftId`
  Stripe copies from the PaymentIntent's metadata onto its charge, whatever the gift's state,
  so a refund delivered before the payment's `completed` event still takes it back and the late
  event (which only moves a `pending` gift) changes nothing; a dispute naming its charge by id
  is matched by the payment intent a paid gift saved. The giver's `/gifts` lists a gift still
  waiting for its payment for 14 days (a bank debit stays processing for days).
- **Sending**: `sendDue` (every minute from `index.ts`, and straight after the webhook marks
  one paid) claims paid gifts whose day has come (`FOR UPDATE SKIP LOCKED`, held ten minutes),
  sends the `gift` email through the email provider (PRD 116, idempotency key
  `gift-email-<id>`) and sets `sent_at`; a failure waits and tries again, eight times at most.
  Without an email provider nothing is sent: the giver's `/gifts` shows each paid gift's link
  to pass on, and the link is the whole gift.
- **The link**: `${APP_ORIGIN}/gift/<id>.<signature>`, signed with `BETTER_AUTH_SECRET`
  (`signatureOf(…, "gift", id)`), so it can't be guessed from an id; there's nothing else to
  type. `GET /api/gifts/redeem/{token}` shows who it's from, their message and whether it's
  ready, redeemed or refunded, with no address in it; anything else is 404. Signed in and
  ready, it lists the workspaces the viewer owns or administers (`managedWorkspaces`: the
  active one first, each with whether it has an open subscription). Request logs and analytics
  record the path as `/gift/:token` and `/api/gifts/redeem/:token`.
- **Redeeming**: the page names the workspace before the button, with a choice for someone who
  runs more than one. `POST /api/gifts/redeem` (signed in) takes the chosen `organizationId`
  and checks it again: one they own or administer (else 403) with no open subscription (else
  409 `ALREADY_SUBSCRIBED`). Without one it takes the only such workspace, and answers 409
  `CHOOSE_WORKSPACE` when there's more than one. Then, in one transaction with the gift's row
  locked, it writes a
  `plan_grants` row (`grantGift`: `gift_id` set, no order) starting when that workspace's last
  running term of the plan ends, or now, under the same `lockChain`. No workspace answers 409
  `NO_WORKSPACE` (the page sends them to name one and come back); when each one they manage
  already pays, 409 `ALREADY_SUBSCRIBED`; someone else's redemption 409 `GIFT_REDEEMED`, a refunded gift 409
  `GIFT_REFUNDED`. The same person again gets where it went.
- **Leftover overlap**: a plan checkout opened before a redemption and completed after it
  still subscribes the workspace, so the gift's term then runs beside a subscription. Checking
  for an open subscription narrows this but can't close it: the subscription's webhook comes
  later. Refund the gift in that case.
- **Near the end**: `remindEnding` (every minute) emails whoever redeemed it, once
  (`reminded_at`, idempotency key `gift-reminder-<id>`), when the workspace's last term of the
  plan ends within `giftReminderDays` (7) and it has no open subscription, linking to Billing,
  where "Keep Pro after …" subscribes with billing deferred to the term's end (above).
- **No commission**: a gift's payment has no invoice, so no invoice listener runs and no
  affiliate earns on it. If the recipient later subscribes, those invoices earn as any do.
- **Admin → Gifts** (`GET /api/admin/gifts`, `adminList`): paid gifts, newest first, with how
  many were sold, redeemed, are waiting and were refunded, and each one's buyer, recipient,
  workspace and term end. The read-only demo sees it with people masked and search limited to
  sample rows (`privacyOf`).

**Web**: the Billing tab of organisation settings, `/organisation/billing`
(`features/billing/page.tsx`, PRD 90), shows the active organisation's plan, plan cards, Manage
billing, invoices and alerts. Owners and admins see the tab and the sidebar's Billing; the
settings header shows everyone the plan. Owners and admins also see Seats
(`seatStatus` in `copy.ts`): seats used against the limit with a meter, open invitations, on a
per-seat plan the paid count Stripe confirmed, a line while a change is on its way to
Stripe, and a line when one failed (on any plan) or billing gave up retrying. The Members tab
counts the seats left before sending and holds back invitations that wouldn't fit; a refused
invitation is listed with its message and an "Add seats" link to Billing. Every member sees
Usage (`usageStatus` in `copy.ts`): per meter, used against included with a meter (amber from
80%), the warning, what's included and the overage price, the overage so far, the projection
and when the count starts again. `PaymentBanner` (`banner.tsx`) shows owners and
admins of the active organisation a failed-payment banner on other pages, or else, once a
meter passes 80%, a usage banner linking to Billing (`usageAlert`).

## Where it lives

- `packages/contracts/src/billing.ts`: plans, entitlements, status rules, billing DTOs.
- `apps/server/src/modules/billing/service.ts`: `createBilling`; summary, checkout, portal,
  invoices, `receiveWebhook`, `entitlements(organizationId)`.
- `apps/server/src/modules/billing/webhook.ts`: `applyStripeEvent` and per-event handlers.
- `apps/server/src/modules/billing/hooks.ts`: `InvoicePaid`, `InvoiceRefunded`, `BillingHooks`, `combineHooks`.
- `apps/server/src/modules/billing/stripe.ts`: `BillingGateway`, the only code that calls the Stripe API.
- `apps/server/src/modules/billing/seats.ts`: `createSeats`; seat checks (`checkInvite`,
  `confirmInvite`), `memberChanged`, the seat summary, the checkout quantity and `reconcile`.
- `apps/server/src/modules/billing/usage.ts`: `createUsage`; `record`, the usage summary,
  `report` (the outbox and the warning emails) and `usagePeriod`.
- `apps/server/src/modules/billing/yearly.ts`: `switchable` and `createYearly` (`standing`,
  `dismiss`, the offers' `sweep` and their email).
- `apps/server/src/modules/billing/dunning.ts`: `createDunning` (PRD 165) — idempotent Day 0 / Day 3 / Day 7 failed-payment reminders queued inside the Stripe webhook transaction and auto-cancelled on `invoice.paid` or return to Free.
- `apps/server/src/modules/billing/retention.ts`: `createRetention` (PRD 165) — cancel-save exit survey, 1-month Stripe `pause_collection` offer, cancel portal handoff, and `GET /api/admin/subscriptions/retention`.
- `apps/server/src/modules/billing/wiring.ts`: `createWiredBilling` and `buildBillingHooks` (PRD 163), the canonical hook composition shared by `index.ts` and `app.ts`.
- `apps/web/src/features/billing/banner.tsx` & `cancel-save-dialog.tsx`: app-wide payment banner with 1-click `payment_method_update` portal CTA and 2-step cancel-or-pause dialog.
- `apps/server/src/modules/billing/config.ts`: `missingBillingSettings`, `planPrices`,
  `checkoutPrice`, `planIntervals`, `priceIdsOf`, `billedInterval`, `usagePrices`,
  `planForPrice`, `priceRole`, `planItem`.
- `apps/server/src/modules/billing/queries.ts`: `organizationSubscriptions`, and
  `payingWorkspace` (the workspace a plan checkout bills; `fits` passes over more).
- `apps/server/src/modules/billing/claims.ts`: `createClaims`; subscriptions moved from a
  newsletter platform (`match`, `record`, `attachFor`, `attachSource`, `sweep`, `moving`,
  `counts`).
- `apps/server/src/modules/billing/plan-grants.ts`: prepaid terms from store bundles and gifts
  (`grantPlan`, `grantGift`, `revokePlanGrants`, `revokeGiftGrant`, `runningGrants`,
  `withGrant`, `lineGrants`).
- `apps/server/src/modules/billing/gifts.ts`: `createGifts` (offers, checkout, the giver's
  list, the link, `redeem`, `sendDue`, `remindEnding`, `adminList`) and the webhook's
  `applyGiftSession` and `applyGiftRefund`; `gift-routes.ts`: their routes.
- `packages/contracts/src/gifts.ts`: the terms, `giftAmount`, and the gift DTOs.
- `apps/server/src/modules/billing/routes.ts`: the routes above.
- `apps/server/src/modules/paywalls/attribution.ts`: `paywallConversion` and `monthlyAmount`, for the webhook's `paywall_converted`.
- `packages/db/src/schema/billing.ts`: `billing_customers`, `subscriptions`, `billing_events`,
  `seat_changes`, `plan_grants`, `gifts`, `usage_events`, `usage_periods`, `usage_alerts`,
  `subscription_claims`, `billing_yearly_offers`, `subscription_changes`.
- `apps/web/src/features/billing/`: `page.tsx`, `banner.tsx`, `copy.ts` (feature names, money), `queries.ts`, `search.ts`.
- `apps/web/src/features/gifts/`: `/gift` (`buy-page.tsx`), `/gifts` (`mine-page.tsx`,
  `status.ts`) and `/gift/$token` (`redeem-page.tsx`), in the store's frame; Admin → Gifts is
  `features/admin/gifts.tsx`. The pricing block's cards link a giftable plan to `/gift`.
- `apps/server/tests/fixtures/stripe/`: hand-written event fixtures.

## Change it

### Change a price

1. Create the new recurring price in Stripe.
2. Put its id first in `STRIPE_PRICE_PRO` (or `_TEAM`, or `_PRO_YEARLY` for a yearly price) and
   keep the old id after a comma, so
   current subscribers stay mapped to the plan. On a per-seat plan only the first id follows
   members: move subscribers on the old per-seat price to the new one in Stripe, or their seat
   count stops changing.
3. Update the `price` label (or `yearlyPrice`) in `plans` in `packages/contracts/src/billing.ts`.
4. Allow the new price in the Customer Portal settings in Stripe. Restart the server.

### Sell a plan yearly

1. In Stripe, create a yearly recurring price for the plan in the same currency as its monthly
   one (per unit on a per-seat plan), and allow it in the Customer Portal settings.
2. Set `STRIPE_PRICE_<PLAN>_YEARLY` to its id and restart. Checkout, the paywalls and Billing
   offer it; monthly subscribers can switch, and the offer goes out before their renewals.
3. Set the plan's `yearlyPrice` label in `plans` (`"£150 a year"`, `"£80 a seat a year"`), so
   the pricing page and paywalls show it and work out the saving. A plan is sold yearly only
   with both: `null` stops Yearly everywhere, the yearly price id unused (`checkoutPrice`),
   and a label without the price shows no Yearly on the site (`GET /api/billing/plans`).
4. A plan with metered prices needs nothing more: the webhook adds them to yearly subscriptions.

Admin → Setup's **Yearly prices** item is missing while a plan has a `yearlyPrice` label and
Stripe's key is set but the plan has no yearly price: Yearly would show, and checkout would
refuse it with "Pro isn't sold yearly".

### Add a plan

1. In `packages/contracts/src/billing.ts`, add the id to `planIds` (and `paidPlanIds` if paid)
   where it ranks: after every plan it includes, before every plan that includes it. Then an
   entry in `plans`.
2. In `apps/server/src/config/env.ts`, add `STRIPE_PRICE_<PLAN>: priceIds` and
   `STRIPE_PRICE_<PLAN>_YEARLY: priceIds`.
3. In `apps/server/src/modules/billing/config.ts`, add both to `planPrices` as
   `{ month, year }`.
4. Add the variable to `apps/server/.env.example`, `deploy/.env.example`,
   `deploy/compose.yaml`, `deploy/RAILWAY.md` and `turbo.json`.
5. Add a `more` line for it in `packages/contracts/src/site-template/pages/pricing.ts`, and
   update the plan wording in `site-template/home.ts`. Run `pnpm check-types`: `plans` and
   `PlanPrices` are typed by plan id, so a missing entry fails there.

### Add a paid newsletter plan ("Supporter")

A paid newsletter subscription is a plan like any other; the [Newsletter](newsletter) reads it
through post locks. To sell one called Supporter:

1. Follow "Add a plan" above with the id `supporter`. It gives less than Pro, so it ranks
   below it: `planIds` becomes `["free", "supporter", "pro", "team"]` and `paidPlanIds`
   `["supporter", "pro", "team"]` (Pro and Team must then read every Supporter post too). Add
   an entry in `plans` such as
   `{ id: "supporter", name: "Supporter", description: "Every post, in full.", pricing: "flat", price: "£5 a month", trialDays: 0, entitlements: { seats: 1, projects: 3, features: [] } }`, with at least Free's entitlements.
2. Create its monthly price in Stripe, set `STRIPE_PRICE_SUPPORTER` and add it to
   `planPrices`, the env files and `turbo.json` as that recipe says.
3. Lock each paid post with `{ "plans": ["supporter", "pro", "team"] }` (or `{ "paid": true }`,
   which lets every paid plan read), and put the paywall break where the free part ends.
   Locking to `["supporter"]` alone would shut Pro and Team out of a post a plan below them
   reads. The paywall's button opens Checkout for the plan.
4. Paid subscribers get the whole post by email and on the web; everyone else's copy stops at
   the break. Send to the paid segment for a members-only issue.

Stripe's webhook stays the only writer of the subscription, as for every plan.

### Make a plan per seat, or flat

1. In `packages/contracts/src/billing.ts`, set the plan's `pricing` and its `price` label
   (`"£8 a seat a month"`). For a per-seat plan, `entitlements.seats` is the cap; `null` lifts
   it.
2. In Stripe, give the plan a per-unit recurring price and allow quantity changes on it in the
   Customer Portal settings. Put its id **first** in `STRIPE_PRICE_<PLAN>`. Keep an old flat
   price after it if subscribers are still on it: they keep the plan and are never resized.
3. Subscribers on the per-seat price get the member count at the next member change or sweep.
   Subscribers on an old flat price stay as they are until you move them in Stripe.
4. Turning a per-seat plan flat: put its ids in a flat plan's list. The sweep sets any
   subscription left with more than one seat back to one.

### Set up usage in Stripe

In test mode first:

1. In Stripe, **Billing → Meters**, create a meter for each of `meters` with its `eventName`
   (`api_calls`), sum aggregation, and the customer mapping on `stripe_customer_id` (the
   default).
2. For each plan that pays as it goes, create a recurring **usage-based** price on that meter,
   graduated so the plan's `included` units are free: Team's first tier 0 to 100,000 at £0,
   then £0.0005 a call (a decimal unit amount). Same currency and interval as the plan's price.
   A capped plan (Pro) bills nothing for usage, so it needs no metered price; its meter events
   still reach Stripe.
3. Set `STRIPE_USAGE_PRICE_TEAM` (and `_PRO` if you gave Pro one) to those price ids and restart.
   New checkouts add them. Existing subscribers need the metered price added to their
   subscription in Stripe (or through the portal) before their usage is billed; until then
   Stripe holds their meter events but bills nothing.
4. Keep the allowances in `meters` and the Stripe tiers in step: the contracts decide what's
   refused and what Billing shows, Stripe what's charged.

### Add a meter

1. Add the id to `meterIds` and an entry to `meters` in `packages/contracts/src/billing.ts`:
   name, unit, `eventName`, and an allowance for every plan (`check-types` fails on a missing
   one).
2. Create its Stripe meter and a metered price per plan, and append each price id to the
   plan's `STRIPE_USAGE_PRICE_<PLAN>`.
3. Count it: `meterUsage("yourMeter")` on a route of your own, or
   `billing.recordUsage(organizationId, "yourMeter", quantity, key)` in a module, with a key
   that's the same when the same work is retried.

### Gate a feature on an entitlement

1. If it's a new feature, add it to `featureIds` and to the plans that get it, then label it in
   `featureNames` (`apps/web/src/features/billing/copy.ts`) and `featureLabels`
   (`site-template/pages/pricing.ts`).
2. On the server, get the `Billing` instance into your module and call
   `const e = await billing.entitlements(organizationId)`, then
   `if (!hasFeature(e, "auditLog")) throw new HTTPException(403, ...)`.
   For counts use `withinLimit(e, "projects", count)`.
3. In the web app, read `entitlements` from the billing summary query to hide or explain the
   feature. The server check is the one that counts.

## Rules

- Stripe's webhook is the only writer of `subscriptions`. Never set a plan from a request.
  A store bundle's prepaid term (`plan_grants`) is written only by the order writer inside the
  webhook's transaction; a subscription a bundle started is ended by asking Stripe, never by
  writing the row.
- A subscription moved from elsewhere is linked only by asking Stripe to name the workspace in
  its metadata, for an account that verified the address; the webhook writes it. Never insert
  its `subscriptions` or `billing_customers` row from a claim.
- Record the event id and its effects in one transaction; keep the stale-event guard.
- `subscription_changes` is written only by `recordChange` in the webhook, in that same
  transaction. Never backfill it, edit it or write it from a request: Revenue's history is only
  as true as it is. Don't store the cancellation comment, which is free text from a customer.
- Switch to yearly only asks Stripe; never write a subscription's price or interval from the
  request. The yearly offers are prompts, not subscription state.
- Listeners do side effects through `context.afterCommit`, and must not throw unless the whole
  event should retry.
- Tests never call Stripe. Use `BillingGateway` fakes, the fixtures and signed payloads.
- Member changes only request a seat quantity through the gateway. The quantity paid comes from
  the webhook; never write it from a member change.
- Without Stripe keys, seat changes are recorded and nothing is sent.
- Only the per-seat price's item, and a flat price's item going back to one seat, are ever
  resized. Never call Stripe inside a transaction or while holding a lock.
- Only owners and admins of an organisation change its billing; check it on the server.
- A paywall's checkout goes through `startCheckout` like any other; never open a page from the
  browser's return. Only the webhook's subscription opens it.
- Usage is counted before anything is sent: `recordUsage` never calls Stripe, and the reporter
  calls Stripe outside any transaction. Only the reporter sends meter events, each under its
  usage event's id.
- A client never picks the idempotency key `meterUsage` counts by. Pass a key of your own only
  from the server.
- A gift is paid, failed, expired or refunded only by the webhook. Its `plan_grants` row is
  written only when the person with its link redeems a gift the webhook marked paid, and
  revoked only by the webhook's refund or lost chargeback. Never mark one paid from Stripe's
  return.
- A gift's link is a secret: never put a gift's id alone where someone could redeem with it,
  and never show a recipient's address on the link's page.
- A Stripe customer id starting `sample_` is the demo seed's (PRD 85; see the admin panel page)
  and Stripe has never seen it: invoices come back empty and checkout and the portal are refused
  (409). Keep any new call that takes a customer id behind the same check.

## Check it

- `pnpm --filter @repo/server exec tsx --test tests/unit/billing.test.ts`: plan resolution,
  failed payments, settings and price mapping, and unsigned or wrongly signed webhooks.
- `TEST_DATABASE_URL=<migrated disposable db> pnpm --filter @repo/server test` adds
  `tests/integration/billing.test.ts`. It fakes `BillingGateway`, loads fixtures from
  `tests/fixtures/stripe` and signs them with HMAC-SHA256 (`t=<ts>,v1=<digest>`), then checks
  checkout (with the locale for a visitor's language), redelivery, failed payment,
  cancellation, stale events and member access. `tests/integration/seats.test.ts` covers the
  Free plan refusing an invitation, a per-seat Checkout's quantity, joining, leaving and
  removing members (each a request to the fake gateway), the webhook confirming the quantity,
  a same-second pair arriving reversed and the sweep putting it right, an add-on item, a failed
  request and the sweep's waits; a
  legacy flat Team price left alone, a flat price set back to one seat, backoff and giving up,
  `gaveUp`, a grandfathered invitation accepted, a simultaneous invitation cancelled by the
  confirm that ran first, invitations cancelled when the plan drops to Free, a capped Checkout;
  and keys unset with a gateway present (changes recorded, the gateway never called).
- `tests/integration/store-bundle-plans.test.ts` checks plans from the store against the fake
  gateways and signed fixtures: months granted once on the paid webhook, stacked, and revoked
  by a full refund, an admin's cancel and a lost chargeback, with the terms queued behind a
  revoked one moving up; no subscription (billing's or a bundle's) to a plan a running term
  gives, while a higher one is allowed; two grants racing for one workspace queuing one after
  the other, and the CHECK; a subscription checkout (the price, one seat, the metadata, no
  coupon), and Team's at a seat per member; paid by its first invoice, its commission on the
  plan's share only, a partial refund's clawback, and a full refund asking Stripe once to
  cancel it while the row stays as Stripe last said; a refund that arrives before the payment,
  and a delayed first payment that fails, each ending the subscription.
  `tests/unit/store-bundle-plans.test.ts` covers `planTermEnd`, `storeOneTimeOf` (by the
  invoice's lines, with tax in some prices and added to others), the subscription checkout's
  `customer_update` under Stripe Tax, `prepaidCovers` and the fair upgrade price.
- `tests/integration/gifts.test.ts` checks gifts against the fake gateway, a fake email sender
  and the signed `checkout.session.completed.gift` fixture: offers and their prices, each
  refusal (billing off, a per-seat plan, a date too far), pending until the webhook, paid once
  on a redelivery, sent on its day and retried after a failure, the link (no address in it, a
  tampered signature 404), `NO_WORKSPACE`, redeeming, again by the same person,
  `GIFT_REDEEMED`, a second gift stacking after the first, a partial refund doing nothing and a
  full one revoking the term and refusing it after, `PREPAID` before the last week, the reminder
  and a deferred checkout in it (waiting for the last covering term), a pending gift listed for
  14 days, `async_payment_succeeded`, a refund delivered before the paid event, two redemptions
  at once (one wins), choosing among workspaces (`CHOOSE_WORKSPACE`, 403, `ALREADY_SUBSCRIBED`),
  pricing from the monthly price only, a `plan_grants` row with no source refused, and Admin →
  Gifts' counts, with people masked for the demo.
  `tests/unit/gifts.test.ts` covers `giftAmount`, the giftable plans, the checkout input,
  `prepaidRenewable`, `deferredBillingStart` and the link's signature.
  `apps/web/tests/gift-status.test.ts`, the Keep button in `tests/billing.test.tsx`, and
  `apps/web/tests/e2e/gifts.spec.ts` (buying, the giver's list, redeeming, Admin → Gifts).
- `tests/integration/paywalls.test.ts` checks a paywall's checkout (the organisation, the return
  address, the metadata and the trial once per buyer, against the fake gateway), both 409s and
  the webhook's `paywall_converted`; `tests/unit/paywalls.test.ts` covers `monthlyAmount` and
  `paywallConversion` (the plan item, trials at no MRR, discounts).
- `tests/integration/newsletter-paid-moves.test.ts` checks subscriptions moved from a
  newsletter platform against a fake gateway and the signed
  `customer.subscription.updated.moved` fixture: each verdict before anything is written, the
  claims an import keeps, the metadata Stripe is asked for, checkout's `MOVING` meanwhile, the
  webhook writing the plan at the old price with `moved`, the counts, a retry once due and a
  later sign-up linked when they make a workspace.
- `tests/unit/billing.test.ts` also covers `priceRole`, `planItem`, the gateway finding the
  plan price's item among others, `priceParts` for a year, `yearlySaving`, `planYearlySaving`
  and `labelAmount`.
- `tests/integration/billing-yearly.test.ts` checks monthly or yearly against a fake gateway, a
  fake email sender and the signed `customer.subscription.updated.yearly` fixture:
  `GET /api/billing/plans` (Pro and Team sold, Pro yearly, and none with billing off),
  `checkoutPrices`, a yearly
  checkout (no metered prices) and a monthly one (with them), a plan
  not sold yearly refused, the webhook storing the interval and amount, `yearly` for owners
  only, the sweep making one offer and emailing it once, Not now (403, 404, 204), Switch to
  yearly (403, 402 with nothing changed, 202 with the gateway's arguments, no local write), the
  yearly webhook keeping the entitlements and asking for the metered prices, then 409 and no
  more offers. `tests/unit/usage.test.ts` covers a yearly term's months.
  `apps/web/tests/billing.test.tsx` ("monthly or yearly"), `tests/ssr-paywalls.test.tsx`, and
  the e2e `billing.spec.ts`, `plan-prices.spec.ts` and `paywalls.spec.ts` cover the page, the
  pricing block and the paywall, and the last three a site that has labels but no yearly price
  (monthly only).
- A pricing card's plan through sign-up: `apps/web/tests/plan-checkout.test.ts` (the address,
  `planCheckoutOf`, `checkoutBlocker` with the read-only demo account, `pickedPlan`, and the
  tab's mark: used once, the same plan and period, an hour, refused storage),
  `tests/auth-brand.test.ts` (sign-up and sign-in naming the plan, sold or not, and a paywall's
  plan keeping the checkout wording with nothing sold; `safeRedirect` refusing control
  characters) and the e2e `pricing-checkout.spec.ts`: Yearly signed out through sign-up and
  onboarding to the checkout request with `interval: "year"`, signed in straight there,
  without payments Billing with the plan picked and why, a link from elsewhere asking with
  the plan and workspace named, and the demo account sent to sign-up and never to checkout.
- The demo's sample plans: `tests/auth-brand.test.ts` ("on the starter's demo, a plan is a
  sample", and the buyer's own wording by default), `billing-yearly.test.ts` (`samples` and the
  gateway's `note` with `DEMO_EMAIL` set, neither without), `billing.test.ts` (no note without
  it), `tests/unit/languages.test.ts` (Checkout's `custom_text` with a note, none without), and
  the e2e `pricing-checkout.spec.ts` and `auth-brand.spec.ts` (the note on sign-up, onboarding
  and Billing, and none on a buyer's own product).
- `tests/unit/usage.test.ts`: the levels, overage cost, the message naming the plan that lifts
  a cap, `usagePeriod` (the subscription's, carried forward, the calendar month), the retry
  waits, a metered item never taken for the plan, the meter event sent to a fake Stripe client
  and checkout's metered line item. `tests/integration/usage.test.ts`, against fake gateways and
  signed fixtures: Checkout's metered price, counted once per key, the example route metered,
  the summary and projection, meter events reported and retried with backoff, the 80% and 100%
  emails once each, a 402 past Pro's cap naming Team with nothing stored, Team's overage and
  cost, twenty recordings racing for the last five units, keys unset (nothing capped, kept
  local) and the demo's sample customer kept local.
- `pnpm --filter @repo/server exec tsx --test tests/unit/languages.test.ts`: the gateway sends
  the locale to a fake Stripe client, or `auto`.
- `pnpm --filter @repo/web exec vitest run tests/billing.test.tsx` and
  `pnpm --filter @repo/web exec playwright test tests/e2e/billing.spec.ts` (Usage and the usage
  banner included).
- Against Stripe test mode: `stripe listen --forward-to localhost:4301/api/billing/webhook`,
  set the printed `whsec_` as `STRIPE_WEBHOOK_SECRET`, subscribe with a test card and watch the
  plan turn active.

## Credit wallet & prepaid top-up packs (PRD 169)

Organisations also have an atomic **credit wallet** (`credit_balances` and append-only `credit_ledger`)
defined in `packages/contracts/src/credits.ts` and served by `apps/server/src/modules/credits/`:

- **Plan allowances (`creditPlanAllowances`)**: Free includes 100 credits/month (granted idempotently
  on `monthly:free:YYYY-MM` when viewing summary), Pro includes 2,500 credits/month, and Team includes
  10,000 credits/month with rollover enabled. Paid renewals grant automatically inside Stripe's
  `invoice.paid` webhook listener (`invoice:<invoiceId>`).
- **Prepaid top-up packs (`creditTopUpPacks`)**: Three GBP packs (`pack_500`: 500 credits / £10,
  `pack_2500`: 2,500 credits / £40, `pack_10000`: 10,000 credits / £120) purchased via one-off
  Stripe Checkout (`mode: "payment"`, `metadata.kind = "credit_topup"`). Only Stripe's verified
  webhook (`checkout.session.completed` / `checkout.session.async_payment_succeeded` with
  `payment_status === "paid"`) fulfils the top-up idempotently on `stripe-topup:<session.id>`.
- **Concurrency & low-balance alerts**: All balance writes acquire a `SELECT ... FOR UPDATE` lock
  on `credit_balances` (backed by a SQL `CHECK (balance >= 0)` constraint) and deduplicate
  `idempotency_key` per organisation. Spending past the balance throws `402` with code
  `INSUFFICIENT_CREDITS` (plus `balance` and `required`). Dropping to or below `low_balance_threshold`
  sends a once-per-drop in-app notification to organisation owners until topped up again.
- **Surfaces**: **Organisation → Billing** renders the **Credits & Top-Ups** card (`CreditsBillingCard`
  passed through `BillingDetails`'s `creditsPanel` slot), and **Admin → Credits** (`/admin/credits`)
  lists circulating KPIs, workspace balances with audited manual adjustments (`credits.adjusted`),
  and the global ledger.
- **Buyer code**: Hooks, jobs, and agent tools get `ctx.credits` (`balance`, `spend`, `grant`, `refund`),
  and `/api/app/*` routes can use `requireCredits(amount, reason)` or `spendCredits(c, input)`.
- **Verification**: `tests/unit/credits.test.ts` covers contracts & formatting;
  `tests/integration/credits.test.ts` covers concurrent `spendCredits` races, idempotency, refunds,
  admin adjustments & audit logging (including read-only 403), signed Stripe top-up webhooks, and
  `/api/app/*` `requireCredits`.
