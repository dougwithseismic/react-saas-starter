# PRD 169 — Credit / Token Wallet & Prepaid Top-Up Packs

## Problem
Many startups (especially AI, automation, data, and compute products) pair subscriptions with **prepaid credits**: a monthly allowance included in each plan, one-click top-up packs when a team runs hot, and a strict atomic ledger so concurrent API or workflow requests can never double-spend into a negative balance.

## Scope

### Contracts (`packages/contracts/src/credits.ts`)
- Declarative `creditPlanAllowances` per `PlanId` (`free`: 100/mo, `pro`: 2,500/mo, `team`: 10,000/mo) and `creditTopUpPacks` in GBP (`pack_500`: 500 credits / £10, `pack_2500`: 2,500 credits / £40, `pack_10000`: 10,000 credits / £120).
- Ledger entry kinds: `grant`, `topup`, `debit`, `refund`, `adjustment`, `expire`.
- Zod schemas for organisation credit summary, paginated ledger, top-up checkout request/response, and admin credit adjustment.

### Database (`packages/db/src/schema/credits.ts`, migration `0185_credits.sql`)
- `credit_balances`: `organization_id` (PK, FK cascade to `organization`), `balance` (integer >= 0), `lifetime_granted`, `lifetime_spent`, `low_balance_threshold`, `low_balance_alerted_at`, `updated_at`.
- `credit_ledger`: append-only double-entry journal (`id`, `organization_id`, `kind`, `delta`, `balance_after`, `reason`, `idempotency_key` unique per org when non-null, `actor_user_id`, `metadata` jsonb, `created_at`).
- Register non-media text/json columns in `apps/server/src/modules/media/usage-sources.ts`.

### Server (`apps/server/src/modules/credits/`)
- Atomic `SELECT ... FOR UPDATE` transactions in `service.ts`:
  - `getSummary(organizationId)` (ensures idempotent monthly Free/plan grant if due, returns balance, plan allowance, lifetime stats, packs, top-up availability, recent entries).
  - `grantCredits`, `spendCredits` (refuses with `402 INSUFFICIENT_CREDITS` when balance < amount; fires a once-per-drop in-app low-balance notification when crossing below threshold), `refundCredits`.
  - `grantMonthlyAllowance(organizationId, planId, periodKey)` wired into billing's `invoicePaid` listener so paid renewals credit automatically with deterministic idempotency key `invoice:<invoiceId>`.
  - `createTopUpCheckout` creating a one-off Stripe Checkout session (`mode: "payment"`, `metadata: { kind: "credit_topup", organizationId, packId, credits }`), fulfilled exclusively by Stripe's webhook (`checkout.session.completed` when `payment_status === "paid"`).
- Routes:
  - Org: `GET /api/organizations/:id/credits`, `GET /api/organizations/:id/credits/ledger`, `POST /api/organizations/:id/credits/topup`.
  - Admin: `GET /api/admin/credits`, `POST /api/admin/credits/adjust` (admin-only + audited).
- Extensible `defineApp` integration:
  - `ctx.credits` (`balance`, `spend`, `grant`, `refund`) on Hook, Job, and Agent Tool contexts.
  - `requireCredits(amount, reason)` middleware + `spendCredits(c, input)` helper for `/api/app/*` routes.

### Web (`apps/web/src/features/credits/`)
- Organisation → Billing **Credits & Top-Ups** card (passed as a slot to keep `BillingDetails` pure): current balance hero, monthly allowance progress, one-click top-up pack cards, and paginated ledger `DataTable`.
- **Admin → Credits** (`/admin/credits`, registered in `admin/nav.ts` and `admin-search/registry.ts`): 4 KPI cards, searchable organisation balances `DataTable` with **Adjust credits** dialog, and global credit ledger `DataTable`.

### Acceptance Criteria
- Concurrent `spendCredits` calls never allow negative balance; repeated `idempotencyKey` is deduplicated cleanly.
- Stripe webhook `checkout.session.completed` with `metadata.kind === "credit_topup"` credits the organisation exactly once (idempotent on `session.id`).
- Insufficient balance returns `402` with `code: "INSUFFICIENT_CREDITS"`.
- Admin adjustments require admin role, reject read-only demo viewers with 403, and write an audit log entry.
- Handbook (`docs/handbook/20-billing.md`, `docs/handbook/42-hooks.md`), `docs/public/57-hooks.md`, and `code-api-reference.ts` updated.
