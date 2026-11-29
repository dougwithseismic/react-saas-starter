---
title: Billing
summary: Stripe subscriptions per organisation, with plans and entitlements in one file, Checkout and the Customer Portal, and a webhook that is the only writer of subscription state.
area: Product
order: 20
---

## What it does

Each organisation is on a plan. The starter ships an example Free, Pro and Team. Owners and
admins pick a paid plan, pay in Stripe Checkout, and later change plan, update the card or
cancel in Stripe's Customer Portal. Paid plans get a 14-day trial on an organisation's first
subscription. Every member sees the plan, its limits and any failed payment; only owners and
admins can change it or see invoices.

Billing is optional. Without Stripe keys every organisation is on Free and the billing page
says billing is switched off.

## How it works

**Plans and entitlements** are in `packages/contracts/src/billing.ts`, read by both the API and
the web app:

- `planIds` (`free`, `pro`, `team`) and `paidPlanIds` (`pro`, `team`).
- `plans`: each plan's `name`, `description`, display `price` (a label only; Checkout shows the
  real amount), `trialDays` and `entitlements`.
- `entitlements`: `seats` and `projects` (`null` means no limit) and `features` from
  `featureIds` (`apiAccess`, `prioritySupport`, `auditLog`).
- `entitledStatuses` (`active`, `trialing`, `past_due`) decide which subscription statuses grant
  the plan. `resolvePlan` falls back to `free`. `past_due` keeps the plan while Stripe retries.
- Helpers: `entitlementsFor`, `hasFeature`, `withinLimit`, `isOpen`, `isPaymentFailing`.

Entitlements are defined and served, but nothing in the starter enforces them yet. The seat and
project limits are examples for your app to apply.

**Prices** are server config. `STRIPE_PRICE_PRO` and `STRIPE_PRICE_TEAM` hold comma-separated
Stripe price ids. Checkout offers the first; the rest still map existing subscribers to the
plan (`planForPrice` in `modules/billing/config.ts`). A plan with no price isn't offered.

**Switched on or off.** `missingBillingSettings` checks `STRIPE_SECRET_KEY` and
`STRIPE_WEBHOOK_SECRET`. Without both, the summary says `enabled: false`, checkout, portal,
invoices and the webhook answer 503, and the server logs which keys are missing. Stored plans
still resolve, so losing the keys doesn't drop paying organisations to Free.

**Routes** (`modules/billing/routes.ts`, all in the OpenAPI document):

| Route | Who | What |
| --- | --- | --- |
| `GET /api/organizations/{organizationId}/billing` | any member | plan, entitlements, subscription, `canManage`, `purchasable` |
| `POST .../billing/checkout` `{ plan, language? }` | owner, admin | a Stripe Checkout URL; 409 if a subscription is open |
| `POST .../billing/portal` | owner, admin | a Customer Portal URL; 409 with no Stripe customer yet |
| `GET .../billing/invoices` | owner, admin | recent invoices from Stripe |
| `POST /api/billing/webhook` | Stripe | signed events |

Non-members get 403; signed-out requests get 401.

**Checkout** (`startCheckout` in `service.ts`) reuses or creates the organisation's Stripe
customer (stored in `billing_customers`), then creates a subscription Checkout Session with
`organizationId`, `userId` and `plan` in its metadata. It returns to
`/organisations/<id>/billing?checkout=success` or `?checkout=cancelled`. After success the page
polls every 2 seconds for up to a minute until the webhook has recorded the plan.

Checkout opens in the visitor's language (PRD 54). The language of the last translated site
page a visitor read (`siteLanguage` in the UI store; a default-language page clears it) goes with
the checkout request as `language`; `stripeLocale` maps it to a Stripe locale (`fr`, `pt-BR`, ...) and the gateway passes
it as the session's `locale`. With no language, or one Stripe doesn't know, the locale is `auto`
and Stripe follows the browser. The Customer Portal isn't localised.

**The webhook is the only writer of subscription state.** `receiveWebhook` verifies the
signature on the raw body with the Stripe SDK. `applyStripeEvent` in `webhook.ts` then runs one
transaction: it inserts the event id into `billing_events` and stops if it was already there
(the response says `duplicate: true`). Subscription upserts skip events older than the stored
`stripe_event_at`, so out-of-order delivery can't roll a subscription back. If anything throws,
nothing is recorded, the webhook answers 500 and Stripe retries.

| Stripe event | Effect |
| --- | --- |
| `checkout.session.completed` | `billing.subscribed` analytics |
| `customer.subscription.created`, `.updated` | upsert `subscriptions` |
| `customer.subscription.deleted` | upsert, `billing.cancelled` analytics |
| `invoice.paid` | clear `payment_failed_at`, run `invoicePaid` listeners |
| `invoice.payment_failed` | set `payment_failed_at`, `billing.payment_failed` analytics |
| `charge.refunded` | run `invoiceRefunded` listeners (`reason: "refund"`) |
| `charge.dispute.closed` | if lost, run `invoiceRefunded` listeners (`reason: "chargeback"`) |

The server's Stripe SDK uses API version `2026-10-28.endive`; a hosted endpoint should use it
and send exactly the events above.

**Invoice listeners** (`modules/billing/hooks.ts`) let other modules react to money.
`BillingHooks` has `invoicePaid` (gets `InvoicePaid`: organisation, subscription, plan,
`amountPaid`, `tax`, currency, billing reason, paid time, and the Stripe promotion code ids the
invoice used, `promotionCodes`) and `invoiceRefunded` (gets
`InvoiceRefunded`; `organizationId` is null if the organisation was deleted). Listeners run
inside the webhook transaction with a `tx` and a `context.afterCommit(task)` for side effects.
A listener that throws rolls the whole event back. `combineHooks` joins several modules' sets;
`apps/server/src/index.ts` passes `combineHooks(affiliates.hooks, experiments.hooks)` to
`createBilling`. Both of those wrap their work in a savepoint and never throw, so billing still
commits if they fail. The experiments listener marks the subscribe goal and, for revenue bandits
(PRD 53), copies the first paid invoice's `amountPaid − tax` and currency onto the members'
test assignments; its `invoiceRefunded` listener takes refunds and lost chargebacks back out of
that revenue (PRD 62). It never writes billing state. When Stripe sends an invoice's discounts as bare ids, the service fetches
the invoice once with discounts expanded (`BillingGateway.invoicePromotionCodes`) before opening
the transaction; affiliate coupon codes use it (see the affiliates page).

**Web**: `/organisations/$organisationId/billing` (`features/billing/page.tsx`) shows the plan,
plan cards, Manage billing, invoices and alerts. `PaymentBanner` (`banner.tsx`) shows owners and
admins of the active organisation a failed-payment banner on other pages.

## Where it lives

- `packages/contracts/src/billing.ts`: plans, entitlements, status rules, billing DTOs.
- `apps/server/src/modules/billing/service.ts`: `createBilling`; summary, checkout, portal,
  invoices, `receiveWebhook`, `entitlements(organizationId)`.
- `apps/server/src/modules/billing/webhook.ts`: `applyStripeEvent` and per-event handlers.
- `apps/server/src/modules/billing/hooks.ts`: `InvoicePaid`, `InvoiceRefunded`, `BillingHooks`, `combineHooks`.
- `apps/server/src/modules/billing/stripe.ts`: `BillingGateway`, the only code that calls the Stripe API.
- `apps/server/src/modules/billing/config.ts`: `missingBillingSettings`, `planPrices`, `planForPrice`.
- `apps/server/src/modules/billing/queries.ts`: `organizationSubscriptions`.
- `apps/server/src/modules/billing/routes.ts`: the routes above.
- `packages/db/src/schema/billing.ts`: `billing_customers`, `subscriptions`, `billing_events`.
- `apps/web/src/features/billing/`: `page.tsx`, `banner.tsx`, `copy.ts` (feature names, money), `queries.ts`, `search.ts`.
- `apps/server/tests/fixtures/stripe/`: hand-written event fixtures.

## Change it

### Change a price

1. Create the new recurring price in Stripe.
2. Put its id first in `STRIPE_PRICE_PRO` (or `_TEAM`) and keep the old id after a comma, so
   current subscribers stay mapped to the plan.
3. Update the `price` label in `plans` in `packages/contracts/src/billing.ts`.
4. Allow the new price in the Customer Portal settings in Stripe. Restart the server.

### Add a plan

1. In `packages/contracts/src/billing.ts`, add the id to `planIds` (and `paidPlanIds` if paid)
   and an entry in `plans`.
2. In `apps/server/src/config/env.ts`, add `STRIPE_PRICE_<PLAN>: priceIds`.
3. In `apps/server/src/modules/billing/config.ts`, add it to `planPrices`.
4. Add the variable to `apps/server/.env.example`, `deploy/.env.example`,
   `deploy/compose.yaml`, `deploy/RAILWAY.md` and `turbo.json`.
5. Add a `more` line for it in `packages/contracts/src/site-template/pages/pricing.ts`, and
   update the plan wording in `site-template/home.ts`. Run `pnpm check-types`: `plans` and
   `PlanPrices` are typed by plan id, so a missing entry fails there.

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
- Record the event id and its effects in one transaction; keep the stale-event guard.
- Listeners do side effects through `context.afterCommit`, and must not throw unless the whole
  event should retry.
- Tests never call Stripe. Use `BillingGateway` fakes, the fixtures and signed payloads.
- Only owners and admins of an organisation change its billing; check it on the server.

## Check it

- `pnpm --filter @repo/server exec tsx --test tests/unit/billing.test.ts`: plan resolution,
  failed payments, settings and price mapping, and unsigned or wrongly signed webhooks.
- `TEST_DATABASE_URL=<migrated disposable db> pnpm --filter @repo/server test` adds
  `tests/integration/billing.test.ts`. It fakes `BillingGateway`, loads fixtures from
  `tests/fixtures/stripe` and signs them with HMAC-SHA256 (`t=<ts>,v1=<digest>`), then checks
  checkout (with the locale for a visitor's language), redelivery, failed payment,
  cancellation, stale events and member access.
- `pnpm --filter @repo/server exec tsx --test tests/unit/languages.test.ts`: the gateway sends
  the locale to a fake Stripe client, or `auto`.
- `pnpm --filter @repo/web exec vitest run tests/billing.test.tsx` and
  `pnpm --filter @repo/web exec playwright test tests/e2e/billing.spec.ts`.
- Against Stripe test mode: `stripe listen --forward-to localhost:4301/api/billing/webhook`,
  set the printed `whsec_` as `STRIPE_WEBHOOK_SECRET`, subscribe with a test card and watch the
  plan turn active.
