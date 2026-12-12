# PRD 181 — Provider-Agnostic Store Checkout (Digital Products, Courses, Bundles & Tickets)

## Problem
The built-in store (`/shop` and `/checkout`) currently checks `Boolean(billing.storeGateway && env.STRIPE_PUBLISHABLE_KEY)` and always opens Stripe Embedded Checkout. When a founder runs exclusively on Paddle, Lemon Squeezy, or Whop with zero Stripe keys, the shop checkout is disabled.

## Goals
1. **Provider-agnostic Store Checkout Adapter:**
   - Implement `createMorStoreCheckoutGateway(adapter, env)` conforming to `StoreCheckoutGateway` (or a clean hosted-checkout extension) so when `PAYMENT_PROVIDER` is `paddle`, `lemonsqueezy`, or `whop`:
     - `checkoutOn(billing, env)` returns `true` with zero Stripe keys.
     - `GET /api/store/checkout` (`CheckoutInfo`) returns `{ enabled: true, mode: "hosted", provider, providerName, publishableKey: null, ... }` (while Stripe keeps `{ enabled: true, mode: "embedded", provider: "stripe" | "stripe_managed", publishableKey }`).
     - `POST /api/store/checkout` (`CheckoutSession`) holds stock atomically in `store_orders` (`pending`), creates a hosted MoR checkout via `adapter.createOneTimeCheckout(...)` with `metadata: { kind: "store_order", storeOrderId, storeOrderNumber }`, stores `${provider}:${sessionId}` on `store_orders.stripeSessionId`, and returns `{ checkoutUrl, orderId, provider, clientSecret: null, publishableKey: null, ... }`.
     - Server-checked store discount codes (percent or fixed amount) are applied directly to the server-calculated line amounts before creating the hosted MoR checkout — no Stripe coupon required.
     - Refunds from **Admin → Store → Orders** route through `adapter.refundPayment(...)` when the order was paid via an MoR.
2. **Webhook-driven Store Fulfillment:**
   - Normalized `payment.succeeded` / `checkout.completed` events with `storeOrderId` mark `store_orders` paid, decrement stock, issue digital download links, enrol courses, grant page/plan access, issue event tickets, and record affiliate commissions — identically to Stripe.
   - Normalized `payment.refunded` events mark the store order refunded/partially refunded.
3. **Seamless `/checkout` frontend flow:**
   - When `CheckoutInfo.mode === "hosted"` or `CheckoutSession.checkoutUrl` is returned, `/checkout` shows the clean order summary and redirects smoothly to the hosted Paddle / Lemon Squeezy / Whop checkout page (and returns cleanly to `/checkout/complete?session=...`).
   - Update `/docs/payment-providers` to document full 100% Stripe-free operation across SaaS plans, credits, gifts, bookings, and the store.
4. **Tests:** Unit & integration-style tests covering hosted store checkout creation, server-side discount calculation, stock hold, signed webhook fulfillment, and provider-side refunds with zero Stripe keys.
