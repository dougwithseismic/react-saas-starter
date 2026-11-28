# PRD 27: Affiliate program, fleshed out

## Goal

The user asked: "do we have working affiliate feature on this? if so flesh it all out please …
the aim here is that we'll be able to spin up businesses fast". PRD 19 works end to end:
applications, links, attribution, commissions from paid invoices, refunds, statements and
payouts. What it lacks is what makes a program grow and what partners expect from Rewardful,
FirstPromoter, PartnerStack or Tolt:

- affiliates can't see how their link performs over time, or which campaign drove a sale;
- the business can't see the program at a glance, or reward its best partners with a better rate;
- nobody hears about anything unless they open the app;
- there's no public page that sells the program.

## Locked decisions

- Everything stays in `apps/server/src/modules/affiliates`, with its terms and DTOs in
  `packages/contracts/src/affiliates.ts`. Only billing's invoice listeners write commissions.
  Admin routes check the user's `role` on the server. Tests never call Stripe.
- **Campaign tags (sub-IDs).** A link can carry `?ref=<code>&via=<tag>`. The tag is a short slug
  (`[a-z0-9-]{1,32}`) stored with the visit and the referral, then copied onto each commission.
  An unknown or malformed tag is dropped, never rejected: the visit still counts.
- **Per-affiliate rate.** An admin may set a commission percent and months for one affiliate.
  null means the program terms. As with the terms, a change applies to commissions earned after
  it.
- **Notifications** go through the existing email sender (`modules/auth/email.ts`'s
  `createEmailSender`), which logs in development. An affiliate gets one when an application is
  decided, a commission is earned, and a payout is recorded. An admin gets one when an
  application arrives. Each kind can be turned off in the affiliate's settings.
- **Self-referral and fraud signals** are flags for an admin to judge, never automatic
  rejections:
  - the referred user's email matches the affiliate's, or shares its non-public domain;
  - the sign-up came from the same IP as a visit by the affiliate's own session;
  - an unusual share of the referrals are refunded or disputed.
  Flags show beside the referral and the affiliate.
- **The public program page** is a site page seeded through the editor (`/affiliates/join` or
  `/partners`), so it's editable inline like every other site page. Its numbers (rate, months,
  cookie days) come from a block that reads `affiliateTerms`, not from typed copy, so they can't
  drift from what the server pays.
- Charts use `@repo/ui`'s `Sparkline` / `ChanceMeter` pieces and the `--chart-*` tokens, as in
  PRD 26.
- The migration number is reserved in the backlog claim.

## Acceptance criteria

- WHEN an approved affiliate opens `/affiliates` THE SYSTEM SHALL show:
  - visits, sign-ups, paying customers and earnings for the last 30 days, each with a daily
    trend;
  - conversion from visit to sign-up and from sign-up to paid;
  - pending, approved and paid balances, and the next payout date.
- WHEN an affiliate builds a link THE SYSTEM SHALL let them pick a landing page from the
  published site pages and add a campaign tag, then copy the link. It SHALL list their tags with
  visits, sign-ups and earnings per tag.
- WHEN a visitor arrives with `via=<tag>` THE SYSTEM SHALL keep the tag with the attribution,
  so the commission shows the tag.
- WHEN an admin opens Admin → Affiliates THE SYSTEM SHALL open on a program overview:
  - 30-day trends for visits, referred sign-ups, referred revenue and commissions;
  - the top affiliates by referred revenue;
  - the applications waiting and the flags raised.
- WHEN an admin sets a custom rate for an affiliate THE SYSTEM SHALL use it for commissions
  earned after the change, show it on the affiliate's page, and record who changed it and when.
- WHEN a referral matches a fraud signal THE SYSTEM SHALL flag it with the reason, and the admin
  SHALL be able to dismiss the flag or reverse the commission.
- WHEN an application is decided, a commission is earned or a payout is recorded THE SYSTEM
  SHALL email the affiliate, unless they turned that email off.
- WHEN a new application arrives THE SYSTEM SHALL email the admins.
- THE marketing site SHALL have an editable program page that explains the program with the
  live terms and links to apply.
- Every new admin route SHALL return 401 signed out and 403 for a non-admin.

## Tasks

1. Contracts: tag schema, per-affiliate rate fields, stats DTOs (affiliate and program), flag
   schema, notification preferences. Boundary: `packages/contracts/src/affiliates.ts`.
2. DB: tag columns on visits and referrals, a `commission_tag` copy, rate override, flags,
   notification preferences. Boundary: `packages/db`.
3. Server: stats queries, the link builder's page list, rate override, flags (raised at
   attribution and from refund rates), notifications. Boundary: the affiliates module, plus one
   call into the email sender.
4. Web, affiliate side: dashboard, link builder, per-tag table. Boundary:
   `apps/web/src/features/affiliates`.
5. Web, admin side: overview tab, rate editor, flags. Boundary: `features/admin/affiliates.tsx`.
6. Site: the program page block and seed. Boundary: `features/site`, plus the site seed. Keep the
   edits small because the primitives work (PRD 23) also touches these files.
7. Tests: integration (tags through to commissions, overrides, flags, auth), unit (tag parsing),
   and e2e for both dashboards with the API stubbed.

## Implementation Notes

### Built
- Migration `0007_affiliates-growth.sql` (generated with drizzle-kit). drizzle-kit put the new
  `affiliate_visits` primary key (affiliate, day, tag) before the `tag` column it needs, so that
  one `ADD COLUMN` was moved above the key change by hand; a fresh `generate` reports no changes.
  New tables: `affiliate_rate_changes`, `affiliate_flags` (unique on affiliate, kind and
  subject, so a flag is raised once), `affiliate_referred_payments`. New columns: `tag` on
  visits, sign-ups, referrals and commissions, `voided_at` on referrals, and the three
  `notify_*` settings on affiliates.
- Campaign tags: `?via=` is a slug of up to 32 lowercase letters, numbers and dashes
  (`parseCampaignTag`); anything else is dropped and the visit still counts. The referral cookie
  holds `code` or `code.tag`; old cookies still read. The tag goes from the visit to the sign-up,
  the referral (from whichever touch won) and each commission.
- Rates: an admin's change is a row in `affiliate_rate_changes`; `null` goes back to the terms.
  The commission listener uses the latest change at or before the invoice's `paidAt`, so a
  change applies to payments after it, including the months limit.
- Referred revenue is recorded by the same `invoice.paid` listener for every payment of a
  referred organisation, whether or not it earns: the amount before tax and refunds. It counts
  from this migration on; earlier payments aren't backfilled.
- Flags: `email_match` (same mailbox, Gmail dots and `+suffix` ignored, or a shared company
  domain; public mail providers don't count), `same_ip` (the referred user and the affiliate
  have a Better Auth session from the same address; loopback and private addresses are
  ignored, and the address isn't shown), checked when a referral is created; `refund_rate`
  (at least 3 commissions and 30% of them refunded or disputed), checked in the refund
  webhook. Dismiss closes a flag. Reverse voids the referral: its unpaid pending and approved
  commissions become reversed with amount 0, its later payments earn nothing (they still count
  as referred revenue) and its other open flags close. Paid commissions stay paid, as with
  refunds. A `refund_rate` flag is about the affiliate, so it can only be dismissed; pause the
  affiliate instead. A dismissed flag isn't raised again.
- Reversing is the one place outside billing's invoice listeners that writes commissions,
  which AGENTS.md otherwise reserves to them. The PRD asks for it; it only reverses unpaid ones
  in a locked transaction, referral first, the same order as the listener.
- Emails go through `modules/auth/email.ts` with one Loops template,
  `LOOPS_AFFILIATE_TEMPLATE_ID` (subject and body as data variables). Unset, they're logged in
  development and skipped elsewhere. They're sent after the work commits and never fail it.
- Dashboards: `GET /api/affiliates/me/dashboard`, `PATCH /api/affiliates/me/notifications`,
  `GET /api/admin/affiliates/overview` (admin or the read token),
  `GET /api/admin/affiliates/flags`, `POST /api/admin/affiliates/flags/{id}`,
  `PUT /api/admin/affiliates/{id}/rate`, `GET /api/admin/affiliates/{id}`. Days are UTC.
  Conversion is capped at 100% (a cookie can attribute an organisation whose creator didn't
  sign up through the link). Top affiliates across currencies are ranked by the sum in each
  currency's smallest unit. The next payout is the first of next month.
- Web: the dashboard replaces the old link and numbers panels for approved and paused
  affiliates; Admin → Affiliates has an Overview tab (the default) and an affiliate page at
  `?tab=affiliates&selected=<id>` with the rate editor, history, flags and tags.
- Site: an `AffiliateProgram` block reads `affiliateTerms`, so the page can't promise a rate the
  program doesn't pay. The template page is `/partners`, because `/affiliates` is the app's
  route. Existing sites get it from Install site template.
- Server tests now run one file at a time (`--test-concurrency=1`): reads approve due
  commissions across the shared test database, and the files use different clocks.

### Verified
- `pnpm verify` is green: 62 server tests (a new integration file covers tags through to
  commissions, the dashboard numbers, 401/403 on every new admin route, rates before and after
  a change, all three flags with dismiss and reverse, email settings and payout emails; unit
  tests cover tags, the cookie, email signals, shared addresses, series and the payout date),
  and 7 web test files.
- e2e: 52/52, with new runs for the tagged visit, the affiliate dashboard and link builder, and
  the admin overview, flag dismissal and rate change.
- Against the real API: the dashboard, overview, affiliate page and `/partners` read correctly,
  and a built link `/pricing?ref=…&via=spring` set the cookie to `code.spring` and left a clean
  address. No console errors.

### Open
- Not deployed.
- The emails share one Loops template that shows a subject and body; per-kind templates would
  allow richer copy.
- Two rate changes in the same millisecond have no tiebreak.
