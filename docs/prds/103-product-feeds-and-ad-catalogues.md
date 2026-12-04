# PRD 103: Product feeds and ad catalogues

## Goal

The user, 2026-12-01: "Without matching Conversions API events, a feed alone gives you a catalogue
Meta can show but can't learn from. The `content_ids` matching the feed ids is what makes catalogue
ads, retargeting and the return-on-spend numbers work. None of it exists yet."

When checkout ships (PRD 93 part B), the store can sell. This PRD makes it advertisable:
- a product feed Meta can trust;
- server-side conversion events that match it;
- a feed builder that serves Meta first and Google, Pinterest and TikTok from the same rules;
- then (part B) ad spend next to real Stripe revenue, so return on ad spend is measured against
  money that arrived, not the ad platform's own count.

It comes right after PRD 93 part B, ahead of the creator wave.

## What the platforms require

(From `docs/MARKET.md`, ad catalogues and conversion events, 2026-12-01.)

Detail and sources are in `docs/MARKET.md`. The facts that shape this PRD:

- **Feed format.**
  - `id` is the stable variant id, and `item_group_id` is the product id.
  - When a variant has a compare-at price, `price` carries the compare-at and `sale_price` our
    price, written like `12.50 GBP`.
  - Variants we stop selling go out as `archived`, not deleted, so Meta's history stays
    joined up.
- **Fetching.** Meta fetches a URL, unguessable or basic auth, as a daily replace plus hourly
  updates. Fast price and stock changes go through `items_batch`, because the old `/batch`
  endpoint stops on Graph API v27.0. The API version is kept in an environment variable.
- **Fields the store lacks.**
  - brand, which defaults to the site name; Google and TikTok require it;
  - condition;
  - GTIN or MPN with `identifier_exists`;
  - gender and age group;
  - a Google product category per store category.
- **Digital products.** Meta's Commerce Policies ban downloadable digital content in Shops, and
  catalogues have no vertical for courses or ebooks. Google bans ebooks and non-physical services
  from Shopping ads. Whether Meta's catalogue ads accept digital items is unconfirmed.
- **Deduplication.** The pixel and the server send the same `event_name` and `event_id` (e.g.
  `purchase:<checkout session id>`), and Meta merges them within 48 hours. `content_ids` are
  variant ids with `content_type: product`.
- **Purchase has no browser behind it.** Stripe's webhook has no visitor attached, so the
  visitor's `fbp`, `fbc`, IP, user agent, page URL and consent answer are stored on the checkout
  session when it's created. Email and phone are SHA-256 hashed after normalising; IP, user agent,
  `fbp` and `fbc` are sent as they are.
- **Consent.** Limited Data Use covers 14 US states only, and there's no EU consent mode for
  server events. So the pixel and the Conversions API both wait for the site's own cookie consent.
- **Tokens and ids.** Use a system user token. The "dataset id" is the same number as the pixel id.
- **Ad spend.** It comes from the Insights endpoint with `ads_read`, by campaign, ad set, ad and
  day. Figures settle over 28 days, and spend is in the ad account's currency.
- **Google.** Google feeds must use the Merchant API; the Content API shut down on 18 Aug 2026.

## Locked decisions

### A feed Meta can trust

- **The feed itself.**
  - Each feed is served at an unguessable URL (`/feeds/<id>/<128-bit token>.xml` or `.csv`) that
    the admin copies into Commerce Manager's scheduled fetch. The token can be rotated, and the
    old URL then 404s.
  - Feeds are built on a schedule (hourly by default) and on product changes, and cached. The
    fetch reads the cached file.
- **One row per variant**, with every field Meta's spec asks for:
  - `id`, which is the variant's SKU, or the variant id when there's no SKU;
  - `item_group_id`, the product's id, grouping its variants;
  - `title` and `description`, plain text, trimmed to the limits;
  - `availability`, from real stock and the "keep selling" setting;
  - `condition`;
  - `price` with currency;
  - `sale_price` from compare-at, with `sale_price_effective_date` when a sale has dates;
  - `link`;
  - `image_link` (the variant's image first) and `additional_image_link`;
  - `brand`;
  - `size`, `color` and the other option values mapped to Meta's fields;
  - `google_product_category` / `fb_product_category` where the admin set one;
  - `product_type` from the category path;
  - `custom_label_0`–`4`.
- The store gains the fields feeds need:
  - brand, defaulting to the site name;
  - condition, defaulting to new;
  - optional GTIN or MPN, with `identifier_exists` set when neither is given;
  - gender and age group where they apply;
  - a Google product category on each store category, inherited by its products.
- A compare-at price is sent as `price`, with the selling price as `sale_price`. Stopped variants
  are sent as `archived` rather than dropped.
- **Links** carry UTM tags (`utm_source=meta&utm_medium=catalog&utm_campaign=<feed>`) and the
  variant, so catalogue traffic lands on the right option and shows up in Analytics' sources.
- **Validation.**
  - Every row is checked against the destination's spec before the feed is built.
  - A bad row is **held back** with its reasons (no image, title too long, missing brand, price
    zero, broken image URL) and never breaks the feed.
  - The feed always serves the good rows.
- **Freshness.**
  - Price and stock changes reach Meta quickly. Meta's `items_batch` API (with the catalogue id
    and a token the user sets) pushes changed rows within minutes.
  - Without a token, the admin is told to set a daily replace plus an hourly update fetch.
- **Admin → Store → Feeds → Health:**
  - each feed's last build, row count, held-back count and fetch log (when Meta last fetched);
  - per product: status (in, held back, excluded by rule) and errors, with a link to fix the
    product.

### Events that match the feed

- **The browser pixel.** Meta's pixel loads only after the visitor consents to marketing cookies
  (PRD 80's consent).
- **Conversions API events** are sent from the server:
  - **ViewContent** on product pages;
  - **AddToCart** when the cart changes;
  - **InitiateCheckout** when checkout opens;
  - **Purchase** only when Stripe's webhook marks an order paid, so it's always a real payment,
    with the order's value and currency.
  - Because the webhook has no browser, checkout stores the visitor's `fbp`, `fbc`, IP, user
    agent, page URL and consent answer on the checkout session when it's created. Purchase is
    built from that.
- **Matching.**
  - `content_ids` equal the feed's `id` values (the variant ids), with `content_type` `product`.
  - Where only the product is known, the event uses `product_group` and the `item_group_id`.
- **Deduplication.** Each event has an `event_id`, shared with the browser pixel's `eventID` for
  the same action, so Meta counts it once.
- **Consent.**
  - Events respect consent. Without marketing consent, no pixel and no Conversions API event.
  - PRD 80's region rules decide the default.
  - `data_processing_options` are set where the law calls for them.
- **User data** is hashed as Meta requires (email and phone, SHA-256, normalised) and sent only
  when the person is known and has consented. The IP, user agent, `fbp` and `fbc` cookies are
  sent to improve matching.
- **Configuration.**
  - The user sets the Meta dataset id and Conversions API access token themself. The token is
    an environment variable, never stored in the database or shown.
  - Admin → Store → Feeds → Events shows whether it's connected, a test-event mode (Meta's
    `test_event_code`) and the last 50 events with their status.
- **Delivery.**
  - Events are queued and retried with backoff. A Meta outage never slows a page or a checkout.
  - Purchase events are sent once per order, even across retries.

### A feed builder

- Several feeds, each with:
  - a **destination preset**: Meta first; Google Merchant Center, Pinterest and TikTok in
    part C;
  - **rules** for which products go in: category, in stock only, price range, physical or
    digital, tagged;
  - **title and description templates** (`{product}, {colour}, {size}`, `{brand} {product}`)
    with overrides per product;
  - **custom labels** from rules or product fields, such as margin band, season or bestseller.
    A bestseller label must come from real sales;
  - a **preview** of the first rows exactly as the destination will see them, with any rows held
    back.
- Digital items (guides, courses, downloads) stay **out of feeds by default** until the market
  scan's reading of each destination's policy says they're allowed.
  - **Google:** never, because its policy bans them.
  - **Meta, Pinterest and TikTok:** a per-product opt-in, with a warning that Meta's catalogue
    ads may refuse them.
- **Agent tools:**
  - `create_feed`;
  - `update_feed_rules`;
  - `feed_health`, read-only;
  - `events_status`, read-only.
- Every change is audited: feeds, rules, overrides, token rotation and event settings.

### Part B: ad spend next to revenue

- With a Meta access token that has `ads_read` (set by the user), a daily job pulls spend,
  impressions and clicks by campaign, ad set, ad and day from the Insights endpoint.
- It re-fetches the last 28 days each run, because figures settle late. It converts the ad
  account's currency to the store's at the day's rate, and shows both.
- Analytics → Ads shows spend beside real Stripe revenue from the same traffic (by UTM and
  `fbclid`), and **return on ad spend from Stripe revenue**. Meta's own reported purchases appear
  beside it for comparison, never instead of it.
- Refunds come off the revenue.
- An agent tool, `ad_returns`, reads it.

## Acceptance criteria

- WHEN Meta fetches a feed URL THEN it SHALL get valid XML (or CSV) with one row per variant, AND
  every row SHALL carry the required fields with `item_group_id` grouping variants.
- WHEN a product has no image THEN it SHALL be held back with "No image" on the health page, AND
  the feed SHALL still serve every other row.
- WHEN a variant sells out THEN its row SHALL read `out of stock` in the next build. With the Batch
  API connected, Meta SHALL be told within 5 minutes.
- WHEN a consenting visitor views a product, adds it and pays THEN ViewContent, AddToCart,
  InitiateCheckout and Purchase SHALL be sent from the server, with `content_ids` equal to the
  feed ids and an `event_id` shared with the pixel. Purchase SHALL be sent only after Stripe's paid
  webhook, and only once.
- WHEN a visitor hasn't consented to marketing cookies THEN no pixel SHALL load AND no Conversions
  API event SHALL be sent for them.
- WHEN a feed's title template is `{product}, {colour}, {size}` THEN the preview and the feed SHALL
  show "Default alive tee, Bone, M" for that variant.
- WHEN digital products exist THEN they SHALL be excluded from feeds by default, with the reason
  shown.
- WHEN ad spend is imported (part B) THEN Analytics SHALL show return on ad spend computed from
  Stripe revenue, net of refunds.

## Parts

- **Part A: Meta.**
  - The feed (XML and CSV), with validation and held-back rows.
  - The health page.
  - The pixel with consent.
  - Conversions API events with dedup and test mode.
  - Batch API freshness.
  - The builder: rules, templates, custom labels, preview.
  - Agent tools and audit.
  - Docs and changelog.
- **Part B: ad spend and return on ad spend from Stripe revenue.**
- **Part C1: Google Merchant Center, Pinterest and TikTok presets** from the same builder:
  each destination's files, fields, words and rules at the same private address, setup steps
  for each platform's scheduled fetch, per-destination validation, agent tools and audit. No
  keys and no calls to the platforms: the store owner pastes the address in.
- **Part C2: the platforms' server APIs.** Pinterest's Conversions API and TikTok's Events API
  (events whose ids match the feeds, behind the same consent), and pushing to Google through the
  Merchant API. Each needs the user's keys.

Needs you: the Meta dataset id, Conversions API access token, catalogue id and (part B) an
`ads_read` token, set as environment variables on Railway; for part C2, Pinterest's ad account
id and Conversions API token, TikTok's pixel code and Events API token, and Google's Merchant
Center account, API data source, service account key and feed label, with the Cloud project
registered to the Merchant Center account.

## Implementation Notes

### Part A (2026-12-02)

Where things live:

- **Contracts**: `packages/contracts/src/feeds.ts` (feed rules, templates and labels, the row
  and health shapes, the Meta pixel and track shapes, the agent tool shapes); audit actions in
  `audit.ts`; the catalogue entry, the `/features/product-feeds` page and its sitemap key.
- **Database**: migration `0076_meta-feeds.sql`: `store_feeds`, `store_feed_fetches`,
  `store_feed_products` (a product's feed details and each variant's GTIN and MPN),
  `store_feed_categories` (Google categories), `meta_events` (the Conversions API queue) and
  `meta_settings` (test event code, Limited Data Use). The order's attribution gains `tracked`.
- **Server**: `apps/server/src/modules/feeds/`: `build.ts` (rows, validation, templates,
  labels, XML and CSV), `service.ts` (feeds, builds on a two-minute tick, fetches, catalogue
  pushes), `events.ts` (the event queue, Purchase from billing's paid hook), `meta.ts` (the Graph
  adapter; tests use a fake), `routes.ts` (admin routes, `/api/store/meta/*` and the
  `/feeds/<id>/<token>.<xml|csv>` files); agent tools in `modules/agent-tools/feed-tools.ts`.
  Checkout records `tracked`, `fbp`, `fbc`, IP and browser on the order's attribution.
- **Web**: `apps/web/src/features/feeds/` (Admin → Store → Feeds, a feed's page, Feed details,
  Google categories, Events, and `pixel.ts`, wired into the product page, cart and checkout).
- **Docs**: handbook page 43, with notes in 00, 13, 32 and 39; public docs page 58.

Decisions made while building:

- Every two minutes the schedule builds the feeds whose inputs moved: one query stamps what a
  build reads (products, every variant's stock and availability, categories and their links,
  feed details, store and site settings, paid orders), and a feed whose stamp (with its own last
  change) matches the one it was built from is skipped, unless its build is an hour old or a
  push retry is due. A build stores the output only when it changed (by hash). Bestsellers are
  counted once per build, and the list and file routes read only the columns they need. Saving a
  feed builds its files at once (never pushing); saving a product's feed details or the
  categories queues a build in the background instead of making the admin wait.
- A build that may push holds a lease, the `job_runs` row `feeds:build`: claimed when over 90
  seconds old, renewed by compare-and-set before each feed and each batch, and let go at the
  end. A replica that lost it stops before sending, so slow builds never overlap or send twice.
  Only a leased build pushes. The server and its routes share one feeds service.
- The token is 32 hex characters (128 bits), compared in constant time; a wrong token, an old
  one or no feed all answer the same 404, with `no-store`, `noindex` and `no-referrer`.
- Rows are held back for no image or a broken image address, no price or zero, no
  description, no brand (the site name fills an empty one) and a repeated SKU. Only the image's
  address is checked (a site path or an http or https address); the image isn't fetched, so a
  dead link passes and Meta's own check reports it. Titles over 200 characters are cut with a
  warning, not held back.
- XML text is escaped and stripped of control characters; every CSV cell, in every column, is
  quoted as needed and a leading `=`, `+`, `-` or `@` is neutralised, so product text can't
  inject into either.
- Each event goes to the server first (`POST /api/store/meta/events`): it works out the
  content ids (the feed's ids), prices and quantities from its own records, queues its copy and
  answers with the pixel's event under the same id. Purchase is never asked for from the
  browser: billing's paid hook queues it once per order (unique event id), and the thank-you
  page's pixel fetches the server's once the order is paid.
- Meta needs an explicit marketing yes (`marketingAllows`): the cookie banner on opt-in and
  the visitor's yes, or a region the regional banner doesn't ask. With the banner off or a
  notice nobody has said yes, so Meta stays off for everyone, and the Events page says so with a
  link to the banner's settings. The consent gate sets `marketing` beside `untracked`; Meta's
  routes and checkout's `tracked` flag read it, and `GET /api/store/meta/pixel` answers the
  pixel id only while the banner is on opt-in (the browser still waits for the yes, through
  `marketingAllowed()`). No event is queued without that yes, for a bot, staff, an admin acting
  as someone or a preview, and Purchase only for an order whose attribution says `tracked`. A no
  after a yes deletes `_fbp` and `_fbc` and reloads the page.
- The page address the browser reports is used (`event_source_url`, and `fbclid` for `fbc`)
  only when it's on `APP_ORIGIN`. AddToCart needs an available variant. Settings are read
  inside the caller's transaction (the webhook's). `meta_events.order_id` is indexed.
- The queue sends every 30 seconds with backoff (1, 5, 30, 120 and 360 minutes, six tries);
  events older than seven days fail unsent; `user_data` is scrubbed once sent or failed, and
  rows go after 30 days. Limited Data Use defaults to on. Meta's no comes in kinds: the token's
  (190, 102, 10, 200 to 299, or an id it can't reach) pauses the whole queue for six hours with
  every event kept and not counted as an attempt, shown on the Events page; a new token (by a
  short hash) resumes at once, and so does an admin's Try again now
  (`POST /api/admin/store/meta/resume`). A bad parameter (100) splits the batch in halves until
  the bad event is alone; a busy Meta backs off; anything else fails at once.
- Catalogue pushes go through `items_batch` from one feed at a time, 1000 a request: only rows
  whose mark changed, each as UPDATE with its status, and rows that left the feed as UPDATE
  with `status: archived`, never DELETE, so Meta keeps their history. Each call's handle is
  polled with `check_batch_request_status` on the next tick, and the feed says what Meta took and
  refused, by row id. A busy Meta backs the push off (2 minutes up to 6 hours); a refusal stops
  pushing with Meta's words until an admin sends again. A push that would archive at least 10
  rows and more than 20% of what Meta shows from the feed waits until an admin agrees on the
  feed's page (`POST /api/admin/store/feeds/:id/push`); agents can't. The file Meta fetches
  drops held-back and left-out rows at once (it's a full replacement); only the push waits.
  Without the catalogue id and token, the feed page says to set the scheduled fetch hourly.
- Digital products need both a per-product opt-in and the feed's digital rule.
- A new feed never pushes on its own, from the admin or `create_feed`; `update_feed_rules`
  can't switch on pushing, and no tool sends a held push. `feed_health` never returns a feed's
  private address, and for a viewer the API masks the token.
- The request log writes a feed's address as `/feeds/<id>/:token.xml`.
- Open: when pushing moves to another feed, the old feed's items stay in Meta's catalogue as
  they were last sent; nothing archives them, and the new feed starts from nothing sent.
- Images are sent as stored (WebP). Meta's catalogue documents JPEG and PNG; whether it takes
  WebP is unconfirmed until a real catalogue fetches the feed.

### Part A in production (2026-12-02)

- Merged as 0d3f60e (#124) at 02:29Z; Railway deployed server and web by 02:30Z. Production has
  77 migration rows (0076_meta-feeds applied) and the `meta_events` table.
- The site patch added /features/product-feeds and refreshed /, /features and /pricing;
  /store/product was left alone (unpublished changes). All three answer 200.
- Signed-in reads: Admin → Store → Feeds lists no feeds yet; Meta's status lists
  `META_DATASET_ID`, `META_CAPI_ACCESS_TOKEN` and `META_CATALOG_ID` as missing, with the banner in
  opt-in. `/api/store/meta/pixel` answers `pixelId: null` with Limited Data Use on. The server
  logs that Meta isn't fully set up at start-up, as designed.
- Open: the user's Meta setup (Needs you), then part B (Insights and return on ad spend) and part C
  (Google, Pinterest and TikTok presets).

### Part C1 (2026-12-02)

Each platform's spec and setup help was read on 2026-12-02; the sources and what's still
unconfirmed are in `docs/MARKET.md` under "Google Merchant Center, Pinterest and TikTok".

Where things live:

- **Contracts**: `feeds.ts` gains `feedDestinations`, `feedDestinationLabels`, `feedFormats`
  (xml, csv, tsv), `feedDestinationFormats`, `feedIdField`, `feedTakesDigital` and
  `feedTitleLimits`; a feed's input takes `destination` (default `meta`), and its `urls` has one
  address per format its destination reads.
- **Database**: no migration. `store_feeds.destination` has been there since 0076; the TSV is
  stored in the `csv` column and `xml` is null for a destination without XML.
- **Server**: `modules/feeds/destinations.ts` holds each destination's spec (formats, columns,
  limits, `needsBrand`, `stopped`, `write`, `check`); `build.ts` builds with the spec's limits
  and writes XML, CSV and TSV (`feedFiles`); `service.ts` stores and serves them, and keeps
  pushing to Meta feeds; `routes.ts` serves `/feeds/<id>/<token>.<xml|csv|tsv>`; the request log
  redacts `.tsv` too; `feed-tools.ts` takes and reports the destination.
- **Web**: `features/feeds/admin/destinations.tsx` (each platform's name, where its address goes
  and its setup steps), the destination picker in `list.tsx`, and the destination's words, files,
  steps and preview columns in `feed.tsx`.
- **Docs**: handbook 43 and 00, public docs 58 (retitled "Product feeds for Meta, Google,
  Pinterest and TikTok", same slug), the feature catalogue, the `/features/product-feeds` copy.

Decisions made while building:

- The destination is picked when a feed is made in the admin, which keeps each feed's page about
  one platform. The API and `update_feed_rules` can change it; the address and token stay, and
  the next build writes the new files.
- Files per destination: Meta XML and CSV; Google XML (RSS 2.0 with the `g:` namespace) and TSV;
  Pinterest CSV with every cell quoted, as its spec asks; TikTok CSV. A format the destination
  doesn't read answers the same 404 as a wrong token. TSV cells go through the same one-line and
  formula guards as CSV, with tabs turned into spaces.
- `buildFeed` makes each row in our own terms (Meta's names) with the destination's limits,
  asks its `check` for problems and warnings, then writes it with `write`. Ages map to Google's
  five (teen goes as adult, "all ages" as none) for Google, Pinterest and TikTok.
- Held back for Google: a missing brand, a brand it refuses ("N/A", "Generic", "No brand", "Does
  not exist"; the site's name filling an empty brand can be one, so the advice is a real brand),
  and clothing (a Google category under "Apparel & Accessories" given by name) without a gender,
  an age group and a colour. A GTIN with a wrong check digit is a warning, not a hold. A product
  with one variant goes to Google without `item_group_id`.
  Pinterest takes a row without a brand. TikTok holds a missing brand (required there) and warns
  when the image address doesn't end in JPG or PNG, since the store's images are WebP.
- Digital products: never in a Google feed (Google's Shopping ads don't allow digital books or
  services), left out with that reason and the switch off in the admin. Pinterest and TikTok take
  opted-in ones, with a warning that neither says whether its catalogue accepts them.
- Stopped variants: Meta `archived`, TikTok `discontinued` (its availability takes it), Google and
  Pinterest left out (neither has a status for it), so their next full fetch drops the row;
  while its siblings go in, the product carries a warning naming the variants left out.
- Shipping isn't sent to Google: the setup steps say to set it in Merchant Center's shipping
  settings, which Google takes in place of a feed attribute.
- Links carry `utm_source=<destination>`.
- Only Meta feeds push. Making a non-Meta feed with `push`, asking one to push, or sending one
  again after a hold answers 400. A feed that sends changes can't change destination (409,
  "Switch sending off first"), so nothing it sent is left in Meta's catalogue unknowingly; a feed
  leaving Meta drops its push state, and a non-Meta feed reports none (`toFeed`, `feed_health`).
  Only Meta feeds' batches are read back.
- TSV cells aren't quoted, so besides `=`, `+`, `-` and `@` a cell starting with `"` gets the
  leading-space guard (a spreadsheet strips a wrapping quote and would run the formula). CSV and
  TSV cells drop C0 and C1 control characters, NEL included.
- `feed_health` adds counts for each destination (feeds, rows, held, left out). Audit details
  carry the destination; the token never appears.

Open (C2 and later):

- Pinterest's Conversions API, TikTok's Events API and Google's Merchant API push (C2), each with
  the user's keys.
- Unconfirmed until a real fetch: whether TikTok and Meta take WebP images; TikTok's XML element
  names (TikTok gets CSV only); Pinterest's XML namespace (Pinterest gets CSV only) and whether its
  GTIN column is matched case-insensitively; Pinterest's and TikTok's digital product policy;
  Google's quoting rules in TSV (cells are kept on one line without tabs, so none is needed);
  TikTok's names for its update methods.
- A Google category given as a number isn't recognised as clothing, so its gender, age group
  and colour check only runs for categories given by name.

### Part C1 in production (2026-12-02)

- Merged as #131 (f21d571), deployed 07:48Z. No migration.
- Site patch replaced `/`, `/features` and `/features/product-feeds`; `/store/product` was left alone (unpublished changes).
- Checked read-only as the demo viewer: `/features/product-feeds` names Google Merchant Center, Pinterest and TikTok; the admin Feeds page shows the four-platform empty state; `GET /api/admin/store/feeds` returns 200 with no feeds yet.
- Open: part B (ad spend next to revenue) and part C2 (Pinterest and TikTok server events, Google's Merchant API push).

### Part B (2026-12-04)

Where things live:

- **Contracts**: `ads.ts` has `adLimits` (28 days re-read, 7-day attribution, 120 days of
  rates, 100 campaigns and 50 ads a campaign in the report), `metaAdSources` and
  `isMetaAdSource`, `metaAdUrlParameters`, and the report, query and import schemas.
  `page_viewed` gains `click_id`: the browser names the click id in the landing address
  (`fbclid`, `gclid`, `msclkid`), never its value.
- **Database** (`0117_ad-returns`, numbered at merge): `ad_spend` (one row per ad and day, in
  the ad account's currency, with Meta's purchases), `ad_accounts` (currency, last import, last
  error), `ad_visits` (Meta visits from the event store, with their campaign and content tags)
  and `exchange_rates` (ECB fixings per euro). `paid_invoices` gains `amount_refunded`.
- **Server**: `modules/ads/meta-insights.ts` reads Insights by ad and day (account currency
  first, then pages of 500 by cursor; token in the header through `createGraphCaller`, now
  shared with the feeds); `rates.ts` reads Frankfurter and converts; `report.ts` matches tags to
  campaigns and ads and adds it all up; `service.ts` keeps visits, imports (a transaction under
  an advisory lock replaces the window), claims the day in `job_runs` from 04:00 UTC, prunes past
  Analytics' retention and builds the report; `routes.ts` serves `GET /admin/analytics/ads` and
  `POST /admin/analytics/ads/import`. Automations' `invoiceRefunded` listener keeps
  `paid_invoices.amount_refunded` (the highest total Stripe sent). `index.ts` checks the import
  hourly. The `ad_returns` tool is in `agent-tools/ad-tools.ts`.
- **Web**: `features/admin/ads-report.tsx`, the **Ads** view in Admin → Analytics (`view=ads`,
  `campaign=`).

Decisions made while building:

- Exchange rates come from the European Central Bank's daily reference rates through
  Frankfurter: keyless, free and stable. They're fetched only by an import, and only when a
  currency other than the store's is in play; a day without a fixing uses the latest before it.
- Revenue is credited to the last Meta visit within 7 days, which matches Meta's default 7-day
  click window, so the two numbers compare like for like. An order without a visit falls back
  to Meta's `fbc` cookie kept for its Purchase event.
- `META_ADS_ACCESS_TOKEN` is separate, because the Conversions API token Events Manager makes
  usually has no `ads_read`; it falls back to that token when unset.
- Meta visits aren't backfilled from past events: they count from the day this shipped.
- A store order's own invoice (a bundle that started a plan) is counted once, as the order.

### Part B in production (2026-12-04)

Live in #210 (093cf433); server and web deployed with #211 and #209.
- Migration 0117_ad-returns is applied (119 in all with #211): `ad_accounts`, `ad_spend`,
  `ad_visits`, `exchange_rates` and `paid_invoices.amount_refunded` exist.
- `/api/admin/analytics/ads` answers 401 signed out.
- No template point: the site patch had nothing of this part's.
- Production has no `META_AD_ACCOUNT_ID` or `META_ADS_ACCESS_TOKEN`, so nothing imports yet
  (BACKLOG, Needs you).

### Part C2 (2026-12-04)

Checked against each platform's own docs on 2026-12-03 and 2026-12-04 (Pinterest's v5
Conversions API, TikTok's Events API 2.0, Google's Merchant API `products/v1` and its developer
registration).

- One queue for every platform: `meta_events` gains `platform` (migration `0119_ad-platforms`,
  numbered at merge), unique per platform, event name and id. `createEventQueue` (`queue.ts`)
  is Meta's queue made general: claim with `for update skip locked`, backoff 1, 5, 30, 120 and
  360 minutes, a batch halved on a bad event, a seven-day limit, and the visitor's details
  scrubbed once sent or failed. A refused token pauses that platform alone, on its own
  `meta_settings` row (keyed by the platform), with the token's short hash so a new token sends
  at once.
- One neutral `ServerEvent` (`person.ts`) per report or Purchase; each connected platform's
  `payloadFor` writes its copy, with the same event id and the feed ids. Pinterest's names are
  its own (`page_visit`, `add_to_cart`, `initiate_checkout`, `checkout`), money goes as strings
  and Limited Data Use as `opt_out_type: "ldp"`; TikTok keeps Meta's names, hashes the phone as
  `+digits`, sends `limited_data_use` and always a page (the site's origin when there's none).
  Meta's Limited Data Use setting stands for the store on every platform.
- Errors by kind: TikTok answers most errors with HTTP 200 and a code, so its code is read first
  (40001, 40102, 40104 and 40105 are the token; 40016, 40100, 40132 and 40133 and anything from
  50000 are busy; other 4xxxx codes are one bad event; 0 and 20001, partly taken, are success).
  Pinterest's 401, 403 and 404 are the token, 400 and 422 a bad event, and it says which events
  in a batch it refused, so only those fail.
- Click ids: the browser keeps `epik` and `ttclid` from the landing page's address as `_epik`
  and `_ttclid` (a year, first-party, `SameSite=Lax`) only after a marketing yes and only while
  Pinterest's or TikTok's events are on (`serverEvents` on the public pixel config). The track
  route reads them (each copy falls back to the page's own parameters, as Meta's fbc does to
  `fbclid`), checkout's attribution keeps them for Purchase, and a withdrawn yes deletes them
  with Meta's.
- Test modes: Pinterest's is `?test=true` (events checked, not recorded), saved as "test";
  TikTok's is the test event code from its Events Manager. Admin routes `PUT` and `POST …/resume`
  under `/api/admin/store/meta/platforms/{platform}`, admins only, audited
  (`store.ad_platform_settings_updated`, `store.ad_platform_resumed`); `events_status` adds
  each platform's status and the events' platform.
- Google: the Google feed pushes too (`feedPushes`). Changed rows are inserted whole into an API
  data source (insert replaces), rows that left the feed are deleted (Google's feed has no
  archived state), 300 a run and five at once, continuing on the next runs. A refused row is
  named and kept as sent until it changes; the key or `GCP_NOT_REGISTERED` (401) stops the push
  for an admin; busy backs off as Meta's push does; the archive guard holds a large removal. The
  service account signs its own JWT (no SDK); the token is kept for its hour, less two minutes,
  and fetched again once on a 401. Google's stable `REASON` is the error's code.
- Open: Google's developer registration is a one-time call the store owner makes (documented in
  `deploy/RAILWAY.md`); a test Merchant Center account can't register, so the push can't be tried
  on one. If Merchant Center keeps fetching the feed's address as well, the two product sources
  overwrite each other; the card and the setup say to remove the fetch. Moving **Send changes**
  to another Google feed leaves the old feed's rows in Merchant Center, as with Meta.
- Unconfirmed (no official page states it): Pinterest's numeric error codes per cause and the
  oldest event it takes; the oldest event TikTok takes (both get the same seven days as Meta);
  whether Google's Merchant API answers a missing permission with 403 (it's treated as the key,
  like 401); which of Google's checks only show later as item issues rather than at insert; and
  when Google made developer registration mandatory.

### Part C2 in production (2026-12-04)

Live in #212 (9a8cc3f9); server and web deployed at 10:51Z.
- Migration 0119_ad-platforms is applied (120 in all). `meta_events.platform` defaults to
  'meta', and the event and due indexes are now per platform. Production has no queued events.
- `/api/admin/store/meta` and `/api/admin/store/meta/platforms/{platform}` answer 401 signed out.
- No template point.
- Production has none of the Pinterest, TikTok or Google Merchant settings, so each platform is
  off (BACKLOG, Needs you). Meta's part A settings are still unset too.
