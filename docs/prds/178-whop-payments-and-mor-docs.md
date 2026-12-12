# PRD 178 — Whop Payments Adapter, Multi-Provider Docs & Comparison Updates

## Problem
Creator-first SaaS products, communities, and courses increasingly run payments through **Whop Payments** (Merchant of Record with instant checkout, community-native billing, and dispute/tax handling). In addition, founders evaluating the starter kit need clear documentation comparing all 5 payment modes (`stripe`, `stripe_managed`, `paddle`, `lemonsqueezy`, `whop`) and a practical migration guide.

## Goals
1. Implement `whopProvider` (`apps/server/src/modules/billing/providers/whop.ts`):
   - Verifies Standard Webhooks (`webhook-id`, `webhook-timestamp`, `webhook-signature: v1,...`) and `x-whop-signature` via HMAC-SHA256 + `timingSafeEqual` + 5-minute replay window.
   - Normalizes `membership.went_valid`, `membership.went_invalid`, `membership.activated`, `membership.deactivated`, `payment.succeeded`, `payment.failed`, and `payment.refunded`.
   - Creates Whop checkout sessions (`POST /api/v2/checkout_configurations`) and customer portal links via `fetch`.
2. Wire `POST /api/billing/webhooks/whop` and `PAYMENT_PROVIDER=whop` checkout/portal support.
3. Publish `/docs/payment-providers` (setup guide for Stripe, Stripe Managed Payments, Paddle, Lemon Squeezy, and Whop with env vars, webhook URLs, and security verification) and `/docs/leaving-lemon-squeezy`, and update the 6 comparison pages (Gumroad, Patreon, Skool, Teachable, Thinkific, Lovable) with built-in Merchant of Record coverage (completing PRD 154 Part B).
4. Cover Whop webhook verification, replay protection, and event normalization with signed-fixture unit tests.
