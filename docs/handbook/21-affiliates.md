---
title: Affiliates
summary: The affiliate program, from application and referral link through attribution, commissions on paid invoices, refunds, monthly statements and recorded payouts.
area: Product
order: 21
---

## What it does

People apply to promote the product. An admin approves them, which gives them a code and a link
(`/?ref=<code>`). When a visitor comes through the link, signs up and their organisation pays,
the affiliate earns a share of each payment for a set number of months. Commissions wait out a
refund window, then become payable. Each month an admin opens the statement, pays affiliates
outside the app (bank, PayPal or Wise) and records each payout.

The example terms are 20% of each paid invoice after tax, for 12 months from the first
payment, with a 60-day cookie, a 30-day refund window and a payout minimum of 50.00 in USD, EUR
and GBP. Set your own before inviting anyone.

## How it works

**Terms** are `affiliateTerms` in `packages/contracts/src/affiliates.ts`: `commissionPercent`,
`commissionMonths` (`null` means for as long as the organisation pays), `cookieDays`,
`refundWindowDays` and `payoutMinimums` (smallest currency unit per currency). The affiliate
page and the server read the same object. A change applies to new commissions only; each
commission stores the rate it was written with.

**Applications.** Any signed-in user applies at `/affiliates` with a pitch, an optional website
and payout details (`affiliateApplicationSchema`). An admin decides with
`POST /api/admin/affiliates/{affiliateId}/decision`:

| Decision | From | To |
| --- | --- | --- |
| `approve` | `applied`, `rejected` | `approved` (gets a code like `ada-1f2e3d`) |
| `reject` | `applied` | `rejected` |
| `suspend` | `approved` | `suspended` |
| `reinstate` | `suspended` | `approved` |

Codes are made from the name plus six random hex characters; affiliates can't choose them. A
suspended affiliate's link stops counting and new invoices earn nothing; what they earned
already still approves and gets paid. When an affiliate deletes their account, the affiliate
plugin sets the row to `closed`, unlinks the user and clears website, pitch and payout details.
Commissions and payouts stay so the books add up.

**Links and the cookie.** `captureReferral` (`apps/web/src/features/affiliates/referral.ts`)
runs before the router on every page. It removes `ref` from the address and posts the code to
`POST /api/affiliates/visits`. If the code belongs to an approved affiliate, the server counts
the visit (`affiliate_visits`, one row per affiliate per UTC day) and sets the `affiliate_ref`
cookie: HttpOnly, SameSite=Lax, Secure in production, for `cookieDays`. A live affiliate's
cookie is not replaced, so the first touch wins.

**Attribution** happens in the Better Auth plugin (`modules/affiliates/plugin.ts`):

- On sign-up, the cookie's affiliate is stored on the new user (`affiliate_signups`).
- On `/organization/create`, the organisation is attributed to the affiliate its creator signed
  up through, or else the cookie's (`affiliate_referrals`, one per organisation, never changed).
- Nobody is attributed their own organisation.
- Errors are logged and never block sign-up or organisation creation.

**Commissions** are written only by billing's invoice listeners (`commissionHooks` in
`commissions.ts`, passed to billing as `affiliates.hooks`). On `invoicePaid` for an attributed
organisation with an approved affiliate, it records the first paid time and, while the payment
is within `commissionMonths`, writes one `pending` commission per invoice (unique on invoice):
`commissionPercent` of `amountPaid - tax`, in the invoice currency. The months end a day before
the anniversary, so a 12-month term pays 12 monthly invoices. $0 invoices earn nothing. Each
listener runs in a savepoint; if it fails, its writes are undone, the error is logged and the
billing event still commits. Analytics go out through `afterCommit`.

**Refunds and disputes** arrive as `invoiceRefunded`. A partial refund shrinks the commission
in proportion; a full refund sets it to 0 and `reversed`. A lost chargeback counts as a refund
of the disputed amount; a won one changes nothing. The largest refunded total wins, so
redelivered or out-of-order events can't double count. A refund that arrives before
`invoice.paid` is kept in `affiliate_early_refunds` and applied when the paid event comes. Both
listeners take `pg_advisory_xact_lock` per invoice. A refund after payout leaves the commission
`paid` and records the refund; nothing is clawed back.

**Approval.** A `pending` commission turns `approved` when its refund window ends.
`approveDueCommissions` runs before API reads, and `apps/server/src/index.ts` also runs it
hourly. The approval time is the end of the window, not when the sweep ran.

**Statements and payouts.** `GET /api/admin/affiliates/statements/{month}` (`YYYY-MM`, UTC)
lists, per affiliate and currency, what is owed (approved and unpaid by the month's end,
carry-over included), paid that month, still pending, the minimum and whether it's due. The
minimum is advice: an admin can still pay a smaller balance. `/export` returns a CSV with one
line per commission (decimal amounts, CRLF lines, formula-like cells prefixed with `'`).
`POST /api/admin/affiliates/payouts` records a payout. It must match the owed amount or it gets
409 with the current figure; the covered commissions turn `paid`.

**The read token.** Set `AFFILIATES_READ_TOKEN` (at least 32 characters) to let an agent or
script read reports with `Authorization: Bearer <token>`. It is compared in constant time.
While unset, every token is refused.

| Route | Access |
| --- | --- |
| `POST /api/affiliates/visits` | public |
| `GET`, `POST /api/affiliates/me`; `PATCH /api/affiliates/me/payout` | signed in |
| `GET /api/admin/affiliates`, `/applications`, `/statements/{month}`, `/statements/{month}/export` | admin session or read token |
| `GET /api/admin/affiliates/commissions`, `/payouts`, `/{affiliateId}/payout-details` | admin session |
| `POST /api/admin/affiliates/payouts`, `/{affiliateId}/decision` | admin session |

`adminAccess` in `access.ts` answers 401 with no session or a wrong token, 403 for a non-admin
session, and 403 for the token on an admin-only route. Only a `Bearer` header counts as a
token, so HTTP Basic auth on a staging site doesn't interfere. Payout details are never in the
export or the token's views.

**Web.** `/affiliates` (`features/affiliates/page.tsx`) shows the terms, the application,
status, link, visits, sign-ups, paying customers, earnings and payout details. Admins use
`/admin/affiliates` (`features/admin/affiliates.tsx`) with tabs `applications`, `affiliates`,
`commissions`, `statement` and `payouts`; the tab and month are in the URL
(`affiliateAdminSearch` in `features/admin/search.ts`).

## Where it lives

- `packages/contracts/src/affiliates.ts`: terms, commission maths, statuses, decisions, DTOs, month helpers.
- `packages/contracts/src/money.ts`: currency decimals as Stripe counts them.
- `apps/server/src/modules/affiliates/service.ts`: `createAffiliates`; visits, applications, decisions, statements, CSV, payouts.
- `apps/server/src/modules/affiliates/commissions.ts`: `commissionHooks`, `approveDueCommissions`, refund maths.
- `apps/server/src/modules/affiliates/referrals.ts`: the `affiliate_ref` cookie, sign-up and organisation attribution, account closing.
- `apps/server/src/modules/affiliates/plugin.ts`: the Better Auth plugin: attribution on sign-up and organisation creation, closing the row on account deletion.
- `apps/server/src/modules/affiliates/access.ts`: `adminAccess`, `tokenMatches`, `bearerToken`.
- `apps/server/src/modules/affiliates/routes.ts`: the routes above.
- `packages/db/src/schema/affiliates.ts`: `affiliates`, `affiliate_visits`, `affiliate_signups`,
  `affiliate_referrals`, `affiliate_commissions`, `affiliate_payouts`, `affiliate_early_refunds`.
- `apps/web/src/features/affiliates/`: `page.tsx`, `referral.ts`, `queries.ts`, `copy.ts` (terms in words).
- `apps/web/src/features/admin/affiliates.tsx`: the admin tabs.

## Change it

### Change the terms

1. Edit `affiliateTerms` in `packages/contracts/src/affiliates.ts`.
2. Check the wording in `termsLines` (`apps/web/src/features/affiliates/copy.ts`) still reads
   well, and update the expected lines in `apps/web/tests/affiliates.test.tsx`.
3. Existing commissions keep their rate and approval date.

### Give an agent read access

1. Generate a token: `openssl rand -base64 48`.
2. Set `AFFILIATES_READ_TOKEN` on the server and restart.
3. Call `GET /api/admin/affiliates/statements/2026-10` with `Authorization: Bearer <token>`.

### Pay affiliates for a month

1. Open Admin → Affiliates → Statement and pick the month.
2. Download the CSV, show payout details for each due row and pay outside the app.
3. Record each payout with its method and reference. A 409 means the owed amount changed;
   reload and try again.

## Rules

- Only billing's invoice listeners write commissions. Never write `affiliate_commissions`
  from a route or a script.
- Admin routes check the user's `role` on the server through `adminAccess`. The web app hiding
  the menu is not a check.
- The read token only reads reports. Keep payout details out of the token's views and the CSV.
- Commission listeners must not fail a billing event: keep them in a savepoint.
- Never change an organisation's attribution once written.

## Check it

- `pnpm --filter @repo/server exec tsx --test tests/unit/affiliates.test.ts`: commission maths,
  tax, months, refunds, CSV, decimals, the token and `Bearer` parsing.
- `TEST_DATABASE_URL=<migrated disposable db> pnpm --filter @repo/server test` adds
  `tests/integration/affiliates.test.ts` ("affiliates refer, earn, get approved and get paid"):
  attribution, signed Stripe events, refunds, chargebacks, approval, statements, payouts and
  admin access.
- `pnpm --filter @repo/web exec vitest run tests/affiliates.test.tsx` and
  `pnpm --filter @repo/web exec playwright test tests/e2e/affiliates.spec.ts`.
- By hand: make yourself an admin (`UPDATE "user" SET role = 'admin' WHERE email = '...';`),
  apply at `/affiliates` with a second account, approve it at `/admin/affiliates`, then open its
  link in a private window and sign up.
