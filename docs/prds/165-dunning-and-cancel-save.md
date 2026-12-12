# PRD 165 — Dunning, Failed-Payment Recovery & Cancel-Save / Pause Flows

## Goal

Reduce involuntary and voluntary subscription churn by adding automated Day 0 / Day 3 / Day 7 failed-payment dunning emails, a direct 1-click "Update payment method" flow on the app-wide payment banner, a 2-step cancel-or-pause retention dialog on Billing, and an **Admin → Subscriptions → Retention & dunning** analytics view.

## Locked decisions

- Stripe's webhook remains the sole writer of `subscriptions` state: pausing calls Stripe's `pause_collection`, cancelling opens Stripe's Billing Portal cancel flow, and dunning emails cancel automatically on `invoice.paid` or return to Free.
- Dunning notices are idempotent per `(invoice_id, step)` and claimed optimistically so multiple replicas never double-send.
- Tests never call Stripe: `BillingGateway` adds optional `pauseSubscription` and `paymentMethodUpdate` portal flow, stubbed cleanly in tests.

## Acceptance criteria

- WHEN Stripe delivers `invoice.payment_failed`, the system SHALL insert 3 idempotent `dunning_notices` rows (Day 0, Day 3, Day 7) inside the webhook transaction and send Day 0 immediately after commit.
- WHEN `invoice.paid` arrives or the organisation drops to Free, the system SHALL cancel all remaining pending `dunning_notices` for that organisation.
- WHEN an organisation has a failing payment, the app-wide `PaymentBanner` and Billing page SHALL offer a direct **Update payment method** button opening Stripe's `payment_method_update` portal flow.
- WHEN an org manager clicks **Cancel or pause** on an active subscription, the system SHALL collect an exit reason + optional note, offer a 1-month billing pause, record the outcome in `cancellation_feedback`, and execute pause / keep / Stripe cancel portal accordingly.
- WHEN an admin opens **Admin → Subscriptions → Retention & dunning**, the system SHALL display exit surveys, save rate, saved MRR, active dunning count, and searchable 10/page `DataTable`s for feedback and dunning notices.

## Implementation Notes

- Schema & migration: `packages/db/drizzle/0180_billing-dunning-retention.sql` (`dunning_notices`, `cancellation_feedback`).
- Server: `apps/server/src/modules/billing/dunning.ts`, `retention.ts`, `stripe.ts`, `service.ts`, `routes.ts`, scheduled every 5 min in `index.ts`.
- Web: `apps/web/src/features/billing/banner.tsx`, `cancel-save-dialog.tsx`, `page.tsx`, `apps/web/src/features/admin/subscriptions.tsx`.
- Live verification (2026-12-12, PR #378, `4a61ed2ca`): Railway `server` + `web` `SUCCESS`, `/health/ready` 200, `/api/admin/subscriptions/retention` 401 signed out, `/admin/subscriptions?tab=retention` verified in browser with 4 KPI cards (`Exit surveys: 0`, `Save rate: 0%`, `Saved MRR: £0.00`, `Active dunning invoices: 0`), both empty states, smooth tab switching, 0 console errors, 0 failed network requests.
