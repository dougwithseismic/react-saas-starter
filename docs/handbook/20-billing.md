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
  (a label only; Checkout shows the real amount), `trialDays` and `entitlements`.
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
  `isPerSeat`, `priceParts`, `roomierPlan` and `seatLimitMessage`.

The seat limit is enforced (see Seats below). The project limit and features are examples for
your app to apply.

The marketing site reads `plans` when a page renders, never a copy: pricing cards name their
plan and `{plan.team.price}`-style tokens fill in prices, limits and trials in page text (see
[Site editor](site-editor), "Plan prices and limits"). Change a plan here and the pricing page,
the FAQ (on pricing, features, partners and contact) and the pricing JSON-LD follow on the next deploy, with no page edit.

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
  `seats-<change id>`). No lock or connection waits on Stripe. One organisation's changes run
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

**Prices** are server config. `STRIPE_PRICE_PRO` and `STRIPE_PRICE_TEAM` hold comma-separated
Stripe price ids. Checkout offers the first; the rest still map existing subscribers to the
plan (`planForPrice` in `modules/billing/config.ts`). A plan with no price isn't offered. On a
per-seat plan only the first id is billed per seat (see Seats).

**Switched on or off.** `missingBillingSettings` checks `STRIPE_SECRET_KEY` and
`STRIPE_WEBHOOK_SECRET`. Without both, the summary says `enabled: false`, checkout, portal,
invoices and the webhook answer 503, and the server logs which keys are missing. Stored plans
still resolve, so losing the keys doesn't drop paying organisations to Free.

**Routes** (`modules/billing/routes.ts`, all in the OpenAPI document):

| Route | Who | What |
| --- | --- | --- |
| `GET /api/organizations/{organizationId}/billing` | any member | plan, entitlements, subscription, `canManage`, `purchasable`, `seats` |
| `POST .../billing/checkout` `{ plan, language? }` | owner, admin | a Stripe Checkout URL; 409 if a subscription is open |
| `POST .../billing/portal` `{ returnPath?, flow? }` | owner, admin | a Customer Portal URL; 409 with no Stripe customer yet. Optional (PRD 101): `returnPath`, a site page to come back to instead of the Billing tab, and `flow: "cancel"`, Stripe's cancel step for the open subscription (409 with none, or one already ending). [Members' home](members-home) uses both |
| `GET .../billing/invoices` | owner, admin | recent invoices from Stripe |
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

**Checkout from a paywall** (PRD 94; see the site editor page). A members-only page's paywall
calls `POST /api/site/paywall-checkout` `{ plan, paywall, path, device?, source?, language? }`
(signed in, rate-limited; `paywall` is null for the plain fallback, credited as `default`).
`modules/paywalls` picks the organisation the visitor owns or administers that has no open
subscription, their active one first (`payer`, also `GET /api/site/paywall-payer`), else answers
409 with `NO_WORKSPACE` or `ALREADY_SUBSCRIBED`, and calls the same `startCheckout` with a fourth
argument, `from: { path, metadata }`. The session then returns to the page itself with
`?paywall=done` or `?paywall=cancelled` instead of the billing page, and carries `paywall`,
`paywallPath`, `paywallDevice` and `paywallSource` (`paywallMetadataKeys` in
`packages/contracts/src/paywalls.ts`) next to the usual metadata, on the session and its
subscription. `path` must be a page of the site (`/` and no `//`), so it can't send the buyer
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
| `checkout.session.completed` | a store order (`metadata.storeOrderId`): run `storeSession`, which marks it paid; a store order in subscription mode (a bundle that starts a plan, PRD 93 part D2) is paid with its first invoice's payment, looked up before the transaction (`findPaymentForInvoice`), and also runs the subscription path below; otherwise `billing.subscribed` analytics |
| `checkout.session.async_payment_succeeded`, `.async_payment_failed`, `.expired` | run `storeSession` for a store order (paid, failed, expired) |
| `customer.subscription.created`, `.updated` | upsert `subscriptions`, with the plan item's `quantity`; a creation whose metadata names a `paywall` also sends one `paywall_converted` (plan, page, device, source, monthly amount) |
| `customer.subscription.deleted` | upsert, `billing.cancelled` analytics |
| `invoice.paid` | clear `payment_failed_at`, run `invoicePaid` listeners |
| `invoice.payment_failed` | set `payment_failed_at`, `billing.payment_failed` analytics |
| `charge.refunded` | run `invoiceRefunded` listeners (`reason: "refund"`); a charge with no invoice runs `storeRefunded` by its payment intent, and one with an invoice runs it too (with the invoice), which a store order paid by that invoice picks up and any other ignores |
| `charge.dispute.closed` | if lost, run `invoiceRefunded` listeners (`reason: "chargeback"`), and `storeRefunded` for a store charge, as for `charge.refunded` |

The server's Stripe SDK uses API version `2026-10-28.endive`; a hosted endpoint should use it
and send exactly the events above.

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
`apps/server/src/index.ts` passes `combineHooks(affiliates.hooks, experiments.hooks, …)` to
`createBilling`, with the store's order writer (`storeOrderHooks`) and then
`affiliates.orderHooks` (commissions on courses sold alone, PRD 99 part C1, which read the order
the writer has just marked paid or refunded) near the end. The affiliate and experiment listeners
wrap their work in a savepoint and never throw, so billing still commits if they fail. The experiments listener marks the subscribe goal and, for revenue bandits
(PRD 53), copies the first paid invoice's `amountPaid − tax` and currency onto the members'
test assignments; its `invoiceRefunded` listener takes refunds and lost chargebacks back out of
that revenue (PRD 62). It never writes billing state. The app's events (PRD 105, `appEvents.hooks`)
raise `invoice.paid`, `payment.first`, `payment.failed` and, from `planChanged`,
`subscription.started`, `.changed` and `.cancelled` into the hooks outbox, in a savepoint, and
nudge the hooks worker after commit; see [Hooks and guards](hooks). When Stripe sends an invoice's discounts as bare ids, the service fetches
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
  members' home leaves covered plans out of its upgrades.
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

**Web**: the Billing tab of organisation settings, `/organisation/billing`
(`features/billing/page.tsx`, PRD 90), shows the active organisation's plan, plan cards, Manage
billing, invoices and alerts. Owners and admins see the tab and the sidebar's Billing; the
settings header shows everyone the plan. Owners and admins also see Seats
(`seatStatus` in `copy.ts`): seats used against the limit with a meter, open invitations, on a
per-seat plan the paid count Stripe confirmed, a line while a change is on its way to
Stripe, and a line when one failed (on any plan) or billing gave up retrying. The Members tab
counts the seats left before sending and holds back invitations that wouldn't fit; a refused
invitation is listed with its message and an "Add seats" link to Billing. `PaymentBanner` (`banner.tsx`) shows owners and
admins of the active organisation a failed-payment banner on other pages.

## Where it lives

- `packages/contracts/src/billing.ts`: plans, entitlements, status rules, billing DTOs.
- `apps/server/src/modules/billing/service.ts`: `createBilling`; summary, checkout, portal,
  invoices, `receiveWebhook`, `entitlements(organizationId)`.
- `apps/server/src/modules/billing/webhook.ts`: `applyStripeEvent` and per-event handlers.
- `apps/server/src/modules/billing/hooks.ts`: `InvoicePaid`, `InvoiceRefunded`, `BillingHooks`, `combineHooks`.
- `apps/server/src/modules/billing/stripe.ts`: `BillingGateway`, the only code that calls the Stripe API.
- `apps/server/src/modules/billing/seats.ts`: `createSeats`; seat checks (`checkInvite`,
  `confirmInvite`), `memberChanged`, the seat summary, the checkout quantity and `reconcile`.
- `apps/server/src/modules/billing/config.ts`: `missingBillingSettings`, `planPrices`,
  `planForPrice`, `priceRole`, `planItem`.
- `apps/server/src/modules/billing/queries.ts`: `organizationSubscriptions`.
- `apps/server/src/modules/billing/plan-grants.ts`: prepaid terms from store bundles
  (`grantPlan`, `revokePlanGrants`, `runningGrants`, `withGrant`, `lineGrants`).
- `apps/server/src/modules/billing/routes.ts`: the routes above.
- `apps/server/src/modules/paywalls/attribution.ts`: `paywallConversion` and `monthlyAmount`, for the webhook's `paywall_converted`.
- `packages/db/src/schema/billing.ts`: `billing_customers`, `subscriptions`, `billing_events`,
  `seat_changes`, `plan_grants`.
- `apps/web/src/features/billing/`: `page.tsx`, `banner.tsx`, `copy.ts` (feature names, money), `queries.ts`, `search.ts`.
- `apps/server/tests/fixtures/stripe/`: hand-written event fixtures.

## Change it

### Change a price

1. Create the new recurring price in Stripe.
2. Put its id first in `STRIPE_PRICE_PRO` (or `_TEAM`) and keep the old id after a comma, so
   current subscribers stay mapped to the plan. On a per-seat plan only the first id follows
   members: move subscribers on the old per-seat price to the new one in Stripe, or their seat
   count stops changing.
3. Update the `price` label in `plans` in `packages/contracts/src/billing.ts`.
4. Allow the new price in the Customer Portal settings in Stripe. Restart the server.

### Add a plan

1. In `packages/contracts/src/billing.ts`, add the id to `planIds` (and `paidPlanIds` if paid)
   where it ranks: after every plan it includes, before every plan that includes it. Then an
   entry in `plans`.
2. In `apps/server/src/config/env.ts`, add `STRIPE_PRICE_<PLAN>: priceIds`.
3. In `apps/server/src/modules/billing/config.ts`, add it to `planPrices`.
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
- Record the event id and its effects in one transaction; keep the stale-event guard.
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
- `tests/integration/paywalls.test.ts` checks a paywall's checkout (the organisation, the return
  address, the metadata and the trial once per buyer, against the fake gateway), both 409s and
  the webhook's `paywall_converted`; `tests/unit/paywalls.test.ts` covers `monthlyAmount` and
  `paywallConversion` (the plan item, trials at no MRR, discounts).
- `tests/unit/billing.test.ts` also covers `priceRole`, `planItem` and the gateway finding the
  plan price's item among others.
- `pnpm --filter @repo/server exec tsx --test tests/unit/languages.test.ts`: the gateway sends
  the locale to a fake Stripe client, or `auto`.
- `pnpm --filter @repo/web exec vitest run tests/billing.test.tsx` and
  `pnpm --filter @repo/web exec playwright test tests/e2e/billing.spec.ts`.
- Against Stripe test mode: `stripe listen --forward-to localhost:4301/api/billing/webhook`,
  set the printed `whsec_` as `STRIPE_WEBHOOK_SECRET`, subscribe with a test card and watch the
  plan turn active.
