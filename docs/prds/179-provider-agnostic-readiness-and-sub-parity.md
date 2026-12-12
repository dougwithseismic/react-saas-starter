# PRD 179 — Provider-Agnostic Platform Readiness & Subscription Parity

## Problem
Even when `PAYMENT_PROVIDER` is set to `paddle`, `lemonsqueezy`, or `whop`, several core platform checks and subscription self-serve actions still assume Stripe keys exist:
- `Admin → Setup`, `/status`, Automations, and `organizations/plugin.ts` inspect `STRIPE_SECRET_KEY` / `missingBillingSettings(env)` instead of checking whether the active payment provider is configured.
- `GET /api/organizations/:id/billing/invoices`, 1-month Cancel-Save pauses (`billing.retention`), per-seat quantity sync (`billing.seats`), and monthly-to-yearly switching (`billing.switchToYearly`) call `stripeGateway` directly.
- Billing UI and `BillingSummary` do not tell the frontend which payment provider is active, so copy says "Stripe" even when running on Paddle, Lemon Squeezy, or Whop.

## Goals
1. **Single source of truth for active provider readiness:** Add `activePaymentProvider(env)`, `missingActivePaymentSettings(env)`, and `isBillingConfigured(env)` in `apps/server/src/modules/billing/config.ts` so `Admin → Setup`, `/status`, Automations, and Organisations treat Paddle, Lemon Squeezy, and Whop as first-class configured payment providers with **zero Stripe keys**.
2. **Subscription parity across all 4 providers:** Extend `PaymentProviderAdapter` with optional subscription-lifecycle helpers:
   - `listInvoices?(input)`: Paddle (`GET /transactions?customer_id=...`), Lemon Squeezy (`GET /v1/subscription-invoices?filter[subscription_id]=...`), Whop (`GET /payments?membership_id=...`) mapped cleanly to `@repo/contracts` `Invoice[]`.
   - `pauseSubscription?(input)`: Paddle (`POST /subscriptions/{id}/pause`), Lemon Squeezy (`PATCH /v1/subscriptions/{id}` with `pause`), Whop (clean fallback or API pause).
   - `updateSeats?(input)`: Paddle (`PATCH /subscriptions/{id}` quantity), Lemon Squeezy (`PATCH /v1/subscription-items/{id}`), Whop (graceful no-op/portal note).
   - `switchInterval?(input)`: Paddle (`PATCH /subscriptions/{id}` price), Lemon Squeezy (`PATCH /v1/subscriptions/{id}` variant), Whop (clean portal fallback).
3. **Provider-aware `BillingSummary` & UI copy:** Expose `provider: PaymentProviderId` and `providerName: string` on `BillingSummary` (defaulting safely so existing consumers never break), and update Organisation → Billing UI copy so buttons and hints name the active provider instead of hardcoding "Stripe".
4. **Tests:** Unit tests covering zero-Stripe readiness across `setup`, `status`, `config`, plus stubbed-`fetch` tests for `listInvoices`, `pauseSubscription`, `updateSeats`, and `switchInterval` across Paddle, Lemon Squeezy, and Whop.
