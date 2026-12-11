---
title: Store
summary: Admin → Store holds products with options and a variant per combination, categories one level deep, the store's currency, shipping, tax and discount codes; every product and category gets a server-rendered page at /products/… and /shop/…, designed in the editor (several designs of each, one chosen per product or category, PRD 156 part A2), with Product and BreadcrumbList structured data, the sitemap and site search; an empty store gets the template's sample products, which an admin can remove; visitors buy through a cart drawer, /cart and Stripe's embedded form on /checkout, and only Stripe's webhook marks an order paid or refunded; admins fulfil, cancel and refund orders in Admin → Store → Orders, buyers follow theirs in Account → Orders with expiring download links, and Admin → Analytics → Store shows the funnel; until Stripe is connected, the cart works and checkout shows a labelled preview that can't take a payment; a bundle sells products, variants, downloads, courses and a plan (months of it, or its subscription started at checkout) as one at its own price, granted on Stripe's paid webhook and taken back by a refund or cancel, with an optional fair upgrade price for buyers who own some of it; a course sells alone as a product of kind course, put on sale from its page in Admin → Courses, opened on the paid webhook, closed by a full refund, and earning an affiliate a commission; a product can offer an order bump, one more download or course ticked in at checkout and paid in the same payment; a digital product or a course can be paid for in monthly instalments, a Stripe subscription a schedule ends after the last payment, open from the first payment, paused when a payment's retries all fail until it's paid, and refunded newest payment first with the payments still to come cancelled; a checkout that ends unpaid can be won back by an automation (Stripe's promotional-email consent at checkout, the checkout_abandoned trigger, a single-use 30-day resume link that refills the cart at today's prices, an optional single-use code), with Recovered orders and revenue on Admin → Store → Orders.
area: Product
order: 39
---

## What it does

The store sells from the site itself, shaped like Shopify's. Part A of PRD 93 is the
catalogue: what an admin sells and what a visitor browses. Part B is the cart and checkout:
a visitor puts items in a cart and pays with Stripe's form inline on the site's own
`/checkout` page. Part C runs the orders: Admin → Store → Orders (fulfil, cancel, refund,
notes), the shipped and refunded emails, digital products' download links, Account → Orders for
buyers, the `order.fulfilled` and `order.cancelled` events, the store funnel in Admin →
Analytics, agent tools and demo orders (see Orders below). Part D1 adds bundles: one product
that sells several products, variants, downloads and courses at its own price (see Bundles
below). PRD 156 part A1 lets the Product and Category pages be designed like any page, with the
product's or category's fields in any layer and the product's blocks (see Designing the
store's pages below); part A2 gives the store several designs of each, one per product or
category (see Several designs below).

Admins can, in Admin → Store (`/admin/store`):

- add products with a title, address, a description written as it will look and stored as
  Markdown (the formatted text editor, PRD 97; see [Admin panel](admin-panel)), images from the
  media library (the first is the cover), a price and a "compare at" price, tags, a kind (physical or digital), a
  status (draft, active or archived) and how the product looks in search and when shared;
- give a product up to three options (Size, Colour, Material), each with values. Every
  combination is a variant with its own SKU, price, compare-at price, stock, weight, image and
  whether it's sold at all. Pick some rows, or none for all of them, to set one thing on many
  at once;
- track stock, and keep selling when it runs out;
- group products into categories, nested one level (Clothing → T-shirts) and put in order,
  each with its own image, description (in the same editor), SEO, its products in order and how its page sorts them;
- set the currency every price is in (GBP by default) and whether prices include tax
  (Store → Settings);
- set where the store ships and for how much: shipping zones (a name and its countries), each
  with up to five flat rates and an optional "free over" amount; whether Stripe Tax works the
  tax out; whether the cart takes discount codes; whether it asks for a phone number; and
  whether visitors see a checkout preview while payments are off (Store → Settings →
  Checkout);
- make discount codes (a percentage or an amount off, a smallest order, a number of uses, a
  last day) and switch each on or off (Store → Discounts);
- sell with overlays (PRD 95, part C): a free delivery bar, a cart reminder, back in stock and a
  first-order discount that shows one of those codes, from the gallery's **Sell in the store**,
  and see on a product how many people wait to hear it's back (see Overlays for the store);
- give a digital product a file to download, a PDF from the media library (best set to private);
- make a product a bundle: pick what it includes (products, a fixed variant of one, downloads,
  courses) with a quantity each, and see what they'd cost bought separately;
- give a product an order bump (PRD 126, part A1): one download or course that checkout offers
  with a tick box while the product is in the cart, at its own price or a lower one, with the
  tick box's words (see Order bumps);
- give a digital product or a course a payment plan: a number of monthly payments and what
  each costs (see Payment plans below);
- run the orders in Store → Orders: search and filter them, open one to see its items,
  customer, address, payment and timeline, add notes, mark it fulfilled with tracking, cancel
  it, or refund all or part of it after a confirmation that states the amount.

A product can't be made active without a price and a cover image, and the editor and the
server both say which is missing: "Add a price and a cover image before making this product
active."

Visitors get:

- `/products/<slug>` for every active product: a gallery that works from the keyboard and by
  swipe, with full-screen zoom; the price of the combination picked, with its "was" price;
  option pickers built as radio groups, where sold-out and missing combinations are greyed
  out; how many are left when stock is low; a quantity; and the description;
- `/shop` with every product, and `/shop/<slug>` for every active category, with the
  category's trail, title, description, the categories beside it, filters (option values,
  price, in stock) and a sort kept in the address, and Load more;
- a product's verified reviews under its details, with `aggregateRating` in its structured data
  once it has one ([Verified reviews](reviews)); a course's product shows its course's;
- each of these pages server-rendered, with Product and BreadcrumbList structured data,
  listed in the sitemap and llms files and found by site search;
- while checkout or its preview is on, Add to cart and Buy now under the quantity. Add to cart
  opens the cart drawer on the item; Buy now goes straight to checkout. A cart button in the site's header
  shows the count and opens the drawer;
- the cart drawer and `/cart`: each item with its image, options, price and a quantity that
  stops at what's left, Remove, a note for the seller, a discount code field, the subtotal
  (and the discount and estimated total once a code applies) and Checkout. A code the store
  won't take says why under the field: not valid, expired, used up, or "Spend £50.00 to use
  this code". An item that sold out or went off sale holds checkout back until Update cart
  takes it out, and a price that changed since it was added says so;
- `/checkout`: where to ship first when the store has shipping zones (the visitor's own
  country picked when the site knows it), then Stripe's form beside the order, with the code
  field under the order (changing the code opens a fresh form). Under the order, a product's
  order bump is one tick box with its price ("was" its own when lower); ticking it puts it in
  the order and opens a fresh form for the new total. Stripe takes the address, the
  shipping rate and the payment;
- `/checkout/complete`: waits for Stripe's webhook, then thanks the buyer with the order's
  number, items, totals and address. A confirmation email goes out with the same, and with a
  download link for each digital item that has a file;
- Account → Orders (`/account?tab=orders`) once signed in: their own orders, each with where
  it is, its tracking, items, totals, address and fresh download links.

**Checkout preview (PRD 104, part B).** Until Stripe is connected, everyone can still see the
basket and checkout working. While the store's "Show a checkout preview while payments are
off" setting is on (it is by default), Add to cart, Buy now, the drawer and `/cart` work as
they will, with real prices, stock, quantities and options, each marked "Preview: payments
aren't connected yet". `/checkout` opens in its real layout: the order beside contact,
delivery (for anything posted) and a card form, all disabled, under the same label and a line
saying nothing can be paid and no order is made. Pay reads "Preview only" and does nothing. An
admin also sees **Connect Stripe** on `/checkout`, naming the settings still missing, even with
an empty cart; a visitor, a member or the read-only demo account never sees a setting's name,
here or in Admin → Setup. Switch the setting off and buying is hidden until Stripe is
connected, as before. Once Stripe is connected the setting does nothing and checkout is
Stripe's own form: the switch is greyed out with "Stripe is connected: checkout takes
payments."

Draft and archived products, and draft categories, answer 404. An admin who opens one at its
address sees it with a "This product is a draft." note, never indexed; the demo viewer gets the
404, as visitors do (`seesDrafts` in `lib/request-session.ts`).

**Sample products (PRD 98, part A).** A store with nothing in it gets the site template's
sample store: twelve products in five categories (Guides, Templates and tools, Merch, and
Apparel and Desk under Merch), led by the Fit for Business guide with three editions, its cover
and its ten chapters, plus The Fit for Business bundle (part D1, see Bundles below) and the
sample course sold alone (PRD 99 part C1, see Courses sold alone below). Between
them they show every state a shop has: a bundle with a "was"
price, a sold-out combination (the tee in Bone, XXL), a sold-out product (the mug), low stock
(the lined notebook) and a draft (The Hiring Handbook). Two show PRD 126: Investor Update
Templates (£9.00) can be paid for in three monthly payments of £3.00, and The Pricing Playbook
offers The Retention Field Manual at checkout for £12.00 instead of £19.00 (see Order bumps and
Payment plans below). Admin → Store and Categories
badge each untouched sample "Sample", with a note at the top; an admin's **Remove sample
products** deletes them after a confirmation, and a viewer sees the note without the button.
A sample an admin has changed loses its badge and stays when the samples are removed.
The template's home page shows four of them under its Sell band (PRD 106), led by Fit for
Business, in a `ProductGrid` of picked products with a "Built with" mark; the site header has a
Shop link, and the store's feature page has "See Fit for Business" as its Try it here. A picked
product that's gone or a draft just isn't shown.

## How it works

**Storage** (`packages/db/src/schema/store.ts`, migration `0067_store.sql`):

- `store_products`: one row per product. Options are a JSON list (`[{ name, values }]`), media
  a JSON list of `{ src, alt }`. `price` and `compare_at_price` can be null when every
  variant has its own.
- `store_variants`: one row per combination, in `position` order, with `options` (one value
  per option, in the options' order).
- `store_categories`, with `parent_id` (one level) and `position`; `store_product_categories`
  holds each category's products in order.
- `store_settings`: one row (`id = "store"`). No row means GBP, prices including tax.

**Money** is always an integer in the currency's smallest unit (pence for GBP, yen for JPY),
checked by `moneySchema`. `formatPrice` shows it with `Intl.NumberFormat` in the currency's own
decimals (`currencyDecimals`), with the narrow symbol a shop's own customers know ("$12.50", not
"US$12.50"; "¥1,250"; "CHF 12.50"), and always in one locale, `storeLocale` (en-GB:
"£1,234.56"), so the server render and the browser draw the same text whatever language the
browser is set to; any other locale would fail hydration. The kronor, złoty and koruna put the
symbol after the amount, as they're written at home ("12.50 kr", "12.50 zł", "12.50 Kč"), and
the space beside a symbol is always a no-break space, whatever the ICU version.
`currencySymbol` is the symbol alone, for the money fields. Billing's `formatMoney` and the
affiliate `formatAmount` are separate and unchanged: they format in other locales.

`parseMoney` reads what an admin types ("12.5" is 1250 in GBP), and the grid's price filter
reads a visitor's the same way. With a dot and a comma, the last one is the decimal mark
("1,250.50" and "1.250,50" are both 125050). One dot or comma is the decimal mark ("12.5",
"12,50"), except before exactly three digits: "1,250", "12,500" and "1.250" could be either, so
in every currency they're refused and the field says both readings ("Could be 1250 or 1.25:
check it", from `moneyProblem`). The same mark twice, or spaces, group thousands ("1,250,000",
"1 250"). A minus of any kind (the hyphen, "−" and the other dashes) or brackets are refused
before any symbol is stripped, as is anything else that isn't an amount ("1,2,3"); the price
filter shows the same message and filters nothing. Changing the currency relabels the amounts
and converts nothing, and Settings says so before saving. When the store's currency isn't
billing's `planCurrency`, Settings says plans are billed in that one, so the site shows two
currencies. Both are GBP as shipped, so it says nothing until the shop's currency changes. The cart and checkout's order summary say which currency is charged by its code
(`currencyWords`: "Charged in GBP (£)."), since "$" alone could be any dollar.

**Variants.** `variantCombinations(options)` lists every combination in order. A product has
at most three options of at most 30 values each, and at most 100 combinations
(`storeLimits.variants`). `combinationCount` multiplies the counts out before anything is
built, so options that would make millions of combinations are a fast 400 ("A product has at
most three options", "That's more than 100 combinations: use fewer values"), and the editor
refuses a value that would pass the cap. Combinations that are new start blank. A product
without options has one variant.

The server merges with `mergeVariants`, against the stored options and variants it reads
inside the save's transaction: a combination sent keeps what was sent (with its stored
variant's id when sent without one); one not sent carries over from the stored variants
(`normaliseVariants`: by the values when the options keep their names, by name when an option
is added, removed or the same options come in another order, by position when as many options
have new names, which is a rename), keeping its id, SKU, prices and stock. So an API client can
change the options without sending every variant and lose nothing. In the editor, clicking a
value renames it in place: its combinations keep their ids, SKUs and stock, and the save sends
them with the new value. Taking a value out drops only its combinations. A variant's price and
compare-at price fall back to the product's (`variantPrice`, `variantCompareAt`), and a
compare-at price shows only when it's above the price. With stock tracked (`track_stock`), a
variant is in stock when its stock is above 0, or always when the product keeps selling
(`variantInStock`).

**Activation.** `activationIssues` lists what keeps a product off sale: a price for every
combination offered, a cover image, and at least one combination offered.
`activationMessage` makes it one sentence. The service refuses a save that makes a product
active with any issue (400 with that sentence), and the product list shows "Needs …" against a
product that couldn't go on sale.

**Admin routes** (`modules/store/routes.ts`), all behind `requireAdmin`. A viewer may read and
gets 403 on a write; signed out is 401, any other role 403. Writes need the passkey step-up like
the rest of admin, and the audit middleware records each one (`store.product_created`,
`store.product_updated`, `store.product_deleted`, the same three for categories,
`store.categories_reordered`, `store.settings_updated`, `store.pages_added`; targets `product`
and `category`):

- `GET /api/admin/store`: the settings, counts, which system pages exist and
  `shadowingPages` (below);
- `PUT /api/admin/store/settings`;
- `POST /api/admin/store/pages`: adds the Product and Category pages from the template,
  published, leaving ones already there alone (`pages.installTemplate` with `only` the two
  slugs);
- `GET` and `POST /api/admin/store/products`; `GET`, `PUT` and `DELETE
  /api/admin/store/products/{id}`. The list searches titles, addresses and SKUs, filters by
  status and pages by 25. A taken address answers 409;
- `GET` and `POST /api/admin/store/categories`; `PUT` and `DELETE
  /api/admin/store/categories/{id}`; `PUT /api/admin/store/category-order`. A category can't go
  under itself, under one that has a parent, or under anything while it has categories under it
  (400). These checks run inside the save's transaction with the category and its parent
  locked, so two saves at once can't together make a cycle or a third level. Deleting one moves
  its subcategories to the top level. Those and the products that were in it count as saved
  (their `updatedAt` moves), so an editor still holding it as a parent or among a product's
  categories gets `CONFLICT` and Reloads; the product editor also drops a category that's
  gone from the list (it fetches the categories again after a refused save). Deleting a
  product counts as saving the categories it was in, the same way. `category-order` takes one level's whole order: every
  top-level category, or every category under one parent, each once. Anything else (one left
  out, one twice, one from another level) is a 400, so an order made from an old list can't
  scramble the rest.

**Saves from an older copy.** `PUT …/products/{id}` and `PUT …/categories/{id}` take
`baseUpdatedAt`, the `updatedAt` the editor loaded. When the row has changed since, the save
answers 409 with code `CONFLICT` and "Someone else saved this product. Reload to see their
changes." (or "category"), and writes nothing. The product editor and the category dialog show
that with a Reload button, which brings in the other save and drops the unsaved edits, so the
unsaved-changes guard has nothing left to ask about. A product save locks the product and its
variants (`for no key update` and `for update`), checks each variant update hit its row, and
writes only what changed. Joining or leaving a category counts as saving the category (its
`updatedAt` moves), and a category save that adds or takes out a product counts as saving that
product, so neither editor can undo the other from an old copy. A category save writes only the
links that changed: products added go where its list puts them, ones taken out lose just that
link, and the ones it keeps aren't rewritten. Locks are always taken categories first, then
products, each in id order (category saves, reorders, deletes and product saves alike), so
saves waiting on each other can't deadlock. The time a save writes is taken once its rows are
locked, and is always after their last save (`savedAt`), so `updatedAt` never goes backwards
and a copy from before it always looks stale. Sales don't count as saves: stock moves under an
open editor without making its copy stale. So each variant the editor sends carries
`baseStock`, the stock it loaded. An unchanged figure writes nothing, and a changed one is
applied as a change on top of what's there (`stock + (new - baseStock)`, kept between 0 and
the limit), so a sale made while the editor was open is never written over. A save without
`baseStock` (an API client) writes the figure as sent. The categories page keeps the category being edited
in `?category=`, so the dialog can be linked to and survives a reload. Closing the dialog with
unsaved changes (Escape, the close button, Cancel or a click outside) asks first, in the
dialog: Keep editing (focused) or Close without saving (PRD 97 part B). A product's and a
category's description are refused (400) with a `javascript:` link or the like.

**Public routes**, read by the blocks: `GET /api/store/products` (a page of product summaries
from a source: `all`, a `category` with the ones under it, `tags` or `picked` ids, with
`exclude`, `sort`, `options` filters, `min`/`max` price, `stock=in`, `offset` and `limit`,
plus the facets the source can be filtered by), `GET /api/store/products/{ref}` (one active
product by id or slug, for the Product card and Product details on other pages) and `GET
/api/store/categories?parent=` (category cards with their counts). Only active products and
categories are listed.

**The two system pages** `store/product` and `store/category` (`storePageSlugs`) come from the
site template (`site-template/pages/store.ts`), so an admin designs them in the editor like the
not-found page. `store` is in `reservedPaths` with `products` and `shop`, so no page can be made
at those addresses or moved to one, and a copy of one made there lands at the top level
(`/shop/sale` is copied to `/sale-copy`). A page made there before the store reserved them keeps its
address: `pages.address()` resolves any existing page row with an address whatever the reserved
list says (`anyPageSlugSchema`), and the pages API asks the pages module first, so the page
shows there instead of the store (a draft one answers its 404). Admin → Store, Categories and
Settings list such pages (`shadowingPages`) in a warning, each linking to its settings to give
it a new address (a `/shop` folder can be renamed, or have its password set or removed, though
nothing can be renamed to it; moving a published page off a reserved address leaves no redirect
behind, so the store gets the address), and the store leaves their addresses out of the sitemap, llms files and
search (`hidden` in `sources.ts`; `store.hidden()` does the same for the renderer). The system
pages have no address of their own (`pageHasAddress`), can't be
deleted (400), and show in Admin → Pages with a "Product design" or "Category design" badge
and "Each product that uses it, at /products/…" (they're each kind's first design, PRD 156
part A2). When a site is missing either, Admin → Store says so with an "Add it" (or "Add them")
button (`POST …/pages`), and Settings links to each page's editor ("Design it").

**A store address in the pages API.** `/api/pages?path=` first asks the pages module for a page
at the address. Then `storePages` (`routes.ts`) reads it with `storeAddress`: `/products/<slug>`,
`/shop/<slug>` or `/shop`. `store.page()` answers the system page's slug and `store` (a
`SiteStore`: kind, currency, whether prices include tax, and the `PublicProduct` or
`PublicCategory`), and the route serves the system page through the same `pages.site()` call as
any page, with `store` and `path` beside it. An unknown, draft or archived product (or a draft
category) is a 404 unless the request carries a session whose role opens admin; then it comes
back with `preview: true`, `Cache-Control: private, no-store` and `X-Robots-Tag: noindex`.
Everyone else gets `public, max-age=60`. Without the published system page, store addresses
answer 404 and leave the sitemap. Addresses with a language prefix (`/fr/products/…`) are 404:
the store has one language.

**Rendering.** The web app passes `data.store` into `SiteContext` (`kit/editable.tsx`,
`page.tsx`, `live-editor.tsx`), so the store's blocks read the product or category the page
shows. `prefetchStore` (`features/store/queries.ts`) loads each grid's first page and each
category list on the server, so the first response has them. `head.ts` takes the title,
description and share image from `storeHead` (the product's SEO title, else its title; its
share image, else its cover), adds `noindex` on a preview, and uses `storeStructuredData`
instead of the page's own: a Product (one `Offer`, or an `AggregateOffer` with a low and high
price and an offer per combination on sale, each with its SKU and availability) and a
BreadcrumbList (Home, Shop, the first category's parent and the category, the product;
`storeTrail`). The server renderer's `opened` hook (`storeOpens` in `app.ts`) sends the app
shell, `private, no-store`, to an admin opening a product or category that isn't on sale, so
the browser loads the preview with their cookies.

**The blocks** (`features/store/blocks/`, in the editor's "Store" group; names in
`siteBlockNames`):

- **ProductDetails**: on the product page, the product at the address; anywhere else, one
  picked in its panel; in the editor on the system page, the newest active product, else a
  sample (`sample.ts`) with a sold-out and a missing combination so every state can be styled.
  The combination picked is in `?variant=`. Arrow keys move through the gallery and the
  options; a swipe moves the gallery; the stage image opens the full-screen viewer the Image
  layer uses (PRD 79).
- **ProductGrid**: products from `current` (the category page's category, or more from the
  product's first category on a product page, without the product), `all`, a picked category,
  tags or a hand-picked list. Columns per breakpoint, a sort, and optionally filters and Load
  more. Filters live in the address (`sort`, `options` as `Size:M,L;Colour:Sand`, `min`, `max`,
  `stock`), so a filtered list can be shared; in the editor they stay local. With `intro` on, a
  category page's grid opens with its trail, title, description and the categories beside it.
- **ProductCard**: one picked product as the grid shows it: its cover (the second image on
  hover), title, price with the "was" price, and Sale or Sold out badges.
- **CategoryList**: the top level, the page's own (on a category page, the ones under it or
  beside it) or the ones under a picked category, as cards with images and counts, or chips.
- **The product blocks** (PRD 156, part A1), in their own Insert group, **Product**: Gallery,
  Buy box, Price, Stock, Product reviews and Bundle contents, Product details in pieces. See
  Designing the store's pages below.

The toolbar's controls and the quantity field are styled in `store.css`, so the page sections'
reset for form controls (`pages.css`) leaves `.st-tools` and `.st-qty` out, as it does the Form
block's `.fm`; under that reset a lone class loses, and the sort menu and In stock checkbox
stretched across the row.

Panels pick products and categories with `StorePickField` (`features/store/pick-field.tsx`),
the `store` field type in `kit/fields.tsx`. Fields can now show only while another prop has a
value (`when`), so a grid's category picker shows only for that source.

**Buying mounts in one place.** ProductDetails, or the Buy box on a designed page, renders
`BuyActions` (`blocks/parts.tsx`) once, under the quantity: `ProductPurchase`
(`blocks/purchase.tsx`, given the box's `useCartPut` as `cart`), or a course's "you have it",
then the course's sign-in note and "Get it in a bundle". It takes `PurchaseProps`: the product, the
combination picked (null until every option has a value), the quantity, the currency, whether
that combination can be bought now, and whether the editor is showing it. `usePurchaseMode`
says whether buying is `on`, a `preview` or `off`, worked out once in ProductDetails and passed
down. The server sends it with the product, as `checkout` and `checkoutPreview`, in
`SiteStore` on a product's own page and in `GET /api/store/products/{slug}` for the product a
block on another page picks (prefetched for the server's render), so the first HTML has the
buttons and the preview's label and nothing moves when the page hydrates. Only without those
(a cached answer from before them) does it ask `GET /api/store/checkout`, and until that
answers it is `unknown`: the quantity shows and the buttons wait. Off, it draws nothing, and
ProductDetails hides the quantity too. In the editor it shows both and does nothing. See
Checkout below.

**Designing the store's pages (PRD 156, part A1).** The Product and Category pages fill any
layer from the product's or category's fields (`{product.price}`, `{category.count}`), typed in
`packages/contracts/src/data-fields.ts` and formatted as the product page formats them, and
leave out a layer whose field is empty, as an event's page does; the
[site editor](site-editor) has the tokens, pickers and rules. The editor draws them with the
product or category in the **Previewing** bar (`?product=`, `?category=`, read from `GET
/api/admin/store/page-preview`, drafts and archived products for an admin only, products on
sale for a content editor, with a made-up sample product to design with, which an empty store
and the demo viewer get). On the site the fields
are filled in on the server, and a draft or archived product's page reaches only admins.

The product blocks (`blocks/pieces.tsx`, `piece.tsx`, `parts.tsx`, `choice.ts`) show the page's
product, or one picked in their panel on any other page:

- **Gallery**: every picture, the picked combination's first; thumbnails below or beside.
- **Buy box**: the option pickers, the SKU if asked, the quantity, Add to cart and Buy now
  through `ProductPurchase` and `useCartPut`, a course's "you have it", "Get it in a bundle",
  and the draft note on a draft's own page. It's `#buy` on the page, and answers the page's
  `{product.addToCart}` and `{product.buyNow}` links.
- **Price**: the picked combination's price with its "was", the instalments line and the tax
  line (each can be off).
- **Stock**: "In stock", "Only 3 left" or "Sold out"; none for a download.
- **Product reviews**: the rating and the newest reviews of the product (a course's product: its
  course), with Write a review, from `GET /api/reviews/on/…`; `#reviews` on the page.
- **Bundle contents**: a bundle's items and the variant picks buying it needs; `#included`.

Blocks showing one product share what's picked (`choice.ts`), so a colour picked in the Buy box
changes the Gallery, the Price and the Stock. A block whose product lacks what it shows (no
pictures, no price, no reviews, not a bundle) isn't drawn on the site, and shows faded with the
reason in the editor. Nothing here changes checkout, prices, tax, stock or Stripe: the blocks
draw what the existing endpoints answer and buy through the existing paths.

The template's Product page is built from these blocks and bound layers (the Home / Shop /
category / product breadcrumb row as Product details drew it, the On sale chip, the name, the
rating linking to the reviews, the description in an Article) with "You might also like" below.
Its Summary layer under the price is `{product.summary}`: the search description, else the
description's first paragraph, which then shows twice (left as is). Product details stays in Insert and keeps
working. The site patch replaces an unedited Product page and
leaves an edited one, which `--replace store/product` takes (template point 88, see
[Deployment](deployment)).

### Several designs (PRD 156, part A2)

A site can have several product page designs and several category page designs, and each
product or category picks one: a big photo for prints, a course layout for courses, a lookbook
for one category. It's the same mechanism as an event's designs (PRD 155 part C, see
[Events](events#several-designs-prd-155-part-c)), made general over sources rather than
copied: a **design is a page**, a system page with no address of its own, edited in the page
editor with the product's or category's fields and the Previewing bar. The Product page
(`store/product`) and the Category page (`store/category`) are each kind's first design; the
others live under them (`store/product/<name>`, `store/category/<name>`). `storePageKindOf`
covers them, so the editor's fields, the Previewing bar and the drafts' previews treat a design
as its kind's page, and `pageHasAddress` gives none of them an address.

- **Which design a page shows.** `store_products.design_id` and `store_categories.design_id`
  (null for Default, ON DELETE SET NULL, migration `0178_item-designs.sql`), and
  `site_settings.design_defaults.product` and `.category`. The pages API's hook (`storePages`)
  answers `/products/<slug>` and `/shop/<slug>` with `designs[kind].pageFor(slug)`: the item's
  own design while it's published, else the kind's default while it's published, else the
  Product or Category page, in one query once the store's own read has found the product or
  category, so the page is server-rendered with it. A product in a split test of the Product page's own (PRD 93 part
  D2) is drawn with the Product page while the test runs or is paused, whatever it chose, so
  the test keeps the page it's of, and its Page design card says so (`inPageTest` on the admin
  product); a test of the Product page for every product covers the products drawn with it. `/shop` (no category) is drawn with the category default. The
  store's lists never read designs: a design is only looked up for the one page being drawn.
  Products sold from a page of their own (`unlistedKinds`: a page's, a ticket, a booking) have
  no product page, so no design and no card (choosing one for them is a 404). The sitemap
  and search list each product and category whose page is live as it's drawn: its own
  design, else its kind's default, else the Product or Category page (`livePages`, the
  shared `withLivePage` in `pages/designs.ts`; a product held in its own page test needs the
  Product page), so one on its own published design is listed while the default isn't, and each
  entry carries its winning design's `noindex`, password and leave-out-of-search settings (a
  password-protected design locks the item's page without leaking store data, and unlocks from
  the item's address). `/shop` is listed while the category default is live, with that design's
  flags. Store's "Publish the store's pages"
  notice asks whether each kind's default design is live.
- **Admin → Store → Designs** (`/admin/store/designs`, `features/store/admin/designs.tsx`): a
  **Product pages** / **Category pages** switch under the tabs (`?kind=category`), and below
  it the same Designs tab as events (`features/designs/designs-tab.tsx`): each design drawn
  live with the latest changed product or the first category (`GET
  /api/admin/store/page-preview`), Default and
  Draft badges, how many use it (the default's includes those on Default; the list counts
  each design's products and names only the first 20, `designSample`), and **New design**
  (a copy of the default's draft and page settings), **Duplicate**, **Rename**, **Set as
  default** and **Delete**, which names the products or categories moving to the default
  (with a draft's or archived one's status beside it). The default and the first design
  can't be deleted.
- **The Page design card** in the product editor (a listed kind) and in a category's dialog
  (`features/designs/design-card.tsx`): the design drawn with this product or category, a
  select with **Default (<the default's name>)** first, **Edit design** (the page editor on
  the design, previewing this item: `?product=<slug>` or `?category=<slug>`), **Preview** (its
  page, in a new tab) and **All designs**. A choice saves at once, on its own, not with the
  form; a new category chooses once it's saved. The Product or Category page isn't offered by
  name: chosen (by an agent, say), it's stored as Default, so a template reset that puts the
  page back as a new one has no choice of it to clear.
- **Locks, copies and deletes** follow events' (`modules/pages/designs.ts`): the items, then
  the design's page, then `site_settings`. A choice holds the item and shares the page, and a
  delete holds the items using the design and then the page, so a delete waits for a choice or
  the choice finds the design gone. Deleting moves the items to the default in the delete's
  own transaction and lists them. A copy keeps its source's page settings and leaves out split
  tests. Admin → Pages won't delete or duplicate a design, and says to use Store → Designs.

Routes, for admins; the demo viewer reads them, with the products' and categories' titles
masked, and changes nothing; content editors have none of them:

- `GET` and `POST /api/admin/store/product-designs` (and `category-designs`), `POST
  …/{designId}/duplicate`, `PATCH …/{designId}` `{ title }`, `PUT …/{designId}/default`,
  `DELETE …/{designId}` (`{ moved }`).
- `PUT /api/admin/store/products/{productId}/design` and `PUT
  /api/admin/store/categories/{categoryId}/design` `{ designId | null }`.

Each is audited (`store.product_design_created`, `…_duplicated`, `…_renamed`,
`…_default_set`, `…_deleted`, `…_chosen`, and the same for `store.category_design_…`). The
agent tools `list_product_designs`, `list_category_designs` (reads) and
`choose_product_design`, `choose_category_design` (writes, by the design's id or name, or
`default`; off until an admin turns them on) do what the card does.

**Sitemap, llms files and search** (`modules/store/sources.ts`, `storeSources`): one source for
active products (title, description, last change, and the description, tags, option values and
SKUs as the search text) and one for active categories and `/shop`, each only while its system
page is published, and never at an address a page made there first holds. Both sources share
one read of the catalogue per build. They join `siteSources` in `app.ts` and `routes/index.ts`, so they're in
`/sitemap.xml`, the llms files and share cards, site search finds them (kinds "Product" and
"Category" in `siteSearchKinds`; a SKU finds its product), and an admin's redirect can never
shadow one. Analytics counts `/products` and `/shop` as site pages, not app screens.

**Coming soon and maintenance (PRD 92).** Store addresses go through the site status gate like
every site address: closed to visitors, open to admins. While coming soon, the sitemap and llms
files list only `/`; in maintenance they keep the store. The public store list routes still
answer while the site is closed, as the other public APIs do.

**The site patch** adds the two system pages to a site installed before this release.
`template-versions.json` is at point 26, with `since` 26 for both slugs. Adding four blocks
also changes the home and `customers/this-site` pages, which count the site's blocks, so the
patch updates those too where a site left them as the template made them.

**Sample products** (`modules/store/samples.ts`, `createStoreSamples`). The catalogue is data in
`site-template/store.ts` (`templateStore`), checked against `productInputSchema` and
`categoryInputSchema`, with art in `apps/web/public/site/store/`. Every row has a fixed id
starting `sample_` (`sample_product_…`, `sample_variant_…`, `sample_category_…`), and each
product a `daysAgo`, so Newest has an order to show.

- **Adding them.** `install` adds them in one transaction under an advisory lock, and writes one
  `store.samples_added` audit entry. It refuses, saying why, when the store has any product or
  category, or when the audit log holds a `store.samples_added` or `store.samples_removed`
  entry. So the samples land once, on an empty store, and never come back after removal. A
  sample's order bump is set once every product is in, since it names another sample. The audit
  entry's `offers` lists the samples that came with a payment plan or an order bump. Three
  places call it:
  - installing the site template (`onTemplateInstall` in `routes/index.ts`, as the admin who
    installed it, after the template's own transaction);
  - the site patch, whose `store` hook adds them inside the patch's transaction on a site with
    the template (or getting it in the same run). Its dry run prints one line, "Store: adds 14 sample products in 5
    categories. Admin → Store can remove them.", or why it adds none. `--skip store-samples`
    leaves them out;
  - `site:reset`.
- **The payment plan and the order bump on a store that had the samples before** (`addOffers`,
  the PRD 126 demo). Two samples gained a plan and a bump after stores had them, so the site
  patch's `store` hook gives each its own, in the patch's transaction, once. It gives one only
  where all of this holds: the samples were added and never removed; the audit log doesn't say
  the product has had it (`offers` on `store.samples_added`, or a `store.sample_offers_added`
  entry naming it); and the product's own row is still as it was added, in its fields, its
  variants and its categories (`sampleState` answers `added`). A bump also needs the product
  it offers to be in the store, unedited. An edit to something else, like the sample bundle
  that holds the product, doesn't hold it back. It sets the bump and plan columns and
  `updated_at` (so an editor holding the old copy reloads), nothing else, and writes one
  `store.sample_offers_added` entry for the product, as "Site patch", with what it set. The
  store's line gains a sentence for each: "Gives the sample product The Pricing Playbook an
  order bump offering The Retention Field Manual." on a dry run, "Gave …" when applied, or
  "Left the sample product … without …, because it was edited." (or "because The Retention
  Field Manual was edited", or "isn't in the store"). A product that has had its own, or that
  was deleted, isn't mentioned, so a second run says nothing more. An admin who takes the plan
  or the bump off keeps it off: the log says the product had it, so the patch never puts it
  back. `--skip store-samples` leaves this out too.
- **What counts as untouched.** `untouchedSamples` compares each row with the template, never
  timestamps (store writes move other rows' `updatedAt`). A product is untouched while its
  fields and variants (stock included) match, and it's in the template's categories, less any
  deleted since (`sampleState`: `template`). A sample from before the template gave it a plan
  or a bump is untouched as it was added, too (`added`), until the audit log says it has had
  them: after that, one without them is one an admin took them off, and theirs. The bump
  product deleted takes the offer with it, which isn't an edit of the product that offered it.
  A category is untouched while its own fields match, it holds the template's
  products in the template's order (less any deleted since), and everything in it, products
  and the categories under it, is an untouched sample too. So taking a product out of a
  category, adding one or reordering them makes the category the admin's. Deleting a sample, or
  a parent category, isn't an edit of what held it. Opening and saving a sample without a
  change keeps it a sample.
- **What admins see.** The lists mark untouched rows `sample: true`, and the overview has
  `samples: { products, categories }`. The web app shows the badge and `SamplesNotice`
  (`admin/shared.tsx`) from those.
- **Removing them.** `DELETE /api/admin/store/samples` (`requireAdmin`, step-up) deletes the
  untouched samples and nothing else, then answers `{ removed, kept }`. It locks categories,
  then the sample products, in id order, as every store write does, so a save at the same time
  either lands first (and the row counts as edited) or waits. A category that stays but loses a
  product counts as saved. The audit entry `store.samples_removed` records `removed` and
  `kept`.
- **Their art for your own products.** The product and category image fields offer the
  samples' art (`storeArt`) in the media picker, beside the library. The editor's image fields
  list it with the template's other images.

## Checkout

Part B of PRD 93. Checkout is on when billing's Stripe keys are set (`STRIPE_SECRET_KEY`,
`STRIPE_WEBHOOK_SECRET`) and `STRIPE_PUBLISHABLE_KEY` too. Without them, the store shows the
checkout preview (below), or, with that switched off, product pages show no buttons and
`/checkout` says the shop isn't taking payments; Admin → Setup's "Store checkout" step says
which, and what to set. Use test-mode keys (`sk_test_`, `pk_test_`) until the store is ready.

**Storage** (`packages/db/src/schema/store.ts`, migration `0071_store-checkout.sql`; the
preview's setting, `store_settings.checkout_preview`, in `0082_store-checkout-preview.sql`):

- `store_carts` and `store_cart_items`: a cart per visitor (or per account), kept 30 days from
  its last change (`cartLimits`), each item with the price the visitor last saw, and the
  discount code applied (`discount_id`, cleared if the code is deleted).
- `store_orders` and `store_order_items`: one order per checkout opened, numbered from #1001,
  with a copy of each item's title, options, price and image, so an order keeps its history
  when the product changes or goes. Its `status` is one of `orderStatuses`: pending,
  processing (a bank debit settling), paid, partially refunded, refunded, expired or failed.
  `amount_refunded` is everything that's come back; `amount_disputed` is the part of it lost
  to chargebacks. `oversold` marks a paid order that took more stock than was left.
- `store_payment_refunds`: what Stripe has said came back for a payment intent (refunded,
  refunded in full, disputed), whatever the order's state. A refund that arrives before the
  payment is kept here, and the payment applies it.
- Deleting a product (by hand, or Admin → Store's "Remove sample products") takes its variants
  and every cart item of them with it. A product a members' lock names ("Bought a product", PRD
  94) isn't deleted while one does (409 `PRODUCT_IN_LOCK`, naming the locks): its buyers would
  lose what it opens. Archive it instead, or take it off the locks first. Order items keep their copy, with the product and
  variant set to null: the order, its completion page, its webhook events and its refunds all
  work from the copy, and stock is only taken for variants that still exist.
- `store_discounts`: the codes made in Discounts, each a bare Stripe coupon with no promotion
  code. `stripe_promotion_code_id` is only set on a discount made while they were promotion
  codes; its next save switches that code off at Stripe and clears it.
- `store_settings` gains `shipping_zones`, `tax_mode`, `promotion_codes` and `collect_phone`.

**The cart** (`modules/store/cart.ts`) lives on the server, found by the signed `store_cart`
cookie (HttpOnly, 30 days, signed with the auth secret) and, once someone signs in, by their
account: a visitor's cart joins the account's then, and the visitor's open checkouts move with
it, so opening checkout again ends them. The browser only ever sends a variant and a
quantity; every price, total and stock figure is worked out on the server from the catalogue.
A quantity is capped at what's free to buy: the stock, less what other open checkouts hold. A
change that asks for more than that adds what's left and answers a `notice` ("Only 2 left: your
cart has all of them."). An item whose product went to draft, whose variant went off sale or
that sold out stays in the cart flagged, and `cartReady` is false until `POST
/api/store/cart/fix` (Update cart) takes them out. Public routes, no sign-in needed:

- `GET /api/store/cart`; `POST /api/store/cart/items`; `PATCH` and `DELETE
  /api/store/cart/items/{variantId}`; `PUT /api/store/cart/note`; `POST /api/store/cart/fix`;
  `PUT` and `DELETE /api/store/cart/discount`.

**Discount codes in the cart.** The shopper types a code into the cart (`PUT
/api/store/cart/discount`, `{ code }`), and the server checks it against `store_discounts`
only: upper-cased, active, in the store's currency, not past its last day, not used up
(paid orders that carry it) and the subtotal at its smallest order. A refusal is a 400 that
says why, and nothing is kept. The cart answers `codes` (whether codes are on) and
`discount` (`code`, `amount` off, and an `issue` once a kept code stops applying, such as
codes switched off or the subtotal dropping under its smallest order). An affiliate's or a
plan's code isn't in `store_discounts`, so it's "That code isn't valid" here.

**Starting checkout** (`modules/store/checkout.ts`, `POST /api/store/checkout`) prices the cart
on the server, refuses one that isn't ready (409, "Something in your cart changed…"), and in
one transaction makes a pending order that holds its stock for 31 minutes (Stripe's shortest
session, and a minute). Inside that transaction it locks the cart, then the cart's variants
(in id order), and only then reads the lines, their stock and what other checkouts hold, so
the stock it checks is the stock it holds. Then it opens an embedded Checkout Session for
that order (`createStripeStoreCheckout` in `billing/stripe.ts`): `ui_mode: "embedded_page"`,
every item as `price_data` with its own name, options and image (`product_data`), the order's
id in the metadata, the address restricted to the zone's
countries with its rates as shipping options (a rate past its "free over" amount costs
nothing), Stripe Tax when switched on, and a phone number when asked. It never sets
`allow_promotion_codes`: the cart's code, checked again here, goes as its coupon (`discounts:
[{ coupon }]`), and one that stopped applying is left out with a notice. Without
Stripe's keys it answers 503 "This shop isn't taking payments online right now." and logs the
missing settings' names on the server. Which settings are missing is worked out once, by
`missingStoreCheckoutSettings(env)` beside `missingBillingSettings` in
`billing/config.ts`; checkout and Admin → Setup's "Store checkout" step both use it, so a
half-set Stripe (a secret and webhook but no publishable key) is off in both, and the 503
reaches no Stripe call.

Only the newest checkout of a cart holds stock or can be paid. Opening checkout again first
ends the earlier sessions at Stripe and only then lets their holds go; if one was paid in the
meantime it answers 409 ("You've just paid for this cart…") and keeps that hold. The hold's
end is worked out after the cart's lock is taken, and the session is saved to the order only
if the order still holds: if another tab opened checkout while Stripe was making this session,
this one ends its session and answers 409 ("Checkout was opened again…"). If Stripe fails
nothing is held and the order goes. A processing order (a bank debit settling) holds its stock
from every cart, the buyer's own included, and its items leave the cart as soon as Stripe says
the payment is on its way, so they can't be bought twice. `GET /api/store/checkout` answers
what the page needs first: whether checkout is on, the publishable key, the countries the store
ships to and the visitor's own country, whether to show the preview, and, for an admin only
(`role === "admin"`, read from the session only when a cookie came), the names of the settings
Stripe still needs (`missing`, null for everyone else). It answers `Cache-Control: private,
no-store`, so an admin's answer is never cached for anyone else.

**The preview** (PRD 104, part B) is the client's, driven by `enabled: false` with
`checkoutPreview: true`: `Cart.checkoutPreview`, `CheckoutInfo.checkoutPreview`,
`SiteStore.checkoutPreview` and the product response's `checkoutPreview` are each "checkout
off and `store_settings.checkout_preview` on". The cart routes are the real
ones, so the basket keeps its stock caps, sold-out refusals and codes; a cart isn't an order,
a payment, a customer or a stock hold. The page never calls `POST /api/store/checkout`, which
keeps its 503, so nothing in the preview can make an order, hold stock or reach Stripe, and
Stripe.js isn't loaded. The setting is saved with the rest of the store's settings (`PUT
/api/admin/store/settings`, `requireAdmin`, audited as `store.settings_updated` with
`checkoutPreview` in its details). `checkoutPreview` is optional in that body
(`storeSettingsUpdateSchema`): a save without it keeps what's stored, so an older editor or
script can't switch the preview back on by leaving it out.

**The order writer** (`modules/store/orders.ts`, `storeOrderHooks`) is the only code that
changes an order after checkout, and only from Stripe's webhook. Billing's webhook hands it
store sessions (payment mode, `metadata.storeOrderId`) and store charges (a charge with no
invoice) through the `storeSession` and `storeRefunded` listeners (`billing/hooks.ts`), inside
the webhook's transaction. So a replayed event changes nothing, and a failure rolls back for
Stripe to send again. `checkout.session.completed` (or `async_payment_succeeded`) marks it
paid with Stripe's totals, address, rate and codes, takes the stock (never below zero), takes
what was bought out of the cart, and books revenue tests (`experiments.creditOrder`). Each
tracked line records in `stock_taken` how much it actually took, so a cancel puts back only
that. If a variant had less stock left than the order took (an earlier session that couldn't
be ended, say), it logs a warning and marks the order `oversold`. Any refund Stripe sent before the
payment is applied then, so an order paid after a full refund ends refunded. After the
commit it records `store.purchased` and emails the confirmation as the `order` email
(`packages/emails/src/templates/order.tsx`; without email set up it's logged and skipped, see
[Email](12-email.md)). Inside the same
transaction it raises the `order.paid` hook event (`onPaid`), and a changed refund raises
`order.refunded` (`onRefunded`); see [Hooks](42-hooks.md).
`checkout.session.expired` and `async_payment_failed` let the hold go; a failed bank debit
also puts its items back in the buyer's cart, if the cart's still there. `charge.refunded` and
a lost dispute record the amount refunded in `store_payment_refunds` whatever the order's
state, and on a paid order apply it (partially refunded, or refunded in full) and take the
revenue back out of the tests. Stripe's refund total leaves chargebacks out, so the order
keeps the disputed amount apart and adds the two, capped at the order's total. `GET /api/store/orders/session/{sessionId}` answers the
completion page, by the session id only Stripe's return address carries.

**Discounts** (`GET`, `POST /api/admin/store/discounts`, `PATCH
/api/admin/store/discounts/{discountId}`, behind `requireAdmin`, audited as
`store.discount_created` and `store.discount_updated`) make a bare Stripe coupon named with
the code as typed (upper case), with the discount's limit as the coupon's `max_redemptions`.
There's no promotion code, so nothing can be typed into a Stripe form for it: plan checkout
keeps `allow_promotion_codes` for affiliate codes, and that only takes promotion codes. The
server checks the smallest order and the last day. Switching a code off or on changes only
our row. Codes only work while Discount codes is on in Settings; a taken code is a 409.
**Works on** picks the shop's products or one event's tickets (`event_id`, and optionally
only some of its tiers in `tier_ids`, PRD 147 part B2a): an event's code works only on that
event's page, so the cart refuses it and the promo blocks leave it out. The list's **Used**
counts paid orders whose typed codes include it, plus checkouts the code made free (tickets
issued without an order, `event_tickets.discount_code`).

**Events.** `store.added_to_cart`, `store.checkout_started` and `store.purchased` come from the
server (`analytics.ts`, category "Store"), each a goal, counted for the visitor's own id, and
not sent for a visitor who isn't tracked.

**Meta.** Checkout records on the order's attribution whether the buyer could be tracked
(`tracked`: a marketing yes, which needs the cookie banner on opt-in, and they're neither a
bot nor staff), and Meta's
Purchase (PRD 103) goes only for an order that says so. Product feeds for Meta, Google, Pinterest
and TikTok, Meta's pixel and the Conversions API live in Admin → Store → Feeds: see
[Product feeds](product-feeds).

**The web app** (`features/store/cart/`):

- `queries.ts`: the cart's query and its mutations (`useCart`, `useCartActions`), the checkout
  info. TanStack Query holds the cart; nothing about it is kept in the browser beyond a count
  hint for the header button. `state.ts` holds only whether the drawer is open.
- `host.tsx` mounts the drawer (`drawer.tsx`, loaded on first open) from the app's root;
  `nav-button.tsx` is the header's cart button, rendered by the Navigation block.
- `cart-page.tsx`, `checkout-page.tsx` and `complete-page.tsx` are the routes in `router.tsx`
  (`routes.ts` has their head and loader). `/cart` and `/checkout` are in `appPaths` and
  `reservedPaths`, so the server sends them the app shell, never indexed, and no page can be
  made there. They draw inside the site's own header and footer (`frame.tsx`).
- `checkout-page.tsx` loads Stripe.js (`@stripe/stripe-js/pure`, so importing it loads nothing)
  only while checkout is on, and mounts the embedded form with the session's client secret;
  in the preview it draws `PreviewNotice` and `PreviewForm` (`preview.tsx`) instead, with
  `ConnectStripe` for an admin (also over an empty cart, or a shop with the preview off), and
  moves focus to its heading when it opens. One Stripe instance is made per publishable key
  and kept for the page's life (`stripeFor`), so leaving checkout and coming back reuses it.
  `preview-label.tsx` is the label the drawer, `/cart`, checkout and `ProductPurchase` share;
  each of their buttons (Add to cart, Buy now, the drawer's and the cart page's Checkout)
  points `aria-describedby` at it, so a screen reader hears it with the button. `complete-page.tsx`
  polls the order until the webhook marks it, and says so if that takes longer than a minute.
- `routes.ts`'s loaders (`loadCart`, `loadCheckout`) fetch the cart and checkout's info before
  the page draws, so `/cart` and `/checkout` open without a skeleton or a jump.
- `lines.tsx` draws the items, totals, note and discount code field (`CartDiscount`,
  `DiscountRows`) for the drawer, the cart page and checkout; `link.tsx` is a
  plain link that works outside the editor, where the site's own links can't.
- Keep the CSS (`cart.css`, `buttons.css`) out of anything `router.tsx` imports directly:
  stylesheets in the entry's static graph land before Tailwind's and its base layer wins.

## Orders

Part C of PRD 93. Nothing here writes an order's payment: Stripe's webhook stays the only writer
of paid, refunded and the amounts. What admins change is the order's own fulfilment (sent,
cancelled, tracking) and its timeline.

**Storage** (`packages/db/src/schema/store.ts`, migration `0079_store-orders`):

- `store_orders` gains the buyer's `note` (copied from the cart at checkout), `fulfilled_at`,
  `tracking_number`, `tracking_url` and `cancelled_at`. An order's stage (`orderStage`) comes
  from those and its status: not paid, unfulfilled, fulfilled or cancelled.
- `store_order_items` gains `stock_taken`: what paying took from the variant (less than the
  quantity on an oversold order). It's null on a line paid before it was recorded; a cancel
  then puts back the quantity, or nothing on an oversold order.
- `store_order_events`: the timeline (`orderEventKinds`). The order writer adds `paid` and
  `refunded` as Stripe's events are applied, and `email` once a confirmation or refund email
  has gone; admins add `fulfilled`, `cancelled`, `refund_requested` and `note`, with who
  (`actor_id`). A `refund_requested` row keeps Stripe's refund id (`stripe_refund_id`, unique
  per order), its `amount` and `refunded_after`: what Stripe's refunds on the payment add up to
  once it lands. The order's page shows `placed` from its creation time. Events at the same
  moment sort by kind's order, so a cancel's refund request reads just before the cancel.
- `store_products` gains `download` (a media library address, or "") and an agent's
  `suggested_description` with `suggested_at`.

**Admin → Store → Orders** (`modules/store/order-admin.ts`, `order-routes.ts`; every route
behind `requireAdmin`, so viewers read and writes need an admin with a passkey step-up, each
audited):

- `GET /api/admin/store/orders` (`q`, `status`, `page`): pending and expired checkouts are
  left out. `q` matches `#1042` or `1042`, the email, the name or the id. The filters are
  `orderFilters`: `paid` ("To fulfil": paid or partly refunded, neither fulfilled nor
  cancelled), `fulfilled`, `refunded` (any amount back) and `cancelled`, each counted.
- `GET /api/admin/store/orders/{orderId}`: items (with whether each has a file), totals,
  `refundPending` and what's refundable, the customer (with their paid orders, by account or
  else email), address, the buyer's note, Stripe's payment page (test or live), tracking, the
  timeline and what can be done now (`orderActions`, plus `resendDownloads`; the server checks
  again).
- **Pending refunds.** Stripe's `charge.refunded` carries only its running total, so a refund
  asked for but not yet confirmed is worked out from the timeline: the highest
  `refunded_after`, less what Stripe has confirmed (`amount_refunded` less the disputed part),
  never below 0 or above what's left. Until Stripe confirms, that amount is `refundPending`:
  `orderRefundable` (total, less refunded, less pending) leaves it out, the refund check on the
  server leaves it out, and the order's page says "Refund pending".
- `POST …/fulfil` (`trackingNumber`, `trackingUrl` as https, `notify`): only a paid order that
  isn't fulfilled or cancelled (409 otherwise). It marks it, adds the timeline entry, raises
  `order.fulfilled` in the same transaction, and after the commit emails the buyer (`notify`,
  on by default). Audited `store.order_fulfilled`.
- `POST …/refund` (`amount` in minor units, `reason`, `note`, `key`): at most what's left, less
  pending refunds (400 "You can refund at most £44.50: £10.00 is already on its way back,
  waiting for Stripe to confirm"). It asks Stripe through billing's store gateway (`refund`),
  keyed `store-refund-<order>-<key>-<amount>-<reason>`. The dialog sends its own `key` (a new
  one each time it opens), so sending it again (a double click, a retry after Stripe didn't
  answer) is the same refund to Stripe; without one, the key counts the refunds asked so far.
  Then it records the request with Stripe's refund id: the same refund again adds nothing to the
  timeline, answers "That refund was already asked for", and sets `auditSkip` so the audit log
  has it once. What Stripe says:
  - a refusal (`StripeInvalidRequestError`, `StripeCardError`, or a refund that comes back
    failed or canceled) is a 400 saying nothing was refunded;
  - `StripeIdempotencyError` (the key already used for different details, or in flight) is a 409;
  - its keys refused or too many requests is a 502 saying nothing was refunded;
  - no answer (a dropped connection, a timeout, Stripe's own error) is a 502 that says it isn't
    known whether it refunded, and that trying again is safe;
  - without Stripe's keys it's a 503.

  The order changes when `charge.refunded` arrives through the order writer, which then emails
  the buyer. Audited `store.order_refund_requested`.
- `POST …/cancel` (`reason`, `refund`, `restock`, both on by default): only a paid order that
  isn't fulfilled or cancelled. It claims the order first: one guarded update sets
  `cancelled_at` only while it's paid, not fulfilled and not cancelled (409 otherwise), so a
  fulfil racing it finds it cancelled. Then it asks Stripe for what's left, less pending refunds
  (keyed `store-cancel-<order>-<amount>`). If Stripe refuses or doesn't answer, the claim is
  undone (only if it's still this claim) and the error is the refund's, as above. Then, in one
  transaction, it puts back what each tracked line's payment took (`stock_taken`, capped at
  `storeLimits.stock`), notes the cancel and the refund request, and raises `order.cancelled`.
  Audited `store.order_cancelled`.
- `POST …/notes`: a note on the timeline, never shown to the buyer. Audited
  `store.order_note_added`.
- `POST …/downloads`: emails the buyer fresh download links through the order template, for an
  order whose downloads are open, that has a file and an email (409 otherwise; 503 without the
  template, 502 if the email fails). It's for a guest, who has no account to get fresh links
  from; the order's page offers it as **Send download links** in the Customer card. Notes the
  email on the timeline. Audited `store.order_downloads_sent`.

Each write answers `orderChangeSchema`: the whole order and a sentence for the admin.

**Exports (PRD 134).** Above the list, **Export orders** downloads
`GET /api/admin/exports/orders`, a CSV with a row per line of every order that was paid at least
once (refunded since or not), whatever the filter, and **Export customers** downloads
`GET /api/admin/exports/customers`, a row per buyer email and currency with their orders, spent,
refunded, first and last order and whether the address has an account. Amounts are decimals in
the order's own currency, never converted, and the discount codes are the ones the buyer typed
(`typedCodes` in `orders.ts`, as the order's page shows them). The demo's sample orders are
left out. Admins only (the read-only demo's buttons are off, saying why), and not audited, as
reads: `modules/site-export/`, see [Admin panel](admin-panel), export what you own.

**Emails** (`order-emails.ts`) go through the order template (`order.tsx`), as
the confirmation does: shipped (with the tracking number; its link is the tracking page, or the
order: Account → Orders for an account holder, the completion page for a guest), refunded
(what came back and the total so far, linking to the order the same way), the downloads email
(`downloadsEmail`, fresh links) and the confirmation, which lists download links. A download
part tells an account holder their orders page always has fresh links, and a guest to reply to
the email for fresh ones. Each adds an `email` entry to the timeline only once it has gone, so
"Emailed the confirmation, with the download link, to …" means it did. Without email set up,
each is logged as skipped, and the fulfil answer says the buyer wasn't emailed (email isn't set
up, `RESEND_API_KEY` and `EMAIL_FROM`). A lost
chargeback sends nothing.

**Downloads** (`downloads.ts`). A digital product's file is any PDF in the media library (the
only document type it takes). A link is `/api/store/downloads/<token>`: the order, the line and
an expiry 7 days on (`orderLimits.downloadDays`), signed with HMAC-SHA256 under
`BETTER_AUTH_SECRET` and checked with `timingSafeEqual`. `GET` (and `HEAD`) checks the
signature (404) and reads the order again. An expired link is a 410 that sends an account
holder to Account → Orders and tells a guest to reply to their order email for fresh links; a
cancelled or fully refunded order's links answer 410 too. The file comes from storage whatever its
visibility, as an attachment with `private, no-store` and `noindex`, so admins should set
download files to private in Media. An order of downloads only (every line digital with a file)
is fulfilled by the order writer when it's paid, raising `order.fulfilled` with `by: null`. The
file counts as a use in Media's "Used on".

**Account → Orders** (`GET /api/account/orders`, `GET /api/account/orders/{orderId}`, signed in):
only orders whose `user_id` is the caller's (paid, processing or refunded); another buyer's is a
404. The order answers fresh download links while it stands. A guest's order isn't listed: its
emails carry its links, the completion page stays by Stripe's session id, and once the links
expire an admin sends fresh ones (`POST …/downloads`).

**Product suggestions.** The `draft_product` agent tool, given a product, keeps its description
in `suggested_description` without touching what visitors read. The editor shows it above the
description with **Use it** (into the editor; the next save clears the suggestion, since the
saved description then matches it) and **Dismiss** (`DELETE
/api/admin/store/products/{productId}/suggestion`, audited
`store.product_suggestion_dismissed`).

**Events.** `order.fulfilled` and `order.cancelled` are in the hooks catalogue (see
[Hooks](42-hooks.md)), once per order. Analytics adds `store.product_viewed` from the browser
(`blocks/product-details.tsx`, beside Meta's ViewContent), and Admin → Analytics → Store shows
the funnel (see [Analytics](analytics)).

**Agent tools** (`agent-tools/store-tools.ts`): `list_products`, `get_product`, `draft_product`,
`orders_summary`, and part D1's `create_bundle` and `bundle_results` (see Bundles below). No
tool publishes, refunds, cancels, fulfils or grants (see [Agent tools](agent-tools)).

**Demo orders** (`modules/demo/sample-orders.ts`, part of `pnpm --filter @repo/server
demo:sample-data`): eight orders of the sample products over three weeks (two to fulfil, four
fulfilled, two of them with tracking, one partly refunded, one cancelled and refunded), each put
in as a pending checkout, then paid and refunded through `applyStripeEvent` with the store's order
writer as sample events. Fulfilling and cancelling are written as an admin's would be. Nothing
calls Stripe, sends email or takes stock. Ids start `sample_order_`, so a second run inserts
nothing and `--remove` deletes them. Without the sample products there are no orders to add.

**The web app:**

- `features/store/admin/orders.tsx` (the list, with the two exports; `q`, `status` and `page`
  in the address, `storeOrdersSearch`) and `order.tsx` (an order's page, with the fulfil, cancel and refund
  dialogs; the refund asks again with the amount and who gets it before anything is sent).
- `features/store/order-queries.ts`: the admin, account and funnel query options.
- `features/account/orders.tsx`: Account → Orders, with the open order in `?order=`.
- `features/store/admin/product.tsx`: the file to download and the suggested description.

## Bundles

Part D1 of PRD 93 sells several things as one. A bundle is a product of kind `bundle`, with its
own title, address, images, description, price and page, and a list of what's included: whole
products (the buyer picks the variant), one variant of a product, digital downloads and
courses, each with a quantity. Plan items and the fair upgrade price are part D2 (see Plans in
bundles below).

**Storage** (migration `0084_store-bundles.sql`):

- `store_bundle_items`: one row per item, in `position` order, with the bundle (deleted with
  it), a `product_id` and optional `variant_id` (a fixed variant; deleting the variant clears
  it, so the buyer picks), or a `course_id`, and a `quantity` (1 to 99). A bundle holds 20 items
  at most (`storeLimits.bundleItems`). A product or course that's an item can't be deleted (no
  action at the database; the routes answer 409 "take it out of the bundle first").
- `store_cart_items.choices`: a bundle line's picks, the item's id → the variant chosen.
- `store_order_items`: `bundle_line_id` (an item's line points at its bundle's line),
  `course_id` (a course the line grants) and `revoked_at` (taken back by a refund or cancel).

**The bundle itself.** A bundle has one variant and no options, stock, file or compare-at price
of its own: the save forces them off. Its "was" price is "If bought separately", worked out
from its items' current prices (`bundleSeparately`: each product's variant as fixed or picked,
else its cheapest on sale, times the quantity; a course counts its price sold alone while its
product is active, and nothing otherwise) and shown only when it's more than the bundle's price (`bundleSaving`). It's never typed or
stored. A bundle is in stock only when every physical item is, and how many are left is the
smallest number its items' stock allows (`bundleUnits`, `bestUnits`). An item that's a draft,
archived or deleted, or a course that isn't published, stops the bundle selling. A bundle can't
hold a bundle, and a product that's an item can't become one (400 either way; the editor's
search leaves bundles out). Nor can it hold a course's product (400 "add the course itself
instead"; the search leaves those out too): the course is the item.

**The editor** (`admin/bundle-items.tsx`, inside the product editor once Kind is Bundle):
search products and courses by title, address or SKU (`GET /api/admin/store/bundle-items?q=…
&exclude=<bundle>`, viewers and admins), add one, set how many, fix a variant or leave it to the
buyer, take items out, and watch "If bought separately" and what buyers save change as you go.
The items save with the product (`bundleItems` on the product's save, behind `requireAdmin`
with the passkey step-up, audited `store.product_updated`). `saveBundleItems` checks each item
again in the save's transaction, share-locking the products, so one can't become a bundle while
it's being added; an item kept keeps its id, so carts' picks for it still stand.

**The page.** A bundle's page (`blocks/bundle.tsx`, inside `ProductDetails`) lists "What's
included": each item with its image, quantity and variant, a picker for each one the buyer
chooses, Download for a digital item, and "Course, on your account for good" with a link for a
course. An item that isn't live (a draft, archived or deleted product, or a course that isn't
published) shows only "A product no longer sold" or "A course no longer offered", with no image,
price or link. "If bought separately" shows above the price when it's more. Add to cart waits until
every pick is made ("Choose for Linen tee to buy the bundle."). A bundle with a course says
the buyer must sign in to check out. A signed-in buyer who already has some of it (a course
they can open in any way, a download from an order that stands) sees "You already have: …"
from `GET /api/store/products/{ref}/owned` (`private, no-store`); it's a note and never stops a
sale. Any other product's page offers **Get it in a bundle** with the active bundles that hold
it (`inBundles`). Feeds carry bundles at their own price (part D2, below).

**Cart and checkout.** A bundle goes in the cart with its picks (`choices` on `POST
/api/store/cart/items`, and on `PATCH …/items/{variantId}` to change them in the drawer or on
`/cart`). The line lists its items, a picker for each one still to choose, and its stock
counts against each item's variant, shared with other lines. A line still missing a pick has
the issue `choose` and holds checkout back. A bundle with a course needs an account: checkout
answers 401 for a signed-out buyer, checked on the cart and again in the transaction that
prices the order. At checkout the bundle is one line on Stripe's form at its
own price, its items named in the description; the order gets the bundle's line and a line of
its own under it for each item, priced at 0, so holds and stock work per item. Meta's
InitiateCheckout and Purchase name the bundle's own line at its price, as the feed carries it,
and not its items again; the order's value is what was paid. A
failed bank payment puts the bundle back in the cart with its picks (a fixed item's line is
matched first, so a pick of the same product comes back as picked).

**Granting.** Only Stripe's paid webhook grants, through the order writer in its transaction:
each physical item's stock is taken and recorded in its line's `stock_taken`; a download links
from the order (the confirmation email and Account → Orders) as any digital line does; a course
opens for the buyer, because `courseGrants` reads a paid, standing order's course line that
isn't revoked, and `courseOrderGrants` adds a `bundle` enrolment (their place in the course:
progress, cohort, emails) unless they're already enrolled. Physical items ship together when
the order is fulfilled; an order with nothing to ship (downloads and courses only) is fulfilled
when it's paid. Account → Orders and the completion page list what each bundle granted, with a
link to each course.

**Taking back.**

- A cancel takes back every grant, then puts back each item's `stock_taken` when restock is
  chosen, with the order's other lines.
- A full refund (`charge.refunded` for the whole payment) takes back every grant on the
  webhook. Stock stays as it is, as for the order's plain lines.
- On a partial refund the admin picks grants to take back in the refund dialog, each saying
  what it does (the course closes unless they have it another way; the links stop; stock
  stays). They're sent as `revoke` (the grants' line ids, 400 for an id that isn't one of this
  order's) and taken back only after Stripe accepts the refund.

Stock goes back only on a cancel, for a bundle's items as for plain lines. `revokeGrants` sets
`revoked_at` once per line, so doing it again changes nothing, and leaves `stock_taken`, so a
cancel after a partial refund puts back what was taken back too. A course
closes because its line no longer counts; the enrolment stays, so access from another source (a
plan, an admin's, free) is untouched. Each is on the order's timeline ("Taken back with a
refund: took back 2 × Mug, the course …") and in the audit entry's `revoked`. The order's page shows each grant under its
bundle with "Taken back" once it is.

**Analytics and affiliates.** Admin → Analytics → Store adds a Bundles row: paid orders with a
bundle, their share of paid orders (attach rate) and what bundle lines sold for, by currency,
leaving out cancelled and fully refunded orders. Products sold count a bundle's units for the
bundle. A bundle earns an affiliate nothing, even one holding a course: only a course sold alone
does (below).

**Agent tools.** `create_bundle` (off until an admin turns it on) drafts a bundle with its
items and price, refusing a nested bundle and any status: a person adds images and publishes it.
`bundle_results` (read only) returns each bundle's orders, units, takings and orders taken
back, and the attach rate, over `days`. Neither publishes, refunds or grants. `draft_product`
can't make a bundle.

**Samples.** The sample store has "The Fit for Business bundle" (`templateStore.bundles`): the
guide's first edition, The Pricing Playbook and the sample course, at £39.00. The course is
installed before the store, and left out where it isn't there. A site that had the samples
before the bundle gets it from the site patch (`addMissing`), unless its samples were
removed or the bundle was deleted. It goes on sale only when everything it holds is still the
template's (each guide an untouched sample, the course published with the template's title,
address and summary); otherwise it's added as a draft, so nothing an admin made their own is
sold in it until they publish it. Removing samples removes an untouched bundle, and a sample
that a kept bundle holds stays (a draft bundle counts as the admin's).

## Plans in bundles

Part D2 of PRD 93 lets a bundle give a plan, and lets the owner price a bundle fairly for buyers
who own some of it. Billing still owns plans: the store grants only what Stripe's webhook says
was paid, through the order writer in the webhook's transaction, and Stripe's subscription
webhook stays the only writer of subscriptions (see [Billing](billing)).

**Storage** (migration `0091_store-bundle-plans.sql`, renumbered if another lands first):
`store_bundle_items.plan` and `months` (a plan item: `pro` or `team`, with months or null);
the same two on `store_order_items` (the plan's line under its bundle); `store_orders`
`organization_id` (the workspace a plan goes to), `stripe_subscription_id` and
`stripe_invoice_id` (a subscription checkout's); `store_products.upgrade_floor`; billing's
`plan_grants` and `subscriptions.store_order_id`; and `experiments.product_id` (below).

**Two kinds of plan item.** A bundle holds one plan at most, at quantity 1:

- **N months of the plan** (`{ plan, months }`, 1 to 36, "3 months of Pro"): a prepaid term. It
  ships with anything else: the checkout is an ordinary payment.
- **Starts the subscription** (`{ plan }` with no months, "Pro membership"): checkout opens in
  Stripe's subscription mode. The plan's recurring price comes first, at one seat for a flat
  plan and at the workspace's member count for a per-seat one such as Team (`startingSeats`,
  as billing's own checkout charges), and the
  bundle's lines go on the first invoice only, so the buyer pays the bundle plus the plan's
  first period at once. There's no trial (and the workspace's once-only trial isn't used up)
  and no discount code: a code in the cart is left out with "Your plan's subscription starts
  here". It can't hold anything to post: the editor refuses it (400), and so does checkout
  (409) for a bundle saved before. With Stripe Tax on, the session sets
  `customer_update: { address: "auto" }`: the workspace's customer may have no address, and
  Stripe won't work out tax for an existing customer unless Checkout may save the one the
  buyer types.

**Who can buy.** A plan goes to the workspace billing's paywall checkout would bill
(`payingWorkspace`: the active one if they manage it, else the first they manage without an
open subscription). Checkout answers 401 for a signed-out buyer, and 409 with `NO_WORKSPACE`
when there's none, or `ALREADY_SUBSCRIBED` when it has an open subscription (months too: a
term can't run beside a subscription). A bundle that starts a subscription to a plan a running
prepaid term already gives (the term's plan or one before it) answers 409 `PREPAID`, "Pro is
prepaid until 2 Mar 2027. Subscribe to Pro once it ends, or choose a higher plan.", as
billing's own checkout does; a higher plan is allowed. It also answers 409 for two plans in one cart, or one
plan twice ("One plan per checkout"), and for a subscription priced in another currency than
the shop's, naming both (`priceCurrency` asks Stripe for the price's currency). The cart's
plan is checked again in the transaction that prices the order.

**Granting.** On the paid webhook:

- months: `grantPlan` writes a `plan_grants` row (one per order line, unique, so a redelivery
  grants nothing more) from now, or from when the workspace's last running term of that plan
  ends, so terms bought back to back add up. `planTermEnd` gives the same day N months on, or
  the month's last day. Two paid webhooks granting the same workspace's plan at once take
  turns (`lockChain`, a transaction-scoped advisory lock), so the second queues after the
  first. While a term runs, billing's `organizationSubscriptions` gives the
  workspace at least that plan (`runningGrants`, `withGrant`), so its entitlements, paywalls and
  seats follow.
- starts the subscription: `checkout.session.completed` in subscription mode has no payment
  intent, so the webhook asks Stripe for the first invoice's payment
  (`findPaymentForInvoice`) before its transaction, and the order is paid with it, the
  subscription and the invoice. `customer.subscription.created` then writes the subscription
  (its metadata names the order: `subscriptions.store_order_id`). Nothing else in the store
  writes a plan.

Courses and downloads in the bundle open as in part D1. An order with only plans, downloads and
courses is fulfilled when it's paid. Account → Orders, the completion page, the confirmation
email and the admin's order show the plan ("3 months of Pro", until its date; "Pro membership",
on the workspace), and a subscription's order adds the plan's first period ("Pro, first
period") above its subtotal.

**Taking back.** A full refund (also of the first invoice's charge), a lost chargeback for the
whole payment, an admin's cancel (an unfulfilled order) and a partial refund with the plan
picked in the dialog revoke it: `revokeGrants` ends a running term now (`revoked_at`), the
terms queued behind it move up (each starts when the one before it ends, or now, and lasts its
months again), and a
subscription the order started is cancelled at Stripe at once (not at period end, as the
period was refunded) after the webhook's commit, with the idempotency key
`store-subscription-cancel-<subscription id>`. Stripe's `customer.subscription.deleted`
updates the subscription as it always does. If Stripe refuses, the server logs it and the
order's timeline says to cancel it in Stripe. A partial refund that doesn't pick the plan
leaves it. A refund of the first invoice's charge that arrives before the paid event is kept
by its payment intent, like a one-time order's, so the late paid event opens nothing and ends
the subscription with the same key. A delayed first payment that fails
(`checkout.session.async_payment_failed`) fails the order and ends the subscription too, so
Stripe's retries can't charge for a bundle that never opened.

**The fair upgrade price.** Off by default. In the product editor a bundle's **Fair upgrade
price** card turns it on with a floor. A signed-in buyer who owns some of its downloads or
courses (`paidForOwned`: the most one unit really cost them, bought on its own in this
currency, on an order that stands, with the line not taken back: its price less its share of
the order's discount code and of what's been refunded or lost to a chargeback since; free,
plan or bundle access counts 0) pays `fairUpgradePrice(price, paid, floor)`: the price less
what they paid, never below the floor nor above the price. An owned item comes off once per
cart: with two bundles holding it, the first gets the credit (`creditOf`). It applies to one
at a time (two are both at the full price), shows on the
bundle's page ("Your price is £31.00: its £40.00 less what you paid for them") and the cart line,
and is what checkout charges. It isn't a price change, so the line shows no "was" price.

**Feeds.** Bundles go in feeds at their own price: in stock while every item is (`bestUnits`),
digital when nothing in them ships (so digital's rules apply, and never Google). A bundle that
starts a subscription stays out ("feeds carry one-time prices only").

**A/B testing its page.** A bundle's editor has **A/B test its page**, which opens a new page
test of the store's product page for that product only (`productId` on the experiment; one live
per product, beside the page's tests for every product). On that product's page, its own test
runs in place of one for every product.

**Members' home** lists a running term on the Membership card ("Pro prepaid until 2 Mar 2027,
from a bundle. It won't renew."); a subscription the bundle started shows as any subscription.

**Agent tools.** `create_bundle` takes a plan item (`{ plan, months? }`) and `upgradeFloor`;
`bundle_results` returns each bundle's plan and floor. Neither grants nor revokes.

**Affiliates.** A subscription's first invoice carries the bundle's one-time part
(`storeOneTime` in its metadata), which billing passes on `InvoicePaid` and affiliates take
off: only the plan's share earns, at the subscription rate. A course sold alone in the same
cart earns as in PRD 99 part C1. The bundle itself, its course and download included, earns
nothing (part D1). Refunds claw back both in proportion.

## Courses sold alone

Part C1 of PRD 99 sells a course on its own (see [Courses](courses) for the course's side). The
course's product is a store product of kind `course`, made from the course's Access tab in
Admin → Courses ("Sold in the store"), never in Admin → Store: picking Course as a kind there
answers 400 and says where to go.

**Storage** (migration `0088_store-course-products.sql`): `store_products.course_id` (unique,
so one product per course, deleted with the course), `store_orders.referral` (the affiliate
link the checkout came through, below), and `affiliate_commissions.store_order_id` and
`affiliate_flags.store_order_id`, both indexed.

**One price.** `PUT /api/admin/store/courses/{courseId}/sale` (`requireAdmin`, audited
`store.course_sale_updated` with the price, on or off and the product) makes the product the
first time (the course's title, address, summary, cover and SEO, one variant) or updates it.
The price is the product's alone, so Admin → Store edits the same row, and its editor shows
"Sells the course …" with a link back in place of Kind, with no options, stock or quantity. On
sale needs the course published and a cover; off sale makes the product a draft (an archived
one stays archived) and keeps its orders and price. A price of £0 is refused here and in Admin →
Store (400, "A course can't be sold for nothing…"): Free with an account on the course's Access
tab gives it away with no checkout. A course product sells only while its
course is published, whatever its status (its variant shows unavailable). `GET
/api/admin/store/courses/{courseId}/sale` answers the card (viewers too), and `GET
/api/store/courses/{courseId}/sale` (public) gives the course's offer the variant, price and
how buying works, or null.

**Buying.** The course's product page and its offer sell it (Courses). It goes in the cart once
(adding it again says "The course is in your cart already", and the line says the course goes
on the buyer's account), and only while the course is published. A course goes on an
account, so checkout answers 401 for a signed-out buyer, as for a bundle with a course: the
offer sends them to sign up and come back, and the product page says to sign in first.
Checkout also answers 409 for a course the buyer has already through their own grants (an order
that stands, an enrolment, or email access once verified; a plan doesn't count, as a plan can
end), "You have … already: take it out of your cart.", and for a course in the cart both on its
own and in a bundle, "… is in your cart twice, on its own and in a bundle". A bundle holding a
course they have still sells. Its order line carries the course (`kind` course, `course_id`). Only Stripe's paid webhook opens it: the
order writer adds a `purchase` enrolment (`courseOrderGrants`), once however often Stripe sends
it, and `courseGrants` opens the course while the order stands and the line isn't taken back.
Account → Orders links the line to the course while it's open ("Course · Taken back" once it
isn't), and Admin → Store → Orders shows it as the order's one grant.

**Refunds.** A full refund (the `charge.refunded` webhook for the whole payment) or a cancel
takes the line back, so the course closes unless something else opens it: a plan, a bundle,
another order, or an admin's enrolment. A partial refund keeps it open unless the admin ticks
the course in the refund dialog (sent as `revoke`, as for a bundle's grants), because the store
can't know which part of a mixed order was refunded. The enrolment stays either way, as their
place in the course. A refund that arrives before the payment is applied by the paid event, so
the course never opens. The paid and refunded events for one payment take a lock on its payment
intent (`pg_advisory_xact_lock(93, …)` in the order writer, as billing's `lockInvoice` does for
an invoice), so a refund racing the payment waits for it rather than being missed by both.

**Affiliates.** A course sold alone earns a commission through billing's listeners, never from
the store or courses modules: `affiliates.orderHooks` (`courseSaleHooks` in
`modules/affiliates/commissions.ts`) runs in the webhook's transaction after the order writer
(last of billing's listeners, see the affiliates page), so it reads the order already paid or
refunded. The buyer's affiliate is the one they
signed up through (`affiliate_signups`, their commission months counted from the sign-up), or
else the checkout's referral cookie (`affiliate_ref`, kept on the order as `referral`, from an
approved affiliate that isn't the demo's sample, months counted from the payment), never the
buyer themselves; a sign-up whose affiliate can't earn on it falls back to the cookie. The
commission is on the course lines' share of what was paid, less shipping and tax, shipping's tax
included (`courseSaleOf` in `course-sales.ts`: a mug in the same order earns nothing), at the
affiliate's rate, one per payment (`invoice_id` is the order's payment intent, `organization_id`
null, `store_order_id` the order). What comes back comes off the rest of the order first, and
all of the courses' part once every course line is taken back. Bundles earn nothing. Each sale
that earns is checked for self-referral, and a flag on it can be reversed (see
[Affiliates](21-affiliates.md)). Admin → Affiliates → Commissions names the order
("Store order #12") with a link to it, and to the payment in Stripe.

**Samples.** The sample store sells the sample course alone at £29.00 (less than the
sample bundle that includes it)
(`templateStore.courseProducts`: "It's also included with Pro"), installed with the template
where the course is there. A site that had the samples before gets it from the site patch
(`addMissing`, the same step as the bundle): on sale while the course is the template's, as a
draft once an admin edited it, and not at all if their samples were removed, the product was
deleted, the course isn't there, or another product sells the course already. The dry run's
line ends "Adds the sample product Zero to One Growth for Challenger Brands." and writes
nothing. A site getting the sample course in the same patch run gets its product on the real
run (the course is added first), though the dry run, which adds no course, can't list it.

## Pages sold once

Part C of PRD 94 sells a single page, and opens locks by purchase (see
[Site editor](site-editor) for the lock and the paywall). A page's product is a store product of
kind `page`, made from the page's Access settings ("Pay to unlock"), never in Admin → Store:
picking Page as a kind there, or drafting one, answers 400 and says where to go, and a page
product keeps its kind when edited. Its editor says "Unlocks the page …" with a link to it, in
place of Kind, with no options, stock or cover needed (`activationIssues` with `kind: "page"`).

**Storage** (migration `0103_store-page-unlock.sql`): `store_products.page_id` (unique, deleted
with the page), `store_orders_email_idx` on `lower(email)`, for guest orders matched by a
verified address, and `store_order_items_product_idx`, for the order lines of a product a lock
names.

**Kept out of the shop.** The shop, categories, search, the catalogue, the product feeds, product
pages (404), bundles (picking one answers 400, "… unlocks a page, which is sold from the page
alone") and the store's agent tools leave page products out, and a page line in the cart or an
order doesn't link to a product page. The paywall's offers (`GET /api/store/offers`, public,
cached a minute) are the only place they're sold. A page's product can't be deleted (400, "its
buyers would lose the page"; the editor hides Delete): it goes off sale from the page's Access
settings instead.

**Buying.** Like a course: once in the cart ("The page is in your cart already", "A page is
bought once"), only while the page is published, signed in only (401), refused at checkout to
someone who owns it already (409, "You have … already"), and delivered when paid (an order of
downloads, courses and pages is fulfilled by paying). Account → Orders links the line to the
page ("Page, yours to read", "Page · Taken back"), and Admin → Store → Orders shows it as a
grant. What opens it is `ownedProducts` (`owned.ts`), the same read for any product a lock names:
lines of `paid` or `partially_refunded` orders, not cancelled and not taken back, theirs or a
guest's at an address they've verified. A full refund or a cancel takes the line back; a partial
refund keeps it unless the admin ticks it in the refund dialog.

## Event tickets

PRD 147 part B sells an event's tickets through the store's checkout (see
[Events](events#tickets-part-b1) for the event's side). An event's tickets are one product of
kind `ticket` (`store_products.event_id`, unique, deleted with the event), a variant per tier
carrying its price, made and changed only from the event's Tickets tab in Admin → Events:
picking Ticket as a kind in Admin → Store, or editing the product there, answers 400 and says
where to go. It's never in the shop, its feeds, a cart, a bundle or a bump; the event's page
buys it straight through `POST /api/events/<slug>/checkout`, which makes an order with no cart
(a line of kind `ticket` per tier, the event's title and the tier's name) and its tickets held
for 15 minutes, then opens the same embedded Stripe checkout (`EmbeddedStripe` in
`features/store/cart/stripe-form.tsx`, shared with `/checkout`).

The paid webhook runs `storeOrderHooks`' ticket side (`OrderWriterDeps.tickets`), which makes
the tickets valid and emails them, or voids them and refunds the order when a lapsed checkout's
places were sold meanwhile. A refund that takes back a ticket line voids its tickets, and the
line reads "Refunded" in Account → Orders. The completion page, Account → Orders and Admin →
Store → Orders list each ticket with its page.

Part B2a prices the order on the server with the event's options (a code for the event or
its tiers, a group discount, a booking fee). A discount goes to Stripe as a one-use coupon for
exactly the amount off (`ticket-order-<order id>`), and each Stripe line carries the ticket's
price with its booking fee. The paid webhook keeps the order's `promotion_codes` (the code the
buyer typed) when every code Stripe reports is an unknown coupon (`coupon:<id>`), so the
order, its exports and the code's uses show the code, not the coupon. A ticket cancelled from
its page is refunded its price (not its fee) through `stripe.refund` with the key
`ticket-cancel-<ticket id>`, and the refund is on the order's timeline.

Part B2b: an order of tickets that need the host's yes is checked out with `captureLater`
(`capture_method: manual`), so the completed session only authorises the card. The order is
`processing` (as a bank debit's is, holding its places) and `orderSide.authorised` turns its
tickets `pending`. The host's yes calls `capturePayment` and Stripe's `payment_intent.succeeded`
pays the order the usual way; a no, or seven days without an answer, calls `cancelPayment` and
`payment_intent.canceled` fails it. So the webhook endpoint needs both `payment_intent` events
(they're in the deploy guide's list and `docs/public/20-plans-and-billing.md`): without them an
approved order stays `processing` with its card charged. Its tickets keep `approved_at` and show
on the host's list as being charged, plainly late after 30 minutes, and the tick logs a warning
naming the two events; nothing but the webhook pays the order. **Refund everyone**, on a cancelled event, refunds each
paid order's remaining amount (less any refund still on its way, read from the order's
timeline by `refundPending`, now in `timeline.ts` beside `confirmedRefunds`) through
`stripe.refund` with the key `event-cancelled-<order id>-<amount refunded or on its way>`. An event's code counts a `processing`
order against its limit as well as a checkout still being paid for. A ticket's cancel and the
refund webhook lock the order's row before the ticket's, so the two never wait on each other.

## License keys

PRD 150 part A gives digital products and bundles license keys (see
[License keys](licenses)). The store's side is small: `storeOrderHooks` takes
`OrderWriterDeps.licenses`, `pay()` calls its `issue` after the tickets (in the webhook's
transaction) and passes the keys to `confirm()`, whose email adds `licenseKeysPart` after the
downloads, and `revokeIfRefunded` calls `revoke` when a refund leaves the order `refunded`.
The order's admin page, the page after checkout and Account → Orders read the keys from the
licenses module's own routes.

## Bookings

PRD 153 part A sells one-to-one sessions through the store's checkout (see
[Bookings](bookings)). Each paid booking type has one product of kind `booking`, unlisted,
with one variant whose id is the type's, made and archived only from Admin → Bookings:
picking Booking as a kind in Admin → Store, editing or deleting the product there, putting it
in a cart or a bundle answers 400 and says where to go. Bumps never offer it (`bumpKinds`).
The booking page buys it straight through `POST /api/book/<slug>`, which makes an order with no
cart (one line of kind `booking`) held for 15 minutes, then opens the same `EmbeddedStripe`.

The paid webhook's `pay()` calls `OrderWriterDeps.bookings.issue` in its transaction, which
confirms the booking, or cancels it and refunds the order when a lapsed checkout's slot was
taken meanwhile. `booking` is a self-grant kind: a refund that takes its line back cancels the
booking in `revokeGrants`, and the line reads "Refunded" in Account → Orders. The order email
calls it "a booking".

## Invoices

PRD 147 part C3. The store sent a receipt (the "Order #N confirmed" email) and had no
invoice; now every order paid in one payment has one, products, tickets and door sales alike
(`apps/server/src/modules/store/invoices.ts`, `invoiceable`). An order on a payment plan or in
instalments keeps Stripe's invoices, one per payment; pending and expired orders have none,
free tickets have no order, and the demo's sample orders (`sample_` ids) have none, since
removing them deletes their invoices and would free the last number.

- **The link.** `/invoices/<token>`, where the token is the order's id and an HMAC of it with
  `BETTER_AUTH_SECRET` (`invoiceToken`, as a ticket's link is signed), so a guest's email keeps
  working. `GET /api/store/invoices/:token` answers `private, no-store` and `noindex`; a
  tampered token is a 404. The confirmation email, Account → Orders (`invoiceUrl`) and the
  order's admin page (**Open invoice**) link to it. The request log writes both paths with
  `:token`, and analytics gets the page as `/invoices/:token`. The page (`apps/web/src/features/store/invoice-page.tsx`, `invoice.css`) is HTML
  with **Print or save as PDF**; there's no PDF library.
- **Issued once.** The first open writes a `store_invoices` row under an advisory lock: the
  next `number` (`INV-0001`, one sequence, never reused) and the seller's and buyer's details
  as they stand, so a later settings change doesn't rewrite it. Its date is `issued_at`; the
  date of supply is the order's `paid_at`. The lines and money are the order's, which don't
  change once paid; refunds show under the total and no credit note is made. The demo viewer
  gets `invoiceUrl: null` and the admin route answers it `{ url: null, invoice: null }` until
  an admin has opened one, so it never issues a number; once issued it reads it masked.
- **The seller** is store settings: `invoice_name` (the site's name when blank),
  `invoice_address`, `tax_number` and `invoice_note`, under **Invoices** in Admin → Store →
  Settings (`invoice-settings.tsx`).
- **The buyer.** `collect_tax_ids` (**Ask for a company and VAT number**, off by default) turns
  on Stripe's `tax_id_collection` (with `customer_creation: always`) for one-off payments. The
  paid webhook keeps `customer_details.business_name`, the first tax ID (`{ type, value }`) and
  the billing address in `store_orders.buyer_company`, `buyer_tax_id` and `billing_address`.
  `PUT /api/admin/store/orders/:orderId/invoice` (admins) corrects the company, VAT number and
  address on an issued invoice, sets `amended_at` and is audited `store.invoice_updated`.
- **Tax** is what the order charged (`store_orders.tax`, from Stripe Tax when it's on).
  Whether it was added to the prices or included in them comes from the order's own amounts
  (`taxAdded`: subtotal − discount + shipping + tax = total means added), not from today's
  **Prices include tax** setting, which may have changed since Stripe charged. The
  title is "VAT invoice" when the seller has a tax number and tax was charged, else "Invoice".
  No reverse-charge wording is worked out; the seller's note can carry it.

## Order bumps

Part A1 of PRD 126. A product can offer one more product at checkout: one tick box, in the same
payment, the way Stripe's checkout can't on its own.

**The setting.** The product editor's **Order bump** card (every kind but a page, which is bought
from its paywall) searches downloads and courses (`GET /api/admin/store/bump-items`, admins and
viewers) and keeps one, with a bump price (empty: its own) and the tick box's line (empty: "Add …
to your order", up to 120 characters). Saving checks it in the save's transaction
(`bumpColumns` in `bumps.ts`): it exists, isn't the product itself, is a download or a course
(`bumpKinds`, so ticking it never changes where or how the order goes), has one variant (so one
tick adds one), and its bump price isn't free and is below its own price (`bumpPriceProblem`, which
the editor checks too, so ticking never costs more than adding it); each answers 400 with why. Left
out of a save, it's kept; null takes it off. The card says when checkout won't offer it now
(`adminBumpOf`): a draft or archived product, no price, an unpublished course. Deleting the bump product takes the offer away.

**The offer.** `Cart.bump` comes from the first line whose product offers a bump that's on sale (a
published course, in stock) and that no other line gets the buyer already: a line of it or of its
course, or a bundle holding either (`heldElsewhere`); a course only to a signed-in buyer who hasn't
got it (`courseGrants`). Its price is the bump price, or its own when a sale took that lower. `PUT
/api/store/cart/bump { added }` ticks it in, as one line marked `bump`, or takes that line out
(only that one); ticking when nothing's offered answers 409.

**Pricing.** `priceRows` prices the cart's bump line (`bumpLineIn`) at the bump price, never above
its own, one only: the `bump` line of the product the cart offers now, while that product can
still be a bump (a download or a course with one variant). Any other `bump` line is a line like
any other at its own price: more than one (added, or a quantity set) clears `bump`; so does the
next change to the cart once what offered it is gone, it offers another, or the product was made
physical or given options (`settleBumps`, run by every change and by joining a visitor's cart at
sign-in, where a line ticked in on one side and added on the other is added). So a cart has one
bump line at most, and the cart says when its price changed. Checkout charges what `priceRows`
says, in the same session, keeps the bump price as the line's seen price and copies `bump` to the
order line. Free shipping and the discount code are worked out on the cart as read before the
transaction, so a subtotal that changed by then (a bump ticked or taken out in another tab)
answers "your cart changed" rather than keeping either.

**The order.** The line is sold, paid, granted (a course opens on the paid webhook), refunded and
earns like any other. `/checkout/complete`, Account → Orders and Admin → Store → Orders say "Added
at checkout".

**Storage** (migration `0134_order-bump.sql`): `store_products.bump_product_id` (set null when that
product's deleted, indexed for it), `bump_price` and `bump_text`; `store_cart_items.bump` and
`store_order_items.bump`. The sample fingerprint counts the bump columns, so a sample an admin
gives a bump becomes theirs.

**Samples.** The Pricing Playbook offers The Retention Field Manual (`bump` on its entry in
`templateStore.products`): "Add The Retention Field Manual: why customers leave, and what to do
before they do", £12.00 instead of £19.00. A new store's samples come with it; a store that had
them before gets it from the site patch while the playbook and the manual are both as they were
added (`addOffers`, under Sample products above). Nothing about the offer waits for Stripe:
the cart carries `bump` whatever `checkout` says, so a site without Stripe's keys shows the tick
box in checkout's preview (`CheckoutBump` in the order summary beside `PreviewForm`), where
ticking it changes the cart and starts no payment.

## Payment plans

PRD 126 lets a buyer pay for a digital product or a course in a few monthly payments. A plan is
a Stripe subscription that a subscription schedule ends after the last payment, never a timer
of ours, and Stripe's webhook stays the only writer of every payment.

**Storage** (migration `0137_payment-plans.sql`): `store_products.instalments` and
`instalment_price` (both null for none), `store_carts.instalments` (the buyer chose it), on
`store_orders` the plan's `instalments`, `instalment_amount` and `instalments_paid`, with
`suspended_at` (paused for a missed payment) and `plan_ended_at` (its subscription ended), and
`store_order_instalments`: one row per invoice (`invoice_id`), paid or failed, with its payment
intent, amount, tax, Stripe's page to pay it and when Stripe sent it.

**The plan.** Admin → Store's product editor has a **Payment plan** card for a digital product
or a course: a switch, the number of payments (2 to 12) and what each costs, with what they add
up to. `instalmentProblem` (contracts) refuses, in the editor and the server alike (400), a
plan on any other kind ("Only a digital product or a course can be paid for in instalments"), on
a product with options, a payment that isn't less than the price ("Each payment costs less
than the price: lower it, or sell it at its price"), and payments that add up to less than the
price, give or take a minor unit each for a price that doesn't divide evenly ("The payments add
up to less than the price: raise each payment, or lower the price"). Left out of a save, the
plan is kept and checked against the new price, so raising the price past it is refused too;
null removes it. While the plan passes those checks at what the product sells for now, its page
says "or 3 monthly payments of £8.00 (£24.00 in all)" under the price, and so does a course's
offer (`PublicCourseSale.instalments`). A price that rises past the plan by another way (a
course's price in its sale settings) takes the plan off sale until it fits again.

**Samples.** Investor Update Templates (£9.00) has a plan of three payments of £3.00, which
add up to its price (`instalments` on its entry in `templateStore.products`), so its page says
"or 3 monthly payments of £3.00 (£9.00 in all)". A new store's samples come with it; a store
that had them before gets it from the site patch while the product is as it was added
(`addOffers`, under Sample products above). The page's line and the cart's **How to pay** come
from the product and the cart, not from `checkout`, so a site without Stripe's keys shows
both; choosing the plan there saves the choice, and checkout stays the preview that takes no
payment.

**The cart.** A cart that is that product alone, once, not a bundle, offers **How to pay**:
Pay in full, or the monthly payments (`cart.instalments`: `payments`, `price`, `total`,
`chosen`). `PUT /api/store/cart/instalments` (`{ chosen }`) saves the choice on the cart and
answers with it; choosing it for any other cart answers 409. Another product in the cart takes
the offer away, and the choice comes back when the cart is that product alone again. So does
ticking checkout's order bump (part A1): its line makes the cart two lines, so it's paid in
full, the bump once, never per payment. Chosen,
the totals read "Due today £8.00" and "Then 2 monthly payments of £8.00, £24.00 in all", and
the discount code field goes (a code would come off the first payment only; one already on
says it doesn't apply). Checkout shows the same choice under the order, and changing it opens a
fresh form.

**Checkout.** A plan goes on an account, so checkout answers 401 to a signed-out buyer ("Paying
in instalments goes on your account…"). It checks the plan again on what's charged (a price or
plan changed since answers `CART_CHANGED`), takes no coupon, and opens a subscription-mode
session for a new Stripe customer, never the workspace's: one line at each payment's price,
"3 monthly payments", with `storeOrderId` and `storeInstalments` in the session's and the
subscription's metadata. The order's line is the plan's total, and the order's subtotal and
total are what's been paid: the first payment, until Stripe says more.

**Paid.** `checkout.session.completed` for a plan pays the order as any other (`pay()`), records
payment 1 from the session's invoice, and opens what it bought: access comes with the first
paid payment. Billing then asks Stripe to end the subscription after the last payment
(`endStorePlan` in `billing/service.ts`, `endSubscriptionAfter` in `billing/stripe.ts`): a
schedule made from the subscription, with one phase of N months and `end_behavior: cancel`.
That call is made after the event's transaction commits, so a Stripe error never keeps the
order from being paid: it's logged, sending the event again from Stripe's dashboard tries again,
and the order writer cancels the subscription once the last payment is in anyway. Billing never treats the plan's subscription or its
invoices as a workspace's: `planOrderOf` sends them to the order writer's `storePlanInvoice`
and `storePlanSubscription` listeners instead. A card declined inside Checkout records payment
1 as failed (no tax, no paid time) before another card pays it; the checkout's own record then
sets its amount, subtotal, tax and paid time, so the order's tax and its commissions read the
paid payment, and refunds reach it in the order it was paid.

**Each payment.** `invoice.paid` for a plan's invoice upserts its row and sets the order's
totals and `instalments_paid` from the paid rows (`syncPlanTotals`, `planTotals`), with a
"Payment 2 of 3 paid: £8.00" event on the timeline, "Paid in full" at the last. A replay, or a
failure arriving after the payment, changes nothing. Once the last payment is in, the order
writer cancels the subscription after the commit (`endSubscription`), should the schedule not
have ended it. A payment past the last is still recorded, as what was paid, with "Payment 4 of
3 was taken after the plan's last: £8.00. Refund it" on the timeline and a "Paid more than the
plan" alert on the order, and it cancels the subscription again. A failed payment on a plan
already paid in full (its schedule and its cancel both failed at Stripe) pauses nothing and
emails no one: it's logged and the subscription is cancelled again. Each cancel asks under that
invoice's own idempotency key (`store-subscription-cancel-<subscription>-<invoice>`), so Stripe
doesn't replay its answer to the first. Each paid payment is an
invoice like any other for affiliates: a course on a plan earns a commission on every payment
inside the commission window, keyed by its payment intent (`planSaleOf` in `course-sales.ts`,
`planPaid` in `affiliates/commissions.ts`). A link referral's window opens with the order's
first payment, not each payment's own date. An experiment counts the first payment only.

**A missed payment.** `invoice.payment_failed` while Stripe will retry notes "Payment 3 of 3
(£8.00) failed; Stripe tries again on 2027-01-05" and changes nothing else. On the last try
(no next attempt), or once Stripe marks the subscription `unpaid` while a failed payment is
still owed, the order is paused (`suspended_at`): `courseGrants`, `ownedProducts`,
`memberDownloads` and the download links all skip a paused order, so the course, page and
downloads close. An `unpaid` event that comes late or again after the payment is paid changes
nothing, and the subscription `active` again with nothing owed opens a paused order ("Stripe
has the plan running again with nothing owed"). A download link answers 410 with
"A payment for this order is due, so its downloads are paused…". While Stripe still holds the
subscription (past due or unpaid, where paying resumes it), the buyer is emailed
Stripe's page to pay it (once email is set up), Account → Orders says "Paused: a payment is
due" and the members' home "Payment due", both with **Pay it now** on the order, and Admin →
Store → Orders shows a Paused badge, an alert on the order and the failed payment in its
**Payment plan** card. Paying it (`invoice.paid`) opens everything
again: "What it bought is open again". A paused or stopped plan also counts for nothing in a
bundle's fair upgrade price, and a running one counts what its payments have paid so far, not
the plan's total (`paidForOwned`, `ownedOf` in `bundles.ts`).

**Ending.** The schedule cancels the subscription after the last payment; its
`customer.subscription.deleted` sets `plan_ended_at` and nothing else. A subscription that ends
before the last payment (Stripe gave up, or someone cancelled it in Stripe) stops the plan and
closes what it bought, "The payment plan stopped after 2 of 3 payments", unless the order was
refunded or cancelled already. A plan stopped short stays closed for good. Its failed invoices
are voided at Stripe after the commit (`voidInvoices` in `orders.ts`, `voidInvoice` in
`billing/stripe.ts`, idempotency key `store-plan-void-<invoice>`; one that can't be voided is
logged), so a link already sent can't take money for nothing, and a last failure that arrives
after the stop notes "…The plan had stopped, so no link to pay it was sent" and emails no one.
The plan shows as stopped, with no link to pay. A payment that lands after the stop anyway (an
invoice that couldn't be voided) is recorded, as what was paid, and opens nothing: "Paid after
the plan stopped: 2 of 12 paid, £8.00 this time. Refund it" on the timeline and a "Paid after
the plan stopped" alert on the order (`plan.paidAfterStop`). Only one that pays the plan in full
opens it, as nothing more is owed.

**Refunds.** A refund of everything a plan has paid cancels the payments still to come, and so
does a partial one that takes back what the order bought (a course, a bundle's items); any other
partial one leaves the plan running and what it bought open. Admin → Store → Orders refunds up
to what's been paid, spread over the payments newest first, one Stripe refund each (idempotency
key `<key>-<payment intent>`). A refund of all that's left, or one taking something back, then
cancels the subscription, and the dialog says so ("It also cancels the payment still to come"),
as does Cancel; any other partial one's dialog says the plan carries on. A refund that fails
partway (Stripe made the first payments' parts, then refused or didn't answer) records what
Stripe made as on its way back, "Asked Stripe to refund £10.00: it refunded £8.00, then the rest
failed", before the error goes back saying so ("Stripe refunded £8.00 of the £10.00, which is on
its way back. For the other £2.00: …"). The same refund sent again (the dialog keeps its key)
asks only for what's left, each payment's part under its original key, so a part Stripe made
without answering is answered, not made twice. A Cancel that fails partway records nothing: it
asks for all that's left, so sent again it's the same request until Stripe confirms the parts it
made. `charge.refunded` arrives once per payment: the order's refunded amount is the sum of
its payments' refunds, each capped at what that payment took (`planLedger`). A full refund
takes the lines back and cancels the payments still to come, as for any order. A partial
refund made in Stripe's dashboard counts the same way but leaves the plan running.

**Limits.** Untested against a live Stripe account: the schedule call is written to the SDK's
types and covered by the faked gateway only, as is voiding a stopped plan's invoices. A refund
that failed partway and is sent again asks its failed part under the same key, so where Stripe
saved that refusal it answers the same again: refund the rest in Stripe's dashboard, or close
the dialog and refund it as a new request. The admin's spread over payments
counts a refund still pending against the newest payments first, which is close but not exact.

## Overlays for the store

Part C of PRD 95. The overlay gallery's **Sell in the store** goal has four starters
(`packages/contracts/src/overlay-starters/shop.ts`), none shown on `/cart` or `/checkout/*`:

- **Free delivery bar** (a banner): for visitors whom a rate ships free ("Free delivery reaches
  them"), until they close it.
- **Cart reminder** (a corner): returning visitors with something in their cart, once a visit,
  with a link to `/cart` and how far the cart is from free delivery.
- **Back in stock** (a corner): on a sold-out product's page, an email form whose destination
  is `stock`. Once a visit, and each product asks again.
- **First-order discount** (a modal): visitors who haven't ordered, at most once in 30 days,
  with a Discount code block. It isn't shown until a code is chosen, which publishing warns of
  (`code-unset`).

**The rules** (`overlay-rules.ts`, the builder's "Their shopping" group):

- `cart` (`min` items, up to `overlayRuleLimits.cartItems`) reads the browser's cart count,
  `store-cart-count` (`features/store/cart/hints.ts`), so it costs no request.
- `ordered` and `freeDelivery` are server facts (`overlayServerConditions`), from `GET
  /api/site/visitor`: `ordered` is a paid order (refunded since or not) on their account or,
  with a verified address, a guest order to it (`hasOrdered`). `freeDelivery` is
  `{ amount, currency }` or null (`freeDeliveryTo`): the lowest free-over amount in the zone of
  the proxy's country, or with no country, or one the store doesn't ship to, the highest
  zone's, but only when every zone has one (`freeDeliveryFor`). A store with no zones has
  none. A checkout paid in this browser (`store-ordered`, set by the completion page) counts as
  ordered too, signed in or not.
- `soldOut` is true on `/products/{slug}` when no available variant is in stock
  (`productSoldOut`, `productSlugFromPath`). The site reads the product through
  `productOptions` only for an overlay whose rule needs it (`overlayReadsProduct`), and
  off a product page it's "maybe".

**Free delivery** (`FreeDelivery` in `features/store/blocks/promos.tsx`, settings in
`features/editor/store-promo-blocks.tsx`) has a line for each stage (`freeDeliveryState`):
the offer before anything's in the cart, what's left with a bar while the cart is short of it,
and once it's reached. `{amount}` and `{left}` are its own words. It reads the visitor's
`freeDelivery`, and the cart's subtotal only while the count hint says the cart has items.
With no amount it draws nothing, and an empty line draws nothing at that stage (the cart
reminder leaves the offer empty). In the editors it shows the amount that holds everywhere,
or else the lowest a zone has, or says to set a free-over amount when no rate has one; gallery
cards use `sampleFreeDelivery` (£50.00). In the editors a Discount code names why its code
doesn't work (`discountProblem`).

**Discount code** (`DiscountCode`) shows a code from Store → Discounts, chosen in its
settings, with a Copy button and its terms (`discountTerms`: "15% off orders over £30.00, until
31 December 2026"). The server fills it in: `withDiscountCodes` (`modules/overlays/site.ts`) puts
each block's code's terms on it as `discount` and writes the first code's words into every
layer (`{code}`, `{discount}`, `discountWords`). It leaves out an overlay with a code not
chosen or not usable (`usableDiscounts` in `modules/store/promos.ts`: switched on, not expired,
not used up, in the store's currency, Discount codes on in Settings). The minimum is stated, not checked. So no code
reaches a visitor that the cart would refuse, there's no endpoint that lists codes, and a code
switched off goes from the site within a minute (the page answer's `max-age=60`). In the
editors the block looks its code up in `adminDiscountsOptions` and says when it doesn't work.
Only an overlay offers it: a page's Insert tab and a component leave it out, as nothing would
fill it in there.

**Back in stock** (`createStockAlerts` in `modules/store/promos.ts`, table
`store_stock_alerts`, migration `0114_stock-alerts`): the form destination `stock` saves the
answer's email, lower-cased and once per product, against the product of the page it was
sent from (`submission.context.page`). It's skipped with no email, off a product page ("It
wasn't sent from a product's page") or for a product in stock, and it saves even before email
is set up, which Connect says. `sendFor(productId)` sends when the product can be bought
again. It claims the waiting rows (`sent_at`), sends each the order template's email
(`backInStockEmail`: "Linen shirt is back in stock", with a link to the product, as the
order template's `{{subject}}` and `{{body}}`, so an admin's rewording of Order in Admin → Emails
applies to it too), deletes the row once sent, and frees it again if the send fails. A product's save calls it at once, and the
server's sweep (every 5 minutes, `index.ts`) catches stock that came back any other way (a
cancelled order) and frees claims stuck over an hour. Deleting a subscriber erases their alerts
(`eraseEmail`); deleting a product takes its alerts with it. The product editor's Inventory
card shows the waiting count (`GET /api/admin/store/products/{productId}/stock-alerts`,
`requireAdmin`, a count only).

## Abandoned checkouts

PRD 151. A store checkout that ends unpaid can be won back by an automation: up to two emails
with a link that puts the cart back, and an optional single-use code. Public doc:
`docs/public/73-abandoned-checkouts.md`.

**Consent at checkout.** Every store session asks for Stripe's promotional-email consent
(`promotionsConsent` on `StoreSessionInput`, sent as `consent_collection.promotions: "auto"`,
so Stripe shows its unticked box only where the law needs one), with
`after_expiration.recovery.enabled: true` beside it. Stripe's "Recover abandoned carts" guide
for a full embedded page sets the two together and says the feature needs recovery on, so the
expired session carries `consent.promotions` and the address. Stripe's own recovery URL is never
sent (the resume link is ours), and `allow_promotion_codes` stays off. Stripe refuses consent
on accounts it isn't offered to: it's for a business and customers in the US.
`createStripeStoreCheckout` then opens the same session without either parameter, under the
idempotency key `store-order-<id>-no-consent`, and remembers the mode (payment or subscription)
for the rest of the process, so later sessions don't ask.

What Stripe gives on expiry, and its limits:

- `customer_details.email` is in the expired session only when the buyer gave promotional
  consent. Otherwise the row uses the order's own email (the signed-in buyer's, or the address
  typed before checkout), and with neither there's nobody to match a subscriber to;
- outside the US the box is never shown, so only confirmed subscribers can be asked back;
- Stripe's embedded form (`ui_mode: form`) supports neither consent nor `after_expiration`. The
  store uses `embedded_page`, which supports both.

**Recording.** `checkout.session.expired` in `billing/webhook.ts` calls
`recordAbandonedCheckout` (`store/recovery.ts`) in the same transaction, only when
`storeSession` marked the order `expired` just now. It keeps a row in
`store_abandoned_checkouts` (order id, lower-cased email, `consent`, `created_at`) when all of
these hold. `created_at` is when the row is written (`BillingOptions.now`, the server's clock),
not the event's time: Stripe can deliver an event late or retry it for hours, and a row dated
behind the trigger's cursor (more than its 10-minute overlap) would never start a run.

- the session is expired and unpaid;
- the order is `expired` and came from a cart. An event's ticket form has no cart, so tickets
  are left out. Plan checkouts aren't store sessions;
- no newer order of the same cart replaced it;
- the person may be emailed (`consentOf`): `session.consent.promotions === "opt_in"`
  (`checkout`), or else a `confirmed` row in `subscribers` (`subscriber`). An unticked box
  takes nothing back from a subscriber;
- neither the address nor the same cart has a placed order (`processing`, `paid`,
  `partially_refunded`, `refunded`) made after the abandoned one (`paidSince`).

Orders' times are compared in SQL against the row's own `created_at`: a JS Date drops
Postgres's microseconds, which made an order newer than itself. A replayed event finds the row
(`onConflictDoNothing`).

**The trigger.** `checkout_abandoned` (`{ product: string | null }`, a product slug) is
`fromAbandoned` in `automations/flow-engine.ts`. It's a cursor source over
`store_abandoned_checkouts.created_at` like the others, each row its own entry
(`checkout-abandoned:<orderId>`) with its order's product slugs for the filter. On top of the
usual rules:

- `enrol` starts someone at most once in `recoveryLimits.runDays` (7), across every automation
  with this trigger;
- `unmet` checks `paidSince` first, before every step: someone who bought since leaves ("They've
  bought from the store since");
- its emails always count as marketing: `stopped(email, true, agreed)`, where `agreed` is the
  row's `consent === "checkout"`. So a subscriber who unsubscribes later, or anyone who
  unsubscribes from automation emails, isn't emailed;
- `triggerCantFire` says billing is off without Stripe.

**Each email.** Before sending, `sendEmail` asks `recovery.prepare({ stepRowId, orderId,
percentOff })`. That's `FlowEngineDeps.recovery`, made in `automations/flows.ts` with the store
gateway that `index.ts` passes in. Without it the email is skipped. `prepare`:

- reads the order's top-level lines as they'd come back now (`todayOf`, shared with the resume
  page). It builds the cart rows the link would make and prices them with the cart's own
  `priceRows`, so a line is priced and checked exactly as the cart will:
  - a bundle comes with its picks, read from the order's item rows by `picksOf` in
    `bundles.ts` (shared with a failed payment's put-back). It also gets the cart's bundle
    checks, so one with an item gone or sold out is left out;
  - an order bump is at its bump price while the same product is still the offering line's
    bump, and left out ("No longer offered with this order") once it isn't;
  - otherwise each line is gone, sold out, fewer left, or needs its picks again;
- formats prices in the store's currency now (`readStoreSettings().currency`). "The price has
  changed" is said only when the order was in that same currency;
- skips the email when there are no lines, or nothing can be bought;
- makes one `store_recovery_links` row per step row, with a random id and `expires_at` 30 days
  on (`recoveryLimits.linkDays`). `step_row_id` is unique, so a retry finds the same link and
  code;
- with `step.discount`, `codeFor` makes a store discount `recovery-<stepRowId>`: code
  `COMEBACK-` plus 8 characters of an HMAC of the step row, `percentOff`, `maxRedemptions: 1`,
  expiring with the link. Its Stripe coupon comes from the gateway's `createDiscount`
  (idempotency key `store-coupon-<id>`). With codes off in Settings, or no Stripe, it goes
  without, and the step's detail says why.

The email gets two values. `{{url}}` is the link (`/checkout/resume/<linkId>.<HMAC>`,
`resumeToken`). The message block is `checkoutRecoveryMessage` in
`packages/contracts/src/store-recovery.ts`: inline Markdown with the lines at today's prices,
what's left out, the total and the code sentence. See [Email](email) for how the canvas draws
them.

**The resume link.** `recovery-routes.ts`, public, `Cache-Control: private, no-store`:

- `GET /api/store/checkout/resume/{token}` reads only (mail scanners open links):
  `{ status: "ready", currency, lines, code, expiresAt }` with each line's price today or null
  and its note, or `used`, `expired`, `missing` or `bought`. `bought` means `paidSince` found a
  placed order by the kept address (or the order's) or from the same cart since the abandoned
  one. A token whose HMAC doesn't match never touches the database.
- `POST` answers `bought` (410) first, and leaves the link and its code untouched. Otherwise it
  takes the link with one `update … set used_at where used_at is null and expires_at > now
  returning`, so two clicks can't both fill a cart (410 used or expired, 404 not ours). Then
  `Checkout.restart(owner, lines, { id, code })` fills the visitor's cart:
  - each line goes in as a shopper would add it (`cart.add`, a bundle with its picks), up to
    the quantity it had, and a line already in the cart isn't doubled;
  - a 4xx leaves the line out with a notice;
  - a bump line is ticked again (`cart.bump`) only when the cart's bump on offer is that same
    variant. Otherwise it's left out with a notice;
  - the code is applied, and `store_carts.recovery_link_id` is set.

  A failure gives the link back (`release`). The answer is `{ notices }`, and the cart cookie
  is set as for any cart (`cartOwnerOf` and `rememberCart`, now exported from
  `checkout-routes.ts`).

The page is `features/store/cart/resume-page.tsx` at `/checkout/resume/$token`. It shows the
lines with "Subtotal today" and the code, then **Return to your cart**, which goes on to
`/checkout`, or shows the notices first when something was left out. A used, expired or
unknown link says which, and so does one for someone who has ordered since. A bundle comes
back with the buyer's picks. A pick that's no longer sold waits in the cart to be chosen again
before checkout, as when the bundle is first added.

**Recovered.** `Checkout.start` copies the cart's `recovery_link_id` to the order it makes,
unless a placed order already carries that link: a link recovers one paid order, and the cart
keeps it only for a retried checkout. `GET /api/admin/store/orders` adds `recovery` on page 1
(`recovery.summary()`):

- `abandoned`: distinct carts with an `expired` order closed in the last 30 days and no later
  placed order;
- `askable`: rows recorded in 30 days;
- `recovered` and `revenue`: placed orders with a link, paid in 30 days, total less refunds,
  by currency;
- `recent`: the 5 newest recorded rows, each with `recovered`.

The route masks `recent` emails for a read-only account (`orderRecoveryShown` in
`privacy.ts`). `GET /api/admin/store/orders/{id}` adds `recovered: { fromOrder, sentAt, code }`
(`recoveredOf`). Orders shows them above the list (`RecoveryStrip` in `admin/orders.tsx`,
hidden while searching or filtering), and the order's Payment card says "From abandoned
checkout #…".

**Storage** (migration `0169_checkout-recovery.sql`):

- `store_abandoned_checkouts`: cascades with its order, indexed on `created_at` and
  `lower(email)`;
- `store_recovery_links`: cascades with its order, `discount_id` set null;
- `store_carts.recovery_link_id` and `store_orders.recovery_link_id`: set null, with a partial
  index where not null.

## Where it lives

- `packages/contracts/src/store.ts`: `storeLimits`, statuses, kinds, sorts, `storeCurrencies`,
  `storePageSlugs`, `isStorePageSlug`, `storeAddress`, `productPath`, `categoryPath`, money
  (`moneySchema`, `storeLocale`, `formatPrice`, `moneyInput`, `parseMoney`), the product and
  variant schemas, `variantCombinations`, `combinationCount`, `normaliseVariants`,
  `mergeVariants`, `productSummary`, `variantPrice`, `variantCompareAt`,
  `variantInStock`, `priceRange`, `activationIssues`, `activationMessage`, categories, settings,
  the public shapes (`PublicProduct`, `ProductSummary`, `PublicCategory`, `SiteStore`), the list
  query and option filter, `storeTrail`, `productStructuredData`, `storeStructuredData`,
  `storeHead` and `plainText`.
- `packages/contracts/src/site-template/pages/store.ts`: the Product and Category pages, added
  to the template in `site-template/inner.ts`.
- `packages/contracts/src/site-template/store.ts`: the sample store (`templateStore`,
  `sampleIdPrefix`, `storeImages`, `storeArt`, `fitForBusinessChapters`). Its art is in
  `apps/web/public/site/store/`.
- `packages/contracts/src/site.ts` (`siteBlockNames`, `reservedPaths`), `pages.ts`
  (`pageHasAddress`, `sitePageSchema.store`), `site-search.ts` (`siteSearchKinds`) and
  `audit.ts` (the `store.*` actions and targets).
- `packages/contracts/src/store-checkout.ts`: `cartLimits`, `cartPath`, `checkoutPath`, the
  cart, checkout, order and discount schemas, `cartReady`, `orderStatuses` and
  `checkoutPreviewLabel`. The checkout
  settings (shipping zones, `unshippableCountries`, `taxMode`) are in `store.ts` with the rest
  of `storeSettingsSchema`.
- `packages/db/src/schema/store.ts`, `packages/db/drizzle/0067_store.sql`,
  `0071_store-checkout.sql`, `0082_store-checkout-preview.sql` and `0084_store-bundles.sql`.
- Designs (PRD 156, part A2): `packages/contracts/src/designs.ts` (`designSources`,
  `designSourceOf`, the list, choice and made schemas, `productDesignListSchema`,
  `categoryDesignListSchema`); migration `0178_item-designs.sql`;
  `apps/server/src/modules/pages/designs.ts` (`createDesigns`, every source's) and
  `design-routes.ts` (`designRoutes`); `modules/store/designs.ts` (`createStoreDesigns`);
  `agent-tools/item-design-tools.ts`; `apps/web/src/features/designs/` (the Designs tab, the
  Page design card, `DesignKind`) and `features/store/admin/designs.tsx`.
- `apps/server/src/modules/store/service.ts`: `createStore` (settings, overview, adding the
  pages, products, variants, categories, the pages API's `page` and `hidden`, the public
  lists, `catalogue` and `livePages` for the sources).
- `apps/server/src/modules/store/routes.ts`: `storeRoutes` (admin and public), `storePages`
  (the pages API hook), `storeOpens` (the renderer's hook).
- `apps/server/src/modules/store/sources.ts`: `storeSources`.
- `apps/server/src/modules/store/samples.ts`: `createStoreSamples` (install, untouched,
  remove, `addMissing`, `addOffers`, the patch's line), `sampleState` and `untouchedSamples`. The site patch's `store` hook is in
  `site-patch.ts` and `modules/pages/template-patch.ts`; `scripts/site-reset.ts` adds them too.
- `packages/contracts/src/store-orders.ts` (part C): `orderLimits`, `orderFilters`,
  `orderStages`, `orderStage`, `orderActions`, `orderActionRules`, the admin and account order
  schemas, the fulfil, cancel, refund and note inputs, `orderChangeSchema`, `storeDownloadPath`
  and `storeFunnelSchema`.
- `apps/server/src/modules/store/order-admin.ts` (`createOrderAdmin`: the list, an order,
  fulfil, cancel, refund, notes, the buyer's orders, downloads and the agents' summary),
  `order-routes.ts`, `downloads.ts` (the signed links), `order-emails.ts` (shipped, refunded,
  the confirmation's downloads) and `timeline.ts` (`recordOrderEvent`);
  `analytics/store-funnel.ts`; `agent-tools/store-tools.ts`; `demo/sample-orders.ts`.
- Bundles (part D1): `packages/contracts/src/store.ts` (`productKinds`, `bundleItemInputSchema`,
  the admin, public and candidate bundle schemas, `bundleVariantFor`, `bundleSeparately`,
  `bundleSaving`, `bundleReady`), `store-checkout.ts` (`bundleChoicesSchema`, the `choose`
  issue, `cartBundleItemSchema`) and `store-orders.ts` (`orderGrantKinds`, `orderIncludedSchema`,
  `adminOrderGrantSchema`, the refund's `revoke`, `bundleOwnedSchema`, the funnel's `bundles`);
  `apps/server/src/modules/store/bundles.ts` (loading, picks, stock, the editor's save, the
  search, `bundlesHolding`, `bundleResults`, `ownedOf`, `revokeGrants`), with the hook-in points
  in `service.ts`, `cart.ts`, `checkout.ts`, `orders.ts` and `order-admin.ts`;
  `courses/service.ts` (`courseGrants` reading order lines, `courseOrderGrants`), wired in
  `index.ts`; `features/store/blocks/bundle.tsx`, `admin/bundle-items.tsx`, `cart/lines.tsx`.
- Courses sold alone (PRD 99, part C1): `packages/contracts/src/store.ts` (the `course` kind,
  `productCourseSchema`, the admin and public course sale schemas, `courseSaleInputSchema`);
  migration `0088_store-course-products.sql`; `apps/server/src/modules/store/course-sales.ts`
  (`createCourseSales`, `productCourse`, `courseSaleOf`), with the hook-in points in
  `service.ts`, `bundles.ts` (`grantLine`), `checkout.ts`, `orders.ts` and `order-admin.ts`;
  `modules/affiliates/commissions.ts` (`courseSaleHooks`), wired after the order writer in
  `app.ts` and `index.ts`; `features/courses/admin/sale.tsx`, `features/courses/buy.tsx` and
  the product page's `blocks/product-details.tsx`.
- Payment plans (PRD 126): `packages/contracts/src/store.ts` (`instalmentPlanSchema`,
  `instalmentKinds`, `instalmentTotal`, `instalmentProblem`), `store-checkout.ts`
  (`cartInstalmentsSchema`, `orderPlanSchema`, `orderPlanState`, `orderPlanProgress`) and
  `store-orders.ts` (`adminInstalmentSchema`, the `plan` event); migration
  `0137_payment-plans.sql`; `apps/server/src/modules/store/instalments.ts` (`productPlan`,
  `planOnSale`, `cartPlan`), `plan-orders.ts` (totals, `planLedger`, the paused email) and the
  listeners in `orders.ts`, with the hook-in points in `cart.ts` (`planIn`), `checkout.ts`,
  `order-admin.ts` and `course-sales.ts` (`planSaleOf`); `billing/webhook.ts` (`planOrderOf`),
  `billing/service.ts` (`endStorePlan`) and `billing/stripe.ts` (`endSubscriptionAfter`);
  `features/store/cart/lines.tsx` (`CartInstalments`, `InstalmentRows`), the product page,
  `features/courses/buy.tsx`, `features/account/orders.tsx`, `features/members/orders.tsx`
  and the admin's `product.tsx`, `orders.tsx` and `order.tsx`.
- Pages sold once and "Bought a product" locks (PRD 94, part C): `packages/contracts/src/store.ts`
  (the `page` kind, `accountKinds`, `productPageSchema`) and `paywalls.ts` (the products rule,
  `pageUnlockInputSchema`, `lockOfferSchema`); migration `0103_store-page-unlock.sql`;
  `apps/server/src/modules/store/owned.ts` (`ownedProducts`), `page-sales.ts` (`sellPage`,
  `stopSellingPage`, `soldCounts`, `productPage`) and `lockOffers` in `service.ts`, with the
  hook-in points in `cart.ts` (`livePages`, `liveOnly`), `checkout.ts`, `orders.ts`
  (`grantLinks`), `order-admin.ts` and `bundles.ts`; `modules/paywalls/service.ts`
  (`setPageUnlock`, `pageUnlock`); `features/site/paywall/offers.tsx` and
  `features/store/cart/paywall-return.ts`.
- Order bumps (PRD 126, part A1): `packages/contracts/src/store.ts` (`bumpKinds`, `isBumpKind`,
  `bumpDefaultText`, `bumpPriceProblem`, `bumpInputSchema`, `adminBumpSchema`,
  `bumpCandidatesSchema`) and `store-checkout.ts` (`cartBumpSchema`, `cartBumpToggleSchema`, the
  lines' `bump`); migration `0134_order-bump.sql`; `apps/server/src/modules/store/bumps.ts` (`bumpColumns`, `adminBumpOf`,
  `bumpCandidates`, `bumpOffer`, `bumpLineIn`), with the hook-in points in `cart.ts`
  (`priceBump`, `settleBumps`, `bump`), `checkout.ts`, `service.ts`, `routes.ts`, `checkout-routes.ts` and
  `orders.ts`; `features/store/admin/bump.tsx` and `CheckoutBump` in `cart/lines.tsx`.
- `apps/server/src/modules/store/cart.ts`, `checkout.ts`, `orders.ts` and `checkout-routes.ts`
  (the cart, checkout, order and discount routes and the `store_cart` cookie);
  `billing/stripe.ts` (`createStripeStoreCheckout`), `billing/webhook.ts` and `billing/hooks.ts`
  (handing store sessions and charges to the order writer); `experiments/service.ts`
  (`creditOrder`, `refundOrder`); `setup/service.ts` (the "Store checkout" step);
  `auth/email.ts` (the `order` template).
- Invoices (PRD 147 part C3): `packages/db/drizzle/0173_store-invoices.sql` (`store_invoices`,
  the order's buyer columns, the seller's settings), the invoice's schemas in
  `packages/contracts/src/store-orders.ts`,
  `apps/server/src/modules/store/invoices.ts`, `invoice-routes.ts`, `checkout-visitor.ts` (the
  attribution and visit both checkouts keep), `apps/web/src/features/store/invoice-page.tsx`,
  `admin/invoice-settings.tsx`, `admin/order-invoice.tsx`; tested in
  `apps/server/tests/integration/store-invoices.test.ts`.
- `apps/server/src/app.ts` and `routes/index.ts`: wiring. `modules/pages/routes.ts`: the
  `store` hook. `pages/service.ts`: the delete guard, `address()` keeping pages made at store
  addresses first, and `installTemplate({ only })`. `media/service.ts`: the product's images in
  the page's media, and products, variants and categories in "Used on", so an image one uses
  can't be deleted (409) and the media details link to its editor. `audit/actions.ts` and `audit/service.ts`: the rules and the target
  labels. `analytics/metrics.ts`: `/products` and `/shop` as content.
- `apps/web/src/features/store/admin/`: `products.tsx` (the list, `?q=`, `?status=`,
  `?page=`), `product.tsx` (the editor; ⌘S saves, leaving with changes asks), `media.tsx`,
  `variants.tsx` (options, the variant table, setting several at once), `categories.tsx`,
  `settings.tsx`, `checkout-settings.tsx` (shipping zones, tax, codes, phone), `discounts.tsx`,
  `shared.tsx` (tabs, the missing-pages and shadowing-pages notes, `SampleBadge`,
  `SamplesNotice`, `MoneyInput`, `GroupField`, `TagInput` with renaming in place).
- `apps/web/src/features/store/cart/`: the cart, checkout and order pages, the drawer, the
  header's cart button and the checkout preview (`preview.tsx`, `preview-label.tsx`; see
  Checkout above).
- `apps/web/tests/demos/store-recipe.ts`: the store's demo clip (`storeRecipe`), from the shop
  to checkout's preview; `scripts/demos-stage.ts` adds the sample products it shows.
- `apps/web/src/features/store/admin/orders.tsx`, `order.tsx`, `features/store/order-queries.ts`,
  `features/account/orders.tsx` and `features/admin/store-report.tsx` (see Orders above).
- `apps/web/src/features/store/blocks/`: the four blocks, `purchase.tsx` (Add to cart, Buy now),
  `summary.ts`, `shared.tsx`, `sample.ts` and `index.ts`; the overlay blocks Free delivery and
  Discount code in `promos.tsx` and `promos.css`.
- Overlays for the store (PRD 95, part C): `packages/contracts/src/store-promos.ts`
  (`freeDeliveryFor`, `freeDeliveryState`, `freeDeliveryDefaults`, `discountCodeDefaults`,
  `discountTerms`, `discountWords`, `discountCodesIn`, `hasUnchosenDiscountCode`,
  `productSlugFromPath`, `productSoldOut`, `stockAlertCountSchema`),
  `overlay-starters/shop.ts`, the `cart`, `ordered`, `soldOut` and `freeDelivery` conditions in
  `overlay-rules.ts` and `overlay-verdict.ts` (`overlayReadsProduct`), and the `stock`
  destination in `form-destinations.ts`; `store_stock_alerts` in `packages/db/src/schema/store.ts`;
  `apps/server/src/modules/store/promos.ts` (`hasOrdered`, `freeDeliveryTo`, `usableDiscounts`,
  `createStockAlerts`, `backInStockEmail`), `withDiscountCodes` in `modules/overlays/site.ts`,
  the sweep in `index.ts`; `features/store/cart/hints.ts` (`readCartHint`, `orderedHere`),
  `pageSoldOut` in `features/site/overlays/facts.ts`, `features/editor/store-promo-blocks.tsx`
  and `StockAlertCount` in `features/store/admin/product.tsx`.
- Abandoned checkouts (PRD 151): `packages/contracts/src/store-recovery.ts` (`recoveryLimits`,
  `checkoutRecoveryMessage`, `checkoutEmailSlots`, the starter's designs, the resume and
  Recovered schemas); `apps/server/src/modules/store/recovery.ts` (`recordAbandonedCheckout`,
  `paidSince`, `resumeToken`, `createRecovery`) and `recovery-routes.ts`; `restart` in
  `checkout.ts`; `orderRecoveryShown` in `privacy.ts`; `store_abandoned_checkouts` and
  `store_recovery_links` in `packages/db/src/schema/store.ts`; the trigger in
  `automations/flow-engine.ts` (`fromAbandoned`); `features/store/cart/resume-page.tsx`,
  `RecoveryStrip` in `features/store/admin/orders.tsx` and the Recovered row in `order.tsx`.
- `apps/web/src/features/store/queries.ts` (public and admin query options, `prefetchStore`,
  `gridQuery`), `search.ts`, `pick-field.tsx` and `store.css`.
- `apps/web/src/app/router.tsx` (`/admin/store`, `/admin/store/categories`, `/admin/store/designs`,
  `/admin/store/discounts`, `/admin/store/settings`, `/admin/store/products/$productId`,
  `/admin/store/orders`, `/admin/store/orders/$orderId`, `/cart`, `/checkout`,
  `/checkout/complete`, `/checkout/resume/$token`) and `features/admin/nav.ts`.
- `apps/web/src/features/site/head.ts`, `registry.ts`, `queries.ts`, `page.tsx`,
  `live-editor.tsx`, `kit/editable.tsx`, `kit/fields.tsx`; `features/editor/blocks.tsx` (the
  Store group); `features/admin/pages.tsx` (the badge).

## Change it

### Add a field to products

1. Add the column to `store_products` (or `store_variants`) in `packages/db/src/schema/store.ts`
   and generate a migration with `pnpm db:generate`. Never hand-merge the journal.
2. Add it to `productInputSchema` (or `productVariantInputSchema`) and `adminProductSchema` in
   the contracts, and to `publicProductSchema` if visitors see it.
3. Read and write it in `createStore` (`saveProduct`, `findProduct`, `publicProduct`).
4. Add it to the editor in `admin/product.tsx` (or the variant table) and, if shown, to the
   block that shows it.
5. Cover it in `tests/integration/store.test.ts`.

### Add a checkout setting

1. Add the column to `store_settings` and generate a migration (`pnpm db:generate`).
2. Add it to `storeSettingsSchema` and `storeSettingsDefaults` in the contracts.
3. Pass it to Stripe in `checkout.ts` (`start`) and `createStripeStoreCheckout`.
4. Add it to `admin/checkout-settings.tsx` (its `Draft` and `draftOf`).
5. Cover it in `tests/integration/store-checkout.test.ts` against the faked Stripe gateway.

### Handle another Stripe event for orders

1. Add the event to the store branch of `billing/webhook.ts` and hand it to the order writer
   through a listener in `billing/hooks.ts`.
2. Change the order in `orders.ts`, inside the webhook's transaction, and keep it idempotent: a
   replay must change nothing.
3. Add a fixture under `tests/fixtures/stripe/` and send it signed in the integration test.
4. Add the event to the endpoint's list in [Billing](billing) and [New business](new-business).

### Add something an admin does with an order

1. Add its input schema and rule to `store-orders.ts`, and to `orderActions` if it depends on
   the order's stage.
2. Do it in `createOrderAdmin` inside `committed()`, with the order locked (`for("update")`),
   and add a timeline entry with `recordOrderEvent`. Never write the payment's status or
   amounts: ask Stripe and let the webhook mark it.
3. Add the route to `order-routes.ts` (it's behind `requireAdmin` already) and an audit rule in
   `audit/actions.ts` with its action in the contracts.
4. Add the button and dialog to `admin/order.tsx` through `useOrderChange`.
5. Cover it in `tests/integration/store-orders.test.ts`, with Stripe faked.

### Add a block to the store

1. Build it in `features/store/blocks/` with `defineBlock`, reading the page's product or
   category from `useSite().store`.
2. Add its name to `siteBlockNames` and `storeBlockNames` (`blocks/index.ts`), and its default
   props to `registry.ts` if it needs any.
3. Prefetch anything it shows in `prefetchStore`, so the server's first response has it.
4. Run `pnpm --filter @repo/server site:versions`: the home page counts the blocks.

## Rules

- Money is an integer in minor units everywhere: in the database, the API and the props. Show
  it only through `formatPrice`, which is pinned to `storeLocale`; never format a price in the
  browser's locale, or hydration breaks.
- A save never silently overwrites another: editors send `baseUpdatedAt`, and the server
  answers 409 `CONFLICT` when the row changed since.
- A product is never active without a price for every combination offered and a cover image.
  The server checks this, not only the editor.
- Visitors never see a draft or archived product, or a draft category: 404, not an empty page.
  A preview is `private, no-store` and `noindex`.
- Admin routes check the role on the server (`requireAdmin`); viewers read, writes need an
  admin with a passkey step-up, and every write is audited.
- No dead buttons. Buying mounts through `ProductPurchase` only, and only while checkout or
  its preview is on. The preview's one inert control, Pay, says "Preview only" and why.
- The preview never pretends a payment happened: it's labelled on the product, the drawer,
  `/cart` and `/checkout`, never calls `POST /api/store/checkout`, and never makes an order,
  a payment, a customer or a stock hold. Only an admin is told which settings Stripe needs.
- The server is the only judge of price and stock: the browser sends a variant and a quantity,
  never a price.
- A store discount is a bare coupon, never a promotion code, and the store's checkout takes
  only the coupon of the code the server checked: never `allow_promotion_codes` on a store
  session.
- Stripe's webhook is the only writer of an order's payment state. Checkout makes it pending;
  nothing else marks it paid, failed, expired or refunded.
- A cancel claims the order with a guarded update before it asks Stripe, and undoes the claim
  if Stripe refuses or doesn't answer; never call Stripe before the order is claimed.
- When Stripe doesn't answer, say it isn't known whether it refunded; "nothing was refunded" is
  only for a refusal.
- An admin's refund or cancel asks Stripe and notes the request; only `charge.refunded`
  through the order writer changes the order's status and amounts. Ask Stripe before changing
  anything here, so a refusal leaves the order as it was, and always with an idempotency key.
- A download link is checked with `timingSafeEqual` and the order is read again on every
  download; never serve a file by its media address to a buyer, and never put the file's address
  in an email or the account page.
- Account → Orders answers only the caller's own orders, by the session's user id; never take a
  user id from the request.
- No agent tool refunds, cancels, fulfils or publishes, and none sees who bought what.
- Tests never call Stripe: the server tests use a faked gateway and signed fixtures, the
  browser tests a fake Stripe.js.
- The cart is found by its signed cookie or the account; never trust a cart id the browser
  sends.
- The system pages keep their slugs (`store/product`, `store/category`); the template and the
  site patch own them. Regenerate `template-versions.json` with `site:versions`, never by hand.
- Samples go only into a store with no products and no categories, and only once. Removing
  them deletes only untouched rows with a `sample_` id, never anything an admin made or
  changed, and is audited.
- A bundle's "If bought separately" is worked out from its items' current prices, never typed
  or stored, and shown only when it's more than the bundle's price.
- A bundle grants only on Stripe's paid webhook, and only `revokeGrants` takes a grant back,
  once per line. Its items' stock goes back only on a cancel, as for any line. A course opens from the order's
  line, so taking it back never touches access from another source; never delete an enrolment
  to close a bundle's course.
- A bundle never holds a bundle, and a product in a bundle never becomes one; the server checks
  on every save, not only the editor.
- A bundle never touches billing's plans, entitlements or subscriptions (part D2 adds plan
  items).
- An order bump is a download or a course with one variant, never free, never the product
  itself; the server checks on every save. It's priced by `priceRows` like every line, so the
  browser never sends its price, and it's paid in the same session as the order.
- A payment plan is Stripe's subscription and schedule, never a timer of ours: only the
  webhook records a payment, pauses or opens an order, and ends a plan. A plan's subscription
  and invoices never reach a workspace's billing.
- A paused order opens nothing: every read of what an order grants checks `suspended_at`.

## Check it

```sh
pnpm --filter @repo/server exec tsx --test tests/unit/store.test.ts tests/unit/store-stripe.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/store.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/site-patch.test.ts
pnpm --filter @repo/web exec vitest run tests/ssr-store.test.tsx
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/store-checkout.test.ts tests/integration/store-checkout-preview.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/store-order-bumps.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/store-admin.spec.ts tests/e2e/store-blocks.spec.ts tests/e2e/store-checkout.spec.ts tests/e2e/hydration.spec.ts tests/e2e/page-folders.spec.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/media.test.ts
pnpm --filter @repo/server exec tsx --test tests/unit/store-samples.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/store-samples.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/store-samples.spec.ts
pnpm --filter @repo/server exec tsx --test tests/unit/store-orders.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/store-orders.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/store-orders.spec.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/store-bundles.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/store-bundles.spec.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/store-payment-plans.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/store-payment-plans.spec.ts
pnpm --filter @repo/server exec tsx --test tests/unit/store-recovery.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/store-recovery.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/store-recovery.spec.ts
```

- `apps/server/tests/unit/store.test.ts`: a variant per combination in order; ids, SKUs, prices
  and stock kept as values come and go, and by `mergeVariants` when the options change without
  every variant sent; repeated options and too many variants refused, and 8 options of 30
  values refused in milliseconds; options in another order kept by name, new names in place
  kept by position; every currency's price in the pinned locale with its narrow symbol;
  typed amounts, with the comma rules ("12,50", "1.250,50", "1,250.50", "1 250", "12.5"
  accepted; "1,250", "12,500" and "1.250" refused in every currency with both readings; "1,2,3"),
  and every kind of minus or bracket refused; activation's issues and sentence; prices and
  stock reading through to the product; store addresses; the Product and BreadcrumbList data
  and the head.
- `apps/server/tests/integration/store.test.ts`: 401 signed out and 403 for members on every
  admin route, viewers read but can't write; adding the pages; settings audited and a bad
  currency refused; products created, a taken address refused, activation refused with what's
  missing, options making variants with ids kept, search by SKU; a save from an older copy
  refused with `CONFLICT`; options added, a value renamed, one taken out and the options
  reordered keeping the right variants; 8 options of 30 values a fast 400; categories one level deep (under itself, under a
  child, with children under it all refused), a stale category save refused, only changed
  links written (row versions kept), a product joining or a category taking one out refusing
  the other side's stale save, `category-order` refusing anything but one level's whole list;
  pages made at `/shop`, `/shop/<slug>` and `/products/<slug>` first answering there, listed in
  the overview, leaving the sitemap and search, and no new page at such an address; a copy of
  one landing at the top level; the `/shop` folder's password set and removed, the folder renamed
  to `/old-shop-…` with its password and no redirect left behind, and not renamed back; the pages API on an active product (200, `public, max-age=60`,
  its variants and categories), a draft, an archived and a missing one (404), an admin's
  preview (`private, no-store`, `noindex`) and a member's 404; the shop and category pages;
  the structured data; the sitemap and site search (by title and SKU) without drafts; deleting
  a category refusing a product editor's and a subcategory's stale save with `CONFLICT` (and a
  save naming it without a copy with a plain 400), deleting a product refusing its category's
  stale save; deletes and their audit entries.
- `apps/server/tests/integration/store-checkout.test.ts`: checkout off without Stripe's keys;
  a visitor's cart (capped at what's left, a forged cookie a new cart, a draft refused, a price
  rise shown); checkout holding stock from another visitor, Stripe failing holding nothing,
  opening again letting the first hold go; the webhook (an expired session, a paid one taking
  stock, emptying the cart and sending one email, a replay changing nothing); the completion
  page; refunds; a bank debit processing (taking its items out of the cart) then failing; a
  visitor's cart joining the account's with its open checkout, which the next one ends; a
  digital item needing no country; revenue tests booked and taken back; a lost chargeback then
  a refund of the rest adding up to the total; two checkouts of one cart (the first paid before
  the second could end it is a 409 that keeps the hold, and one superseded while Stripe made its
  session is a 409 that ends it); a product deleted with a cart and an open order that have it
  (the cart drops it, the order is paid, shown and refunded from its copy); discount codes made,
  refused when taken and switched off (a bare coupon with no promotion code, and an old
  discount's promotion code switched off at Stripe on its next save); codes in the cart (an
  affiliate code, a switched-off, an expired and a too-small one refused with why, one
  applied with its amount and handed to the session as its coupon with each line's own name,
  codes switched off leaving it out with a notice, one used up once paid); a refund before the payment ending refunded; an order paid for more than was left marked
  oversold with a warning; checkout's variants locked when its lines are read; an admin's
  stock change after a sale applied as a change, and an unchanged figure written over
  nothing; a failed bank debit putting its items back; the 503 naming no settings; orders
  keeping their items when products go.
- `apps/server/tests/integration/store-checkout-preview.test.ts`: without Stripe's keys, the
  preview on by default; `missing` only for an admin, never a viewer, a member or a visitor,
  and `private, no-store` for each; the cart working (capped at what's left with a notice, a
  quantity changed, sold out refused with 409); `POST /api/store/checkout` a 503 with no order,
  item or stock change; half-set Stripe (secret and webhook, no publishable key) still the
  preview, `missing` naming only `STRIPE_PUBLISHABLE_KEY`, and the 503 making no call to a
  counting fake Stripe; the setting 401 signed out, 403 for a viewer and a member, an admin's
  save audited with `checkoutPreview`, and a save without it keeping it; switched off, the
  cart and checkout's info saying so and still no order.
- `apps/server/tests/integration/setup.test.ts` (the store's part): the "Store checkout" step's
  two details (preview on, preview off), its settings named for an admin, and a viewer's
  Setup naming no `STRIPE_` setting.
- `apps/server/tests/unit/store-stripe.test.ts`: against a fake Stripe client, a store
  discount makes a coupon (with its cap) and no promotion code; an old promotion code is
  switched off; store sessions name each line with its own name, options and image, never set
  `allow_promotion_codes`, and send only the coupon they're given.
- `apps/server/tests/integration/site-patch.test.ts`: a site at the previous point gets both
  store pages, published, and nothing else; a site that skipped them gets them as later pages.
- `apps/web/tests/ssr-store.test.tsx`: the real render bundle on a product page (heading,
  prices, tax note, breadcrumbs, radio groups with sold-out and missing combinations, no buy
  buttons or quantity while checkout and its preview are off, the quantity without the buttons
  when the server didn't say how buying works, Add to cart and Buy now with the preview's label
  in the preview, Add to cart and Buy now while it's on, title, Product and
  BreadcrumbList data, canonical), a 404, a draft preview with `noindex`, and a category page.
- `apps/web/tests/e2e/store-admin.spec.ts`: the products list's search and status in the URL,
  creating a product with a taken address, the editor (activation, images by keyboard, options
  and variants, setting several, stock, a bad amount, leaving with changes, the saved body),
  categories (reordering one level, a new one), renaming a value in place and taking one out,
  a stale product save and a stale category save with Reload, the category dialog from
  `?category=`, the shadowing-pages note, settings, checkout settings (a zone with its rates,
  Stripe Tax, codes, the preview's switch greyed out while Stripe is connected; without
  Stripe, the preview on until it's switched off), discount codes (a taken code, a new one,
  switching one off), a viewer's
  read-only view and the missing pages note, on desktop and at 375px.
- `apps/web/tests/e2e/store-checkout.spec.ts`: Add to cart opening the drawer with the header's
  count and the quantity stopping at what's left; a sold-out combination; Buy now to checkout;
  no buttons while checkout is off; the cart page's sold-out item and Update cart; a discount
  code refused with why, then applied, shown at checkout and removed there (opening a fresh
  form); an empty cart; checkout's country step, a payment that can't start, then Stripe's form (faked); a
  checkout that fails to load and Try again; the order page waiting, then thanking the buyer;
  the preview (the product's stepper and label, the drawer, `/cart`, Buy now, checkout's
  disabled form and its accessible names, focus on the heading, Tab reaching Pay, which reads
  "Preview only", the label as each button's description, and never a `POST
  /api/store/checkout` or Stripe.js); an admin's Connect Stripe, over a cart and over an empty
  one; the preview switched off hiding buying; at 390px and 360px, no side scroll and 44px
  targets on the product (stepper, Add to cart, Buy now), the drawer and checkout; on desktop
  and at 375px.
- `apps/server/tests/integration/media.test.ts`: an image in a product's gallery, its share
  image, a variant's image or a category's image can't be deleted (409), and "Used on" links
  to the product's or category's editor.
- `apps/web/tests/e2e/hydration.spec.ts`: a product page, a category page and `/shop` hydrate
  the server's HTML, also in a browser set to German (`locale: "de-DE"`), and a product page in
  the checkout preview hydrates with Add to cart, Buy now and the label already in the server's
  HTML. The harness now also
  catches the errors React hands to `window.reportError`, which Vite's dev client swallowed,
  and waits for blocks loaded on demand to hydrate.
- `apps/web/tests/e2e/store-blocks.spec.ts`: a product page (prices, options by keyboard with
  the variant in the URL, sold-out and missing combinations, the gallery by keyboard and swipe,
  zoom and focus back, quantity, the related grid) and a category page (Load more, filters and
  sort in the URL, Clear filters), with no side scroll at 375px.
- `apps/server/tests/unit/store-samples.test.ts`: the catalogue (twelve products in five
  categories, each valid against the schemas); every image on disk, a WebP under 200 KB with
  alt text; the states (Fit for Business first in Guides, a compare-at price, sold out, low
  stock, a draft); copy with no ratings, reviews or sales counts; what counts as an edit (a
  title, new stock, a product taken out of a category or put in another, a category's order)
  and what it takes with it (the categories holding it, a parent kept), and what doesn't (a
  sample or a parent deleted); the patch's line, with a sentence for a plan or a bump given or
  left; the two samples that show PRD 126 (a plan of three payments that add up to the price, a
  bump on a one-variant download for less than its own price, in no bundle); and `sampleState`:
  a sample from before its plan or bump is one as it was added, an edit or the audit log saying
  it has had them makes it the admin's, and the bump product deleted isn't an edit.
- `apps/server/tests/integration/store-samples.test.ts` (makes its own database): none added
  to a store with a product or a category; the dry run's line, writing nothing; installing the
  template adds them as the admin, Fit for Business first in Guides; again, or the site patch,
  adds nothing; badged in Admin → Store; a sample saved unchanged stays one, a changed one is
  the admin's with the categories holding it; removal 401 signed out and 403 for members and
  viewers, then the counts removed and kept, one `store.samples_removed` entry with them, the
  edited hardback kept in its categories without the badge; removing again removes nothing,
  and an emptied store never gets them back; the sample bundle from the site patch on sale
  when what it holds is untouched, and a draft when a guide or the course was edited. Then, on
  two more databases without Stripe's keys: a new store's samples come with the plan and the
  bump, listed in the audit entry, with nothing for the patch to give, the plan on the
  product's page and in the cart and the bump in a cart whose checkout is the preview, and a
  plan an admin takes off stays off; and a store that had the samples before gets both from the
  site patch (the dry run writing nothing, the apply changing only those columns and
  `updated_at`, one audit entry each), never on an edited product, one with a bump of the
  admin's own, one out of its category, or one whose bump product was edited or deleted, not
  once the samples were removed, and a second run changes nothing.
- `apps/web/tests/e2e/store-samples.spec.ts`: `/shop` with the samples (cards the same width,
  no "Sample" for visitors), Fit for Business's editions with their prices, its chapters and no
  quantity, the tee's sold-out Bone XXL; an admin's badges, the notice and Remove sample
  products with Cancel and confirm; a viewer's note without the button; on a site without
  Stripe's keys, Investor Update Templates' "or 3 monthly payments of £3.00 (£9.00 in all)" and,
  from The Pricing Playbook's page through the cart to checkout's preview, the tick box for The
  Retention Field Manual at £12.00 (was £19.00), ticked and unticked with no payment started;
  on desktop and at 375px, with no side scroll.
- `apps/server/tests/unit/store-orders.test.ts`: a download token's round trip, a tampered
  claim or signature, another secret and an expired one refused; the link's address; the
  shipped and refunded emails (escaped, with tracking); the confirmation's downloads part with
  its earliest expiry, for an account holder and a guest; the downloads email; `orderActions`
  and `orderStage` for every state.
- `apps/server/tests/integration/store-orders.test.ts`: 401 signed out and 403 for members on
  every order route, viewers reading and refused every write; the list's counts, search by
  `#number` and email and a bad filter; an order's page (Stripe's test page, the customer's
  paid orders, the timeline); fulfil (a bad tracking link refused, the shipped email, the
  timeline's admin, one `order.fulfilled`, a second fulfil 409); the confirmation noted on the
  timeline only once sent, with or without download links, and not when it bounces; each
  line's `stock_taken`; refunds (over the rest refused with how much is left, Stripe not
  answering 502 saying it isn't known, refusing 400, an idempotency clash 409, the faked
  gateway's call and its key, the order still paid but the amount pending and not refundable
  again until the signed `charge.refunded` arrives, the same request twice one Stripe refund,
  one timeline entry and one audit entry, then partly refunded with the refunded email, the next
  refund's new key); cancel (the rest refunded, stock back, the timeline, `order.cancelled`,
  then 409s; a refusal or no answer undoing the claim; a fulfil during Stripe's call losing
  with 409; an oversold order of two against one in stock putting back one); notes; the audit
  log; downloads (valid with its headers, `HEAD`, tampered, another secret, expired 410 worded
  for an account holder and a guest, junk 404, closed after a full refund); a guest's download
  links sent again (401 signed out, 403 for a viewer and the buyer, the email with a working
  link, the timeline, `store.order_downloads_sent`, 409 with nothing to download); Account →
  Orders between two buyers (another's order 404, signed out 401) with tracking and fresh
  links; the funnel's steps, products sold without cancelled orders and
  a bad window read as 30; demo orders planned, applied through the webhook code, applied again
  writing nothing and removed leaving nothing.
- `apps/web/tests/e2e/store-orders.spec.ts`: the orders list's filter and search in the address,
  an order's page, fulfilling with tracking (a bad link refused), a refund over the rest refused
  then confirmed with its amount and who gets it (sent with its key, then shown as pending and
  left out of the next refund), a guest's download links sent again by an admin and not
  offered to a viewer, a viewer's page without actions, Account →
  Orders with tracking and downloads, and Admin → Analytics → Store, on desktop and at 375px.
  `store-admin.spec.ts` adds a digital product's file from Media and an agent's suggestion used
  and dismissed.
- `apps/server/tests/unit/feeds.test.ts` ("Meta's order contents leave a bundle's own line
  out"): the items' ids and quantities, no price of their own, a bundle of courses naming
  nothing but keeping its value.
- `apps/server/tests/integration/store-bundles.test.ts` (part D1, Stripe faked, signed webhook
  payloads): a bundle saved (compare-at dropped, "If bought separately" worked out, audited),
  401, 403 for viewers and members on its save, a nested bundle and an item becoming a bundle
  refused; a product and a course it holds refused deletion (409); the editor's search; the
  page (picks, how many are left, the saving shown only when it's more, "Get it in a bundle"); `/owned`; a signed-out checkout refused; the cart's picks
  and the `choose` issue, its quantity capped by an item's stock; one Stripe line and nothing
  granted before payment; once paid, each item's stock taken and recorded, the course open with
  a `bundle` enrolment beside an admin's, Account → Orders with what it granted and a working
  download, no commission; a partial refund taking back a download and a mug (401, 403, a
  foreign id refused before Stripe is called, the link 410, stock left as it is, the timeline
  and audit, again changing nothing); a full refund closing the bundle's course but not the
  admin's, stock left, a replay changing nothing; a cancel doing the same and putting back the
  stock of a grant taken back with a refund before it; a draft product and an unpublished course
  shown as placeholders; a failed bank payment putting a bundle back with its pick of a product
  it also holds fixed; the
  agent tools (a draft with its price, a status or a nested bundle refused, the results, a
  member refused).
- `apps/web/tests/e2e/store-bundles.spec.ts`: "Get it in a bundle" to a bundle's page, What's
  included, "If bought separately", the sign-in note, Add to cart waiting for a pick and sending
  it, the drawer's pick changed; `/cart` holding checkout until a pick; the admin editor (search
  and add, quantities, a fixed variant, the live total and saving, the saved body); on desktop
  and at 375px with no side scroll. `store-orders.spec.ts` adds the Bundles row in Admin →
  Analytics → Store.
- `apps/server/tests/unit/store-recovery.test.ts` (PRD 151): the message block (lines at today's
  prices, a left-out line, the total, the code sentence, Markdown escaped, no code without one);
  the resume token refused with another secret, a forged signature or extra parts.
- `apps/server/tests/unit/store-stripe.test.ts`: a store session asks for promotional-email
  consent with recovery on, falls back without either (and stops asking) when Stripe refuses
  it, and rethrows any other error.
- `apps/server/tests/unit/store-recovery-paths.test.ts`: the request log keeps a resume link
  as `/checkout/resume/:token`, never its token (`apps/web/tests/analytics.test.ts` does the
  same for analytics' paths).
- `apps/server/tests/integration/store-recovery.test.ts` (Stripe faked, signed
  `checkout.session.expired` payloads from `tests/fixtures/stripe/`): kept for a ticked box and
  a confirmed subscriber who left it unticked; not for no consent, a paid session expiring late,
  a checkout still open, or an address that paid in another cart since; a replay keeping nothing
  new; the trigger starting four, not someone who unsubscribed, once a week (a second checkout
  minutes later starts nothing, eight days later it does); the first email's lines, total and
  button; a buyer leaving before the second; the second's code (single use, ending with the
  link, in Discounts); an email sent after a price change and an archived item saying so at
  today's prices, and the next skipped with nothing left to buy; the link read without being
  used, taken once into a cart at today's price with the code, then 410 and `used`; expired
  410; a forged token 404; the recovered order's link, Orders' numbers, a viewer's masked
  emails, page 2 without them, the order's Recovered note, and a later order from the same cart
  not counted again; a link for someone who has bought since, `bought` and 410 with the link
  left unused; an expiry delivered 20 minutes late, kept at the time it's written and starting
  a run; an order bump in the email and on the page at its bump price, then left out with a
  notice (and the new bump not ticked in) once the product's bump changes; a bundle back in the
  cart with the buyer's pick; a bundle with a sold-out item left out of the next email and
  marked sold out; a price change said in pounds, and nothing said once the store moves to
  euros, with today's prices in euros.
- `apps/web/tests/e2e/store-recovery.spec.ts`: Orders' abandoned and recovered numbers, the
  latest list with Recovered, the link to automations, the strip hidden by a search and the
  recovered order's note; a viewer's masked list; the resume page at today's prices with what's
  left out and the code, nothing taken on opening, Return to your cart once, then the notices;
  a whole cart going straight to checkout; a link taken in another tab, an expired one, and one
  for someone who has ordered since; on
  desktop and at 375px with no side scroll.
