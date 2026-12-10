---
title: The store
summary: Sell physical and digital products, and bundles of them with courses, from your own site, with product and category pages, a cart, Stripe's checkout on your own page, and orders you fulfil, cancel and refund from Admin → Store, with emails, download links, invoices and Account → Orders for buyers.
section: Billing
covers-features: store
covers-screens: /admin/store, /admin/store/categories, /admin/store/settings, /admin/store/discounts, /admin/store/products/$productId, /admin/store/orders, /admin/store/orders/$orderId
covers-settings: store
covers-tools: bundle_results, create_bundle, draft_product, get_product, list_products, orders_summary
covers-api: Store
covers-env: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PUBLISHABLE_KEY
sources: apps/server/src/modules/store/**, packages/contracts/src/store*.ts, apps/web/src/features/store/**/*.tsx, apps/web/src/features/store/blocks/summary.ts, packages/emails/src/templates/order.tsx
---

Admin → Store sells from the site itself. You add products and categories; each gets a page at `/products/…` and `/shop/…`, built from the same blocks as any other page. Visitors put things in a cart and pay with Stripe's form on your own `/checkout` page. Paid orders arrive in **Store → Orders**, where you send them, cancel them or refund them, and buyers follow them in their account.

::video{demo="store" title="The store"}

## Start from the sample products

A store with nothing in it starts with twelve sample products in five categories, led by the book Fit for Business in three editions. Between them they show every state a shop has: a bundle with a "was" price, a sold-out size, a sold-out product, low stock and a draft. So you can see how each one looks before you add your own.

Two of them show the offers further down this page. Investor Update Templates can be paid for in three monthly payments, so its page says "or 3 monthly payments of £3.00 (£9.00 in all)" under the price. The Pricing Playbook has an order bump: put it in your cart, and checkout offers The Retention Field Manual for £12.00 instead of £19.00 with one tick box. Both show before Stripe is connected, when checkout is still a preview.

A store that already had the samples gets the payment plan and the order bump on its next update, each only on a sample you haven't changed. If you take one off afterwards, it stays off.

Admin → Store marks each sample you haven't changed **Sample**. Choose **Remove sample products** to delete them. A sample you've changed is yours: it loses the badge and stays. Once removed, the samples don't come back.


## Add a product

1. Go to **Admin → Store** and choose **New product**.
2. Give it a title, an address and a description. You write the description as it will look on the page.
3. Add images from the media library. The first is the cover.
4. Set a price, and a "compare at" price to show it on sale.
5. Choose whether it's physical or digital, add tags, and set how it looks in search results and when shared.
6. Set its status to **Active** to put it on sale.

A product can't go on sale without a price and a cover image. The editor says which one is missing.

A product that a lock names can't be deleted: a page, folder, answer or community space for the people who bought it, or a Locked block in a page. Deleting it lists up to three of them and suggests archiving it instead.

A digital product can carry a file to download: in its editor, **File to download** picks a PDF from the media library. Set that file to **Private** in Media, so only buyers with a link can open it.

## Options and stock

A product can have up to three options, such as Size, Colour and Material, each with its values. Every combination is a variant with its own SKU, price, stock, weight and image, and you can stop selling any combination on its own. To change many at once, pick some rows, or none for all of them, and set the value once. A product has at most 100 combinations.

Tick **Track stock** to count what's left, and **Keep selling when out of stock** if you want orders to keep coming. Visitors see how many are left when stock is low, and a sold-out combination is greyed out.

## Categories

Group products into categories, nested one level (Clothing → T-shirts) and put in the order you choose. Each category has its own image, description and search settings, its products in order, and how its page sorts them.

On `/shop` and every category page, visitors filter by option, price and what's in stock, and sort the list. Their choice is in the address, so a filtered list can be shared.

## Currency, shipping, tax and codes

In **Admin → Store → Settings**:

- set the currency every price is in (pounds by default) and whether prices include tax. Changing the currency relabels the amounts and converts nothing, and Settings says so before saving;
- under **Checkout**, set where you ship: shipping zones, each a name and its countries, with up to five flat rates and an optional **Free over** amount;
- choose whether Stripe Tax works out the tax, whether the cart takes discount codes and whether to ask for a phone number.

In **Admin → Store → Discounts**, choose **New code** for a percentage or an amount off, with a smallest order, a number of uses and a last day. Switch each code on or off.

## What visitors see

A product's page has a gallery that works from the keyboard and by swipe, with full-screen zoom. It shows the price of the combination picked, with its "was" price, the options, a quantity and the description. You design the product page and the category page once in the editor, and every product and category uses them.

Once a buyer has reviewed a product, its page shows the rating and reviews under the details, each marked **Bought this**; see [Verified reviews](/docs/verified-reviews).

Product and category pages are rendered on your server, so search engines read them in full. They're listed in your sitemap and `llms.txt` files and found by site search. Draft and archived products have no public page.

## Bundles

A bundle sells several things as one, at its own price: whole products (the buyer picks the size or colour), one particular variant, digital downloads and courses, each with a quantity. In a product's editor, set **Kind** to **Bundle**, then search for what to include, set how many of each, and fix a variant or leave it to the buyer. A bundle has its own title, images, description, price and page, like any product.

- **If bought separately** is worked out from the items' prices today, so it's never out of date. It shows on the bundle's page only when it's more than the bundle's price, and the editor tells you what buyers save as you go.
- A bundle is in stock only while every physical item in it is, and it has as many left as its scarcest item allows.
- A bundle's page lists what's included, with a picker for each item whose option the buyer chooses, before or in the cart. A buyer who's signed in sees which items they already have. Every other product's page offers **Get it in a bundle** with the bundles that hold it.
- Nothing is granted until Stripe confirms the payment. Then stock comes off each physical item, downloads appear in the order, and courses open on the buyer's account for good, so a bundle with a course asks the buyer to sign in before checkout. Physical items ship together.
- **Account → Orders** shows what each bundle granted, with links to its courses.
- A refund in full or a cancel takes back what the bundle granted: course access ends and download links stop. As with any order, stock goes back only when you cancel. On a partial refund you pick what to take back in the refund dialog. Taking back never removes a course the buyer has another way, such as through their plan.

A bundle can't hold another bundle, and a product or course that's in a bundle can't be deleted until you take it out. An item that's a draft, or a course that isn't published, shows on the bundle's page as no longer sold, without its picture or price. The sample store includes a bundle of two PDFs and the sample course. Product feeds leave bundles out for now.

## Order bumps

An order bump is one more thing checkout offers with a tick box, like a workbook beside a course. In a product's editor, the **Order bump** card picks it: a download or a course with one variant, not the product itself. Give it a lower bump price if you like (above zero and below its own price) and the line the tick box says. The card tells you when checkout won't offer it right now: it's a draft, has no price, or its course isn't published. To see one, put the sample product The Pricing Playbook in your cart and go to checkout.

- Checkout offers the bump of the first item in the cart that has one, while it's on sale and in stock, and only when the buyer isn't already getting it: not in the cart already, in a bundle there, or (for a course) owned by a signed-in buyer.
- Ticking adds it as one line at the bump price, or its own price if that's lower, as during a sale. Its price shows as "was" its own price when lower. It's paid in the same payment as the rest, and unticking takes out only that line.
- The bump price holds only while the item that offered it is in the cart and the bump is still a single download or course. Otherwise it's an ordinary line at its own price, and the cart says the price changed.
- If the total changes in another tab while the buyer pays, checkout asks them to look again rather than charge a different total.
- The order line is granted, refunded and earns commission like any other, and is marked **Added at checkout** on the confirmation page, in **Account → Orders** and in **Store → Orders**.

## Payment plans

A digital product or a course can be paid for in monthly payments, like a £24 course in three payments of £8. In its editor, the **Payment plan** card sets the number of payments (2 to 12) and what each costs, and shows what they add up to. Each payment has to cost less than the price, and together they have to come to at least the price, give or take a penny each when it doesn't divide evenly. A product with options can't have a plan.

- The product's page, and a course's offer, say "or 3 monthly payments of £8.00 (£24.00 in all)" under the price. The sample product Investor Update Templates has a plan to look at. If the price rises past what the payments add up to, the plan comes off sale until it fits again.
- When the cart holds that product alone, it offers **How to pay**: Pay in full, or the monthly payments, with what's due today and what follows. Anything else in the cart, an order bump included, means it's paid in full. Discount codes don't apply to a plan.
- A plan goes on an account, so the buyer signs in before checkout. What they bought opens with the first payment, and Stripe takes the rest each month and stops after the last.
- If a payment fails and Stripe's retries all fail too, what they bought is paused. While Stripe still holds the plan, the buyer is emailed a link to pay it, **Account → Orders** says a payment is due, with **Pay it now**, and paying it opens everything again. If Stripe stops the plan instead, what they bought stays closed for good, its unpaid payments are cancelled and no link is sent. Only a payment that completes the plan opens it again.
- In **Store → Orders**, a plan's order shows each payment, paid or failed, a **Paused** badge while one is due, and an alert if a payment was taken after the last or after the plan stopped, so you can refund it.
- **Refund** spreads the amount over the payments, newest first. Refunding everything that's been paid, or taking back what the order bought, cancels the payments still to come; any other partial refund leaves the plan running. If Stripe refunds part of the amount and then fails, the order says how much went back, and trying again asks only for the rest. **Cancel** stops the plan too.
- An affiliate earns on every payment made inside the commission window, which starts with the first payment.

## Checkout

Checkout takes payments once the server has Stripe's keys: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_PUBLISHABLE_KEY`. Use Stripe's test keys until you're ready. Your Stripe webhook endpoint needs every event listed in [Plans and billing](/docs/plans-and-billing), including `payment_intent.succeeded` and `payment_intent.canceled` if you sell event tickets that need your yes: without them, an approved request is charged but its tickets never go out.

Until then the shop works up to the payment, so you and your visitors can try it. **Add to cart**, **Buy now**, the cart and `/cart` use the real prices, stock and options, each marked "Preview: payments aren't connected yet". `/checkout` opens as it will look, with the order beside the contact, delivery and card fields, but the fields are switched off, **Pay** reads **Preview only**, and a line says nothing can be paid and no order is made. No order, payment or stock hold comes from the preview. As an admin you also see **Connect Stripe** there, with the settings still to set, and the **Store checkout** step in Admin → Setup says the same. Visitors never see those settings' names.

To hide buying until Stripe is connected instead, switch off **Show a checkout preview while payments are off** in **Admin → Store → Settings → Checkout**. Product pages then show no buy buttons, and `/checkout` says the shop isn't taking payments online yet. Once Stripe is connected, that switch is greyed out and checkout takes payments.

Visitors get **Add to cart** and **Buy now** on product pages. Add to cart opens the cart, and a cart button in your header shows the count. The cart, as a drawer or at `/cart`, lists each item with its quantity, a note for the seller, a field for a discount code when you take them, and the total. If a code can't be used, the field says why. If an item has sold out since it was added, checkout waits until **Update cart** takes it out.

On `/checkout`, Stripe takes the address, the shipping rate and the payment beside the order. Your server works out every price, total and stock figure; the browser only says what and how many.

An order is marked paid only when Stripe's webhook says so. The buyer then gets a confirmation email with what they bought and, for digital items, their download links.

## Run the orders

**Store → Orders** lists every order once it's paid, or its bank payment is on its way, newest first; checkouts left unpaid stay out. Search by order number, name or email, and filter by **To fulfil**, **Fulfilled**, **Refunded** and **Cancelled**. An order's page shows its items and totals, the customer and their address, the payment (with a link to it in Stripe), and a timeline of everything that happened to it. Add notes to the timeline for your team; the buyer never sees them.

- **Mark fulfilled** when it's on its way, with a tracking number and link if you have them. The buyer gets an email saying it's been sent, with the tracking. The order's fulfilled time and its timeline entry show the same moment. An order of downloads only is fulfilled as soon as it's paid.
- **Refund** all or part of what's left. You see the amount and who it goes to before anything is sent, and Stripe sends the money back to the card or account they paid with. The order shows the refund once Stripe confirms it, usually within a minute, and the buyer gets an email. Until then it shows as **Refund pending**, and that money can't be refunded again. If Stripe doesn't answer, the order tells you it isn't known yet whether it refunded; trying again is safe, as Stripe won't make the same refund twice.
- **Cancel** an order that hasn't been sent, with a reason. It can refund what's left and put back in stock what the order took.
- **Send download links** to someone who bought downloads without an account, once their links have expired. They get an email with fresh ones.

Only admins can change an order, and each change is in the audit log. Viewers can read every order.

Checkouts left unpaid can be won back: an automation emails the people who agreed to marketing email with a link that puts their cart back, and Store → Orders counts the orders it recovered. See [Win back abandoned checkouts](/docs/abandoned-checkouts).

## For buyers

A buyer who was signed in when they paid finds their orders in **Account → Orders**: where each one is, its tracking, its items and totals, and fresh download links. Links work for 7 days, and the account always has new ones. Downloads stop once an order is cancelled or refunded in full. On a payment plan they're paused while a payment is due, and come back once it's paid. Someone who checked out without signing in has the links in their emails, which tell them to reply for fresh ones; you send those from the order with **Send download links**.

## Invoices

Every paid order of one payment has an invoice: products, tickets and door sales alike. The demo's sample orders have none. It's a page at its own private link, linked from the confirmation email, the buyer's **Account → Orders** and the order in **Admin → Store → Orders** (**Open invoice**). It shows who it's from and who it's billed to, the lines, discount, shipping, tax and total, the date it was paid and how, and any refund. **Print or save as PDF** prints it, or saves it as a PDF from the print dialog.

- **Its number** is given the first time it's opened: `INV-0001`, then `INV-0002`, one sequence that never reuses a number. Its date is the day it was first opened; its date of supply is the day the order was paid.
- **Your details** are set under **Invoices** in **Admin → Store → Settings**: your business's legal name (your site's name if you leave it blank), address, VAT number, and a note printed at the foot of every invoice, for payment terms or reverse-charge wording. An invoice keeps your details as they were when it was first opened, so changing them later doesn't rewrite it.
- **Tax** is what your store's tax settings charged. With Stripe Tax, the invoice shows the tax Stripe worked out, included in the prices or added, as it was when the order was paid: changing whether prices include tax later doesn't change an invoice. An invoice that charged tax is titled **VAT invoice** when you've given a VAT number; otherwise it's an **Invoice**. With tax off it shows none.
- **A business buyer**: turn on **Ask for a company and VAT number**, and Stripe's checkout asks for them on one-off payments. Their company, VAT number and billing address go on the invoice. It's off to begin with, so your checkout doesn't change until you choose.
- **Corrections**: on the order, **Correct buyer details** changes the company, VAT number and address on its invoice, for a door sale say. The change is in the audit log, and the invoice says the buyer's details were corrected and when.

Orders on a payment plan or paid in instalments have Stripe's invoices, one per payment, instead. Unpaid and expired checkouts have none, and nor do free tickets, which have no order. A refund shows on the invoice; no credit note is made. The read-only demo account gets no invoice links, so it never opens an invoice or gives one a number.

## Emails

The store's emails share one template, `packages/emails/src/templates/order.tsx`: the confirmation, sent, refunded, and fresh download links. They go out once email is set up ([Email](/docs/email)). Without it the store still works, the server logs each email it skipped, and fulfilling an order says the buyer wasn't emailed.

## The funnel

**Analytics → Store** shows how many visitors viewed a product, added to their cart, started checkout and paid, over 7, 30 or 90 days, beside the orders, takings less refunds, the average order and the most viewed products with how often each was added and sold. A Bundles row shows how many paid orders had a bundle, their share of all paid orders and what the bundles sold for.

An order that starts from a paywall's **Buy** counts as that paywall's conversion once it's paid, under **Store sales** in its results, never as MRR. Only the products the paywall offered count, less their share of any discount.

## Agents and events

Agents can list and read products, start a draft product or a draft bundle, read how bundles sell, and suggest a new description for a product, which waits in the product's editor until a person uses or dismisses it. They can also read a summary of the orders. No agent can publish a product, grant or take back what a bundle gave, or refund, cancel or fulfil an order.

Hooks and webhooks get `order.paid`, `order.refunded`, `order.fulfilled` and `order.cancelled`. See [Hooks](/docs/hooks).
