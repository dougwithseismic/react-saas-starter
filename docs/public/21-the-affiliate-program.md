---
title: The affiliate programme
summary: How people apply and promote the product, how referrals turn into commissions on paid invoices, and how admins approve affiliates and record monthly payouts.
section: Billing
covers-features: affiliates
covers-screens: /affiliates, /admin/affiliates
covers-settings: group, notification, payout
covers-tools: get_affiliate_terms, get_my_affiliate_summary, list_affiliate_applications, decide_affiliate_application, list_commissions
covers-api: Affiliates, Affiliate admin
covers-env: AFFILIATES_READ_TOKEN
sources: apps/server/src/modules/affiliates/**, packages/contracts/src/affiliates.ts, apps/web/src/features/affiliates/**, apps/web/src/features/admin/affiliate*.tsx
---

The starter includes an affiliate programme. People apply, an admin approves them, and they share a link. When a visitor comes through it, signs up and their organisation pays, the affiliate earns a share of each payment for a set number of months. Each month an admin opens the statement, pays affiliates outside the app and records each payout.

::video{demo="affiliates" title="Affiliate programme"}

## The terms

The example terms are 20% of each paid invoice after tax, for 12 months from the first payment, with a 60-day cookie, a 30-day refund window and a payout minimum of 50.00 in USD, EUR and GBP. Set your own in `packages/contracts/src/affiliates.ts` before you invite anyone.

| Term | Meaning |
| --- | --- |
| Commission percent | The share of each paid invoice, after tax |
| Commission months | How long a referred organisation earns commission; no limit is an option |
| Cookie days | How long a visit through a link counts |
| Refund window | How long a commission waits before it can be paid |
| Payout minimums | The smallest balance worth paying, per currency |

The affiliate page, the public partner page at `/partners` and the server all read the same terms, so the numbers you promise are the ones you pay. A change applies to new commissions only. Each commission keeps the rate it was earned at.

## Groups and rates

Every affiliate belongs to a group. A group can set its own rate, cookie length, landing page and short-link allowance, and how people join:

| Joining | What happens |
| --- | --- |
| Review | An admin approves or rejects each application |
| Automatic | Applicants are approved at once |
| Invite only | Only people invited by email can join |

Each group has a join link, `/affiliates?group=<slug>`. Admins can also invite someone by email straight into a group; the invite works for 30 days and only for someone signed in with that address. An admin can give one affiliate their own rate. A rate change, a group move or a new own rate applies to payments after the change, and earlier commissions keep theirs.

## Caps

A group can cap what one affiliate earns, so one big customer or one viral month can't cost more than you budgeted. Open the group in Admin → Affiliates → Groups and fill in either or both:

| Cap | What it limits |
| --- | --- |
| Cap per referred customer | The most an affiliate earns from one customer they refer, across every payment and course sale, ever |
| Cap per month | The most an affiliate earns in one calendar month (UTC), across all their referrals |

Leave a field blank for no cap; every group starts with none, and a group without caps pays exactly as before. The default group's caps are the programme's, and the partner page mentions a cap only when the default group has one.

A commission past a cap is cut to what's left under it, down to nothing. It still appears, with what it would have been and why ("This month's limit of £500.00 was reached"), on the affiliate's dashboard and in Admin → Affiliates, where an affiliate's page also shows the room left this month and on each customer they referred. A commission cut to nothing is never paid.

- Caps are in the programme's currency (GBP in the example). Payouts aren't converted between currencies, so only commissions in that currency are capped or count toward a cap.
- A new or changed cap applies to payments after the change, and shows in the group's rate history with who changed it. Earlier commissions keep their amount.
- A refund shrinks a capped commission in proportion, like any other, and frees room for later payments. It never raises a commission a cap already cut.
- Two payments for the same affiliate at the same moment are counted one after the other, so together they can't pass a cap.
- An affiliate's own rate doesn't change their group's caps. To cap one affiliate differently, move them to a group with other caps.

## How affiliates promote

Any signed-in user applies at `/affiliates` with a pitch, an optional website and payout details. Once approved they get a code and links:

- `/?ref=<code>`, which they can point at any published page;
- a campaign tag, `&via=<tag>`, to see which place they shared it works best;
- a short main link, `/r/<code>`, and named short links, `/r/<key>`, to any page on the site.

The first affiliate to bring a visitor wins: a live cookie isn't replaced. Nobody earns from their own organisation. Known crawlers and link previews are redirected without counting.

Admins see every approved affiliate's short links in **Admin → Links** too, marked **Affiliate**, with their clicks, scans, revenue and a QR code. See [Short links and QR codes](/docs/short-links-and-qr-codes).

An affiliate can change where they're paid later, under **Payouts** on `/affiliates`: the method (bank, PayPal or Wise) and the details, up to 500 characters, then **Save payout details**. Only they and the programme's admins see them.

Approved affiliates see a dashboard at `/affiliates` with 30-day trends, conversion from visit to sign-up and sign-up to paid, pending, approved and paid balances, the next payout date, a link builder, their short links and numbers per tag. They get emails when their application is decided, when they earn and when they're paid, and can switch each off. The emails go once email is set up; see [Email](/docs/email).

## From payment to payout

1. A referred organisation pays an invoice. Billing's webhook writes a `pending` commission for that invoice. Zero-value invoices earn nothing. A course sold on a payment plan earns on each payment, as long as it's inside the commission window, which opens with the first payment.
2. A refund shrinks the commission in proportion; a full refund or a lost chargeback reverses it. A refund after payout is recorded but nothing is clawed back.
3. When the refund window ends, the commission becomes `approved`.
4. Each month, an admin opens the statement in Admin → Affiliates. It lists what each affiliate is owed per currency and whether they've reached the minimum. The minimum is advice; you can pay a smaller balance.
5. You pay the affiliate outside the app, by bank, PayPal or Wise, and record the payout. The amount must match what's owed. The covered commissions turn `paid`.

The statement exports as CSV, one line per commission.

## Running the programme

Admin → Affiliates has tabs for the overview, applications, affiliates, groups, invites, commissions, the statement and payouts. The overview shows daily visits, referred sign-ups, referred revenue and commissions, the top five affiliates, waiting applications and open flags.

Flags help you spot abuse. Nothing is rejected automatically:

| Flag | Raised when |
| --- | --- |
| Email match | The referred user's email matches the affiliate's mailbox or company domain |
| Same address | The referred user and the affiliate signed in from the same network address |
| Refund rate | At least 3 commissions and 30% or more refunded or disputed |

You can dismiss a flag, or reverse the referral so its unpaid commissions are voided and later payments earn nothing. A paused affiliate's link stops counting and new invoices earn nothing; what they already earned still gets paid.

To let a script or agent read reports, set `AFFILIATES_READ_TOKEN` (at least 32 characters) and send it as `Authorization: Bearer <token>`. It reads the programme reports, such as affiliates, applications and statements, and never payout details. See [Agents and the API](/docs/agents-and-the-api).

## Agents

Through [agents and the API](/docs/agents-and-the-api):

- anyone's agent can read the terms for joining without a group link: the rate, how long it's paid, the cookie window, the refund hold and the payout minimums (`get_affiliate_terms`);
- a signed-in member's agent can read their own status, link, earnings and latest commissions, or the terms if they haven't applied (`get_my_affiliate_summary`);
- an admin's agent can list the applications waiting for a decision, with each applicant's website and pitch (`list_affiliate_applications`), and approve, reject, suspend or reinstate an affiliate (`decide_affiliate_application`). It can list commissions 50 at a time, with totals per currency and status, filtered by status, affiliate, group, campaign tag, dates or a search (`list_commissions`). Payouts are still recorded by a person, in Admin → Affiliates.
