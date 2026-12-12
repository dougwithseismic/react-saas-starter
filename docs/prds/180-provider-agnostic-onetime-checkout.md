# PRD 180 — Provider-Agnostic One-Time Checkout (Credit Top-Ups, Gift Memberships & Paid Bookings)

## Problem
One-time payment flows — **Prepaid Credit Top-Up Packs** (PRD 169), **Gift Memberships** (PRD 121), and **Paid 1:1 Bookings & Session Packages** (PRD 153) — currently only call Stripe Checkout and Stripe webhooks. A founder running on Paddle, Lemon Squeezy, or Whop with zero Stripe keys cannot sell credit packs, gift memberships, or paid bookings.

## Goals
1. **Extend `PaymentProviderAdapter` with unified one-time checkout & refunds:**
   - `createOneTimeCheckout(input: ProviderOneTimeCheckoutInput): Promise<ProviderCheckoutResult>` supporting arbitrary line items, amount/currency, metadata (`kind: "credit_topup" | "gift" | "booking" | "booking_package" | "store_order"`, plus entity IDs), email, and return/cancel URLs:
     - **Paddle Billing:** `POST /transactions` with custom inline `price` (`unit_price`, `product`) or configured item, `custom_data`, and `checkout.url`.
     - **Lemon Squeezy:** `POST /v1/checkouts` with `custom_price`, `product_options` (`name`, `description`, `redirect_url`), `checkout_data.custom`, using configured `LEMONSQUEEZY_ONETIME_VARIANT_ID` (or fallback variant).
     - **Whop Payments:** `POST /checkout_configurations` with inline `plan` (`initial_price`, `currency`, `plan_type: "one_time"`), `company_id`, `redirect_url`, and `metadata`.
   - `refundPayment?(input: ProviderRefundInput): Promise<{ id: string; status: string | null; amount: number }>` across Paddle (`POST /adjustments`), Lemon Squeezy (`POST /v1/orders/{id}/refund`), and Whop (`POST /payments/{id}/refund`).
2. **Unified webhook fulfillment in `applyNormalizedBillingEvent`:**
   - Carry `metadata` (`kind`, `giftId`, `packId`, `credits`, `bookingOrderId`, `storeOrderId`, `userId`, `organizationId`) on normalized `checkout.completed` / `payment.succeeded` / `payment.refunded` events so the single webhook pipeline fulfills:
     - **Credit top-ups** (grants prepaid credits atomically via `BillingHooks` / `onCreditTopUpPaid`)
     - **Gift memberships** (marks gift paid, emails recipient/buyer, and triggers `giftPaid`)
     - **Paid 1:1 bookings & packages** (marks booking/package order paid and sends confirmation + `.ics` calendar invite, and handles provider-side refunds).
3. **Wire Credit Top-Ups, Gift Memberships, and Paid Bookings:**
   - `billing.startCreditTopUpCheckout` and `billing.topUpCheckoutEnabled()` work with Paddle, Lemon Squeezy, and Whop (zero Stripe keys).
   - `billing.gifts` creates hosted MoR gift checkouts when an MoR is active.
   - `bookings/booking.ts` and `bookings/packages.ts` return hosted `checkoutUrl` (in addition to Stripe Embedded `clientSecret`) when an MoR is active, and booking frontend redirects cleanly to `checkoutUrl`.
4. **Tests:** Comprehensive signed-webhook + stubbed-`fetch` tests proving Credit Top-Ups, Gift Memberships, and Paid Bookings work end-to-end with zero Stripe keys.
