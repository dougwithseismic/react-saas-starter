# PRD 93 — A store on the site: products, categories, cart and inline checkout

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
- Demo: the demo organisation gets a small sample store (a dozen products, three categories,
  a few orders) through the demo script, removable with `--remove`.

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

## Implementation Notes

_To be filled in as each part ships._
