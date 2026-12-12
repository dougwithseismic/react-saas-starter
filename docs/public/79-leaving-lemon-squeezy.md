---
title: Leaving Lemon Squeezy
summary: Practical guide for indie founders migrating from Lemon Squeezy to Stripe Managed Payments, Paddle Billing, or Whop Payments with zero-downtime webhook cutover and clean subscriber transitions.
section: Billing
covers-features: billing
covers-screens: /organisation/billing, /admin/subscriptions
covers-api: Billing
sources: packages/contracts/src/payment-providers.ts, apps/server/src/modules/billing/providers/stripe-managed.ts, apps/server/src/modules/billing/providers/whop.ts
---

If you built your SaaS, course, or digital store on Lemon Squeezy because you wanted a Merchant of Record to handle global VAT and sales tax, you have two clean paths in WithSeismic Starter:

1. **Keep Lemon Squeezy running right now** via the built-in `PAYMENT_PROVIDER=lemonsqueezy` adapter while you launch your new app, then switch providers later with one environment variable.
2. **Cut over new sign-ups immediately** to **Stripe Managed Payments**, **Paddle Billing**, or **Whop Payments** while keeping Lemon Squeezy webhooks live so existing subscribers never lose access.

Because every provider adapter writes into the same Postgres `subscriptions` table and entitlement pipeline, you do not have to run a risky big-bang migration or drop a single paying subscriber.

## Picking your next Merchant of Record

| Destination | Best when you want | Trade-offs to weigh |
| --- | --- | --- |
| **Stripe Managed Payments (`stripe_managed`)** | One Stripe dashboard for MoR digital goods AND standard Stripe for physical goods, coaching, or custom billing | Local buyer currency is shown automatically; existing standard-Stripe subscriptions stay on standard Stripe; instalments and physical/coaching items fall back to standard Stripe |
| **Paddle Billing (`paddle`)** | Dedicated B2B/B2C SaaS MoR with mature VAT/GST invoicing, PO numbers, and localized pricing | Separate dashboard from Stripe; sandbox and live API keys are managed separately |
| **Whop Payments (`whop`)** | Creator-first memberships, paid communities, courses, and instant global checkout | Best fit for digital memberships and creator-led products rather than enterprise PO invoicing |
| **Direct Stripe (`stripe`)** | Lowest transaction fees and full control over Stripe Billing + optional Stripe Tax | You become the seller of record and register/file sales tax and VAT in jurisdictions where you cross nexus thresholds |

See [Payment providers & Merchant of Record](/docs/payment-providers) for full environment variable and webhook setup instructions for every provider.

## Zero-downtime webhook cutover

This cutover keeps every active Lemon Squeezy subscriber entitled while routing every new customer to your new provider.

### Step 1: Keep Lemon Squeezy webhooks connected

Even if you never want another new customer to check out on Lemon Squeezy, leave `LEMONSQUEEZY_WEBHOOK_SECRET` set on your server and keep your Lemon Squeezy webhook pointed at:

```text
https://<your-domain>/api/billing/webhooks/lemonsqueezy
```

As long as that secret is present, renewals (`subscription_payment_success`), dunning failures (`subscription_payment_failed`), cancellations (`subscription_cancelled` / `subscription_expired`), and refunds (`order_refunded`) keep updating Postgres, affiliate commissions, and customer entitlements automatically.

### Step 2: Configure your target provider

Create your Pro and Team monthly/yearly prices in your chosen provider and add their environment variables on the server.

For **Stripe Managed Payments**:

```bash
PAYMENT_PROVIDER=stripe_managed
STRIPE_MANAGED_PAYMENTS=on
STRIPE_SECRET_KEY=sk_live_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_PUBLISHABLE_KEY=pk_live_...
STRIPE_PRICE_PRO=price_...
STRIPE_PRICE_TEAM=price_...
```

For **Paddle Billing**:

```bash
PAYMENT_PROVIDER=paddle
PADDLE_ENVIRONMENT=production
PADDLE_API_KEY=pdl_live_apikey_...
PADDLE_WEBHOOK_SECRET=pdl_ntfset_...
PADDLE_PRICE_PRO=pri_...
PADDLE_PRICE_TEAM=pri_...
```

For **Whop Payments**:

```bash
PAYMENT_PROVIDER=whop
WHOP_API_KEY=whop_live_...
WHOP_COMPANY_ID=biz_...
WHOP_WEBHOOK_SECRET=whsec_...
WHOP_PLAN_PRO=plan_...
WHOP_PLAN_TEAM=plan_...
```

### Step 3: Verify in Admin → Subscriptions → Providers

Open **Admin → Subscriptions → Providers** (`/admin/subscriptions`) after redeploying:

- Confirm your new provider shows **Active** and **Configured** with zero missing environment variables.
- Confirm your Lemon Squeezy adapter still shows its webhook path and continues logging verified events cleanly.
- Run one live test checkout on the new provider and watch the normalized `subscription.upserted` and `payment.succeeded` entries appear in the **Recent provider events** log.

## What happens to existing subscribers

Because Lemon Squeezy is the legal Merchant of Record for its existing subscriptions, card tokens and recurring billing mandates belong to Lemon Squeezy — no Merchant of Record can silently import another Merchant of Record's payment methods without the buyer re-authorising.

You have two honest, low-friction options for existing subscribers:

1. **Grandfather and let them roll off naturally (recommended for most founders).** Leave existing subscribers on Lemon Squeezy while all new sign-ups buy through Stripe Managed Payments, Paddle, or Whop. Both providers coexist in the same `subscriptions` table, MRR report, and entitlement check. Your only ongoing task is keeping the Lemon Squeezy webhook secret configured until the last legacy subscription ends.
2. **Invite subscribers to switch at their next renewal.** If you are closing your Lemon Squeezy store on a fixed deadline, export your active subscribers CSV from Lemon Squeezy, email them ahead of renewal with a link to `/organisation/billing` (optionally with an equivalent coupon or yearly discount), and cancel each Lemon Squeezy subscription once their new subscription shows active in **Admin → Subscriptions**.

## Global VAT, sales tax, and mixed carts

- **Digital products, SaaS plans, courses, and license keys:** Covered as Merchant of Record under Stripe Managed Payments, Paddle Billing, and Whop Payments. Tax calculation, collection, filing, and remittance are handled by the provider.
- **Physical goods, 1:1 bookings/coaching, event tickets, and instalments:** Under Stripe Managed Payments, assign each store product its accurate tax category in **Admin → Store**. Pure digital carts check out through Managed Payments; any cart containing a physical item, booking, event ticket, or instalment plan automatically falls back to standard Stripe Checkout so buyers are never blocked.
- **License keys and affiliates:** Paid invoice webhooks across all five providers fire the exact same internal billing hooks, so affiliate commissions, refund clawbacks, and plan entitlements continue working identically after you switch.
