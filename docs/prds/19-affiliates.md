# PRD 19: starter, the affiliate program

## Goal

An app made from the starter has its own affiliate program: people sign up as affiliates, share
a link, and earn a commission on what the customers they bring pay. The affiliates desk
(PRD 17) recruits and runs it.

## Locked decisions

- Built in, not bought. Hosted tools (Rewardful, FirstPromoter, Tolt, PartnerStack) charge a
  monthly fee and keep the data. Built in, the program costs nothing until it pays, its numbers
  sit in the app's own database where the desk reads them, and the terms are configuration.
- Any signed-in user can apply to be an affiliate. An admin approves them (or the desk prepares
  the approval for a person). An approved affiliate gets a code and a link (`/?ref=<code>`).
- A visit with `ref` sets a first-party cookie for the configured number of days. Attribution is
  saved on the organisation when it's created, first touch wins, and it never changes after.
  Nobody earns on their own organisation.
- When an attributed organisation's invoice is paid (PRD 18's webhook), the app writes a
  commission: the configured rate on the amount paid net of tax, in the invoice's currency, for
  the configured number of months (or for life). It starts `pending`, becomes `approved` after
  the refund window, and `paid` when an admin records the payout. A refund reverses it.
- Payouts are made by a person (bank transfer, PayPal, Wise) and recorded in the app, with an
  export for the month. Stripe Connect is the parking lot.
- The affiliate's page: their link, visits, sign-ups, paying customers, commission pending,
  approved and paid, and the terms.
- Admin pages: applications, affiliates, commissions, payouts, the month's export.
- An admin API (read for the desk, with a scoped token): affiliates, commissions owed by month,
  applications waiting.
- PostHog events: referral visit, referred sign-up, referred subscription, commission earned.

## Acceptance criteria

1. WHEN a visitor arrives with a valid `ref`, signs up and creates an organisation THE
   organisation SHALL be attributed to that affiliate.
2. WHEN that organisation's invoice is paid THE affiliate SHALL get one pending commission at the
   configured rate; WHEN the invoice is refunded THE commission SHALL be reversed.
3. WHEN an affiliate refers their own organisation THE app SHALL attribute nothing.
4. WHEN the refund window passes THE commission SHALL become approved, and the month's export
   SHALL list it.
5. WHEN an admin records a payout THE commissions it covers SHALL be marked paid, with who and
   when.

## Implementation Notes

Built on the `autopilot/19-affiliates` branch.

### Who counts as an admin

The starter had no app-wide admin, only organisation roles. It now has a `role` column on the
user (`user` by default, `admin` for the program's admins), declared to Better Auth as an
additional field with `input: false`. Sign-up and update-user can't set it, and the
integration test checks both. Someone with database access makes an admin:
`UPDATE "user" SET role = 'admin' WHERE email = '...'`. Every admin route reads the role from
the session on the server, and sessions aren't cached in a cookie, so a change applies on the
next request. The web app only hides the admin link; the server refuses non-admins with 403.

Better Auth's admin plugin was the other option. It brings banning, impersonation, user
management endpoints and changes to sessions, which is far more surface than approving
affiliates and recording payouts needs. An app that later wants those can adopt the plugin,
which reads the same `role` column.

### What was built

- **Terms** (`packages/contracts/src/affiliates.ts`, next to the plans): 20% for 12 months
  after the first payment (`null` means for life), a 60-day cookie, a 30-day refund window and
  a payout minimum per currency. Also the commission maths, month helpers and the DTOs.
- **Database** (`packages/db/src/schema/affiliates.ts`, migrations `0003_admin-role.sql` and
  `0004_affiliates.sql`):
  - `affiliates`: one per user, with status, code, pitch and payout details.
  - `affiliate_visits`: a count per affiliate per UTC day.
  - `affiliate_signups`: the affiliate a new account came through.
  - `affiliate_referrals`: one per organisation, never replaced, with the first paid time.
  - `affiliate_commissions`: one per invoice (unique), with the rate, base, tax, refunded
    amount and status times.
  - `affiliate_payouts`: who recorded each payout, when, how and the reference.
- **Applications**: any signed-in user applies with a pitch and payout details. An admin
  approves (which gives a code like `ada-1f2e3d` and the link `/?ref=<code>`), rejects,
  suspends or reinstates. A rejected user can apply again.
- **Attribution**:
  - The web app reads `ref` on any page, removes it from the address and posts it to
    `POST /api/affiliates/visits`. If the code is an approved affiliate's, the server counts
    the visit and sets the `affiliate_ref` cookie (HttpOnly, SameSite=Lax, Secure in
    production) for the cookie days. It doesn't replace a live affiliate's cookie, so the
    first touch wins.
  - At sign-up, a Better Auth hook records the affiliate from the cookie on the new account.
  - When an organisation is created, it's attributed to the affiliate its creator signed up
    through, or else to the cookie's. An attribution is never changed.
  - Nobody is attributed their own organisation.
  - Hook errors are logged and never block sign-up or organisation creation.
- **Commissions**: billing's `invoicePaid` listener, inside the webhook transaction. For an
  attributed organisation it records the first paid time, then writes one `pending`
  commission at the rate on the amount paid minus tax, in the invoice's currency, while the
  payment falls in the commission months. A redelivered invoice writes nothing new.
- **Refunds**: billing now handles `charge.refunded` and passes `invoiceRefunded` listeners
  the refunded invoice. A partial refund shrinks the commission in proportion; a full refund
  sets it to 0 and `reversed`.
- **Approval**: a pending commission turns `approved` when its refund window ends. Pages and
  the API approve what's due before they read, and the server also sweeps hourly. The approval
  time is the end of the window, not when the sweep ran.
- **Statements and payouts**:
  - The month's statement lists, per affiliate and currency, what's owed (approved and unpaid
    by the month's end, carry-over included), what was paid that month, what's still pending,
    the minimum and whether it's due.
  - The export is a CSV with one line per commission.
  - Recording a payout covers everything owed to that affiliate in that currency up to the
    month's end. It must match the owed amount, so a stale page can't record the wrong total
    (409 with the current amount). The covered commissions turn `paid` with the payout, the
    time and the admin who recorded it.
- **API**: under `/api/affiliates` (the affiliate's own) and `/api/admin/affiliates`, all in
  the OpenAPI document.
  - Admin session only: decisions, commissions, payouts, recording a payout, payout details.
  - Admin session or the read token (`Authorization: Bearer <AFFILIATES_READ_TOKEN>`):
    affiliates, applications waiting, and the month's statement and export. These are what
    the desk reads. The token is compared in constant time; while it's unset every token is
    refused. A token on any other admin route gets 403.
- **Analytics**: the server sends `affiliate.referred_signup`, `affiliate.referred_subscription`
  and `affiliate.commission_earned` after the transaction commits. The browser sends
  `affiliate_referral_visit` once the server accepts a code, so PostHog ties the anonymous
  visit to the later sign-up, and `affiliate_applied`.
- **Web**:
  - `/affiliates` for everyone signed in: the terms, the application, the status, the link,
    visits, sign-ups, paying customers, commission pending, approved and paid, payout details
    and the commissions.
  - `/admin/affiliates` for admins, in tabs: applications, affiliates, commissions (by
    status), the month's statement (with the CSV, payout details on request and a form to
    record each payout) and payouts.

### Changes to billing

- `InvoicePaid` now carries `tax`, from `total_taxes` scaled to the part paid.
- A new `invoiceRefunded` listener list. On API version `2026-10-28.endive` a charge no longer
  names its invoice, so the service looks it up through the invoice's payments before the
  transaction opens.
- Listeners get a context with `afterCommit`, for work that must wait for the commit
  (analytics).

### Decisions along the way

- **Suspended affiliates**: their link stops counting, new organisations aren't attributed and
  new invoices earn nothing. What they already earned still approves and gets paid.
- **Commission months**: they count from the organisation's first paid invoice and end a day
  before the anniversary, so a 12-month term pays on 12 monthly invoices or one yearly invoice
  even when renewals land a little early. $0 invoices earn nothing and don't start the months.
- **Rates in history**: each commission stores its rate, so changing the terms only affects
  new commissions.
- **The minimum**: it's advice. A statement row under the minimum shows as not due and carries
  over, but an admin can still pay it.
- **Refunds after a payout**: the commission stays paid and records the refund. Nothing is
  clawed back from the next payout.
- **Several refunds**: the largest refunded total wins, so redelivered or out-of-order refund
  events can't double count.
- **Payout details**: only the affiliate and admin sessions see them. They are left out of the
  export and the read token's views. They're stored as plain text.
- **The export**: amounts are written as decimals with the currency in capitals, lines end in
  CRLF, and cells that start like a formula are prefixed so spreadsheets don't run them.
- **Codes**: made from the name plus six random hex characters. Affiliates can't pick their
  own.
- **Deletion**: deleting an organisation keeps its commissions. Deleting an affiliate's
  account deletes their affiliate records, commissions and payouts with it.

### Environment

One optional server variable, `AFFILIATES_READ_TOKEN` (at least 32 characters).

- It's listed in `apps/server/.env.example`, `deploy/.env.example`, `deploy/compose.yaml`,
  `turbo.json` (dev pass-through) and `deploy/RAILWAY.md`.
- README step 8 covers the terms, making an admin and the token. `deploy/RAILWAY.md` has an
  Affiliate program section.
- The Stripe webhook needs `charge.refunded` as well; README step 7 and `deploy/RAILWAY.md`
  list it.

### Tested

The server integration test "affiliates refer, earn, get approved and get paid" runs against
Postgres with a fixed clock and signed Stripe events.

1. **Attribution.** A visitor follows the link, signs up and creates an organisation, which is
   attributed to the affiliate. It also checks attribution through the sign-up on another
   device, through the cookie alone, and that a later link doesn't change it.
2. **One pending commission, reversed by a refund.** A paid invoice of 120.00 with 20.00 tax
   writes one pending commission of 20.00. Redelivery adds nothing and sends the analytics
   once. A partial refund shrinks it, a full refund reverses it, and a smaller late refund
   changes nothing.
3. **Self-referral.** An affiliate's own organisation gets no attribution and its invoice no
   commission. Removing the guard makes the test fail.
4. **Approval and the export.** The commission is pending in its first month. Once the window
   passes it's approved, the next month's statement owes it and the CSV lists it; the earlier
   month doesn't.
5. **Payouts.** Recording the payout marks the commission paid with the payout, the time and
   the admin's name. A wrong amount, a future month and a second payout are refused.

It also checks the admin API: 401 without a session or with a wrong token, including one a
character too long; 403 for non-admins; the read token reads the reports and gets 403 on
writes. And: a refund after payout, the end of the commission months, suspension, and that
sign-up and update-user can't set `role`.

Eight server unit tests cover the commission maths, tax, the months, refunds, the CSV and the
token. Web unit tests cover the referral capture, the terms and the affiliate page. Three
browser tests, on desktop and mobile, cover a visit through a link, an application, and an
admin approving, opening the statement and recording a payout, with the API stubbed.

Not tested or not handled:

- **No contact with Stripe**: the `charge.refunded` fixture is written by hand, and the
  invoice-payment lookup is mocked.
- **A refund before `invoice.paid`**: the refund finds no commission and is ignored, and the
  late `invoice.paid` then writes a full one.
- **Disputes**: chargebacks don't reverse commissions.
- **Abuse**: the visit endpoint has no rate limit of its own, visits aren't de-duplicated by
  visitor, and an affiliate who signs up again under another email can refer themselves.
- **Notifications**: affiliates get no email when they're approved or paid.

### Checks run

- `pnpm verify`, with `TEST_DATABASE_URL` pointing at a migrated, disposable database:
  - lint and types are clean;
  - server tests pass 25 of 25, integration tests included;
  - web tests pass 31 of 31;
  - the build passes.
- `pnpm test:e2e` passes 22 of 22: the auth, billing and affiliate tests on desktop Chrome and
  mobile WebKit.
