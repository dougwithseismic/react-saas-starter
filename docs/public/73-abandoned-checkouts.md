---
title: Win back abandoned checkouts
summary: Email people who left a store checkout unpaid, up to twice, with a link that puts their cart back at today's prices and an optional single-use code, only if they agreed to marketing email, and see the checkouts recovered and the revenue they brought in Store → Orders.
section: Billing
sources: apps/server/src/modules/store/recovery.ts, apps/server/src/modules/store/recovery-routes.ts, packages/contracts/src/store-recovery.ts, apps/web/src/features/store/cart/resume-page.tsx, apps/web/src/features/store/admin/orders.tsx
---

Someone who gets as far as the card form in your store's checkout and then leaves usually meant to buy. An automation can ask them back: an hour later an email with their cart and a button that puts it back, and a day after that a reminder, with a discount code if you want one.

## Turn it on

1. Open **Admin → Automations → For people**.
2. Under **Starters**, find **Win back an abandoned checkout** and press **Use this**.
3. Read the two emails. Each opens on the email canvas as it will arrive, in your site's email styles: change the words, the heading or the layout as for any email. The block with the cart in it is filled in for each person when the email goes, and the **Return to your cart** button carries their link.
4. To include a code, open the second email's step and tick **Add a single-use code**, then choose the percentage off.
5. Press **Turn on**.

It needs Stripe connected, as the store's checkout does. Until then the starter says nobody can check out yet.

The ready-made automation waits 1 hour, sends **You left something in your cart**, waits 1 day, then sends **Your cart is still waiting**. You can change the waits, add steps, or start a blank automation with the **Leaves a checkout** trigger instead. The trigger can be narrowed to carts that had one product, under **With this product**.

## Who gets the emails

Only people who agreed to marketing email:

- **They ticked the box at checkout.** Your store's checkout asks for consent to promotional emails, with Stripe's own box. Stripe shows it only where the law needs one, and it starts unticked. Stripe offers the box only when your business and the customer are in the US: elsewhere, only newsletter subscribers are emailed.
- **Or they already get your newsletter**, with a confirmed subscription.

Nobody else is emailed, however far they got. And:

- A checkout counts only once it has ended unpaid: Stripe closes it about 30 minutes after it opened. Someone still on the form, or who paid, never starts.
- Someone who buys from your store after leaving the checkout, in any tab or cart, is taken out before the next email.
- Unsubscribing from the emails, or from the newsletter, stops them.
- Each person starts at most once a week, however many checkouts they leave.

Checkouts started from an event's ticket form, and plan checkouts on the pricing page, aren't included.

## The link

The button in each email opens `/checkout/resume/…` on your site. It shows what they left, at today's prices and stock: a price that changed says what it was, and an item that's no longer sold or has sold out is shown as left out. The email says the same when it's sent, so a cart with nothing left to buy isn't emailed at all.

**Return to your cart** puts those items back in their cart and goes on to checkout. Something already in their cart isn't added twice. A bundle comes back with the options they picked. An order bump they ticked comes back only while the product is still offered as its bump. Each link works once and lasts 30 days. Opening the page only shows it: mail apps that check links as an email arrives don't use it up. A link that's been used or has expired says so, with a way back to the shop. So does a link for someone who has ordered since.

Each email has its own link, so the second email works even if the first link was used.

## The code

With **Add a single-use code** on, each email makes its own code as it's sent, like `COMEBACK-7Q2LX9KD`: one use, the percentage you chose, and it expires with the link. It's already on the cart when they come back through the link, and it's listed in **Store → Discounts** like any other code.

Codes need **Discount codes** switched on in **Store → Settings → Checkout**. Without them, or without Stripe, the email goes without a code, and the automation's activity says why.

## See what came back

**Store → Orders** shows the last 30 days above the list:

- **Abandoned**: checkouts that ended unpaid, once per cart, leaving out carts that were paid for later.
- **May be emailed**: those whose person agreed to marketing email.
- **Recovered**: orders paid through a link, and **Recovered revenue**, what they brought after refunds.

Below them are the latest abandoned checkouts that may be emailed, marked **Recovered** once one comes back. A recovered order's page says which checkout it came from, when the email was sent and the code it used. Viewers and the demo account see people's addresses masked.

The automation's own page shows each email's opens and what it **Earned**, as for any automation. See [Automations](/docs/automations) and [The store](/docs/the-store).
