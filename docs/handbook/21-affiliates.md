---
title: Affiliates
summary: The affiliate program, from application and referral link through campaign tags, attribution, commissions on paid invoices, custom rates, fraud flags, emails, dashboards, refunds, monthly statements and recorded payouts.
area: Product
order: 21
---

## What it does

People apply to promote the product. An admin approves them, which gives them a code and a link
(`/?ref=<code>`). Affiliates can point the link at any published site page and add a campaign
tag (`&via=<tag>`) to see which place they shared it works. When a visitor comes through the
link, signs up and their organisation pays, the affiliate earns a share of each payment for a
set number of months. Commissions wait out a refund window, then become payable. Each month an
admin opens the statement, pays affiliates outside the app (bank, PayPal or Wise) and records
each payout.

Affiliates get a dashboard with 30-day trends, conversion, balances, a link builder and
per-tag numbers, and emails when their application is decided, they earn and they're paid.
Admins get a program overview, can give one affiliate their own rate, and judge flags raised
for self-referral or a high refund rate. The marketing site has a Partner program page
(`/partners`) whose numbers come from the live terms.

The example terms are 20% of each paid invoice after tax, for 12 months from the first
payment, with a 60-day cookie, a 30-day refund window and a payout minimum of 50.00 in USD, EUR
and GBP. Set your own before inviting anyone.

## How it works

**Terms** are `affiliateTerms` in `packages/contracts/src/affiliates.ts`: `commissionPercent`,
`commissionMonths` (`null` means for as long as the organisation pays), `cookieDays`,
`refundWindowDays` and `payoutMinimums` (smallest currency unit per currency). The affiliate
page, the partner page and the server read the same object. A change applies to new
commissions only; each commission stores the rate it was written with.

**Applications.** Any signed-in user applies at `/affiliates` with a pitch, an optional website
and payout details (`affiliateApplicationSchema`). Every user with `role = 'admin'` is emailed
that an application is waiting. An admin decides with
`POST /api/admin/affiliates/{affiliateId}/decision`:

| Decision | From | To |
| --- | --- | --- |
| `approve` | `applied`, `rejected` | `approved` (gets a code like `ada-1f2e3d`) |
| `reject` | `applied` | `rejected` |
| `suspend` (Pause in the admin) | `approved` | `suspended` |
| `reinstate` | `suspended` | `approved` |

Codes are made from the name plus six random hex characters; affiliates can't choose them. A
suspended affiliate's link stops counting and new invoices earn nothing; what they earned
already still approves and gets paid. When an affiliate deletes their account, the affiliate
plugin sets the row to `closed`, unlinks the user and clears website, pitch and payout details.
Commissions and payouts stay so the books add up.

**Links, tags and the cookie.** `captureReferral` (`apps/web/src/features/affiliates/referral.ts`)
runs before the router on every page. It removes `ref` and `via` from the address and posts
both to `POST /api/affiliates/visits`. The server keeps `via` only if `parseCampaignTag`
accepts it (up to 32 lowercase letters, digits and `-`); anything else is dropped and the
visit still counts. If the code belongs to an approved affiliate, the server counts the visit
(`affiliate_visits`, one row per affiliate, UTC day and tag; no tag is stored as `''`) and sets
the `affiliate_ref` cookie to `code` or `code.tag`: HttpOnly, SameSite=Lax, Secure in
production, for `cookieDays`. Cookies set before tags existed still read. A live affiliate's
cookie is not replaced, so the first touch wins.

**Attribution** happens in the Better Auth plugin (`modules/affiliates/plugin.ts`):

- On sign-up, the cookie's affiliate and tag are stored on the new user (`affiliate_signups`).
- On `/organization/create`, the organisation is attributed to the affiliate its creator signed
  up through, or else the cookie's (`affiliate_referrals`, one per organisation, never
  reassigned). The tag comes from whichever touch won.
- Nobody is attributed their own organisation.
- A new referral is checked for self-referral flags (below).
- Errors are logged and never block sign-up or organisation creation.

**Rates.** By default every affiliate earns at the terms. An admin can set one affiliate's
`commissionPercent` and `commissionMonths` with `PUT /api/admin/affiliates/{affiliateId}/rate`;
`{ "rate": null }` goes back to the terms. Each change is a row in `affiliate_rate_changes`
with who made it and when, shown as history on the admin's affiliate page. `rateAt` in
`commissions.ts` uses the latest change at or before the invoice's paid time, so a change
applies to payments after it, months limit included. The refund window and payout minimums
always come from the terms.

**Commissions** are written only by billing's invoice listeners (`commissionHooks` in
`commissions.ts`, passed to billing as `affiliates.hooks`). On `invoicePaid` for an attributed
organisation, it first records the payment in `affiliate_referred_payments` (amount before tax
and refunds, one row per invoice, earning or not), which feeds the referred-revenue charts.
Then, if the affiliate is approved and the referral isn't voided, it records the first paid
time and, while the payment is within the affiliate's `commissionMonths`, writes one `pending`
commission per invoice (unique on invoice): the rate of `amountPaid - tax`, in the invoice
currency, carrying the referral's tag. The months end a day before the anniversary, so a
12-month term pays 12 monthly invoices. $0 invoices earn nothing. Each listener runs in a
savepoint; if it fails, its writes are undone, the error is logged and the billing event still
commits. Analytics and the "you earned" email go out through `afterCommit`. Referred revenue
counts from migration `0007` on; earlier payments aren't backfilled.

**Refunds and disputes** arrive as `invoiceRefunded`. A partial refund shrinks the commission
in proportion; a full refund sets it to 0 and `reversed`. A lost chargeback counts as a refund
of the disputed amount; a won one changes nothing. The largest refunded total wins, so
redelivered or out-of-order events can't double count. A refund that arrives before
`invoice.paid` is kept in `affiliate_early_refunds` and applied when the paid event comes. Both
listeners take `pg_advisory_xact_lock` per invoice. A refund after payout leaves the commission
`paid` and records the refund; nothing is clawed back. After each refund or chargeback the
listener checks the affiliate's refund rate (below).

**Flags** (`flags.ts`, table `affiliate_flags`) are for an admin to judge; nothing is rejected
automatically. Each is raised once per affiliate, kind and subject, and a resolved flag is not
raised again.

| Kind | Raised when | About |
| --- | --- | --- |
| `email_match` | the referred user's email is the affiliate's mailbox (Gmail dots and `+suffix` ignored) or shares a company domain; public mail providers don't count | the referral |
| `same_ip` | the referred user and the affiliate have a Better Auth session from the same address; loopback and private addresses are ignored and the address isn't shown | the referral |
| `refund_rate` | at least 3 of the affiliate's commissions exist and 30% or more were refunded or disputed (`flagThresholds`) | the affiliate |

`POST /api/admin/affiliates/flags/{flagId}` with `dismiss` closes a flag. `reverse` voids the
referral (`voided_at`): its unpaid `pending` and `approved` commissions become `reversed` with
amount 0, its later payments earn nothing (they still count as referred revenue), and its other
open flags close. Paid commissions stay paid, as with refunds. A `refund_rate` flag can only be
dismissed (409 on reverse); pause the affiliate instead. Reversing locks the referral first,
then its commissions, the same order as the listener.

**Emails** (`notify.ts`) go through `modules/auth/email.ts` with one Loops template,
`LOOPS_AFFILIATE_TEMPLATE_ID`, which shows a subject and body passed as data variables. They
need `LOOPS_API_KEY` too; without them each email is logged in development and skipped
elsewhere. An affiliate is told when their application is approved or rejected (pausing and
reinstating send nothing), when a commission is earned and when a payout is recorded; each of
the three can be turned off on their dashboard (`notify_decisions`, `notify_commissions`,
`notify_payouts`, via `PATCH /api/affiliates/me/notifications`). Admins are emailed about new
applications. Emails are sent after the work commits and a failure is logged, never raised.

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

**Dashboards** (`stats.ts`) count UTC days over the last 30 (`growthDays`).
`GET /api/affiliates/me/dashboard` gives an affiliate daily visits, sign-ups, paying customers
and earnings; conversion from visit to sign-up and sign-up to paid (capped at 100%, because a
cookie can attribute an organisation whose creator didn't sign up through the link); pending,
approved and paid balances; the next payout date (the first of next month); their rate; per-tag
visits, sign-ups, customers and earnings (all time, untagged last); the published site pages to
link to; and their email settings. `GET /api/admin/affiliates/overview` gives the program's
daily visits, referred sign-ups, referred revenue and commissions, the top five affiliates by
referred revenue (several currencies are ranked by the sum of their smallest units), the
applications waiting and the open flags. `GET /api/admin/affiliates/{affiliateId}` gives one
affiliate with their rate, rate history, flags and tags.

**The read token.** Set `AFFILIATES_READ_TOKEN` (at least 32 characters) to let an agent or
script read reports with `Authorization: Bearer <token>`. It is compared in constant time.
While unset, every token is refused.

| Route | Access |
| --- | --- |
| `POST /api/affiliates/visits` | public |
| `GET`, `POST /api/affiliates/me`; `GET /api/affiliates/me/dashboard`; `PATCH /api/affiliates/me/payout`, `/me/notifications` | signed in |
| `GET /api/admin/affiliates`, `/overview`, `/applications`, `/statements/{month}`, `/statements/{month}/export` | admin session or read token |
| `GET /api/admin/affiliates/commissions`, `/payouts`, `/flags`, `/{affiliateId}`, `/{affiliateId}/payout-details` | admin session |
| `POST /api/admin/affiliates/payouts`, `/flags/{flagId}`, `/{affiliateId}/decision`; `PUT /api/admin/affiliates/{affiliateId}/rate` | admin session |

`adminAccess` in `access.ts` answers 401 with no session or a wrong token, 403 for a non-admin
session, and 403 for the token on an admin-only route. Only a `Bearer` header counts as a
token, so HTTP Basic auth on a staging site doesn't interfere. Payout details are never in the
export or the token's views.

**Agent tools.** Four tools in `apps/server/src/modules/agent-tools/tools.ts` reach the program
through the affiliates service (see [Agent tools](agent-tools)): `get_affiliate_terms`
(public), `get_my_affiliate_summary` (signed in; the same data as `GET /api/affiliates/me`),
`list_affiliate_applications` and `decide_affiliate_application` (admins only; the latter takes
an affiliate id and any of the four decisions, and sends the same decision emails).

**Web.** `/affiliates` (`features/affiliates/page.tsx`) shows the terms, the application,
status, payout details and recent commissions. For approved and paused affiliates it shows the
dashboard (`features/affiliates/dashboard.tsx`): trend tiles, conversion, balances and next
payout, their rate, the link builder (approved only: pick a published page, add a tag, copy),
the campaign tag table and email switches. Admins use `/admin/affiliates`
(`features/admin/affiliates.tsx`) with tabs `overview` (the default), `applications`,
`affiliates`, `commissions`, `statement` and `payouts`. `?tab=affiliates&selected=<id>` opens
one affiliate's page with the rate editor, rate history, flags and tags
(`features/admin/affiliate-growth.tsx`, which also holds the overview and flag rows). The tab,
month and selected affiliate are in the URL (`affiliateAdminSearch` in
`features/admin/search.ts`).

**The partner page.** `/partners` is a site page from the template
(`packages/contracts/src/site-template/pages/partners.ts`), editable in the site editor like
any other. Its `AffiliateProgram` block (`apps/web/src/features/site/blocks/pages/program.tsx`)
draws the rate, months, cookie and payout cards from `affiliateTerms`, so they aren't editable
text and can't promise what the program doesn't pay; the heading, steps and button are
editable. It is `/partners` because `/affiliates` is the app's route. Existing sites get it
from Admin → Pages → Install site template.

## Where it lives

- `packages/contracts/src/affiliates.ts`: terms, commission maths, statuses, decisions, campaign tags, rates, flags, notification settings, dashboard and overview DTOs, month helpers.
- `packages/contracts/src/money.ts`: currency decimals as Stripe counts them.
- `apps/server/src/modules/affiliates/service.ts`: `createAffiliates`; visits, applications, decisions, statements, CSV, payouts, rates, dashboards, notification settings.
- `apps/server/src/modules/affiliates/commissions.ts`: `commissionHooks`, `rateAt`, `approveDueCommissions`, refund maths, referred payments.
- `apps/server/src/modules/affiliates/referrals.ts`: the `affiliate_ref` cookie and its tag, visits, sign-up and organisation attribution, account closing.
- `apps/server/src/modules/affiliates/flags.ts`: email and address signals, the refund-rate check, dismiss and reverse.
- `apps/server/src/modules/affiliates/notify.ts`: the affiliate and admin emails.
- `apps/server/src/modules/affiliates/stats.ts`: daily series, per-tag numbers, top affiliates, landing pages.
- `apps/server/src/modules/affiliates/plugin.ts`: the Better Auth plugin: attribution on sign-up and organisation creation, closing the row on account deletion.
- `apps/server/src/modules/affiliates/access.ts`: `adminAccess`, `tokenMatches`, `bearerToken`.
- `apps/server/src/modules/affiliates/routes.ts`: the routes above.
- `apps/server/src/config/env.ts`: `AFFILIATES_READ_TOKEN`, `LOOPS_AFFILIATE_TEMPLATE_ID`.
- `packages/db/src/schema/affiliates.ts`: `affiliates`, `affiliate_visits`, `affiliate_signups`,
  `affiliate_referrals`, `affiliate_commissions`, `affiliate_payouts`, `affiliate_early_refunds`,
  `affiliate_rate_changes`, `affiliate_flags`, `affiliate_referred_payments`.
- `packages/db/drizzle/0007_affiliates-growth.sql`: tags, rates, flags, referred payments and
  email settings. The `affiliate_visits` primary key change was reordered by hand to follow
  the `tag` column it needs.
- `apps/web/src/features/affiliates/`: `page.tsx`, `dashboard.tsx`, `referral.ts`, `queries.ts`, `copy.ts` (terms in words).
- `apps/web/src/features/admin/affiliates.tsx` and `affiliate-growth.tsx`: the admin tabs, overview, affiliate page, rate editor and flags.
- `apps/web/src/features/site/blocks/pages/program.tsx` and
  `packages/contracts/src/site-template/pages/partners.ts`: the partner page.

## Change it

### Change the terms

1. Edit `affiliateTerms` in `packages/contracts/src/affiliates.ts`.
2. Check the wording in `termsLines` (`apps/web/src/features/affiliates/copy.ts`) and
   `programFacts` (`program.tsx`) still reads well, and update the expected lines in
   `apps/web/tests/affiliates.test.tsx` and `apps/web/tests/affiliates-growth.test.tsx`.
3. Existing commissions keep their rate and approval date. Affiliates with their own rate keep
   it.

### Give one affiliate a better rate

1. Open Admin → Affiliates → Affiliates and select the affiliate.
2. Set the percent and months in the rate editor and save. "Use the program's terms" goes
   back to the terms.
3. Invoices paid from then on use the new rate; the change shows in the history.

### Judge a flag

1. Open flags from the overview or the affiliate's page and read the reason.
2. Dismiss it if the referral is fine. Reverse it to void the referral and zero its unpaid
   commissions. For a `refund_rate` flag, dismiss it and pause the affiliate if needed.

### Send the emails

1. Create a Loops transactional template that shows the `subject` and `body` data variables
   and links to `url`.
2. Set `LOOPS_API_KEY` and `LOOPS_AFFILIATE_TEMPLATE_ID` on the server and restart.
3. To change the wording, edit `copy` in `notify.ts`.

### Give an agent read access

1. Generate a token: `openssl rand -base64 48`.
2. Set `AFFILIATES_READ_TOKEN` on the server and restart.
3. Call `GET /api/admin/affiliates/statements/2026-10` or `/api/admin/affiliates/overview`
   with `Authorization: Bearer <token>`.

### Pay affiliates for a month

1. Open Admin → Affiliates → Statement and pick the month.
2. Download the CSV, show payout details for each due row and pay outside the app.
3. Record each payout with its method and reference. A 409 means the owed amount changed;
   reload and try again.

## Rules

- Only billing's invoice listeners create commissions. Never insert into
  `affiliate_commissions` from a route or a script. The one other writer is reversing a flag,
  which only zeroes unpaid commissions in a locked transaction.
- Admin routes check the user's `role` on the server through `adminAccess`. The web app hiding
  the menu is not a check.
- Tests never call Stripe: use the event fixtures and signed payloads.
- The read token only reads reports. Keep payout details out of the token's views and the CSV.
- Commission listeners must not fail a billing event: keep them in a savepoint. Emails go out
  after commit and never fail the work.
- Flags are for an admin to judge. Don't reject or reverse automatically.
- Never reassign an organisation's attribution once written; voiding it is the only change.
- A campaign tag that doesn't parse is dropped, never a reason to refuse the visit.

## Check it

- `pnpm --filter @repo/server exec tsx --test tests/unit/affiliates.test.ts tests/unit/affiliates-growth.test.ts`:
  commission maths, tax, months, refunds, CSV, decimals, the token and `Bearer` parsing; tag
  parsing, the cookie, email signals, shared addresses, daily series and the payout date.
- `TEST_DATABASE_URL=<migrated disposable db> pnpm --filter @repo/server test` adds
  `tests/integration/affiliates.test.ts` ("affiliates refer, earn, get approved and get paid")
  and `tests/integration/affiliates-growth.test.ts` ("affiliate growth: tags, dashboards,
  rates, flags and emails"): attribution, signed Stripe events, refunds, chargebacks, approval,
  statements, payouts, tags through to commissions, dashboard numbers, rates before and after a
  change, all three flags with dismiss and reverse, email settings, and 401/403 on every admin
  route. Server tests run one file at a time (`--test-concurrency=1`) because reads approve due
  commissions across the shared database.
- `pnpm --filter @repo/web exec vitest run tests/affiliates.test.tsx tests/affiliates-growth.test.tsx`
  and `pnpm --filter @repo/web exec playwright test tests/e2e/affiliates.spec.ts` (tagged
  visit, application, admin payout, the affiliate dashboard and link builder, and the admin
  overview, flag dismissal and rate change).
- By hand: make yourself an admin (`UPDATE "user" SET role = 'admin' WHERE email = '...';`),
  apply at `/affiliates` with a second account, approve it at `/admin/affiliates`, build a link
  with a tag on its dashboard, then open the link in a private window and sign up. The
  affiliate's tag table and the admin overview should count the visit and sign-up.
