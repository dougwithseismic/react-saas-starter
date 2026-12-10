---
title: Affiliates
summary: The affiliate program, from application and referral link through groups with their own rates and commission caps, invites, short links, coupon codes, campaign tags, attribution, commissions on paid invoices and courses sold in the store, custom rates, fraud flags, emails, dashboards, refunds, monthly statements and recorded payouts.
area: Product
order: 21
---

## What it does

People apply to promote the product. An admin approves them, which gives them a code and a link
(`/?ref=<code>`). Affiliates can point the link at any published site page and add a campaign
tag (`&via=<tag>`) to see which place they shared it works. When a visitor comes through the
link, signs up and their organisation pays, the affiliate earns a share of each payment for a
set number of months. A course bought alone in the store earns the same way (PRD 99, part C1).
Commissions wait out a refund window, then become payable. Each month an
admin opens the statement, pays affiliates outside the app (bank, PayPal or Wise) and records
each payout.

Affiliates belong to **groups**, each a plan with its own rate, cookie length, way of joining
(review, automatic approval or invite only), landing page and short-link allowance, and
optionally **caps** on what a member earns from one referred customer or in one month. Each group
has a join link (`/affiliates?group=<slug>`), and admins can invite people by email straight
into a group. Affiliates get a short main link (`/r/<code>`) and can make named short links
(`/r/<key>`) to any page, deep links included. Where links don't work (podcasts, video), a
group can offer **coupon codes**: an affiliate makes a code like `ADA20`, a customer types it at
checkout for the group's discount, and the organisation is credited to the affiliate, cookie or
not.

Affiliates get a dashboard with 30-day trends, conversion, balances, a link builder, their
short links and per-tag numbers, and emails when their application is decided, they earn and
they're paid.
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

**Groups** (`groups.ts`, table `affiliate_groups`) carry the settings that differ between kinds
of affiliate. Every affiliate is in exactly one (`affiliates.group_id` is not null, and applying
writes it with a membership row). Migration `0009` seeds the default group with id `default`
("Everyone"); `0010` put every earlier affiliate in it, with a membership from the start.

| Setting | Meaning |
| --- | --- |
| `rate` | `commissionPercent` and `commissionMonths`, or null for the terms |
| `cookieDays` | how long a visit through a member's link counts, or null for the terms |
| `applications` | `review` (an admin decides), `auto` (approved on applying) or `invite` (only invitees join; anyone else gets 403) |
| `landingPath` | where the main short link `/r/<code>` lands |
| `maxLinks` | how many short links a member may make themselves (0 to 100); admins aren't limited |
| `couponDiscount` | what a member's coupon code gives the customer: `percentOff` (1 to 100) and `months` (1 to 36, or null for every payment), or null for no codes |
| `caps` | `perCustomer` and `perMonth` in minor units of the program's currency (either null for no cap), with that `currency`, or null for no caps (PRD 138, below) |

Exactly one group is the default (a partial unique index on `is_default`). Making another the
default only changes where new affiliates land: everyone in the old default stays there, on its
rate. The default group can't be archived, and a group
with members who aren't closed or rejected can't be archived either (409). An archived group's
join link stops working.

**Rates resolve per invoice**, at its paid time (`rateAt` in `commissions.ts`):

1. the affiliate's own rate, if the latest `affiliate_rate_changes` row at that time sets one;
2. otherwise the rate of the group they were in then (`affiliate_group_memberships`), from the
   latest `affiliate_group_rate_changes` row at that time;
3. otherwise the terms.

So a new group rate, a move to another group and a new own rate all apply to payments after
the change, and earlier commissions keep theirs. The admin views show where a rate comes from
(`rate.source`: `affiliate`, `group` or `program`).

**Applications.** Any signed-in user applies at `/affiliates` with a pitch, an optional website
and payout details (`affiliateApplicationSchema`). A join link adds `group=<slug>` and an invite
adds `invite=<token>`; the form shows that group's name, description and terms from
`GET /api/affiliates/program?group=|invite=` (public, 404 for an unknown or archived group or an
unknown invite). A `review` application emails every user with `role = 'admin'`; `auto` and
invite applications are approved at once and email nobody but the affiliate. An admin decides
with `POST /api/admin/affiliates/{affiliateId}/decision`, optionally with a `groupId` to approve
someone into a different group:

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

**Invites** (`invites.ts`, table `affiliate_invites`). `POST /api/admin/affiliates/invites`
with an email and a group emails a link (`/affiliates?invite=<token>`) that works for 30 days
(`inviteDays`). It only works for someone signed in with that address, so a forwarded link lets
nobody else in (403). Using it approves the person into the invite's group, even an invite-only
one, and also lifts an application that is still waiting. A new invite to the same address
withdraws the earlier unused one; `DELETE /api/admin/affiliates/invites/{inviteId}` withdraws
one by hand (409 once used). Inviting someone who is already approved or paused is a 409: move
their group instead.

**Short links** (`links.ts`, table `affiliate_links`). `GET /r/<key>` is served by the API
outside `/api` (Caddy's `@backend` matcher and the Vite dev proxy both send `/r/*` to it). A
live link of an approved affiliate counts a visit under the link's key as the campaign tag,
sets the `affiliate_ref` cookie for the affiliate's group's `cookieDays` and answers 302 to
`APP_ORIGIN` plus the link's destination. A destination is a path on the site
(`sitePathSchema`: one leading `/`, no spaces or backslashes, not `/r/…` or `/api…`), so it may
carry a query and a `#fragment` to land deep in a page, and can't point at another site, another
short link or the API. The browser checks the same schema before sending. Because
the key is the tag, a link's numbers are its tag's numbers. `/r/<code>` is every affiliate's
main link and lands on their group's `landingPath` with no tag. Keys are 3 to 32 lowercase
letters, digits and `-` (`linkKeySchema`), unique across links and affiliate codes. Deleting a
link stops it working and keeps its key used, so an address already shared never starts
counting for someone else. Known crawlers and link previewers (`isBot`) are redirected without
a visit or a cookie; an unknown key or a paused affiliate's link goes to the home page.
Admins also see every approved affiliate's main link and named links in **Admin → Links**
(PRD 148 part C2, see [Short links](53-short-links.md)): read-only, marked **Affiliate**, with
clicks, scans, revenue, stats and a QR code. The links module counts a `/r/` visit there after
this route has answered, by the short links' rules (admins and impersonations left out, unique
visitors), so its numbers can differ a little from the affiliate's own visit count. It sets the
analytics visitor cookie too, under the consent rules, after `affiliate_ref`; nothing about the
redirect, the referral cookie, attribution or commissions changes.
**Coupon codes** (PRD 45, `coupons.ts`, table `affiliate_coupons`). A code is a Stripe
promotion code on a Stripe coupon for the group's `couponDiscount`. The coupon is made with the
group's first code and its id kept in `affiliate_groups.stripe_coupon_id`; changing the discount
clears it, so the next code makes a new coupon and codes made before keep their discount (each
row stores its own). Codes are 3 to 20 letters and digits, stored upper case
(`couponCodeSchema`), unique across everyone, at most `couponLimit` (5) per affiliate, and only
an approved affiliate can have one. Stripe calls go through `PromotionGateway`
(`billing/stripe.ts`), with idempotency keys built from everything sent, so a retried request
doesn't make a second coupon or code; Stripe saying a code exists is a 409, anything else a
502. Promotion codes are restricted to first-time customers (`first_time_transaction`), so a
code can't be used on an existing customer's renewal. The group's coupon id is only saved while
the group still has the discount it was made for, and a coupon deleted in Stripe is forgotten
and made again. If saving a code fails after Stripe made it, the code is turned off in Stripe. Without
`STRIPE_SECRET_KEY` codes can be listed but not made (`available: false`, 503 on create).
Affiliates use `GET/POST /api/affiliates/me/coupons` and `PATCH .../{couponId}` (`{ active }`);
admins use the same under `/api/admin/affiliates/{affiliateId}/coupons` (audited).

Billing reads the promotion codes off each paid invoice, including invoices with nothing to
pay (a trial or a 100% discount), which may be the only one carrying the code (`InvoicePaid.promotionCodes`; when
Stripe sends a discount as a bare id the invoice is fetched once with its discounts expanded,
before the webhook transaction). The commission listener calls `coupons.attribute` after
locking the invoice: a code of an approved affiliate credits the organisation to them with
`source: "coupon"` and `coupon_id`, replacing a cookie or sign-up attribution, but only until
the organisation's first payment. An attribution that has earned stays, nobody is credited
through their own organisation's invoice, and a referral an admin reversed stays reversed when
the same affiliate's code comes along. A referral a code makes for a new affiliate gets the
same self-referral check as a sign-up through a link, after the webhook commits. The campaign tag is kept only when the code's
affiliate is the one already credited. A code's customer count is the organisations credited
through it.

Codes stop when their affiliate does: `coupons.sweep` turns off in Stripe every active code
whose affiliate isn't approved (suspended, closed, or with a deleted account). It runs in the
background after every decision, at boot and every 5 minutes, so a call Stripe refused is tried
again. A reinstated affiliate's codes stay off until they or an admin turn them back on.
Setting a group's discount to none stops new codes only: codes already said on a podcast keep
working, so turn those off one by one if they must stop.

Affiliates manage theirs at `/api/affiliates/me/links` (approved only); admins manage anyone's
at `/api/admin/affiliates/{affiliateId}/links`.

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

**Own rates.** An admin can set one affiliate's `commissionPercent` and `commissionMonths` with
`PUT /api/admin/affiliates/{affiliateId}/rate`; `{ "rate": null }` drops it, so they earn their
group's rate again. Each change is a row in `affiliate_rate_changes` with who made it and when,
shown as history on the admin's affiliate page. Group rate changes are kept the same way in
`affiliate_group_rate_changes` and shown on the group's page. The refund window and payout
minimums always come from the terms. `PUT /api/admin/affiliates/{affiliateId}/group` moves an
affiliate and records the move in `affiliate_group_memberships`.

**Commissions** are written only by billing's invoice listeners (`commissionHooks` in
`commissions.ts`, passed to billing as `affiliates.hooks`). On `invoicePaid` for an attributed
organisation, it first records the payment in `affiliate_referred_payments` (amount before tax
and refunds, one row per invoice, earning or not), which feeds the referred-revenue charts.
Then, if the affiliate is approved and the referral isn't voided, it records the first paid
time and, while the payment is within the affiliate's `commissionMonths`, writes one `pending`
commission per invoice (unique on invoice): the rate of `amountPaid - tax`, in the invoice
currency, carrying the referral's tag. The months end a day before the anniversary, so a
12-month term pays 12 monthly invoices. $0 invoices earn nothing. Each listener runs in a
savepoint (`isolate`); if it fails, its writes are undone, the error is logged and the billing
event still commits. The exception is a lost race, a deadlock (`40P01`) or serialization
failure (`40001`) with another webhook: that fails the whole event, so its id isn't recorded,
the webhook answers 500 and Stripe delivers it again once the other has committed. Skipping it
would lose the commission for good, as Stripe never resends an event whose id is recorded. A
retry is safe: every listener on those events writes only in the transaction and leaves side
effects to `afterCommit`. Analytics and the "you earned" email go out through `afterCommit`.
Referred revenue counts from migration `0007` on; earlier payments aren't backfilled.

Billing runs the affiliate listeners after every other listener (`app.ts`, `index.ts`:
`affiliates.hooks`, then `affiliates.orderHooks`, at the end of `combineHooks`), so the
affiliate's lock for caps (below) is the last lock a webhook takes.

**Refunds and disputes** arrive as `invoiceRefunded`. A partial refund shrinks the commission
in proportion; a full refund sets it to 0 and `reversed`. A lost chargeback counts as a refund
of the disputed amount; a won one changes nothing. The largest refunded total wins, so
redelivered or out-of-order events can't double count. A refund that arrives before
`invoice.paid` is kept in `affiliate_early_refunds` and applied when the paid event comes. Both
listeners take `pg_advisory_xact_lock` per invoice. A refund after payout leaves the commission
`paid` and records the refund; nothing is clawed back. After each refund or chargeback the
listener checks the affiliate's refund rate (below).

**Courses sold alone** (PRD 99, part C1; see [the store](39-store.md)). `courseSaleHooks` in
`commissions.ts`, passed to billing as `affiliates.orderHooks`, listens to the store's payment
events (`storeSession`, and `storeRefunded` for refunds and lost chargebacks). Billing runs them right after
the store's order writer in the same webhook transaction, so the order they read is already
paid or refunded, and each runs in a savepoint like the invoice listeners. The order's payment
intent (`pi_…`) stands in for the invoice: one commission per order, with `organization_id`
null and `store_order_id` set.

- The affiliate is the one the buyer signed up through (`affiliate_signups`, months counted from
  the sign-up), or else the one whose link the checkout came through: checkout keeps the
  `affiliate_ref` cookie's code and tag on the order (`store_orders.referral`), and an approved
  affiliate's code earns from that payment's time. Never the buyer themselves, and never the
  demo's sample affiliate. The first of the two that can earn on the sale wins: a sign-up whose
  affiliate is suspended, is past its commission months, or was voided for this person falls
  back to the link (the same affiliate's link counts, as that sale's own touch). When neither
  can earn, the sign-up's affiliate is credited the referred revenue and nothing is earned.
- Voided for this person means an admin reversed a flag about them with that affiliate: on a
  referral of theirs (`affiliate_referrals.voided_at`, matched by `referred_user_id`), or on a
  course sale of theirs (a `reversed` flag on one of their store orders).
- Only the order's course lines sold alone earn (`courseSaleOf` in
  `modules/store/course-sales.ts`): their share of the subtotal, applied to what was paid less
  shipping, and to the tax less shipping's tax (`shipping_cost.amount_tax` on the paid
  session). A bundle earns nothing, even one holding courses, and neither do physical or
  digital products. A bundle that starts a subscription (store PRD 93, part D2) is paid by the
  subscription's first invoice: that invoice's commission is on the plan's share only
  (`amountPaid − tax − storeOneTime`, which billing passes on `InvoicePaid`), at the
  subscription rate. Billing splits the invoice by its own lines (`storeOneTimeOf`): the
  subscription item's line against the one-time lines, each net of its discounts and of any
  tax inside its price, so prices with tax in them and prices with tax added split fairly; an
  invoice whose lines didn't all come with it falls back to the bundle's share of the subtotal, and a course sold alone in the same cart earns here as above, keyed by
  the invoice's payment. Refunds of that payment claw back both in proportion, the course's
  part last as above. Months of a plan in a bundle earn nothing.
- What comes back (refunds and lost chargebacks, which the order counts together) comes off the
  rest of the order first: refunding a mug or the shipping leaves the commission alone, and only
  what is left over comes off the courses' part. Once every course line sold alone is taken
  back (a full refund, or an admin picking the course in a partial one), all of the courses'
  part has come back and the commission is reversed. Chargebacks count first within it, so the
  commission's `disputed` is what was lost to them.
- The rest is the invoice path: referred revenue is recorded whether or not it earns, the rate
  and months come from `rateAt`, and the "you earned" email goes out after commit. Each sale
  that earns, even one a cap cuts to nothing, is checked for self-referral after commit
  (`flags.checkSale`), with the order as the flag's subject.

**Caps** (PRD 138, `caps.ts`). A group can limit what one member earns, so one big customer or
one viral month can't cost more than the program was budgeted for:

- `caps.perCustomer`: the most a member earns from one referred customer, all time, across every
  invoice and course sale that customer brings;
- `caps.perMonth`: the most a member earns in one calendar month (UTC, by the payment's paid
  time), across all their referrals.

Either can be null, and a group with no caps (`caps` null, how every group starts) earns exactly
as before. Caps are saved with the rate: each change of either is a row in
`affiliate_group_rate_changes` with both, who and when, and `rateAt` returns the caps of the
group the affiliate was in at the paid time. So a new or changed cap applies to payments after
the change and earlier commissions keep the amount they were written with. An affiliate's own
rate doesn't change their group's caps. The default group's caps are the program's: the partner
page and `GET /api/affiliates/program` read them from there.

Both listeners (the invoice's and the course sale's) work out the commission as before and then
call `underCaps`:

1. When a cap applies (`capsFor`: caps set, and the commission in their currency), take
   `pg_advisory_xact_lock(138, hashtext(affiliate_id))` before reading any totals. Two payments
   for the same affiliate at the same moment are counted one after the other, so they can't
   both spend the same room (the integration test delivers five at once and fails without the
   lock). With no cap there's no lock. It's the last lock either webhook takes: after the
   invoice lock, and after the experiments listener books revenue on the buyer's test
   assignment, which a course sale's webhook and an invoice's both lock. Taken the other way
   round, a course sale and an invoice for one referred buyer in a revenue test deadlock
   (`tests/integration/affiliate-lock-order.test.ts`).
2. `capRooms` sums the affiliate's commissions in the cap currency (`amount`, so after
   refunds): this month's by `earned_at`, and this customer's.
3. `capCommission` (contracts) cuts the commission to the smallest room left, never below 0.
   When both caps bind the smaller room wins; on a tie the customer cap is named. The row keeps
   `uncapped` (what it would have earned), `cap` (`customer` or `month`) and `cap_limit` (the
   limit then); all three are null on a commission no cap cut.

A commission cut to 0 is still written, as `reversed` at the paid time with amount 0, so
referred revenue and the history stay complete, it never reaches a statement or a payout, and no
"you earned" email goes out. The affiliate's dashboard shows it as "Capped".

- **Who a customer is.** A person: the referral's `referred_user_id` for invoices (every
  organisation one person creates through the link is one customer) and the buyer for course
  sales, so a person's course sales and their organisation's invoices count together. An
  organisation whose creator isn't known is a customer on its own.
- **Currency.** Amounts are minor units of the program's currency, `capCurrency`
  (`planCurrency` lower-cased, `gbp`). The payout views total each currency on its own and
  convert nothing, so only commissions in that currency are capped or use room; a commission in
  another currency is written uncapped.
- **Refunds.** A refund shrinks a capped commission in proportion, from the capped amount, like
  any other. The room it frees is used by later payments; it never raises a capped commission.
  A refund after payout leaves the paid amount counting.

`GET /api/admin/affiliates/{affiliateId}` adds `caps` (their group's now), `capRoom` (this
month's room, and each referred customer's, the 50 with least left) and `capped` (their latest 20
capped commissions). Every commission DTO has `cap` (`{ kind, limit, uncapped }` or null), and
the commissions CSV adds `cap`, `cap_limit` and `uncapped`.

**Flags** (`flags.ts`, table `affiliate_flags`) are for an admin to judge; nothing is rejected
automatically. Each is raised once per affiliate, kind and subject, and a resolved flag is not
raised again.

| Kind | Raised when | About |
| --- | --- | --- |
| `email_match` | the referred user's email is the affiliate's mailbox (Gmail dots and `+suffix` ignored) or shares a company domain; public mail providers don't count | the referral, or a course sale's order |
| `same_ip` | the referred user and the affiliate have a Better Auth session from the same address; loopback and private addresses are ignored and the address isn't shown | the referral, or a course sale's order |
| `refund_rate` | at least 3 of the affiliate's commissions exist and 30% or more were refunded or disputed (`flagThresholds`) | the affiliate |

`POST /api/admin/affiliates/flags/{flagId}` with `dismiss` closes a flag. `reverse` voids the
referral (`voided_at`): its unpaid `pending` and `approved` commissions become `reversed` with
amount 0, its later payments earn nothing (they still count as referred revenue), and its other
open flags close. Paid commissions stay paid, as with refunds. A `refund_rate` flag can only be
dismissed (409 on reverse); pause the affiliate instead. Reversing locks the referral first,
then its commissions, the same order as the listener.

A course sale's flag (`store_order_id` set, `organization_id` null, shown with its order
number) reverses too. Either kind of reverse also reverses the person's unpaid course sale
commissions with that affiliate (every store order of theirs, the referral's creator for a
referral's flag, the buyer for a sale's), closes the open flags on those orders, and their
later course sales earn nothing from that affiliate.

**Emails** (`notify.ts`) go through `modules/auth/email.ts` as the `affiliate` kind, one
template (`packages/emails/src/templates/affiliate.tsx`) that shows the subject and body it's
given. They need email set up (a provider and `EMAIL_FROM`, see [Email](email)); without it
each email is logged in development and skipped elsewhere. An affiliate is told when their application is approved or rejected (pausing and
reinstating send nothing), when a commission is earned and when a payout is recorded; each of
the three can be turned off on their dashboard (`notify_decisions`, `notify_commissions`,
`notify_payouts`, via `PATCH /api/affiliates/me/notifications`). Admins are emailed about new
applications, and get an Admin → Alerts message too when alerts are set up (`onApplication`, see
[the admin panel](22-admin-panel.md)). Emails are sent after the work commits and a failure is logged, never raised.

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
| `POST /api/affiliates/visits`; `GET /api/affiliates/program`; `GET /r/{key}` | public |
| `GET`, `POST /api/affiliates/me`; `GET /api/affiliates/me/dashboard`; `PATCH /api/affiliates/me/payout`, `/me/notifications`; `GET`, `POST /api/affiliates/me/links`; `PATCH`, `DELETE /api/affiliates/me/links/{linkId}` | signed in |
| `GET /api/admin/affiliates`, `/overview`, `/applications`, `/groups`, `/groups/{groupId}`, `/statements/{month}`, `/statements/{month}/export` | admin session or read token |
| `GET /api/admin/affiliates/commissions`, `/commissions/export`, `/payouts`, `/flags`, `/invites`, `/{affiliateId}`, `/{affiliateId}/payout-details`, `/{affiliateId}/links` | admin session |
| `POST /api/admin/affiliates/payouts`, `/flags/{flagId}`, `/{affiliateId}/decision`, `/groups`, `/groups/{groupId}/default`, `/groups/{groupId}/archive`, `/invites`, `/{affiliateId}/links`; `PATCH /api/admin/affiliates/groups/{groupId}`, `/{affiliateId}/links/{linkId}`; `PUT /api/admin/affiliates/{affiliateId}/rate`, `/{affiliateId}/group`; `DELETE /api/admin/affiliates/invites/{inviteId}`, `/{affiliateId}/links/{linkId}` | admin session |

`/api/admin/affiliates` and `/applications` take `?group=<id>` to list one group.

**The commissions table** (PRD 86). `GET /api/admin/affiliates/commissions` takes `status` (one
or several, comma-separated), `affiliateId`, `groupId`, `tag`, `from` and `to` (UTC days, both
included), `q` (affiliate name, email or code, customer, invoice id or the commission's id),
`sort` (`earned`, `amount`, `affiliate`, `status`, `approves`, `paid`; unpaid ones sort last on
`paid`), `dir`, `page` and `pageSize` (25, 50 or 100; 50 by default). It returns a page of rows
with their affiliate, group, customer, payout, a Stripe dashboard link for the invoice (test
or live by the key; a course sale's payment links to `payments/pi_…`), the store `order`
(`{ id, number }`, or null for an invoice), the total, and `totals` per currency and status over everything the filter
matches apart from its status, so each status keeps its figure while one is picked.
`/commissions/export` takes the same filter and returns every match as CSV (up to 50,000 rows).
Both are reads: viewers can use them, and they record nothing. Paging is by offset, not a cursor:
the table jumps to a page and a program's commissions stay in the thousands.

`adminAccess` in `access.ts` answers 401 with no session or a wrong token, 403 for a non-admin
session, and 403 for the token on an admin-only route. Only a `Bearer` header counts as a
token, so HTTP Basic auth on a staging site doesn't interfere. Payout details are never in the
export or the token's views.

**Agent tools.** Five tools in `apps/server/src/modules/agent-tools/tools.ts` reach the program
through the affiliates service (see [Agent tools](agent-tools)): `get_affiliate_terms`
(public; the default group's terms), `get_my_affiliate_summary` (signed in; the same data as `GET /api/affiliates/me`),
`list_affiliate_applications`, `list_commissions` (admins only; the commissions table's filters,
sort and totals, 50 a page) and `decide_affiliate_application` (admins only; it takes
an affiliate id and any of the four decisions, and sends the same decision emails).

**Web.** `/affiliates` (`features/affiliates/page.tsx`) shows the terms, the application,
status and group, payout details and recent commissions. `?group=` and `?invite=` survive
sign-in (`affiliateJoinSearch` in `features/affiliates/search.ts`) and turn the form into
"Join <group>" with that group's terms; an invite-only group without an invite shows no form,
and a dead link falls back to applying to the program. For approved and paused affiliates it
shows the dashboard (`features/affiliates/dashboard.tsx`): trend tiles, conversion, balances
and next payout, their rate and where it comes from, the main short link and link builder
(approved only: pick a published page, add a tag, copy), the short links panel
(`features/affiliates/links.tsx`: make, copy, repoint and delete links, each with its numbers,
up to the group's limit), the coupon codes panel (`features/affiliates/coupons.tsx`: a first
code suggested from their name and the discount, each code with its discount, customers and an
on/off switch), the campaign tag table and email switches. The terms list the group's caps when
it has any (`capsLine` in `copy.ts`), and a capped commission says why and what it would have
been ("This month's limit of £500.00 was reached; it would have been £20.00").

Admins use `/admin/affiliates` (`features/admin/affiliates.tsx`) with tabs `overview` (the
default), `applications`, `affiliates`, `groups`, `invites`, `commissions`, `statement` and
`payouts`. Every view has its own address:

| URL | Shows |
| --- | --- |
| `?tab=groups` | every group with its terms, members and join link, and the new-group form |
| `?tab=groups&group=<id>` | one group: settings (caps included), make default, archive or restore, members, rate and cap history |
| `?tab=affiliates&group=<id>`, `?tab=applications&group=<id>` | the list narrowed to one group |
| `?tab=affiliates&q=<words>` | the list narrowed to affiliates whose name, email or code has the words (its search box, and ⌘K's **See all**) |
| `?tab=affiliates&selected=<id>` | one affiliate: group, rate editor, rate history, caps (room left this month and on each referred customer, and their capped commissions with the reason), flags, short links, coupon codes, tags |
| `?tab=invites` | the invite form and every invite with its state, link and withdraw button |
| `?tab=commissions` | every commission in a table: totals per status (click one to filter), search, affiliate, group, campaign and earned-date filters, sortable columns, pages, CSV export, picking rows, a menu per row |
| `?tab=commissions&status=…&affiliate=…&group=…&tag=…&range=…&from=…&to=…&q=…&sort=…&dir=…&page=…&size=…` | the table filtered, sorted and paged; `range` is `this-month`, `last-month`, `90-days` or `custom` (with `from`/`to`), `sort` is `earned`, `amount`, `affiliate`, `status`, `approves` or `paid` |
| `?tab=commissions&selected=<commissionId>` | one commission in a drawer: its status dates, money (with the amount before a cap and why), affiliate, customer, invoice and payout, and its actions |
| `?tab=statement&month=<YYYY-MM>&selected=<affiliateId>`, `?tab=payouts&selected=<payoutId>` | the statement or payouts with one row highlighted and scrolled to (where a commission's "Record the payout" and "View the payout" lead) |

Applications can be approved into another group from the row. The groups and invites tabs live
in `features/admin/affiliate-groups.tsx`; the affiliate page, overview and flag rows in
`features/admin/affiliate-growth.tsx`; the commissions table in
`features/admin/affiliate-commissions.tsx`. The search params are `affiliateAdminSearch` in
`features/admin/search.ts`.

**The partner page.** `/partners` is a site page from the template
(`packages/contracts/src/site-template/pages/partners.ts`), editable in the site editor like
any other. Its `AffiliateProgram` block (`apps/web/src/features/site/blocks/pages/program.tsx`)
draws the rate, months, cookie and payout cards from the default group's terms
(`GET /api/affiliates/program`, with `affiliateTerms` until it loads), so they aren't editable
text and can't promise what the program doesn't pay; the heading, steps and button are
editable. When the default group has caps, a line under the cards says so (`programCaps`); with
none, the page doesn't mention caps. It is `/partners` because `/affiliates` is the app's route. Existing sites get it
from Admin → Pages → Install site template.

## Where it lives

- `packages/contracts/src/affiliates.ts`: terms, commission maths, statuses, decisions, campaign tags, rates, flags, notification settings, dashboard and overview DTOs, month helpers, and (PRD 30) groups, short links, invites and the public program.
- `packages/contracts/src/money.ts`: currency decimals as Stripe counts them.
- `apps/server/src/modules/affiliates/service.ts`: `createAffiliates`; visits, applications, decisions, statements, CSV, payouts, rates, dashboards, notification settings.
- `apps/server/src/modules/affiliates/commission-table.ts`: the admin commissions table (PRD 86): filters, sorting, pages, totals and the CSV; `commissionDto`, `stripeInvoiceUrl`.
- `apps/server/src/modules/affiliates/commissions.ts`: `commissionHooks`, `courseSaleHooks` (courses sold alone, PRD 99 part C1), `rateAt`, `approveDueCommissions`, refund maths, referred payments.
- `apps/server/src/modules/store/course-sales.ts`: `courseSaleOf`, the course lines' share of an order.
- `apps/server/src/modules/affiliates/groups.ts`: groups, the default group, effective terms, moves, rate and cap history.
- `apps/server/src/modules/affiliates/caps.ts`: commission caps (PRD 138): the per-affiliate lock, the month's and a customer's totals, and the room left for the admin's affiliate page. `capCommission`, `capsOrNull` and `capCurrency` are in `packages/contracts/src/affiliates.ts`.
- `apps/server/src/modules/affiliates/links.ts`: short links, `isBot`, resolving `/r/<key>`.
- `apps/server/src/modules/affiliates/coupons.ts`: coupon codes in Stripe, the sweep, and crediting an organisation from a paid invoice's code.
- `apps/server/src/modules/affiliates/invites.ts`: invites, their states and acceptance.
- `apps/server/src/modules/affiliates/referrals.ts`: the `affiliate_ref` cookie and its tag, visits, sign-up and organisation attribution, account closing.
- `apps/server/src/modules/affiliates/flags.ts`: email and address signals, the refund-rate check, dismiss and reverse.
- `apps/server/src/modules/affiliates/notify.ts`: the affiliate and admin emails.
- `apps/server/src/modules/affiliates/stats.ts`: daily series, per-tag numbers, top affiliates, landing pages.
- `apps/server/src/modules/affiliates/plugin.ts`: the Better Auth plugin: attribution on sign-up and organisation creation, closing the row on account deletion.
- `apps/server/src/modules/affiliates/access.ts`: `adminAccess`, `tokenMatches`, `bearerToken`.
- `apps/server/src/modules/affiliates/routes.ts`: the routes above, and `shortLinkRoutes` for `/r/{key}` (mounted in `apps/server/src/routes/index.ts`).
- `deploy/Caddyfile` and `apps/web/vite.config.ts`: send `/r/*` to the API.
- `apps/server/src/config/env.ts`: `AFFILIATES_READ_TOKEN`.
- `packages/db/src/schema/affiliates.ts`: `affiliates`, `affiliate_visits`, `affiliate_signups`,
  `affiliate_referrals`, `affiliate_commissions`, `affiliate_payouts`, `affiliate_early_refunds`,
  `affiliate_rate_changes`, `affiliate_flags`, `affiliate_referred_payments`, `affiliate_groups`,
  `affiliate_group_rate_changes`, `affiliate_group_memberships`, `affiliate_links`,
  `affiliate_invites`.
- `packages/db/drizzle/0007_affiliates-growth.sql`: tags, rates, flags, referred payments and
  email settings. The `affiliate_visits` primary key change was reordered by hand to follow
  the `tag` column it needs.
- `packages/db/drizzle/0009_affiliate-groups.sql`: groups, memberships, group rate history,
  short links and invites, plus the seeded default group.
- `packages/db/drizzle/0010_affiliate-group-required.sql`: puts affiliates without a group in
  the default group and makes `affiliates.group_id` required.
- `packages/db/drizzle/0088_store-course-products.sql`: `affiliate_commissions.store_order_id`,
  `affiliate_flags.store_order_id` (both indexed) and `store_orders.referral`, for courses sold
  alone.
- `packages/db/drizzle/0143_affiliate-caps.sql`: `affiliate_groups.caps` and
  `affiliate_group_rate_changes.caps` (jsonb), `affiliate_commissions.uncapped`, `cap` and
  `cap_limit`, an index on `affiliate_commissions (affiliate_id, earned_at)` for the month's
  total, and one on `affiliate_referrals (referred_user_id)` for a person's organisations in
  the customer's total, both read under the affiliate's lock.
- `apps/web/src/features/affiliates/`: `page.tsx`, `dashboard.tsx`, `links.tsx` (short links panel, copy button, `useLinkMutations` shared by the affiliate and admin pages), `referral.ts`, `search.ts`, `queries.ts`, `copy.ts` (terms and rates in words).
- `apps/web/src/features/admin/affiliates.tsx`, `affiliate-groups.tsx`, `affiliate-growth.tsx` and `group-select.tsx`: the admin tabs, groups, invites, overview, affiliate page, group move (one group picker for all of them), rate editor and flags.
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

### Set up a group with its own rate

1. Open Admin → Affiliates → Groups and fill in the new-group form: name, slug, description,
   own rate and cookie (unticked means the terms), how people join, where the main link lands
   how many short links each member gets, and whether members can make coupon codes and for
   what discount.
2. You land on the group's page. Copy its join link and share it, or send invites from the
   Invites tab.
3. Change the settings there later; a new rate applies to invoices paid from then on. To make
   it where people land without a join link, press Make default.

### Set a cap

1. Open Admin → Affiliates → Groups and the group (the default group for the whole program).
2. Under Commission caps, fill in "Cap per referred customer", "Cap per month" or both, in the
   program's currency (`50` is £50.00). Leave a field blank for no cap, and clear both to remove
   them. Save group.
3. The change shows in the group's rate history with who made it and when. It applies to
   payments from then on; commissions already written keep their amount.
4. Check an affiliate's room on their page (Affiliates tab, select them): this month's, each
   referred customer's, and the commissions a cap cut, with why.

To cap one affiliate differently, move them to a group with other caps; there are no caps per
affiliate yet.

### Move an affiliate to another group

1. Open the affiliate (Affiliates tab, or the group's member list) and pick the group in the
   Group panel. Or approve an application straight into a group from the Applications tab.
2. Invoices paid from then on earn the new group's rate unless they have their own.

### Give one affiliate a better rate

1. Open Admin → Affiliates → Affiliates and select the affiliate.
2. Set the percent and months in the rate editor and save. "Drop their own rate" goes back to
   their group's rate.
3. Invoices paid from then on use the new rate; the change shows in the history.

### Invite someone

1. Open Admin → Affiliates → Invites, enter their email and pick a group.
2. They get an email with a link that works for 30 days when they're signed in with that
   address. Copy the link from the list to send it another way, or withdraw it.

### Judge a flag

1. Open flags from the overview or the affiliate's page and read the reason.
2. Dismiss it if the referral or the course sale is fine. Reverse it to void the referral and
   zero its unpaid commissions, or for a course sale to zero the buyer's unpaid course
   commissions with the affiliate. For a `refund_rate` flag, dismiss it and pause the
   affiliate if needed.

### Send the emails

1. Set up email: `RESEND_API_KEY` and `EMAIL_FROM` on the server (see [Email](email)), and
   restart.
2. To change the wording, edit `copy` in `notify.ts`. To change the frame around it, edit
   `packages/emails/src/templates/affiliate.tsx`.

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

- Only billing's listeners create commissions: the invoice listeners, and the store order
  listeners for courses sold alone. Never insert into
  `affiliate_commissions` from a route or a script. The one other writer is reversing a flag,
  which only zeroes unpaid commissions in a locked transaction.
- Admin routes check the user's `role` on the server through `adminAccess`. The web app hiding
  the menu is not a check.
- Tests never call Stripe: use the event fixtures and signed payloads.
- The read token only reads reports. Keep payout details out of the token's views and the CSV.
- Commission listeners must not fail a billing event: keep them in a savepoint. Emails go out
  after commit and never fail the work. The one exception is a deadlock or serialization
  failure, which `isolate` rethrows so Stripe retries the event instead of the commission being
  lost.
- Flags are for an admin to judge. Don't reject or reverse automatically.
- Never reassign an organisation's attribution once written; voiding it is the only change.
  The one exception: before the organisation's first payment, a paid invoice with an approved
  affiliate's coupon code credits that affiliate (PRD 45). Once it has paid, it stays.
- Coupon codes live in Stripe. Turn one off through `PromotionGateway`, never only in the
  database, and let the sweep catch affiliates who stop being approved.
- A campaign tag that doesn't parse is dropped, never a reason to refuse the visit.
- A short link only ever points at a path on this site. Never let a destination be a full URL:
  `/r/` would become an open redirect.
- Never reuse a deleted link's key, and keep keys and affiliate codes in one namespace.
- Every rate change, group move and default switch is recorded with its time, so past
  invoices keep the rate they were paid at. Don't update a rate in place.
- Caps are applied only inside the listeners, under the affiliate's lock, in the transaction
  that writes the commission. Never recompute or re-credit a capped commission afterwards, and
  take the lock (`lockAffiliate`) before reading totals in any new path that writes one. Keep
  it the last lock a webhook takes: keep the affiliate listeners last in `combineHooks`, and
  don't lock anything in them after it.
- The demo's sample affiliate (id `sample_demo_affiliate`, PRD 85; see the admin panel page)
  counts no visits, sets no cookie, credits nobody from a referral cookie and can't have coupon
  codes, so it refers nobody real. Its commissions came from the
  seed's sample invoices through billing's listener, like any other; don't write them directly.

## Check it

- `pnpm --filter @repo/server exec tsx --test tests/unit/affiliates.test.ts tests/unit/affiliates-growth.test.ts tests/unit/affiliate-groups.test.ts`:
  commission maths, tax, months, refunds, CSV, decimals, the token and `Bearer` parsing; tag
  parsing, the cookie, email signals, shared addresses, daily series and the payout date; site
  paths, link keys, group slugs and bot detection.
- `TEST_DATABASE_URL=<migrated disposable db> pnpm --filter @repo/server test` adds
  `tests/integration/affiliates.test.ts` ("affiliates refer, earn, get approved and get paid")
  and `tests/integration/affiliates-growth.test.ts` ("affiliate growth: tags, dashboards,
  rates, flags and emails"): attribution, signed Stripe events, refunds, chargebacks, approval,
  statements, payouts, tags through to commissions, dashboard numbers, rates before and after a
  change, all three flags with dismiss and reverse, email settings, and 401/403 on every admin
  route. `tests/integration/affiliate-groups.test.ts` covers groups, rate precedence across
  group changes, moves and own rates, auto and invite-only joining, invites end to end, short
  links (limits, validation, the `/r/` redirect, its cookie and bots) and archiving and the
  default switch. `tests/integration/affiliate-coupons.test.ts` covers coupon codes with Stripe
  faked: one coupon per discount, taken codes, a code beating a cookie, a paid organisation not
  switching, expanded and bare discounts, an affiliate's own organisation, the switch, and
  suspension turning codes off. `tests/integration/store-course-sales.test.ts` covers
  courses sold alone: a sign-up's affiliate and a checkout link's, falling back to the link
  when the sign-up's affiliate is voided, past its months or suspended, redelivered events,
  partial and full refunds, a refund of the course or only the mug in a mixed order, a refund
  before payment, a bank payment, a lost chargeback, discount and tax (shipping's too), bundles
  and plan holders earning nothing, self-referral, and a course sale's flag and its reverse.
  `tests/integration/affiliate-caps.test.ts` covers caps: no cap as before, each cap binding,
  both binding with the smaller room winning, a commission capped to 0 and kept, five invoices
  paid at once never passing the month's cap, a refund of a capped commission, a cap set,
  raised and removed applying only to later payments, a new month starting fresh, a course sale
  counting toward both, a commission in another currency, the cap history and validation, the
  terms and partner page, the admin's room figures, and a self-referred course sale capped to 0
  still flagged. `tests/integration/affiliate-lock-order.test.ts` delivers a course sale and an
  invoice for one referred buyer in a revenue test at the same moment: both commissions written
  in the server's listener order, capped or not, and in the other order a capped one's deadlock
  failing the webhook (nothing recorded) and Stripe's redelivery writing it.
  `tests/unit/commission-caps.test.ts`
  covers `capCommission` and the caps schema. Server tests run one file at a time (`--test-concurrency=1`) because reads approve due
  commissions across the shared database.
- `pnpm --filter @repo/web exec vitest run tests/affiliates.test.tsx tests/affiliates-growth.test.tsx tests/affiliates-groups.test.tsx tests/affiliate-caps.test.tsx`
  and `pnpm --filter @repo/web exec playwright test tests/e2e/affiliates.spec.ts` (tagged
  visit, application, admin payout, the affiliate dashboard and link builder, the admin
  overview, flag dismissal and rate change, applying through a join link, making a group with
  coupon codes, making and turning off a coupon code, and capping a group and reading why a
  commission was cut).
- By hand: make yourself an admin (`UPDATE "user" SET role = 'admin' WHERE email = '...';`),
  apply at `/affiliates` with a second account, approve it at `/admin/affiliates`, build a link
  with a tag on its dashboard, then open the link in a private window and sign up. The
  affiliate's tag table and the admin overview should count the visit and sign-up. Then make a
  group with a higher rate, open its join link with a third account, make a short link to
  `/pricing#faq` on the new affiliate's dashboard and follow it in a private window.
