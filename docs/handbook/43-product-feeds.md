---
title: Product feeds and Meta
summary: Admin → Store → Feeds builds Meta catalogue feeds (one row per variant, XML and CSV at a private address) with bad rows held back and their reasons shown, a builder of rules, templates and custom labels, and catalogue pushes; Meta's pixel loads only after consent, and the server sends ViewContent, AddToCart and InitiateCheckout from the browser's report and Purchase only from Stripe's paid webhook, with content_ids equal to the feed ids and the event id shared with the pixel.
area: Product
order: 43
---

## What it does

PRD 103 part A makes the store advertisable on Meta. Ad spend next to Stripe revenue is part B;
Google, Pinterest and TikTok presets from the same builder are part C.

Admins can, in Admin → Store → Feeds (`/admin/store/feeds`, a tab beside Discounts):

- make a feed (up to 20). It's built at once and gets a private XML and CSV address,
  `/feeds/<id>/<token>.xml|.csv`, to paste into Commerce Manager;
- on a feed's page (`/admin/store/feeds/<id>`):
  - copy either address, or make a new one (the old token stops at once);
  - set the rules: categories (a category takes its subcategories), tags, a price range,
    in-stock only, and whether opted-in digital products go in;
  - set the title and description templates (`{product}`, `{colour}`, `{size}`, `{material}`,
    `{pattern}`, `{brand}`, `{category}`, `{description}` and any option's name);
  - set the five custom labels: none, fixed text, top category, a tag by prefix, price bands,
    or bestseller by units in paid orders over N days;
  - switch on **Send changes to Meta** (one feed at a time, only with the catalogue connected);
  - read the first 25 rows as Meta reads them, every product's status (in, held back with the
    reasons, left out by a rule), and the last fetches;
  - open a product's **Feed details** (brand, condition, gender, age group, Google category,
    digital opt-in, its own templates, each variant's GTIN and MPN), and set each category's
    Google category;
  - delete the feed;
- on **Events** (`/admin/store/feeds/events`): see whether the pixel, the Conversions API and
  catalogue pushes are on and which environment variables are missing, set a test event code and
  Limited Data Use (on by default), and read the last 50 server events with their status.

Viewers read every page and change nothing. Every write is audited.

Visitors who said yes in the cookie banner get Meta's pixel on the site, `/cart` and `/checkout`
(never in the app or the admin), a PageView on each of those pages, and ViewContent (product
page), AddToCart (an item added) and InitiateCheckout (the checkout form made) from the pixel
and the server under one event id. Purchase is the server's alone, raised when Stripe's webhook
marks the order paid; the thank-you page's pixel asks the server for that event and fires it with
the same id once.

With no Meta variables set (production has none yet), nothing loads and nothing is sent; the
feeds still serve, and the server logs the missing names once at start.

## How it works

### The feed

`buildFeed` (`modules/feeds/build.ts`) is pure: a feed's config and a catalogue in, rows and a
report out. For each product:

1. **Ruled out** (left out, with the reason): a draft; a digital product without its opt-in, or
   with the feed's digital rule off; not in the feed's categories (walked up the parent trail);
   not tagged with any of the feed's tags; no variants within the price range or in stock.
2. **A row per kept variant**: `id` is `feedItemId(variant)` (its SKU, else its id: the same
   function the events use, so they always match), `item_group_id` the product id, the title and
   description from the templates (product overrides first), price in Meta's
   `"12.00 GBP"` form (the was-price as `price` and the selling price as `sale_price` when there
   is one), availability, condition, a link with `?variant=` and `utm_source=meta`,
   `utm_medium=catalog`, `utm_campaign=<feed name slug>`, the absolute image (the variant's, else
   the cover) and up to 10 more, brand (the product's, else the site's name), Google category
   (the product's, else the nearest category's up the trail), product type (the category path),
   colour, size, material and pattern from options of those names, gender, age group, GTIN and
   MPN (or `identifier_exists=no`), `status` (`archived` for an archived product or an
   unavailable variant) and the labels.
3. **Held back** (the row stays out, the reason shown): no image or a broken image address, no
   price or a zero price, no description, no brand, or a SKU shared with another variant (both
   go). A title over 200 characters is cut and sent with a warning. A product with some rows in
   and some held is "in", with the held ones as warnings.

Template placeholders that are empty drop out with the separator before them
(`renderTemplate`). Price bands render in the store's currency ("Under £20", "£20 to £50",
"£50 and over"). Bestsellers are the top N products by units in paid orders over the last N days.

XML is Meta's RSS 2.0 with the `g:` namespace; every value goes through `escapeXml`, which also
strips characters XML 1.0 can't carry. CSV is RFC 4180 with every cell on one line, and a text
cell starting with `=`, `+`, `-` or `@` gets a leading space so a spreadsheet never runs it as a
formula (`csvCell`).

### Builds, fetches and pushes

`createFeeds` (`modules/feeds/service.ts`) keeps each feed's last build (XML, CSV, a hash of
every row, counts and the product report) on `store_feeds`. A save of a feed, a product's feed
details or the categories rebuilds every feed before answering. The server's schedule calls
`tick()` every two minutes: claimed through `job_runs` (`feeds:build`, 90 seconds) so one replica
builds, it rebuilds a feed whose catalogue hash changed and moves an unchanged feed's built time
on hourly.

`serve()` answers `/feeds/<id>/<token>.<format>` (mounted at the site's root, proxied by Caddy
and Vite) from the stored build. The token is 32 hex characters compared in constant time; a
wrong or old token, a made-up feed or another extension all answer the same 404. Files are
`no-store`, `noindex, nofollow` and `no-referrer`. Each fetch is logged with its user agent; the
last 50 per feed are kept.

With `META_CATALOG_ID` and `META_CAPI_ACCESS_TOKEN` set, every build of the feed marked **Send
changes** compares each row's hash with the last successful push and sends only the changed
rows as `UPDATE` and the rows that left as `DELETE` to the catalogue's `items_batch`, 1,000
requests at a time, and records the outcome in words on the feed (`pushStatus`). The first push
sends every row; a failed push is tried again by the next build.

### Events

`createMetaEvents` (`modules/feeds/events.ts`) owns the events. The browser reports what
happened to `POST /api/store/meta/events` (`metaTrackSchema`: a product and maybe a variant, a
variant and quantity, or an order). The server:

- refuses it (answers `null`, queues nothing) when the visitor hasn't allowed tracking (the
  consent gate's `untracked`), is a bot by user agent, is signed in as staff (`opensAdmin`) or
  impersonating, or the product, variant or order isn't what it says (a draft, a variant of
  another product, an order (found by its unguessable id) that isn't pending or is over an hour
  old);
- works out `content_ids` (feed ids), contents, value and currency from its own records, never
  the browser's numbers;
- queues the server event in `meta_events` with `user_data` (hashed `external_id` from the
  visitor id, the IP and user agent, `_fbp`, and `_fbc` or one made from `fbclid` in the page
  address), the test code and Limited Data Use, and answers the pixel's copy (`name`, `eventId`,
  `data`).

InitiateCheckout's event id is `checkout:<orderId>`; ViewContent and AddToCart use the
browser's random id. A second report with the same event name and id is ignored.

Purchase comes from billing: `meta.hooks` joins `storeOrderHooks` in `combineHooks`, and when
the order writer has marked a store order paid (checkout completed, or an async payment
succeeded), it queues `Purchase` with event id `purchase:<checkoutSessionId>` and order id the
order number, in the same transaction, once (the event id is unique), and only when the order's
attribution says `tracked` (the buyer allowed tracking and wasn't staff or a bot when checkout
started; older orders send nothing). The buyer's email, phone and country go hashed.
`GET /api/store/meta/purchase?session=` gives the thank-you page the pixel's copy once the order
is paid, under the same consent and staff checks.

Queued events go to `/{dataset}/events` in the background: right after a report or the webhook
(`kick()`), and every 30 seconds. A retryable failure backs off 1, 5, 30, 120 and 360 minutes,
then fails; a non-retryable one (Meta's 4xx) fails at once; an event older than 7 days fails
without sending. `user_data` is removed from the row once it's sent or failed. Rows are pruned
after 30 days.

### The pixel

`features/feeds/pixel.ts` installs Meta's `fbq` loader only when `allowed()` (lib/consent), the
dataset id is set (`GET /api/store/meta/pixel`, public by nature), the visitor isn't staff or
impersonating and the page isn't a preview. It turns off Meta's automatic events
(`autoConfig false`), sets Limited Data Use, `init`s and tracks PageView on site, cart and
checkout paths. `trackMeta` posts the report and fires the server's answer with
`{ eventID }`; `trackMetaPurchase` does the same for the thank-you page once per session in
`sessionStorage`. A revoked yes reloads the page (`onRevoked`), as the pixel can't be unloaded.
Calls sit in the product details block (ViewContent), the cart's add mutation (AddToCart), the
checkout page (InitiateCheckout, once per visit) and the complete page (Purchase).

A site with its own Content Security Policy must allow `connect.facebook.net` (script) and
`www.facebook.com` (image and connect) for the pixel.

### Settings

`META_DATASET_ID` turns the pixel on, plus `META_CAPI_ACCESS_TOKEN` the Conversions API, plus
`META_CATALOG_ID` pushes. `META_GRAPH_VERSION` (default `v27.0`) pins the Graph API version.
`metaConfig` reads them; `missingMetaSettings` names what's unset. The token never leaves the
server: not in the bundle, the API, the audit or the logs. The test event code and Limited Data
Use are rows in `meta_settings`.

## Where it lives

- `packages/contracts/src/feeds.ts`: limits, `feedItemId`, rules, labels, feed input and the
  no-defaults update schema, the health report, product details, Meta's status, settings,
  events and the browser's track input.
- `packages/db/src/schema/feeds.ts`, migration `0073_meta-feeds.sql`: `store_feeds`,
  `store_feed_fetches`, `store_feed_products` (a product's feed details),
  `store_feed_categories`, `meta_events`, `meta_settings`.
- `apps/server/src/modules/feeds/`: `build.ts` (rows, validation, XML and CSV), `service.ts`
  (feeds, builds, pushes, details), `events.ts` (track, Purchase, the queue), `meta.ts` (the
  Graph adapter and settings), `routes.ts` (admin, public and file routes), `index.ts`
  (`feedsFor`, `metaEventsFromEnv`).
- `apps/server/src/modules/agent-tools/feed-tools.ts`: `create_feed`, `update_feed_rules`,
  `feed_health`, `events_status`.
- `apps/server/src/modules/store/checkout-routes.ts`: records `tracked` on the order's
  attribution.
- `apps/web/src/features/feeds/`: `pixel.ts`, `queries.ts`, `admin/list.tsx`, `admin/feed.tsx`,
  `admin/details.tsx`, `admin/events.tsx`.

## Change it

### Add a field to the rows

Add it to `metaFields` and set it in `buildFeed`'s row; if a product sets it, add it to
`feedProductDetailsSchema` and the Feed details dialog. Both formats pick it up.

### Add a hold-back rule

Push a problem in `buildFeed`'s variant loop with words an admin can act on. Add a unit test
with a product that trips it.

### Add an event

Add it to `metaEventNames` and `metaTrackSchema`, work its contents out on the server in
`track`, and call `trackMeta` where it happens. Never take a price or quantity the server can't
check.

### Add another destination (part C)

Add it to `feedDestinations`, give `buildFeed` its field names and rules, and keep `feedItemId`
as the id so its events match.

## Rules

- The feed's ids and the events' `content_ids` both come from `feedItemId`. Never build an id
  anywhere else.
- Purchase is raised only by billing's webhook hook, never by a browser request, and only for an
  order whose attribution says `tracked`.
- No pixel and no server event without consent, and none for staff, impersonation, previews or
  bots.
- Meta's token stays on the server. Tests never call Meta: they pass a fake `MetaGraph`.
- A bad row is held back with its reason; it never stops the rest of the feed.
- Every value in the XML goes through `escapeXml`; every CSV cell through `csvCell`.
- Admin routes check the role on the server; viewers only read. Every write is audited
  (`store.feed_*`, `store.meta_settings_updated`).
- Update schemas carry no defaults (Zod's `.partial()` keeps them), so a save changes only what
  it sends.

## Check it

```sh
pnpm --filter @repo/server exec tsx --test tests/unit/feeds.test.ts tests/unit/agent-tools.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test --test-concurrency=1 tests/integration/feeds.test.ts tests/integration/store-checkout.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/meta-feeds.spec.ts
```

- `apps/server/tests/unit/feeds.test.ts`: rows per variant with every field, templates and
  dropped separators ("Default alive tee, Bone, M"), labels, rules, hold-back reasons, duplicate
  SKUs, digital products, XML escaping and stripped control characters, CSV quoting and formula
  guarding, hashing and `fbc`.
- `apps/server/tests/integration/feeds.test.ts`: 401, 403 and read-only viewers; the first push;
  XML and CSV over HTTP and the 404s; health, preview and fetches; a new address; feed details
  and Google categories; a stock change pushing one row, throttled; Meta settings; the pixel's
  config; ViewContent and AddToCart ids matching the feed, the payload sent (fbp, fbc from
  fbclid, Limited Data Use, test code) and scrubbed, deduped; staff, bots, drafts and Purchase
  from the browser refused; opt-in consent; InitiateCheckout; Purchase from the webhook once,
  with hashed email and phone, and none for an untracked buyer or staff; retries and failures;
  everything off without the variables; the agent tools; the audit.
- `apps/web/tests/e2e/meta-feeds.spec.ts`: a first feed from the empty state, a held product
  fixed, the builder saved; the Events page; a viewer; the pixel only after a yes, never for
  staff.
