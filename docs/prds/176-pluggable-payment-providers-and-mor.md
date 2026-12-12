# PRD 176 — Pluggable Payment Provider Architecture & Unified Merchant of Record Engine

## Problem
Billing is currently coupled directly to Stripe. Founders cloning the starter kit who sell globally without wanting VAT/tax registration overhead (or who operate outside Stripe's supported countries) need pluggable Merchant of Record (MoR) payment providers: **Stripe Managed Payments**, **Paddle Billing**, **Lemon Squeezy**, and **Whop Payments** — without duplicating subscription state, MRR analytics, dunning, credit wallet top-ups, or affiliate commissions.

## Goals
1. Introduce a clean `PaymentProviderAdapter` interface (`stripe`, `stripe_managed`, `paddle`, `lemonsqueezy`, `whop`) configured via `PAYMENT_PROVIDER` and provider-specific env vars.
2. Add provider-agnostic `NormalizedBillingEvent` handling (`applyNormalizedBillingEvent`) that writes to the existing `subscriptions`, `subscription_changes`, `credit_balances`, and `billingHooks` (dunning, affiliates, notifications, org webhooks) inside one idempotent Postgres transaction backed by `payment_provider_events`.
3. Add migration `0190_payment-providers.sql` adding `provider` columns to `subscriptions` and `billing_customers`, `tax_code` to `store_products`, and the `payment_provider_events` audit/dedupe table.
4. Expose `POST /api/billing/webhooks/{provider}` (`paddle`, `lemonsqueezy`, `whop`) and `GET /api/admin/subscriptions/providers` plus a crisp **Admin → Subscriptions → Providers** management tab showing active provider, MoR status, per-provider setup readiness, copyable webhook URLs, and recent provider webhook events.

## Acceptance Criteria
- [ ] Migration `0190_payment-providers.sql` applies cleanly with zero breaking changes to existing Stripe rows.
- [ ] `applyNormalizedBillingEvent` deduplicates via `(provider, external_event_id)`, updates `subscriptions` & `subscription_changes`, and triggers `onInvoicePaid` / `onInvoiceRefunded` / `onSubscriptionChanged` / credit top-ups.
- [ ] `GET /api/admin/subscriptions/providers` returns readiness, missing env vars, active counts, and recent webhook deliveries for all 5 providers.
- [ ] **Admin → Subscriptions → Providers** renders cleanly with `KpiGrid` and `@repo/ui` `DataTable` (zero legacy `<Table>`, zero raw `<select>`).
- [ ] Unit tests cover provider registry resolution, `applyNormalizedBillingEvent` idempotency, MRR change recording, and Stripe backward compatibility.
