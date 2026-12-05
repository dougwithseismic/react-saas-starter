---
title: Gift memberships
summary: Let people give a plan, or a paid newsletter, as a gift. They pay once for one to twelve months and pick the day it arrives. The recipient redeems it from a link and is invited to subscribe near the end. Admins see what was sold and redeemed in Admin → Gifts.
section: Billing
covers-screens: /admin/gifts
covers-api: Gifts
covers-env: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_PRO
sources: apps/server/src/modules/billing/gifts.ts, apps/server/src/modules/billing/gift-routes.ts, packages/contracts/src/gifts.ts, apps/web/src/features/gifts/**, apps/web/src/features/admin/gifts.tsx, packages/emails/src/templates/gift.tsx
---

Anyone with an account can give someone else a term of a plan. They pay once, and nothing renews. The recipient gets a link on the day the giver chose, and redeeming it puts the plan on their workspace for those months. In the last week they're invited to subscribe. Their first payment is then due when the gift's term ends, so they never pay twice and there's no gap.

A paid newsletter is a plan (see [Plans and billing](/docs/plans-and-billing)), so a newsletter's paid tier can be given the same way.

## What can be given

Every flat plan can be given: Pro in the example plans, or a newsletter plan you add. A per-seat plan like Team can't, because its price is for one seat and a gift goes to a whole workspace.

A gift lasts 1, 3, 6 or 12 months. Its price is the plan's monthly price from Stripe times the months. A plan with only a yearly price can't be given: a month of the year would cost less than a month bought monthly. You don't set gift prices anywhere. They follow the plan's monthly price in `STRIPE_PRICE_PRO` (or the plan's own variable). A plan's yearly price, in `STRIPE_PRICE_PRO_YEARLY`, never changes a gift's.

When gifts are on sale, the pricing page's plan cards get a **Give it as a gift** link under their button.

## Giving one

The giver opens `/gift`, picks how long, and fills in:

- the recipient's email address, and their name if they like;
- how the gift is signed ("From Sam");
- a message of up to 500 characters;
- when it should arrive: as soon as it's paid, or on a day up to a year ahead, at 9am where the giver is.

They sign in first, so the gift is kept on their account. Then they pay in Stripe Checkout. Back from Stripe, `/gifts` thanks them once the payment is confirmed. It lists every gift they've given, with where each one is (waiting, sent, redeemed or refunded) and its link.

## Redeeming one

The link looks like `https://your-site/gift/…`. It's signed, so nobody can guess one, and it's the whole gift: there's no code to type. The page shows who it's from and their message, and never shows anyone's email address.

The recipient signs in, or creates an account. The page names the workspace the plan will go on, and someone who runs more than one chooses which. Then they press **Redeem for** and the workspace's name. If they have none yet, they're asked to set one up and come straight back. If every workspace they run already has a subscription, the gift is refused, so it can't pay for something already paid for. If they already have a prepaid term of the plan, the gift starts when that term ends.

A link can be redeemed once. Anyone else who opens it afterwards is told it has been redeemed.

## Near the end

A week before the last term ends, the recipient gets an email (when email is set up) inviting them to keep the plan. On their workspace's Billing tab, **Keep Pro after 4 Mar 2027** opens Checkout for the plan. Their card is first charged when the gift ends, or 48 hours from then if it ends sooner, which is the soonest Stripe allows. If they don't subscribe, the workspace goes back to its own plan on the day the gift ends.

## Refunds

Refund a gift in Stripe. A full refund, or a chargeback you lose, takes the gift back. If it was already redeemed, the plan comes off the recipient's workspace. Any term queued after it moves up, so there's no gap. A partial refund leaves the gift as it is.

## Affiliate commissions

A gift's payment has no invoice, so it earns no affiliate commission. If the recipient later subscribes, those invoices earn for whoever referred them, like any other subscription. See [The affiliate programme](/docs/the-affiliate-program).

## Admin → Gifts

**Admin → Gifts**, under Customers, lists paid gifts, newest first. It shows how many were sold, redeemed, are still waiting and were refunded. Each row shows who the gift went to, the term, where it is, what was paid, who bought it, the workspace that redeemed it and when its term ends. Search by either email address or the plan. The read-only demo account sees this page with people's addresses masked.

## Before Stripe and email are set up

Without Stripe keys, gifts aren't on sale: `/gift` says so, the pricing cards have no gift link, and nothing can be bought.

Gifts don't need email. Without an email provider (see [Email](/docs/email)), nobody is emailed. The giver is told on `/gift` and on `/gifts` that they'll send the link themselves, and `/gifts` has a **Copy link** button for each gift. Once email is set up, recipients are emailed on the day the giver chose.

## Set it up

Gifts use billing's own Stripe account and webhook. With billing working (see [Plans and billing](/docs/plans-and-billing)):

1. Make sure your webhook endpoint also sends `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed` and `checkout.session.expired`. They mark a gift paid by a delayed payment method, failed or abandoned.
2. Open `/gift` and give a gift with a Stripe test card. It shows as paid on `/gifts` once the webhook arrives.
3. Open its link in another browser, sign in as someone else and redeem it.
