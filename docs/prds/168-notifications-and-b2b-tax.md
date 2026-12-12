# PRD 168 — Unified App-Wide Notification Center & B2B Stripe Tax / VAT Collection

## Summary

Deliver two core SaaS primitives in one cohesive release:

- **Part A — Unified App-Wide Notification Center**: A database-backed, real-time in-app inbox (`user_notifications`) with per-category delivery preferences (`notification_preferences`), live SSE push updates via the shared `realtime` hub (`/api/notifications/stream`), a bell popover in `AppShell` (desktop sidebar and mobile header), Account → **Notifications** preference switches, and a one-line `ctx.notify(...)` / `notify(c, ...)` API for buyer routes, hooks and scheduled jobs.
- **Part B — B2B Stripe Tax & VAT/GST ID Collection**: Optional Stripe automatic tax (`STRIPE_AUTOMATIC_TAX`, default `false`) and Checkout VAT/GST ID collection (`STRIPE_TAX_ID_COLLECTION`, default `true`), a dedicated `billing_tax_profiles` table keyed by `organization_id` so workspace managers can save their legal entity name, tax ID (`eu_vat`, `gb_vat`, `us_ein`, `au_abn`, `ca_gst_hst`, `other`), billing country and address even before their first Stripe checkout, best-effort Stripe customer tax sync when a customer exists, and a **Tax & VAT details** card on Organisation → Billing.

## Database

Single Drizzle migration: `packages/db/drizzle/0184_notifications-and-b2b-tax.sql`

## Live verification

- Live verification (2026-12-12, PR #383, `ad35d7555`): Railway `server` + `web` `SUCCESS`, `/health/ready` 200, `/api/notifications`, `/api/notifications/unread-count`, and `/api/organizations/demo/billing/tax-profile` 401 signed out; browser verified `/dashboard` bell popover, `/account?tab=notifications` (10 In-app/Email category toggles), `/organisation/billing` Tax & VAT details card, and `/roadmap` (`lazyRouteComponent` SSR fix — 0 console errors, 0 failed network requests across all 4 pages).

- `user_notifications`: `id` (`ntf_<uuid>`), `user_id` (FK `user.id` cascade), `organization_id` (FK `organization.id` set null), `category`, `title`, `body`, `href`, `actor_name`, `metadata` (jsonb), `read_at`, `created_at`. Indexed on `(user_id, created_at)` and `(user_id, read_at)`.
- `notification_preferences`: composite PK `(user_id, category)`, `in_app` (default `true`), `email` (default `true`), `updated_at`.
- `billing_tax_profiles`: PK `organization_id` (FK `organization.id` cascade), `legal_name`, `tax_id`, `tax_id_type`, `billing_country`, `billing_address`, `updated_at`.
- All non-media text/JSON columns registered in `apps/server/src/modules/media/usage-sources.ts`.

## Contracts & API

- `packages/contracts/src/notifications.ts`: `notificationCategorySchema`, `userNotificationSchema`, `notificationListSchema`, `notificationUnreadCountSchema`, `notificationMarkReadResultSchema`, `notificationPreferenceSchema`, `notificationPreferencesUpdateSchema`, `createNotificationInputSchema`.
- `packages/contracts/src/realtime.ts`: `notification.created` and `notification.read` SSE event payloads on `user:<id>`.
- `packages/contracts/src/billing.ts`: `taxIdTypes`, `taxIdTypeSchema`, `billingTaxProfileSchema`, `billingTaxProfileInputSchema`.
- Server routes:
  - `GET /api/notifications` (`limit`, `unreadOnly`, `category`)
  - `GET /api/notifications/unread-count`
  - `POST /api/notifications/{id}/read`
  - `POST /api/notifications/read-all`
  - `GET /api/notifications/preferences`
  - `PUT /api/notifications/preferences`
  - `GET /api/notifications/stream` (SSE over `realtime`)
  - `GET /api/organizations/{organizationId}/billing/tax-profile` (owner/admin only)
  - `PUT /api/organizations/{organizationId}/billing/tax-profile` (owner/admin only)

## Web UI

- `apps/web/src/features/notifications/{queries.ts,bell.tsx}`: TanStack Query options, `useNotificationsStream` SSE hook, and `NotificationBell` popover mounted in `AppShell` on both desktop and mobile.
- `apps/web/src/features/account/notifications.tsx`: **Notifications** tab on `/account` with per-category `In-app` and `Email` switches.
- `apps/web/src/features/billing/tax-profile-panel.tsx`: **Tax & VAT details** card passed into `BillingDetails` via a slot prop so `BillingDetails` stays pure for unit tests.

## Verification

- `apps/server/tests/integration/notifications-and-tax.test.ts`
- `apps/server/tests/integration/billing.test.ts`
- `apps/server/tests/unit/media-usage-sources.test.ts`
- `apps/web/tests/billing.test.tsx`
- `apps/web/tests/e2e/notifications-and-tax.spec.ts`
- `apps/web/tests/e2e/billing.spec.ts`
