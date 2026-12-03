# PRD 93 — A store on the site: products, categories, cart, inline checkout and bundles

## Goal

The user asked on 2026-11-30 for "ecommerce with same shape as shopify (cart, inline stripe
checkout etc), ecommerce cards, categories, pages."

A buyer of the starter should be able to sell things from their own site the way a Shopify
store does: add products with options and stock, group them into categories, show them as cards
and grids on any page, give every product and category its own page designed in the editor, let
visitors fill a cart and pay on the site itself, and run the orders afterwards. Framer can't do
this without a third-party embed; we do it natively, with the site editor, analytics, tests,
overlays and agents already wired in.

This is a typed module built in code (`apps/server/src/modules/store`, contracts in
`packages/contracts/src/store.ts`), not a generic CMS: it fits the 2026-11-29 decision against
CMS collections.

## Locked decisions

### Shape (Shopify's, in our words)

- **Product**: title, slug, description (rich text), media (from the media library, ordered,
  one cover), status (draft, active, archived), price and an optional "compare at" price, SEO
  title and description, share image, tags, and a product type of physical or digital.
- **Options and variants**: up to three options (like Size, Colour), each with values; every
  combination is a variant with its own SKU, price, compare-at price, stock, weight and image.
  A product without options has one variant.
- **Stock**: tracked per variant or not tracked; "keep selling when out of stock" per product.
  Stock goes down when an order is paid, and back up on a refund or cancel when chosen.
- **Categories**: nested one level (Clothing → T-shirts), ordered, each with a title, slug,
  description, image and SEO. A product can be in several categories. A category's products are
  ordered by hand or by best selling, newest or price.
- **Money**: one store currency (a store setting, default GBP), amounts in minor units as
  integers, prices shown with `Intl.NumberFormat`. Prices include tax or not (store setting).

### Pages and blocks

- Two system pages designed in the editor like the other system pages: **Product** (at
  `/products/:slug`) and **Category** (at `/shop/:category`, and `/shop` for all products).
  Their blocks read the product or category they're showing.
- New blocks: **Product card** (cover with a second image on hover, title, price, compare-at,
  "Sold out" and "Sale" badges, quick add), **Product grid** (a category, tags or hand-picked;
  columns per breakpoint; sort and filter by option, price and stock; load more), **Product
  details** (gallery with zoom and swipe, option pickers that grey out unavailable
  combinations, quantity, Add to cart, Buy now, stock note), **Cart** (the cart page), **Cart
  button** (header, with a count) and **Category list**.
- Every product and category page is server-rendered with Product and BreadcrumbList
  structured data, in the sitemap when active, and found by site search.
- Tests (PRD 70s experiments), overlays and personalisation work on store pages like any other.

### Cart

- A server-side cart, keyed by a signed cookie for visitors and by the user once signed in (a
  visitor's cart merges into theirs at sign-in). It lasts 30 days.
- Prices, stock and availability are always recomputed on the server; the browser never sends
  a price.
- A cart drawer slides in on add (with "Checkout" and "View cart"), plus the `/cart` page.
  Quantities, removal, a note, and a running subtotal; shipping and tax are shown at checkout.

### Checkout: inline, on our own page

- `/checkout` on the site mounts **Stripe Embedded Checkout** (a Checkout Session with
  `ui_mode: "embedded"`, through `@stripe/stripe-js`), styled to the site. Card details never
  touch our servers. Apple Pay, Google Pay and Link come with it.
- The session's line items are built on the server from the cart (`price_data`), so there's no
  product sync to Stripe. It collects email, shipping address (physical goods), and phone if set.
- Shipping: flat rates by country group, and free over an amount (store settings), passed as
  shipping options. Tax: off, or Stripe Tax when the store turns it on.
- Discount codes: Stripe promotion codes, made in Admin → Store → Discounts.
- Stock is reserved when the session is created and released when it expires (30 minutes) or
  is abandoned.
- **Stripe's webhook is the only writer of order payment state**, as with subscriptions. The
  existing endpoint takes `checkout.session.completed`, `checkout.session.expired`,
  `charge.refunded` and `checkout.session.async_payment_*` for orders (told apart from
  subscriptions by metadata), idempotent on the session id.
- After paying, `/checkout/complete?session=…` shows the order (its number, items, address,
  totals) once the webhook has written it, waiting for it with a short poll.
- Production has no Stripe keys yet, so checkout stays off and Admin → Setup says so, as for
  billing. Tests never call Stripe: they use event fixtures and signed payloads.

### Orders and running the store

- Admin → Store: Products, Categories, Orders, Discounts and Settings, behind the `role` check
  on the server like the rest of admin, every write audited.
- Orders: list with search and filters (paid, fulfilled, refunded, cancelled), and an order
  page with items, customer, address, payment, timeline and notes. Mark as fulfilled (with an
  optional tracking number and link), refund all or part through Stripe (with a confirmation
  stating the amount), cancel.
- Emails through the existing email adapter: order confirmation, shipped (with tracking) and
  refunded. Digital products send a download link that expires.
- Customers who sign in see their orders in the app (Account → Orders).
- Events for automations, webhooks and Slack: `order.paid`, `order.fulfilled`,
  `order.refunded`. Analytics: product viewed, added to cart, checkout started, purchased (with
  value), shown as a store funnel in Admin → Analytics.
- Agent tools: list and read products, draft a product or a description (as a draft for a
  person to publish, like page edits), and an orders summary. No agent can refund or publish.
- Demo: the sample catalogue itself is PRD 98 (the template's sample products, led by the Fit
  for Business guide). Part C adds a few demo orders on those products through the demo script,
  removable with `--remove`.

## Acceptance criteria

- WHEN an admin adds a product with options THEN the system SHALL make a variant per
  combination, each with its own price, SKU and stock, and SHALL refuse to activate a product
  with no price or no cover image, saying which.
- WHEN a visitor opens `/products/:slug` for an active product THEN the system SHALL answer 200
  with the server-rendered page, Product structured data and the editor-designed layout; for a
  draft or archived product it SHALL answer 404 (preview links still work for drafts).
- WHEN a visitor picks options THEN the system SHALL show that variant's price, image and stock,
  and SHALL grey out combinations that don't exist or are sold out.
- WHEN a visitor adds to the cart THEN the system SHALL open the cart drawer with the item,
  update the header count, and keep the cart for 30 days across visits and at sign-in.
- WHEN the cart holds an item whose price or stock changed THEN the system SHALL show the new
  price or the shortfall before checkout, and SHALL never charge a price the browser sent.
- WHEN a visitor goes to checkout THEN the system SHALL show Stripe's embedded checkout on
  `/checkout`, with the store's shipping options, discount codes when enabled, and tax when
  Stripe Tax is on, and SHALL reserve the stock for 30 minutes.
- WHEN Stripe sends `checkout.session.completed` THEN the system SHALL create the order once
  (a replay creates nothing), take the stock, send the confirmation email, emit `order.paid`
  and record the purchase; no other path SHALL mark an order paid.
- WHEN a session expires THEN the system SHALL release its reserved stock.
- WHEN an admin refunds an order THEN the system SHALL ask to confirm the amount, refund through
  Stripe, and mark the order refunded only when Stripe's webhook says so.
- WHEN a non-admin calls any store admin route THEN the system SHALL answer 403.
- WHEN checkout has no Stripe keys THEN the system SHALL hide Buy now and checkout buttons, say
  so in Admin → Setup, and still let admins build the catalogue.
- WHEN the store is used on a phone THEN every block, the drawer and checkout SHALL work at
  375px wide with no horizontal scroll, and with the keyboard and a screen reader.

## Parts

- **Part A — Catalogue and pages**: the store module, migration, Admin → Store → Products and
  Categories, the Product and Category system pages, Product card, Product grid, Product details
  and Category list blocks, structured data, sitemap and search, the site patch for the two
  system pages, docs.
- **Part B — Cart and inline checkout**: the cart, cart drawer, Cart and Cart button blocks,
  `/checkout` with Embedded Checkout, shipping and tax settings, discounts, stock reservation,
  the webhook order writer, the completion page and the confirmation email.
- **Part C — Orders and growth**: Admin → Store → Orders (fulfil, refund, cancel), shipped and
  refunded emails, digital downloads, Account → Orders, events, the store funnel, agent tools,
  the demo store, the feature catalogue entry and clip recipe, CHANGELOG.
- **Part D1 — Bundles of store products and courses**: the `bundle` kind and its items
  (products, fixed variants, downloads, courses), the editor, the page with "What's included"
  and "If bought separately", picks in the cart, granting on the paid webhook, revoking on
  refund and cancel, "You already have", attach rate and revenue, "Get it in a bundle", the
  agent tools, the sample bundle, docs. No plans, entitlements or subscriptions.
- **Part D2 — Plans in bundles and a fair upgrade price**: plan items ("starts the
  subscription" and "N months of the plan"), revoking a plan, the fair upgrade price, bundles in
  feeds, A/B tests of a bundle's page, and members' home (PRD 101) listing grants.

## Part D: Bundles (planned 2026-12-01)

The user, 2026-12-01: "Bundles. One checkout grants several products, courses or plans."

Bundles are how creators raise order value ("the course, the guide and three months of the
community"), and how Kajabi and Podia sell their offers. Here a bundle is a store product, so it
uses the cart, checkout, orders, refunds, analytics, A/B tests and affiliates everything else
uses.

**Split (2026-12-02).** Part D is built in two:

- **D1** is bundles of store products, variants, downloads and courses: everything below except
  plan items, the fair upgrade price and A/B tests of a bundle's page. It never touches billing's
  entitlements or subscriptions. Grants show in Account → Orders until members' home (PRD 101)
  exists. Feeds leave bundles out.
- **D2** adds the plan items ("starts the subscription", "N months of the plan") with their
  checkout mode and revoking, the fair upgrade price for a buyer who owns some items, bundles in
  product feeds, A/B tests of a bundle's page, and the grants in members' home. The acceptance
  criteria about plans and the subscription are D2's.

### Locked decisions

- A **bundle** is a store product of kind `bundle`, with its own title, images, description, price
  and page (the product page template, with a "What's included" section). It lists **items**:
  - **products:** a whole product, or a specific variant, with a quantity;
  - **courses** (PRD 99), giving lifetime access unless the course says otherwise;
  - **a plan:** either "**starts the subscription**" (checkout runs in subscription mode with the
    bundle's one-time part added to the first invoice) or "**N months of the plan**" (a prepaid
    access grant that ends on its date, with no subscription).
- **Price.**
  - A bundle has its own price.
  - "If bought separately" is computed from the items' current prices and shown only when it's
    higher. It's always true, never typed in.
  - Customers choose variants for items that have options: size, colour or edition.
- **Stock and delivery.**
  - A bundle is in stock only when every physical item is. Its stock is the smallest available.
  - Physical items ship together on one order. Digital items and courses are granted at once.
- **Granting.**
  - Granting happens only when Stripe's webhook marks the order paid. It remains the only writer
    of payment state.
  - Each item becomes an **access grant**: enrolment, download, plan term or shipment line on
    the order, which members' home (PRD 101) lists.
- **Refunds.**
  - A full refund revokes the bundle's grants.
  - A partial refund lets the admin choose which grants to revoke.
  - Revoking a "starts the subscription" plan cancels it at period end, unless the admin chooses
    "now".
- **Already own part of it.** A signed-in customer who already owns some items sees "You already
  have: the guide". The owner can turn on a fair upgrade price that subtracts what they paid for
  the owned items, down to a floor.
- **Measured and grown.**
  - Analytics shows the bundle's attach rate and revenue. Product pages can offer "Get it in a
    bundle".
  - Affiliates earn on bundle orders like other orders.
  - Bundles can be A/B tested as page variants.
- **Agents and audit.** Agent tools are `create_bundle` and `bundle_results`. Every write is
  audited.

### Acceptance criteria

- WHEN a customer buys a bundle of a guide, a course and "3 months of Pro" THEN after Stripe's
  paid webhook they SHALL see the download, the course and the plan with its end date in members'
  home, AND nothing SHALL be granted before the webhook.
- WHEN a bundle includes "starts the subscription" THEN checkout SHALL create the subscription and
  charge the one-time part on the first invoice.
- WHEN an item's price changes THEN "If bought separately" SHALL change with it, AND it SHALL be
  hidden when it isn't higher than the bundle price.
- WHEN one physical item is out of stock THEN the bundle SHALL show as sold out.
- WHEN a bundle is fully refunded THEN its grants SHALL be revoked, AND the refund SHALL appear in
  Analytics and in experiments' revenue.

Part D follows parts B and C. PRD 99 part C sells courses in bundles. Of these, D1 meets the
price, stock and full-refund criteria and the download and course in the first; the plan with
its end date, members' home and "starts the subscription" are D2's.

### Part D2 locked decisions (2026-12-02)

The lead's calls are marked "lead's call, user may override", dated 2026-12-02.

- **No trial** (lead's call, user may override, 2026-12-02). A bundle that starts the
  subscription bills at once: the first invoice is the plan's first period plus the bundle's
  one-time part. It doesn't use up the buyer's once-per-buyer trial either, so they can still
  trial a plan on the pricing page later if the bundle is refunded.
- **Commission** (lead's call, user may override, 2026-12-02). Only the plan's share of the
  first invoice earns, through billing's invoice listener: billing passes the store's one-time
  amount on `InvoicePaid` and affiliates subtract it. The one-time part follows the store's
  existing rules and never earns twice: course items earn the way PRD 99 part C1's course
  commission does, through the same billing-listener path; everything else earns nothing, per
  D1. (See the implementation notes for how a course inside the bundle is treated.)
- **A full refund outside the dialog, or a lost full chargeback** (lead's call, user may
  override, 2026-12-02): the webhook revokes the bundle's grants (N months end at once); after
  commit it asks Stripe to cancel the subscription **immediately**, not at period end, as the
  period was refunded. It uses a direct cancel with an idempotency key; on failure it logs and
  puts a "cancel it in Stripe" note on the order. Stripe's subscription webhook remains the only
  writer of our subscription state. This replaces "cancels it at period end, unless the admin
  chooses now" above.
- **Defaults accepted by the lead (2026-12-02):**
  - the plan goes to the workspace the paywall checkout would bill, or a 409;
  - N months is refused while the workspace has an open subscription, and back-to-back grants
    stack;
  - no physical items with "starts the subscription": refused in the editor and at checkout;
  - the plan's price must be in the store's currency, or a 409 naming both;
  - one subscription per checkout, at quantity 1;
  - revoking N months ends it now.
- **Money review (2026-12-03), decided by the lead:**
  - Seats: "at quantity 1" above means one plan item per bundle, not one seat. A subscription
    the bundle starts is charged as billing's own checkout charges it (`startingSeats`): one
    seat for a flat plan, the workspace's member count for a per-seat plan such as Team.
  - No paying twice: while a prepaid term runs, a subscription to its plan or any plan before
    it is refused with 409 `PREPAID` ("Pro is prepaid until …"), from billing's checkout and
    from a bundle that starts one. A higher plan is allowed. Members' home hides covered plans.
  - Plans must be ordered in `planIds` so each includes everything before it; `higherPlan` and
    the prepaid check rank by that order.
  - The commission rule stays as built: items inside a bundle earn nothing (D1), the plan's
    share earns the subscription rate.

## Implementation Notes

**In production (part A, 2026-12-01)**: merged as 154565c (PR #111) and deployed 12:24Z. Migration 0067_store is applied (68 migrations; tables store_products, store_variants, store_categories, store_product_categories, store_settings). The site patch added the two system pages (store/product, store/category) and replaced home and customers/this-site, which were untouched template copies; a second dry run reports 45 up to date. Production has no products yet, so /shop shows its empty state ("There's nothing in the shop yet"), and Admin → Store opens on its first-run guide for the demo viewer.

### Part A — Catalogue and pages (2026-12-01)

- **Data.** Migration `0067_store`: `store_products` (options and media as JSON, `track_stock`,
  `sell_when_out`), `store_variants` (one row per combination, in order), `store_categories`
  (`parent_id`, one level, `position`), `store_product_categories` (a category's products in
  order) and `store_settings` (one row; no row means GBP, prices including tax). The module is
  `apps/server/src/modules/store/` (service, routes, sources). Contracts are in
  `packages/contracts/src/store.ts`, and the handbook page is `docs/handbook/39-store.md`.
- **Variants.** The server saves through `mergeVariants`, against the stored options and
  variants it reads inside the save's locked transaction: a combination sent keeps what was sent
  (with its stored variant's id when sent without one), and one not sent carries over from the
  stored variants with its id, SKU, prices and stock, so changing the options without sending
  every variant loses nothing. In the editor, clicking a value renames it in place and its
  combinations keep their ids, SKUs and stock; only taking a value out drops its combinations.
  At most three options of 30 values and 100 combinations, counted before any is built, so 8
  options of 30 values are a fast 400. A variant's price and compare-at price fall back to the
  product's. Stock tracking is switched on or off per product, and counted per variant; "keep
  selling when out" is per product, as decided.
- **Activation.** `activationIssues` needs a price for every combination offered, a cover image
  and at least one combination offered. The server refuses with one sentence naming them all
  ("Add a price and a cover image before making this product active."), the editor shows the same
  sentence before saving, and the list says "Needs …" against products that couldn't go on sale.
- **Money** is integer minor units everywhere, shown through `formatPrice`
  (`Intl.NumberFormat` in the currency's own decimals with its narrow symbol, "$12.50" not
  "US$12.50", and "12.50 kr" where the symbol goes after; always in `storeLocale`, en-GB, so the
  server render and a browser in any language draw the same text and hydrate) and typed through
  `parseMoney`. One dot or comma is the decimal mark ("12,50"), except before exactly three
  digits ("1,250", "1.250"), which could be either and is refused in every currency with both
  readings ("Could be 1250 or 1.25: check it"); with both marks the last is the decimal mark;
  any kind of minus or brackets is refused. Changing the currency relabels amounts and converts
  nothing, and Settings says so.
- **Saving.** Product and category saves send `baseUpdatedAt` and answer 409 `CONFLICT`
  ("Someone else saved this product. Reload to see their changes.") when the row changed since;
  the editor and the category dialog offer Reload. A product joining or leaving a category counts
  as saving both; deleting a category counts as saving its products and subcategories, and
  deleting a product as saving its categories, so an editor still holding the deleted one
  reloads. Nesting is checked inside the transaction with the rows locked, a category save
  writes only the links that changed, and `category-order` takes one level's whole order or
  answers 400. Locks go categories first, then products, in id order, everywhere, and the time
  written is taken once they're held, so `updatedAt` only moves forward.
- **Pages.** The system pages are `store/product` and `store/category`, from the template at
  point 26 (`since` 26 for both). `store`, `products` and `shop` are reserved for new pages and
  moves, the system pages have no address of their own and can't be deleted. A page made at a
  store address before the store keeps it and shows there instead; Admin → Store lists such
  pages with links to their settings, and the store leaves their addresses out of the sitemap
  and search. Its folder can be renamed out of the way (leaving no redirect) or have its
  password changed, and a copy of it lands at the top level. `/api/pages?path=` asks the store when no
  page has the address: an active product or category comes back with the system page plus
  `store` and `path`, cached `public, max-age=60`. Otherwise it answers 404. Without the published
  system page, store addresses are 404 and leave the sitemap. Admin → Store's "Add it" adds missing
  system pages; the site patch does the same on deploy.
- **Previews.** An admin or viewer opening a draft or archived product, or a draft category, at
  its address gets it with `preview: true`, `private, no-store`, `X-Robots-Tag: noindex`, a
  `noindex` robots tag and a "This product is a draft." note. The server renderer's `opened` hook
  sends them the app shell so the browser loads it with their cookies. The signed preview links
  from PRD 81 aren't extended to products or categories: admins preview at the address instead.
- **Structured data.** `storeStructuredData` replaces the page's own: a Product (images,
  category, one `Offer` or an `AggregateOffer` with low and high price and an offer per
  combination on sale, with SKU and availability) and a BreadcrumbList (Home, Shop, parent
  category, category, product). The head takes its title, description and share image from the
  product or category (`storeHead`).
- **Sitemap and search.** `storeSources` lists active products, active categories and `/shop` in
  the sitemap, llms files and share cards, and gives site search each product's description,
  tags, option values and SKUs (kinds "Product" and "Category"). Redirects can't shadow them, and
  analytics counts them as site pages.
- **Coming soon and maintenance (PRD 92).** Store addresses go through 92's site-status gate like
  every site address. In coming soon the sitemap lists only `/`; in maintenance it keeps the
  store. The public store list routes stay open while the site is closed, like the other public
  APIs.
- **Languages.** The store has one language: `/fr/products/…` answers 404.
- **Blocks.** ProductDetails (keyboard gallery with swipe and the Image layer's full-screen zoom,
  radio-group pickers that grey out sold-out and missing combinations, the variant in
  `?variant=`, a stock note at 5 or fewer, quantity, description), ProductGrid (current, all,
  category, tags or picked; columns per breakpoint; sort, option, price and stock filters in the
  address; Load more; a category intro), ProductCard (cover with the second image on hover, Sale
  and Sold out badges) and CategoryList (cards or chips). In the editor, Product details shows the
  newest active product, or a sample with every state. Panels pick products and categories through
  a new `store` field type, and fields can show only while another prop has a value (`when`).
- **The part B seam.** `ProductPurchase` in `apps/web/src/features/store/blocks/purchase.tsx`
  renders nothing. ProductDetails renders it once, under the quantity, with `PurchaseProps`:
  `product`, `variant` (null until every option has a value), `quantity`, `currency`,
  `available` and `editing`. Part B replaces its body with Add to cart and Buy now.
- **Left for later parts.** The Product card's quick add, and the Cart and Cart button blocks,
  need the cart (part B). The "best selling" sort needs orders (part C), so the sorts are
  Featured (the category's own order), Newest, price both ways and Name. Admin → Store has
  Products, Categories and Settings; Orders and Discounts come with their parts. No analytics
  events, agent tools, demo store or feature catalogue entry (part C), and no Stripe calls.
- **Template.** Adding four blocks changes the home and `customers/this-site` fingerprints
  (they show the number of site blocks), so the site patch updates them too where a site left
  them as the template made them.
- **Media.** A product's images, share image and variant images, and a category's image, count
  as uses: deleting one answers 409, and Used on links to the product or category editor.
- **Experiments, overlays and personalisation** reach store pages through the same `pages.site`
  call as any page, so a test on the Product page runs on every product's page. No test in part A
  covers this specifically.

### Part B in production (2026-12-01)

- Merged as 17e90bf (#117) and live on server and web at 22:45Z. Migration 0071_store-checkout
  ran: `store_carts`, `store_cart_items`, `store_orders` and `store_order_items` exist (72
  migrations applied).
- Production has no Stripe keys, so checkout is off as designed:
  - `GET /api/store/checkout` answers `{"enabled":false,"publishableKey":null,...}`;
  - `POST /api/store/checkout` answers 503 "This shop isn't taking payments online right now.";
  - `/products/fit-for-business-hardback` shows the price, "Tax included." and "In stock", with
    no Add to cart or Buy now.
- Site patch dry run: nothing to add or replace (46 up to date). `/store/product` has unpublished
  changes in production, so the patch leaves it alone.
- Before the merge: CI fully green on the pre-rebase head 87c23ee. After the changelog-only
  rebase, `pnpm verify` passed locally, and the e2e suite passed 849 of 850 (the one failure was
  the known `site-code.spec.ts` load flake).
- Open:
  - With checkout off, the purchase block still shows its "Quantity" label with nothing under it.
    PRD 104 part B's labelled preview checkout replaces this for every store without keys.
  - Needs you: `STRIPE_PUBLISHABLE_KEY`, `LOOPS_ORDER_TEMPLATE_ID`, and the four store webhook
    events (in BACKLOG's Needs you).
  - `order.paid` and `order.refunded` join PRD 105's event catalogue.

### Part C — Orders and growth (2026-12-02)

- **Data.** Migration `0079_store-orders`: `store_order_events` (an
  order's timeline: paid, refund asked with Stripe's refund id and amount, refunded, fulfilled,
  cancelled, notes, emails sent), on `store_order_items` the stock each line's payment took
  (`stock_taken`), and on `store_orders` the buyer's `note`, `fulfilled_at`, `tracking_number`, `tracking_url` and
  `cancelled_at`; on `store_products` a digital product's `download` (a media library address)
  and an agent's `suggested_description` with `suggested_at`. Contracts are in
  `packages/contracts/src/store-orders.ts`.
- **Admin → Store → Orders** (`modules/store/order-admin.ts`, `order-routes.ts`, behind
  `requireAdmin`, writes audited as `store.order_*`). The list leaves out pending and expired
  checkouts. "Paid" in the PRD's filters is **To fulfil** (paid or partly refunded, neither
  fulfilled nor cancelled). Fulfil, cancel, refund and notes each answer the whole order and a
  sentence for the admin.
- **Refunds never write the payment.** A refund asks Stripe through billing's store gateway
  (`refund`, idempotency key `store-refund-<order>-<dialog key>-<amount>-<reason>`, so a double
  click or a retry is one refund and a later one is new) and notes the request on the timeline
  with Stripe's refund id; the same refund id again adds no timeline entry and no audit entry.
  `charge.refunded` through the order writer is still what marks the order partly or fully
  refunded, and sends the refunded email after the commit. Until then the amount is pending: the
  order's page says so and neither the dialog nor the server will refund it again (Stripe's
  event carries only a running total, so each request keeps the total expected once it lands).
- **Cancelling claims the order first**, with a guarded update (paid, not fulfilled, not
  cancelled), so a fulfil at the same moment gets 409. Then it asks Stripe for what's left
  (key `store-cancel-<order>-<amount>`); if Stripe refuses or doesn't answer, the claim is
  undone. It puts back only the stock each line's payment took, so an oversold order doesn't
  make stock that was never there.
- **What Stripe says** decides the answer: a refusal is a 400 saying nothing was refunded; an
  idempotency clash is a 409; no answer (a dropped connection, a timeout) is a 502 that says it
  isn't known whether it refunded and that trying again is safe, never "nothing was refunded".
- **Downloads** (`downloads.ts`): a token names the order, the line and the expiry (7 days),
  signed with HMAC-SHA256 under the auth secret and checked with `timingSafeEqual`. Every
  download reads the order again, so a cancelled or fully refunded order's links stop (410). The
  file is read from storage whatever its visibility (`private, no-store`, `noindex`,
  `attachment`). Only PDFs can be chosen, as the media library's only document type. An order of
  downloads only is fulfilled when it's paid, raising `order.fulfilled` with `by: null`.
- **Emails** use the existing order template (`LOOPS_ORDER_TEMPLATE_ID`): the confirmation now
  carries download links, plus shipped (with tracking), refunded (on a refund that changes
  the amount, not a lost chargeback) and fresh download links. The timeline notes an email only
  once it has gone. No new environment variable.
- **Account → Orders** (`GET /api/account/orders`, `/api/account/orders/{id}`) is by the
  signed-in user's id only; another buyer's order is a 404. A guest's order isn't there: its
  emails have its links, and the completion page stays by Stripe's session id. A guest's emails
  and expired-link page tell them to reply for fresh links, and an admin sends them with **Send
  download links** on the order (`POST /api/admin/store/orders/{id}/downloads`, audited
  `store.order_downloads_sent`).
- **Events.** `order.fulfilled` and `order.cancelled` join the hooks catalogue, raised in the
  change's own transaction, once per order. `order.cancelled` wasn't in the PRD; it lets an
  automation or Slack hear about a cancellation without waiting for the refund. Analytics adds
  `store.product_viewed` from the browser (sent with Meta's ViewContent, once per product page);
  the funnel (`analytics/store-funnel.ts`, `GET /api/admin/analytics/store`) counts distinct
  visitors per step, and takes orders and takings less refunds from the orders themselves.
  Cancelled orders' units don't count as sold.
- **Agent tools** (`agent-tools/store-tools.ts`): `list_products`, `get_product`,
  `draft_product` (a new draft product, or a description kept as a suggestion beside the
  product's own, shown in its editor to use or dismiss; off until an admin turns it on) and
  `orders_summary` (no buyers' details). None can publish, refund, cancel or fulfil.
- **Demo.** `demo:sample-data` adds eight orders of the sample products (two to fulfil, four
  fulfilled, one partly refunded, one cancelled and refunded), paid and refunded through
  billing's webhook code as sample events, never Stripe; `--remove` deletes them by their
  `sample_order_` ids.
- **Catalogue.** The store had no feature catalogue entry, so part C adds "Store" (Run group,
  docs `the-store`, clip `store` as a stub recipe, no page of its own while PRD 104 edits the
  feature pages), with the public docs page `docs/public/59-the-store.md`.

### Part C in production (2026-12-02)

Merged as fe30423 (#127) and deployed; production has 80 migrations, the last `0079_store-orders`
(`store_order_events`, `stock_taken` on order lines). The site patch refreshed `/`, `/features`
and `/pricing` for the new Store catalogue entry and left `/store/product` alone (it has
unpublished changes). Read-only checks as an admin: `GET /api/admin/store/orders` 200 with
zero orders, `GET /api/account/orders` 200, `GET /api/admin/analytics/store` 200 with an empty
funnel, and `/features` lists the Store. There are no orders in production until the Stripe keys
in Needs you are set; the shipped, refunded and download-link emails go out once
`LOOPS_ORDER_TEMPLATE_ID` is set. Part D (bundles) is next.

### Part D1 — Bundles of store products and courses (2026-12-02)

- **Data.** Migration `0084_store-bundles`, additive: `store_bundle_items` (a bundle's items in
  order: `product_id` with an optional `variant_id`, or `course_id`, and a `quantity`; deleted
  with the bundle, a deleted variant clearing to "buyer picks", a product or course in use
  refused deletion), `choices` on `store_cart_items` (a bundle line's picks), and on
  `store_order_items` `bundle_line_id`, `course_id` and `revoked_at`. Contracts are in
  `store.ts`, `store-checkout.ts` and `store-orders.ts`; the module is
  `apps/server/src/modules/store/bundles.ts`, with small hook-in points in the service, cart,
  checkout, order writer and order admin.
- **A bundle is one product with one variant.** The save forces off its options, stock,
  compare-at price and file. Its price is its own; "If bought separately" is worked out from its
  items' current prices (a picked or fixed variant, else the cheapest on sale; a course counts
  nothing as it isn't sold alone) and shown only when higher. Stock is the smallest any
  physical item allows; any item off sale stops the bundle. A bundle holding a bundle, or an item
  becoming a bundle, is a 400, checked in the save's transaction with the products
  share-locked.
- **Order lines.** At checkout a bundle is one line on Stripe's form at its price (its items in
  the line's description). On the order it is its own line plus one line per item under it
  (`bundle_line_id`, priced at 0), so holds, stock, downloads and courses reuse the per-line
  code. Revenue, the funnel's products and refunds read charged lines only. Meta's
  InitiateCheckout and Purchase leave the bundle's line out and name its items (as the feed
  does), with no price of their own. A signed-out buyer with a course in a bundle is refused
  on the cart and again in the transaction that prices the order.
- **Granting** happens only in the paid webhook's transaction: stock comes off each tracked item
  and `stock_taken` records it; downloads link as any digital line; a course opens because
  `courseGrants` reads the buyer's paid, standing order line for it, and `courseOrderGrants` adds
  a `bundle` enrolment (progress, cohort, emails) unless one exists. The `bundle` source no longer
  opens a course by itself. An order of downloads and courses only is fulfilled when paid.
- **Revoking** (`revokeGrants`) marks `revoked_at` once per line, so it's idempotent. It never
  restocks: a bundle's items follow plain lines, whose stock goes back only on a cancel (its
  loop puts back each line's `stock_taken` when chosen, grants taken back earlier included). A
  cancel revokes everything; a full refund revokes on `charge.refunded`; a partial refund
  revokes the grants the admin picked (`revoke` on the refund request), only after Stripe
  accepts it. A course closes because
  its line stops counting, so access from a plan, an admin or free stays. Each revoke is on the
  timeline and in the audit entry's `revoked` (a repeated refund request is audited when it
  revoked something).
- **Page and cart.** The bundle's page lists "What's included" with pickers; `GET
  /api/store/products/{ref}/owned` gives "You already have" (a note only). Other products show
  "Get it in a bundle". An item that isn't live (a draft product, an unpublished course) shows a
  placeholder title, with no image, price or link. The cart line carries the picks
  (`choices` on add and change), the `choose` issue holds checkout back, and a bundle with a
  course needs an account (401). A failed bank payment puts the bundle back with its picks,
  fixed items matched first.
- **Analytics.** The store funnel adds `bundles` (orders with one, attach rate, bundle lines'
  sales by currency, without cancelled or fully refunded orders); products sold count a
  bundle's units for the bundle.
- **Agent tools.** `create_bundle` (a draft, off until an admin turns it on, audited
  `store.product_created`) and `bundle_results` (read only). `draft_product` can't make a
  bundle. No tool publishes, refunds, cancels, fulfils, grants or revokes.
- **Samples.** "The Fit for Business bundle": the guide's first edition, The Pricing Playbook
  and the sample course, at £39.00, active. The template patch installs the
  course before the store; where the course isn't there the bundle leaves it out. The site
  patch adds the bundle (`addMissingBundles`) to a store that had the samples and never removed
  them: active when each item is an untouched sample (the course published as the template has
  it), and a draft otherwise.
- **Decisions where the PRD was silent.**
  - Store orders, bundles included, earn no affiliate commission: commissions are written only
    by billing's invoice listener, and store checkout is a one-off payment with no invoice.
    "Affiliates earn on bundles like other orders" holds; the test checks no commission is
    written.
  - A bundle has no compare-at price; its "was" is "If bought separately".
  - A product or course in a bundle can't be deleted (409, "take it out of the bundle first, or
    archive it" / "or unpublish it").
  - No new hook events: a bundle order raises the order events any order does, so the outbox
    catalogue is unchanged.
  - The refund dialog lists the grants only for a partial refund; a full refund revokes them all
    when Stripe confirms it.
- **Open for D2.** Plan items and their checkout mode, revoking a plan, the fair upgrade price,
  bundles in product feeds, A/B tests of a bundle's page, and members' home (PRD 101) listing
  grants. `removeSampleCourse` (no caller today) would hit the bundle's reference to the sample
  course; whoever wires it should take the course out of bundles first.

### Part D1 in production (2026-12-02)

Merged as 9ca3f98c (#137) and deployed; production now ends at migration `0084_store-bundles`.
The site patch changed no pages (51 up to date, `/store/product` left alone with its unpublished
changes) and added the sample bundle "The Fit for Business bundle" as a draft, because some of the
samples it holds had been edited. Read-only checks as the demo viewer: Admin → Store lists it
(`kind: bundle`, draft, 3900), its detail answers 200 with its items (the Fit for Business guide),
`/api/admin/store/bundle-items` answers 200, and `/shop` answers 200. It stays a draft until an
admin publishes it. CI's first run failed on two mobile flakes outside this part (a WebKit
cancelled session fetch in page-folders, and sso.spec); the re-run passed. Part D2 (plan items and
the fair upgrade price) is next.

### Part D2 — Plans in bundles and a fair upgrade price (2026-12-02)

- **Data.** Migration `0091_store-bundle-plans` (renumbered at merge if another 0091 lands
  first), additive except the experiments index it rebuilds: `plan` and `months` on
  `store_bundle_items` and `store_order_items`; `organization_id`, `stripe_subscription_id` and
  `stripe_invoice_id` (indexed) on `store_orders`; `upgrade_floor` on `store_products`; billing's
  `plan_grants` (unique per order line) and `subscriptions.store_order_id`; `experiments.product_id`,
  with `experiments_live_page_unique` now on the page and `coalesce(product_id, '')`.
- **Plan items.** One per bundle, quantity 1: `{ plan, months }` (1 to 36) or `{ plan }` (starts
  the subscription, nothing to post). The cart's plan is checked by `cartPlan` and again in the
  pricing transaction: signed out 401; no workspace 409 `NO_WORKSPACE`; an open subscription
  409 `ALREADY_SUBSCRIBED` (for months too); a subscription to a plan a running term gives 409
  `PREPAID` (billing's `startCheckout` refuses it too); two plans or two of one 409; things to
  post with a subscription 409; another currency 409 naming both (`priceCurrency` asks Stripe).
- **Months** are granted in the paid webhook's transaction by `grantPlan`, from now or from the
  end of the workspace's running term of that plan, ending on the same day N months on (or the
  month's last day). Grants and revokes take a transaction-scoped advisory lock per workspace
  and plan first (`lockChain`), so two paid webhooks at once queue instead of overlapping, and
  `plan_grants` has a CHECK that a term ends after it starts. Billing's
  `organizationSubscriptions` lifts the workspace to the best
  running term's plan, so entitlements and seats follow it, and `plansOf` (page locks, plan
  courses) and the newsletter's `viewersByEmail` raise each workspace's plan by its running term
  the same way (`withGrant`).
- **Starts the subscription.** Checkout opens Stripe's subscription mode: billing's
  `storeSubscription` gives the customer and the plan's price at `startingSeats` (one, or the
  member count for a per-seat plan); the bundle's lines are one-time items on the first invoice;
  no trial, no coupon (a code in the cart is left out). With Stripe Tax on, the session sets
  `customer_update: { address: "auto" }` for the existing customer. (Billing's own plan checkout
  doesn't turn Stripe Tax on, so it has nothing to match.) The
  subscription's metadata names the workspace, plan, order and `storeOneTime`. The session has no
  payment intent, so the webhook looks up the first invoice's payment (`findPaymentForInvoice`)
  before its transaction and marks the order paid with it, its subscription and its invoice;
  `customer.subscription.created` writes the subscription as always, with `store_order_id`.
- **Revoking.** A full refund (including one of the first invoice's charge, which now also
  reaches the store's writer), a lost full chargeback, an admin's cancel and a partial refund
  picking the plan run `revokeGrants`, which ends a running term (`revoked_at`) and returns a
  subscription the order started; after commit, `endSubscription` asks Stripe to cancel it at
  once with the key `store-subscription-cancel-<id>`, logging and noting the order on failure.
  Terms queued behind a revoked one move up (`rechain`): each that hadn't started begins at the
  later of now and the previous term's end, and lasts its months again. A refund of the first
  invoice's charge that arrives before `checkout.session.completed` is kept by its payment
  intent, as for one-time orders, so the late paid event revokes everything and cancels the
  subscription. `async_payment_failed` on a subscription order cancels the subscription too.
- **Fair upgrade price.** `fairUpgradePrice(price, paid, floor)` = the price less what the
  signed-in buyer paid for the downloads and courses they own (`paidForOwned`: each unit's price
  less its share of the order's discount and of what's been refunded or disputed since), never
  below the floor nor above the price; each owned item credited once per cart, to the first
  bundle holding it (`creditOf`); one at a time only; shown on the page and the cart line,
  charged at checkout, and not treated as a price change ("was" stays off). Off while
  `upgrade_floor` is null.
- **Feeds** carry bundles at their own price, in stock while every item is, digital when nothing
  ships; a bundle that starts a subscription stays out. Meta's events now name the bundle's own
  line at its price, not its items.
- **A/B tests.** A page test of the store's Product page can be for one product (`productId`),
  started from the bundle editor's **A/B test its page**; on that product's page its own test
  runs in place of one for every product.
- **Members' home** shows a running term ("Pro prepaid until …, from a bundle. It won't
  renew.") and picks a workspace with one after those with a subscription. Orders, the
  completion page, the email and the admin's order show the plan and, for a subscription, the
  plan's first period.
- **Agent tools.** `create_bundle` takes a plan item and `upgradeFloor`; `bundle_results` returns
  each bundle's plan and floor. Neither grants or revokes.
- **Commission, as built.** The subscription's first invoice earns on `amountPaid − tax −
  storeOneTime` at the subscription rate. `storeOneTimeOf` splits the invoice by its own lines
  (the subscription item's against the one-time ones, each net of its discounts and of tax
  inside its price), falling back to the subtotal's share when the lines didn't all come. A course sold alone in the same cart earns PRD 99 C1's
  course commission, keyed by the invoice's payment. A course or download inside the bundle
  earns nothing, as D1 decided. The lead's brief for the test named the bundled course earning
  C1's rate; that would contradict D1 ("a bundle earns nothing, even one holding courses"), so
  it's built per D1, and the lead confirmed it. Partial refunds claw back both commissions in
  proportion, the course's part last.
- **Known gaps.**
  - `planTermEnd` clamps to the month's last day, and a term queued after another starts at that
    clamped end, so chained terms can lose days: one month from 31 Jan ends 28 Feb, and the next
    month from there ends 28 Mar, not 31 Mar. Fixing it would mean anchoring each term to the
    first term's start day; left as is.
  - `planChanged` (and its hook events) isn't raised when a prepaid term starts or ends.
  - The experiments list for the store's Product page shows every product's tests together.
  - The feeds' catalogue stamp doesn't change when a bundled course is published or unpublished,
    so a feed may wait for its next rebuild to notice.

### Part D2 in production (2026-12-03)

Merged as 3594a5b6 (#155), deployed 00:12Z (server and web SUCCESS), with migration
`0091_store-bundle-plans`. No site patch. Gated locally because GitHub Actions is off: `pnpm
verify` green on a fresh gate DB (server 911, web 951). The whole e2e suite had 1199 passed and 1
failure, the compare race since fixed in #154, which passed 10 of 10 alone. After the money-review
fixes, the store, billing, members-home and affiliates specs passed (144 passed, 2 skipped).

An independent money review before merge found one blocker and nine should-fix issues. All were
fixed with tests in 02cc182c:
- a prepaid term no longer lets the same or a lower plan be subscribed to (409 `PREPAID`);
- a refund recorded before the paid event now stops the grant and cancels the subscription;
- concurrent grants take an advisory lock per workspace and plan;
- revoking a term moves the queued terms up;
- the upgrade credit is net of discounts and refunds, once per cart;
- Stripe Tax saves the address on a subscription bundle's checkout;
- the commission split uses the invoice's lines;
- a failed delayed first payment cancels the subscription;
- the docs now state per-seat starting quantity and plan ordering.

Checked read-only in production as the demo viewer:
- `GET /api/admin/store/products` lists 14 products across digital, course, bundle and physical.
  The Fit for Business bundle carries `upgradeFloor`.
- Its admin page shows What's included (two downloads and the course), "Add a plan" ("Months of a
  plan, prepaid, or its subscription, started at checkout"), If bought separately £48.00 (save
  £9.00), and the Fair upgrade price section.
- `GET /api/members/home` answers with membership, included, orders and offers.

Open:
- `planTermEnd` chaining from a clamped month end loses days (31 Jan + 1 + 1 ends 28 Mar).
- A cancel at Stripe that fails after commit is noted on the order but not retried.
- The buyer isn't shown which workspace the plan goes to before paying.
- Items inside a bundle earn no commission (per D1); the user may want to revisit.
