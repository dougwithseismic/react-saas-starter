# PRD 177 — Paddle Billing & Lemon Squeezy Merchant of Record Adapters

## Problem
Founders wanting a turnkey Merchant of Record outside Stripe frequently choose **Paddle Billing** (SaaS & digital B2B/B2C) or **Lemon Squeezy** (indie SaaS & digital products). Both need cryptographically verified webhooks, hosted checkout URL creation, customer portal links, and seamless mapping into the app's unified `NormalizedBillingEvent` pipeline.

## Goals
1. Implement `paddleProvider` (`apps/server/src/modules/billing/providers/paddle.ts`):
   - Verifies `Paddle-Signature: ts=...;h1=...` via HMAC-SHA256 + `timingSafeEqual` + 5-minute replay window.
   - Normalizes subscription lifecycle, completed transactions, failed payments, and refund adjustments.
   - Creates Paddle Checkout transactions and Customer Portal sessions via REST API (`fetch`).
2. Implement `lemonSqueezyProvider` (`apps/server/src/modules/billing/providers/lemonsqueezy.ts`):
   - Verifies `X-Signature` via HMAC-SHA256 hex digest + `timingSafeEqual`.
   - Normalizes subscription & order lifecycle events (created, updated, cancelled, expired, paused, resumed, payment success/failed/refunded).
   - Creates Lemon Squeezy Checkout URLs and Customer Portal links via REST API (`fetch`).
3. Wire both into `POST /api/billing/webhooks/paddle` and `POST /api/billing/webhooks/lemonsqueezy` and into `billing.startCheckout` / `billing.openPortal` when `PAYMENT_PROVIDER=paddle` or `lemonsqueezy`.
4. Cover both providers thoroughly with signed-webhook fixtures and zero live network calls in tests.
