---
title: The store
summary: Sell physical and digital products, and bundles of them with courses, from your own site, with product and category pages, a cart, Stripe's checkout on your own page, and orders you fulfil, cancel and refund from Admin → Store, with emails, download links and Account → Orders for buyers.
section: Billing
updated: 2026-12-02
---

Admin → Store sells from the site itself. You add products and categories; each gets a page at `/products/…` and `/shop/…`, built from the same blocks as any other page. Visitors put things in a cart and pay with Stripe's form on your own `/checkout` page. Paid orders arrive in **Store → Orders**, where you send them, cancel them or refund them, and buyers follow them in their account.

::video{demo="store" title="The store"}

## Products and categories

A product has a title, an address, a description, images (the first is the cover), a price and an optional "compare at" price, tags, and a kind: physical or digital. Give it up to three options, such as Size and Colour, and every combination becomes a variant with its own SKU, price, stock and image. A product needs a price and a cover image before it can be active; drafts and archived products have no page.

Categories group products one level deep (Clothing → T-shirts), each with its own page, filters and sort. **Store → Settings** sets the currency, whether prices include tax, where you ship and for how much, Stripe Tax and discount codes.

A digital product can carry a file to download: in its editor, **File to download** picks a PDF from the media library. Set that file to **Private** in Media, so only buyers with a link can open it.

A new store gets the template's sample products, so the pages have something to show. **Remove sample products** takes them out again.

## Bundles

A bundle sells several things as one, at its own price: whole products (the buyer picks the size or colour), one particular variant, digital downloads and courses, each with a quantity. In a product's editor, set **Kind** to **Bundle**, then search for what to include, set how many of each, and fix a variant or leave it to the buyer. A bundle has its own title, images, description, price and page, like any product.

- **If bought separately** is worked out from the items' prices today, so it's never out of date. It shows on the bundle's page only when it's more than the bundle's price, and the editor tells you what buyers save as you go.
- A bundle is in stock only while every physical item in it is, and it has as many left as its scarcest item allows.
- A bundle's page lists what's included, with a picker for each item whose option the buyer chooses, before or in the cart. A buyer who's signed in sees which items they already have. Every other product's page offers **Get it in a bundle** with the bundles that hold it.
- Nothing is granted until Stripe confirms the payment. Then stock comes off each physical item, downloads appear in the order, and courses open on the buyer's account for good, so a bundle with a course asks the buyer to sign in before checkout. Physical items ship together.
- **Account → Orders** shows what each bundle granted, with links to its courses.
- A refund in full or a cancel takes back what the bundle granted: course access ends and download links stop. As with any order, stock goes back only when you cancel. On a partial refund you pick what to take back in the refund dialog. Taking back never removes a course the buyer has another way, such as through their plan.

A bundle can't hold another bundle, and a product or course that's in a bundle can't be deleted until you take it out. An item that's a draft, or a course that isn't published, shows on the bundle's page as no longer sold, without its picture or price. The sample store includes a bundle of two PDFs and the sample course. Product feeds leave bundles out for now.

## Checkout

Checkout switches on when the server has Stripe's keys: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_PUBLISHABLE_KEY`. Until then product pages show no buy buttons. Use test keys until you're ready.

Visitors get **Add to cart** and **Buy now** on product pages, a cart drawer and `/cart`, then `/checkout`, where Stripe takes the address, the shipping rate and the payment beside the order. Your server works out every price, total and stock figure; the browser only says what and how many.

An order is marked paid only when Stripe's webhook says so. The buyer then gets a confirmation email with what they bought and, for digital items, their download links.

## Run the orders

**Store → Orders** lists every order once it's paid, or its bank payment is on its way, newest first; checkouts left unpaid stay out. Search by order number, name or email, and filter by **To fulfil**, **Fulfilled**, **Refunded** and **Cancelled**. An order's page shows its items and totals, the customer and their address, the payment (with a link to it in Stripe), and a timeline of everything that happened to it. Add notes to the timeline for your team; the buyer never sees them.

- **Mark fulfilled** when it's on its way, with a tracking number and link if you have them. The buyer gets an email saying it's been sent, with the tracking. An order of downloads only is fulfilled as soon as it's paid.
- **Refund** all or part of what's left. You see the amount and who it goes to before anything is sent, and Stripe sends the money back to the card or account they paid with. The order shows the refund once Stripe confirms it, usually within a minute, and the buyer gets an email. Until then it shows as **Refund pending**, and that money can't be refunded again. If Stripe doesn't answer, the order tells you it isn't known yet whether it refunded; trying again is safe, as Stripe won't make the same refund twice.
- **Cancel** an order that hasn't been sent, with a reason. It can refund what's left and put back in stock what the order took.
- **Send download links** to someone who bought downloads without an account, once their links have expired. They get an email with fresh ones.

Only admins can change an order, and each change is in the audit log. Viewers can read every order.

## For buyers

A buyer who was signed in when they paid finds their orders in **Account → Orders**: where each one is, its tracking, its items and totals, and fresh download links. Links work for 7 days, and the account always has new ones. Downloads stop once an order is cancelled or refunded in full. Someone who checked out without signing in has the links in their emails, which tell them to reply for fresh ones; you send those from the order with **Send download links**.

## Emails

The store's emails go through Loops with one template, set as `LOOPS_ORDER_TEMPLATE_ID`: the confirmation, sent, refunded, and fresh download links. Without it the store still works, and the server logs each email it skipped.

## The funnel

**Analytics → Store** shows how many visitors viewed a product, added to their cart, started checkout and paid, over 7, 30 or 90 days, beside the orders, takings less refunds, the average order and the most viewed products with how often each was added and sold. A Bundles row shows how many paid orders had a bundle, their share of all paid orders and what the bundles sold for.

## Agents and events

Agents can list and read products, start a draft product or a draft bundle, read how bundles sell, and suggest a new description for a product, which waits in the product's editor until a person uses or dismisses it. They can also read a summary of the orders. No agent can publish a product, grant or take back what a bundle gave, or refund, cancel or fulfil an order.

Hooks and webhooks get `order.paid`, `order.refunded`, `order.fulfilled` and `order.cancelled`. See [Hooks](/docs/hooks).
