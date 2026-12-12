---
title: Payment providers & Merchant of Record
summary: Compare and configure all five payment modes — Direct Stripe, Stripe Managed Payments (MoR), Paddle Billing, Lemon Squeezy, and Whop Payments — with env vars, webhook verification, and mixed-cart fallback rules.
section: Billing
covers-features: billing
covers-screens: /organisation/billing, /admin/subscriptions
covers-api: Billing
covers-env: PAYMENT_PROVIDER, STRIPE_MANAGED_PAYMENTS, PADDLE_API_KEY, PADDLE_WEBHOOK_SECRET, PADDLE_ENVIRONMENT, PADDLE_PRICE_PRO, PADDLE_PRICE_TEAM, PADDLE_PRICE_PRO_YEARLY, PADDLE_PRICE_TEAM_YEARLY, LEMONSQUEEZY_API_KEY, LEMONSQUEEZY_STORE_ID, LEMONSQUEEZY_WEBHOOK_SECRET, LEMONSQUEEZY_VARIANT_PRO, LEMONSQUEEZY_VARIANT_TEAM, LEMONSQUEEZY_VARIANT_PRO_YEARLY, LEMONSQUEEZY_VARIANT_TEAM_YEARLY, LEMONSQUEEZY_ONETIME_VARIANT_ID, WHOP_API_KEY, WHOP_COMPANY_ID, WHOP_WEBHOOK_SECRET, WHOP_PLAN_PRO, WHOP_PLAN_TEAM, WHOP_PLAN_PRO_YEARLY, WHOP_PLAN_TEAM_YEARLY
sources: packages/contracts/src/payment-providers.ts, apps/server/src/modules/billing/providers/**
---

WithSeismic Starter ships a pluggable billing layer that supports five payment modes out of the box. Every adapter feeds the same transactional subscription, entitlement, MRR analytics, affiliate commission, credit allowance, and dunning pipeline — only the checkout session, customer portal, and signed webhook endpoint change.

## Compare the five payment modes

| Mode (`PAYMENT_PROVIDER`) | Merchant of Record | Global VAT / sales tax | Fraud & disputes | Local buyer currency | Webhook endpoint | Best fit |
| --- | --- | --- | --- | --- | --- | --- |
| `stripe` | No (you are seller) | Optional via Stripe Tax | Yours (Stripe Radar) | Single currency | `/api/billing/webhook` | Lowest card fees, B2B invoicing, full Stripe feature set |
| `stripe_managed` | Yes (Stripe) | Collected & remitted | Handled by Stripe | Localised automatically | `/api/billing/webhook` | SaaS, courses, and digital goods in your existing Stripe account |
| `paddle` | Yes (Paddle) | Collected & remitted | Handled by Paddle | Localised automatically | `/api/billing/webhooks/paddle` | Global B2B/B2C SaaS needing turnkey MoR invoicing and tax compliance |
| `lemonsqueezy` | Yes (Lemon Squeezy) | Collected & remitted | Handled by Lemon Squeezy | Localised automatically | `/api/billing/webhooks/lemonsqueezy` | Existing Lemon Squeezy stores and indie digital downloads |
| `whop` | Yes (Whop) | Collected & remitted | Handled by Whop | Localised automatically | `/api/billing/webhooks/whop` | Creator-native SaaS, paid communities, courses, and memberships |

All webhook endpoints verify cryptographic HMAC signatures with `crypto.timingSafeEqual` and deduplicate events transactionally in `payment_provider_events(provider, external_event_id)` before writing subscription state.

## 1. Direct Stripe (`PAYMENT_PROVIDER=stripe`)

Direct Stripe is the default. You remain the seller of record, keep full control of your Stripe account, and can optionally enable Stripe Tax and B2B VAT/GST ID collection:

```bash
PAYMENT_PROVIDER=stripe
STRIPE_SECRET_KEY=sk_live_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_PUBLISHABLE_KEY=pk_live_...
STRIPE_PRICE_PRO=price_...
STRIPE_PRICE_TEAM=price_...
STRIPE_PRICE_PRO_YEARLY=price_...
STRIPE_PRICE_TEAM_YEARLY=price_...
STRIPE_AUTOMATIC_TAX=on
STRIPE_TAX_ID_COLLECTION=on
```

See [Plans and billing](/docs/plans-and-billing) for Stripe price rotation, per-seat billing, and usage meters.

## 2. Stripe Managed Payments (`PAYMENT_PROVIDER=stripe_managed`)

Stripe Managed Payments lets Stripe act as the Merchant of Record for eligible digital sales inside your existing Stripe account — collecting and remitting global VAT/sales tax and handling fraud and disputes automatically.

Enable it either by setting `PAYMENT_PROVIDER=stripe_managed` or by keeping `PAYMENT_PROVIDER=stripe` and flipping `STRIPE_MANAGED_PAYMENTS=on`:

```bash
PAYMENT_PROVIDER=stripe_managed
STRIPE_MANAGED_PAYMENTS=on
STRIPE_SECRET_KEY=sk_live_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_PUBLISHABLE_KEY=pk_live_...
STRIPE_PRICE_PRO=price_...
STRIPE_PRICE_TEAM=price_...
```

### Product tax codes & mixed-cart fallback

Stripe Managed Payments covers digital software, courses, downloads, e-books, and license keys, and excludes physical goods, human-delivered coaching, in-person event tickets, and payment plans (instalments).

Each store product carries a tax category in **Admin → Store** that maps to a Stripe tax code:

| Tax category | Stripe tax code | Managed Payments eligible |
| --- | --- | --- |
| `saas` | `txcd_10103001` | Yes |
| `course` | `txcd_20060357` | Yes |
| `digital_download` | `txcd_10000000` | Yes |
| `ebook` | `txcd_10302000` | Yes |
| `software_license` | `txcd_10202000` | Yes |
| `physical` | `txcd_99999999` | No — falls back to standard Stripe |
| `coaching` | `txcd_20060045` | No — falls back to standard Stripe |
| `event_ticket` | `txcd_20060000` | No — falls back to standard Stripe |
| `other` | `txcd_99999999` | No — falls back to standard Stripe |

Before opening checkout for a store cart, the server evaluates every line item. If all items are eligible digital goods with no instalments, Checkout enables `managed_payments: { enabled: true }`. If a cart contains a physical product, a booking, an event ticket, an instalment plan, or a mix of digital and physical items, checkout transparently falls back to standard Stripe Checkout so the sale never errors out.

> Note: Managed Payments automatically displays local buyer currencies at checkout. Existing subscriptions on standard Stripe stay on standard Stripe; only new subscriptions enrol in Managed Payments.

## 3. Paddle Billing (`PAYMENT_PROVIDER=paddle`)

Paddle Billing is a turnkey Merchant of Record for global SaaS. Point a Paddle notification destination at `https://<your-domain>/api/billing/webhooks/paddle` and configure:

```bash
PAYMENT_PROVIDER=paddle
PADDLE_ENVIRONMENT=production
PADDLE_API_KEY=pdl_live_apikey_...
PADDLE_WEBHOOK_SECRET=pdl_ntfset_...
PADDLE_PRICE_PRO=pri_...
PADDLE_PRICE_TEAM=pri_...
PADDLE_PRICE_PRO_YEARLY=pri_...
PADDLE_PRICE_TEAM_YEARLY=pri_...
```

Use `PADDLE_ENVIRONMENT=sandbox` while testing against Paddle's sandbox API. Subscribe your webhook destination to `subscription.created`, `subscription.updated`, `subscription.activated`, `subscription.canceled`, `transaction.completed`, `transaction.payment_failed`, and `adjustment.created`.

## 4. Lemon Squeezy (`PAYMENT_PROVIDER=lemonsqueezy`)

Point a Lemon Squeezy webhook at `https://<your-domain>/api/billing/webhooks/lemonsqueezy` and configure your store ID, API key, signing secret, and variant IDs:

```bash
PAYMENT_PROVIDER=lemonsqueezy
LEMONSQUEEZY_API_KEY=eyJ...
LEMONSQUEEZY_STORE_ID=123456
LEMONSQUEEZY_WEBHOOK_SECRET=your_signing_secret
LEMONSQUEEZY_VARIANT_PRO=456789
LEMONSQUEEZY_VARIANT_TEAM=456790
LEMONSQUEEZY_VARIANT_PRO_YEARLY=456791
LEMONSQUEEZY_VARIANT_TEAM_YEARLY=456792
```

Subscribe to `subscription_created`, `subscription_updated`, `subscription_cancelled`, `subscription_expired`, `subscription_payment_success`, `subscription_payment_failed`, and `order_refunded`. If you are planning a move off Lemon Squeezy, read [Leaving Lemon Squeezy](/docs/leaving-lemon-squeezy).

## 5. Whop Payments (`PAYMENT_PROVIDER=whop`)

Whop Payments is a creator-native Merchant of Record for SaaS memberships, communities, and courses. Create a webhook in your Whop developer dashboard pointing to `https://<your-domain>/api/billing/webhooks/whop` and configure:

```bash
PAYMENT_PROVIDER=whop
WHOP_API_KEY=whop_live_...
WHOP_COMPANY_ID=biz_...
WHOP_WEBHOOK_SECRET=whsec_...
WHOP_PLAN_PRO=plan_...
WHOP_PLAN_TEAM=plan_...
WHOP_PLAN_PRO_YEARLY=plan_...
WHOP_PLAN_TEAM_YEARLY=plan_...
```

Subscribe your Whop webhook to:

- `membership.went_valid`, `membership.activated`, `membership.updated`
- `membership.went_invalid`, `membership.deactivated`, `membership.canceled`
- `payment.succeeded`, `payment.failed`, `payment.refunded`

The Whop adapter verifies both **Standard Webhooks** headers (`webhook-id`, `webhook-timestamp`, `webhook-signature: v1,<base64>` with a strict 5-minute replay window) and legacy `x-whop-signature` headers using constant-time comparison. Checkout configurations are created via `POST https://api.whop.com/api/v2/checkout_configurations`, and customer billing management resolves the membership's `manage_url` (falling back to `https://whop.com/hub/<membership_id>` or `https://whop.com/orders/`).

## Switching providers safely

Because every provider writes into the same `subscriptions` table (tagged with its `provider` column) and keeps its own webhook route active:

1. **Add the new provider's env vars** alongside your existing provider's keys — do not delete the old provider's webhook secret while subscribers remain active on it.
2. **Verify readiness** in **Admin → Subscriptions → Providers** (`/admin/subscriptions`). Each provider card shows whether Merchant of Record is active, which env vars are still missing, the exact webhook URL to register, active subscriptions per provider, and the latest 25 normalized webhook events.
3. **Flip `PAYMENT_PROVIDER`** to `stripe`, `stripe_managed`, `paddle`, `lemonsqueezy`, or `whop` and redeploy.
4. **Keep old webhooks running.** New checkouts immediately route through the newly active provider, while existing subscribers continue renewing, cancelling, or triggering affiliate commissions through their original provider's webhook without interruption.

## 100% Stripe-optional operation

You do **not** need a Stripe account to run any part of WithSeismic Starter. When `PAYMENT_PROVIDER` is set to `paddle`, `lemonsqueezy`, or `whop` with zero Stripe keys configured:

- **Setup & status checks** (`Admin → Setup`, `/status`, and Automations) recognize your active provider as ready without asking for Stripe credentials.
- **Subscriptions & self-serve controls** route plan checkout, customer portal links, past invoices, 30-day cancel-save pauses, per-seat updates, and monthly-to-yearly upgrades through your active provider.
- **One-time payments** — prepaid credit top-up packs, gift memberships, paid 1:1 coaching sessions, and session packages — open hosted checkouts on your active provider and fulfill automatically on verified webhooks.
- **Full store checkout** — digital downloads, courses, bundles, physical products, event tickets, server-applied discount codes, and admin-issued refunds — runs in hosted checkout mode without loading `Stripe.js`. For Lemon Squeezy one-time checkouts (store orders, credit top-ups, gifts, paid bookings, and tickets), set `LEMONSQUEEZY_ONETIME_VARIANT_ID` to a dedicated one-time variant so one-time orders never bill as recurring subscriptions.
