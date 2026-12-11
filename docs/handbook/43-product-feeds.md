---
title: Product feeds for Meta, Google, Pinterest and TikTok
summary: Admin → Store → Feeds builds catalogue feeds for Meta, Google Merchant Center, Pinterest and TikTok (one row per variant in each platform's format and fields, at a private address, with its setup steps) with bad rows held back and that platform's reasons shown, a builder of rules, templates and custom labels, and pushes (Meta's catalogue, which archives rather than deletes, and Google's Merchant API) that hold for an admin when the platform refuses or a large removal looms; Meta's pixel and the server events to Meta, Pinterest and TikTok need a yes from the opt-in cookie banner, and the server sends ViewContent, AddToCart and InitiateCheckout from the browser's report and Purchase only from Stripe's paid webhook, with content_ids equal to the feed ids, one event id across platforms, and each platform paused alone when it refuses its token.
area: Product
order: 43
---

## What it does

PRD 103 part A made the store advertisable on Meta; part C1 adds Google Merchant Center,
Pinterest and TikTok feeds from the same builder. Part B puts Meta ad spend next to Stripe
revenue, with return on ad spend, in Admin → Analytics → Ads ([Analytics](analytics)). Part C2
sends the store's events to Pinterest's Conversions API and TikTok's Events API as well as
Meta's, and pushes the Google feed's changes through Google's Merchant API.

Admins can, in Admin → Store → Feeds (`/admin/store/feeds`, a tab beside Discounts):

- make a feed (up to 20) for one destination, picked when it's made: Meta (Facebook and
  Instagram), Google Merchant Center, Pinterest or TikTok. It's built at once and gets a private
  address for each file its platform reads, `/feeds/<id>/<token>.<format>`: Meta's XML and CSV,
  Google's XML and TSV, Pinterest's and TikTok's CSV. A new feed never sends to a catalogue on
  its own;
- on a feed's page (`/admin/store/feeds/<id>`):
  - copy an address, or make a new one (the old token stops at once), and follow the
    platform's own steps under them: Commerce Manager's scheduled feed, a Merchant Center
    product source fetched daily, a Pinterest data source, or a TikTok data feed schedule. Only
    admins see the address: for a viewer the token is masked;
  - set the rules: categories (a category takes its subcategories), tags, a price range,
    in-stock only, and whether opted-in digital products go in (never for Google: the switch
    is off and says why; for Pinterest and TikTok with a warning that neither says whether its
    catalogue takes them);
  - set the title and description templates (`{product}`, `{colour}`, `{size}`, `{material}`,
    `{pattern}`, `{brand}`, `{category}`, `{description}` and any option's name);
  - set the five custom labels: none, fixed text, top category, a tag by prefix, price bands,
    or bestseller by units in paid orders over N days;
  - on a Meta feed, switch on **Send changes to Meta** (one Meta feed at a time, only with the
    catalogue connected); on a Google feed, **Send changes to Google** (one Google feed at a
    time, only with the Merchant API's variables set; the card says to take the scheduled fetch
    of the address out of Merchant Center once it sends). Until the variables are set, the card
    names the missing ones.
    When sending stopped, the card says why: the platform refused the changes (its words, and
    **Send again**), or the next push would archive (Meta) or remove (Google) a large share of
    the rows (how many of how many, and **Archive and send** or **Remove and send**). A busy
    platform shows when the next try is;
  - read the first 25 rows as its platform reads them (its column names and words), every
    product's status (in, held back with that platform's reasons, left out by a rule), and the
    last fetches;
  - open a product's **Feed details** (brand, condition, gender, age group, Google category,
    digital opt-in, its own templates, each variant's GTIN and MPN), and set each category's
    Google category;
  - delete the feed;
- on **Events** (`/admin/store/feeds/events`, "Ad platforms' events"): every platform's sent,
  waiting and failed together; whether Meta's pixel, Conversions API and catalogue pushes are on
  and which environment variables are missing; Meta's test event code and Limited Data Use (on
  by default, and it stands for Pinterest and TikTok too); a card each for Pinterest and TikTok
  (server events on or off, their counts or the variables to set and where the platform makes
  them, Pinterest's **Test mode** switch and TikTok's test event code); and the last 50 server
  events, every platform's, with their platform and status. With the cookie banner off or only a
  notice, a warning says the ad platforms stay off until the banner asks for consent, with a
  link to the banner's settings; when a platform refused its token, a notice names it and says
  sending to it is paused (every event kept, the others still sending) with **Try again now**.

Viewers read every page and change nothing. Every write is audited.

The ad platforms need a marketing yes: the cookie banner on opt-in and the visitor's yes (or,
with the regional banner, a visitor it doesn't ask). With the banner off or only a notice,
nobody has said yes, so the pixel never loads and the server sends Meta, Pinterest and TikTok
nothing, Purchase included.
Visitors who said yes get Meta's pixel on the site, `/cart` and `/checkout`
(never in the app or the admin), a PageView on each of those pages, and ViewContent (product
page), AddToCart (an item added) and InitiateCheckout (the checkout form made) from the pixel
and the server under one event id. The server sends the same events, with the same id, to
Pinterest and TikTok when their variables are set; there's no Pinterest or TikTok tag in the
browser, only their click ids from the ad's address kept as first-party cookies for the server
to send. Purchase is the server's alone, raised when Stripe's webhook marks the order paid; the
thank-you page's pixel asks the server for that event and fires it with the same id once.

With no platform's variables set (production has none yet), nothing loads and nothing is sent;
the feeds still serve, and the server logs the missing names once at start.

## How it works

### The feed

`buildFeed` (`modules/feeds/build.ts`) is pure: a feed's config and a catalogue in, rows and a
report out. For each product:

1. **Ruled out** (left out, with the reason): a draft; a digital product without its opt-in, or
   with the feed's digital rule off; not in the feed's categories (walked up the parent trail);
   not tagged with any of the feed's tags; no variants within the price range or in stock; a
   store bundle that starts a subscription (feeds carry one-time prices only). Any other bundle
   goes in at its own price (store PRD 93, part D2), in stock while every item is
   (`bestUnits`), and counts as digital when nothing in it ships, so digital's rules apply.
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
   unavailable variant) and the labels. These are our own terms, which are Meta's field names;
   the destination then writes the row its way (below).
3. **Held back** (the row stays out, the reason shown): no image or a broken image address
   (only the address is checked: a site path or an http or https address; the image itself
   isn't fetched, so a dead link passes and Meta's own check reports it), no
   price or a zero price, no description, no brand, or a SKU shared with another variant (both
   go), plus the destination's own rules (below). A title over the destination's limit (Meta's
   200 characters) is cut and sent with a warning. A product with some rows in and some held is
   "in", with the held ones as warnings.

Template placeholders that are empty drop out with the separator before them
(`renderTemplate`). Price bands render in the store's currency ("Under £20", "£20 to £50",
"£50 and over"). Bestsellers are the top N products by units in paid orders over the last N days.

XML is RSS 2.0 with Google's `g:` namespace, which Meta and Google read; every value goes
through `escapeXml`, which also strips characters XML 1.0 can't carry. CSV is RFC 4180 and TSV
is tab-separated, both with every cell on one line (`oneLine` strips C0 and C1 control
characters, NEL included, and turns tabs and line breaks into spaces), and any cell starting
with `=`, `+`, `-` or `@` (an id or a price as much as a title) gets a leading space so a
spreadsheet never runs it as a formula (`csvCell`; the preview takes the space off again). TSV
cells aren't quoted, so `tsvCell` also guards a cell that starts with `"`: a spreadsheet strips a
wrapping quote on import and would run `"=HYPERLINK(...)"`.

### Destinations

`modules/feeds/destinations.ts` holds each destination's spec, checked against its own docs on
2026-12-02 (sources and what's unconfirmed in `docs/MARKET.md` and PRD 103's Part C1 notes):
the files it reads (`feedDestinationFormats` in contracts), its columns in order, its limits,
whether a missing brand holds a row back, what a stopped variant becomes, how it writes a row
(`write`) and what it would refuse (`check`). `buildFeed` uses the spec's limits while it builds
(title, description, brand, colour/size/material/pattern, product type levels, id length), asks
`check` for problems (held back) and warnings, and writes each row with `write`; `feedFiles`
makes the destination's files.

| | Meta | Google | Pinterest | TikTok |
| --- | --- | --- | --- | --- |
| Files | XML, CSV | XML, TSV | CSV, every cell quoted | CSV |
| Id column | `id` | `id` (50 max) | `id` (127 max) | `sku_id` |
| Availability | `in stock` | `in_stock` | `in stock` | `in stock`, `discontinued` |
| Stopped variant | `status: archived` | left out | left out | `discontinued` |
| Missing brand | held | held | goes | held |
| Digital (opted in) | goes | never (left out) | goes, warned | goes, warned |
| Title / description | 200 / 9,999 | 150 / 5,000 | 500 / 10,000 | Meta's |

- **Google** also holds back a brand it refuses ("N/A", "Generic", "No brand", "Does not exist";
  the site's name fills an empty brand, so the advice is always a real brand) and clothing (a
  Google category under "Apparel & Accessories" by name) without a gender, an age group and a
  colour; it warns on a GTIN whose check digit is wrong (`gtinChecks`). Ages are Google's five (a
  teen goes as adult, "all ages" as none). A product with one variant goes without
  `item_group_id` (`groupsVariantsOnly`). Extra images go as one comma list in the TSV and one
  element each in the XML. Shipping isn't sent: the setup steps say to set it in Merchant
  Center's shipping settings, which Google takes instead.
- **Google and Pinterest** have no way to say a variant stopped, so a switched-off variant is
  left out, and while its siblings go in, the product carries a warning naming it ("Switched
  off, so left out ...: Ink / L").
- **Pinterest** cuts colour, size, material and pattern to 30 characters and product type to
  five levels, and quotes every CSV cell as its spec asks.
- **TikTok** keeps three levels of the Google category and warns when the image address doesn't
  end in JPG or PNG (the store's images are WebP), rather than holding the row.
- Links carry `utm_source=<destination>`.

Pinterest and TikTok only fetch: only a Meta or a Google feed pushes (`feedPushes`). Creating
a Pinterest or TikTok feed with `push`, asking one to push, or sending one again after a hold
(`resumePush`) answers 400 ("Only Meta's and Google's feeds send their changes"). A feed that
sends changes can't change destination (409, "Switch sending off first"), since what it sent
stays in the platform; once sending is off it can, and leaving Meta or Google clears its push
state (rows sent, hold, status, batches, retries). `toFeed`, and so `feed_health`, give a feed
that can't push no push state, and only Meta feeds' batches are read back. The address stays
when the destination changes (`PUT` or `update_feed_rules`), and the next build writes the new
files.

### Builds, fetches and pushes

`createFeeds` (`modules/feeds/service.ts`) keeps each feed's last build (the XML where its
destination reads one, its CSV or TSV text in the `csv` column, a hash of the files and report,
counts and the product report) on `store_feeds`, with its `destination` (default `meta`). A save of a feed rebuilds that
feed's files before answering (`buildNow`, which never pushes); a save of a product's feed
details or the categories answers at once and queues a build in the background (`queue()`). The
server's schedule calls `tick()` every two minutes, and the server and its routes share one
`feeds` (`createApp`'s `givenFeeds`).

A build that may push holds a lease: the `job_runs` row `feeds:build`, claimed when its time is
over 90 seconds old, renewed (a compare-and-set on that time) before each feed and each batch
sent, and let go at the end. A replica that lost it stops with `LeaseLost` before sending
anything, so two never overlap or send twice. Only a leased build pushes; a queued build waits
up to half a minute for another replica's lease.

Each build first stamps what it reads (`catalogueStamp`, one query: products, every variant's
stock and availability, categories and their links, feed details, store and site settings,
paid orders) and skips a feed whose stamp, with its own last change, is the one it last built
from, unless its build is an hour old or a push retry is due. Bestsellers are counted once per
build (`topSellers`). `list()` and `serve()` read only the columns they need, never every feed's
files.

`serve()` answers `/feeds/<id>/<token>.<format>` (mounted at the site's root, proxied by Caddy
and Vite) from the stored build, for the formats its destination reads (`.tsv` as
`text/tab-separated-values`). The token is 32 hex characters compared in constant time; a wrong
or old token, a made-up feed, a format the destination doesn't read or another extension all
answer the same 404. Files are
`no-store`, `noindex, nofollow` and `no-referrer`. Each fetch is logged with its user agent; the
last 50 per feed are kept.

With `META_CATALOG_ID` and `META_CAPI_ACCESS_TOKEN` set, a leased build of the Meta feed marked
**Send changes** compares each row's mark with what was last sent (`pushedRows`: its hash,
after `a:` when it went archived) and sends only the changed rows as `UPDATE` (each with its
`status`), and the rows that left the feed as `UPDATE` with `status: archived`, never `DELETE`,
so Meta keeps their history and a row that comes back picks it up again. They go 1,000 at a time
to the catalogue's `items_batch`; the first push sends every row.

- **Results.** Meta answers each call with a handle and works through it later. The next
  `tick()` asks `check_batch_request_status` for each (the token in a header, never the
  address) and, once all are back, writes on the feed what Meta took and what it refused, by row
  id (`pushStatus`, "Meta took 4 of 5 changes and refused 1: …"). A batch not finished after a
  day is reported as such.
- **Busy.** A rate limit, 5xx or timeout backs the push off 2, 5, 15, 60, 180, then 360 minutes
  (`pushFailures`, `pushRetryAt`).
- **Refused.** Anything else (a bad token, a bad row Meta won't take) stops pushing with Meta's
  words (`pushHold: {kind: "refused"}`) until an admin sends again.
- **Mass archive.** A push that would archive at least 10 rows and more than 20% of those Meta
  shows from the feed (`feedArchiveGuard`) is held (`pushHold: {kind: "archive", archive, of}`)
  in case a rule or a bulk change left out more than meant. Fixing the feed sends on its own;
  otherwise an admin agrees on the feed's page, which allows that many for the next push.

`POST /api/admin/store/feeds/:id/push` (admins only, `store.feed_push_resumed`) sends again
after either hold. No agent tool switches pushing on or sends a held push. The file Meta fetches
drops held-back and left-out rows at once; only the push waits.

Moving **Send changes** to another feed leaves the old feed's items in the catalogue as they
were last sent: the new feed starts from nothing sent, and nothing archives the old one's rows
(an open point in PRD 103).

With every `GOOGLE_MERCHANT_*` variable set (`merchantConfig`, `createMerchant` in
`google.ts`), a leased build of the Google feed marked **Send changes** pushes through the
Merchant API instead (`pushGoogle`). Google takes one row a call, so there are no batches to
read back:

- **What goes.** Each changed row is inserted whole (`productInputs:insert` into the API data
  source, which replaces the row Google has: `productInputOf` maps the feed's row to Google's
  `productAttributes`, prices in micros, enums upper case) under the feed label and language
  set on the server; each row that left the feed is deleted (Google's feed leaves stopped
  variants out, so there's no archive to send, and a row already gone is fine). 300 rows a run,
  five at once; the rest go on the next runs, two minutes apart (`pushRetryAt` set to now), and
  the status says how many are left.
- **Refused rows.** A row Google refuses (a 400, like `INVALID_PRICE_MUST_BE_POSITIVE`) is named
  in the status ("Google refused 1: TEE-M: …") and not sent again until it changes; the rest go.
- **Busy** (429, 5xx, timeouts) backs off as Meta's does. **The key** (a refused service
  account, `GCP_NOT_REGISTERED`, an account or data source it can't reach: 401, 403, 404, or a
  key that can't sign) stops pushing with Google's words until an admin sends again.
- **Mass removal.** The same guard as Meta's archive (at least 10 rows and more than 20% of
  those Google has from the feed) holds it ("Held: this would remove 305 of the 307 rows Google
  has"), and the admin's yes holds until the last of that removal has gone.
- **Sign-in.** The service account signs a JWT with its key (`RS256`, scope `content`) and swaps
  it for an hour's token, kept until two minutes before it ends and fetched again once if Google
  answers 401. Neither the key nor the token goes in an address, a log or an error.

If Merchant Center also fetches the feed's address, the two product sources overwrite each
other's rows (the same id, feed label and language), so the setup (`deploy/RAILWAY.md`, "Ad
platforms' server events and Google's Merchant API") ends by removing the fetch.

### Events

`createMetaEvents` (`modules/feeds/events.ts`) owns the events, for every platform. The browser
reports what happened to `POST /api/store/meta/events` (`metaTrackSchema`: a product and maybe
a variant, a variant and quantity, or an order). The server:

- refuses it (answers `null`, queues nothing) when the visitor hasn't said yes to marketing
  (the consent gate's `marketing`, from `marketingAllows`), is a bot by user agent, is signed in
  as staff (`opensAdmin`) or impersonating, or the product, variant or order isn't what it says
  (a draft, a variant of another product, a variant switched off for AddToCart, an order (found
  by its unguessable id) that isn't pending or is over an hour old);
- works out `content_ids` (feed ids), contents, value and currency from its own records, never
  the browser's numbers. For an order (`orderContentsOf`), a bundle is its own line at its
  price, as the feed carries it, and its items aren't named again (store PRD 93, part D2); the
  value is what the order cost;
- builds one platform-neutral `ServerEvent` (`person.ts`: the visitor's hashed email, phone and
  `external_id` from the visitor id, the IP and user agent, `_fbp`, `_fbc` or one made from
  `fbclid` in the page address, and Pinterest's `_epik` and TikTok's `_ttclid` cookies, or the
  `epik` and `ttclid` in the page address) and queues each connected platform's copy in
  `meta_events` under its `platform`, written by that platform's `payloadFor` (`metaEvent`,
  `pinterestEvent`, `tiktokEvent`) with its test code and Limited Data Use (read in the
  caller's transaction), and answers the pixel's copy (`name`, `eventId`, `data`). The page
  address is used, as `event_source_url` and for the click ids, only when it's on the site's own
  origin (`sitePage`, against `APP_ORIGIN`).

InitiateCheckout's event id is `checkout:<orderId>`; ViewContent and AddToCart use the
browser's random id. A second report with the same platform, event name and id is ignored.

Each platform's copy, in its own words:

| | Meta | Pinterest | TikTok |
| --- | --- | --- | --- |
| Where | `/{dataset}/events` | `/v5/ad_accounts/{id}/events` | `/open_api/v1.3/event/track/` |
| Names | ViewContent, AddToCart, InitiateCheckout, Purchase | `page_visit`, `add_to_cart`, `initiate_checkout`, `checkout` | Meta's names |
| Click id | `fbc` | `click_id` from `_epik` (or `epik` on the page) | `ttclid` from `_ttclid` (or on the page) |
| Phone | hashed digits | hashed digits | hashed `+digits` |
| Money | numbers | strings | numbers |
| Limited Data Use | `data_processing_options` | `opt_out_type: "ldp"` | `limited_data_use` |
| Test | the test event code | `?test=true` while **Test mode** is on | the test event code |

Every copy carries the same event id, the feed ids as its content ids, the order id for
Purchase, and the page (TikTok, which requires one, gets the site's origin when there's none).

Purchase comes from billing: `meta.hooks` joins `storeOrderHooks` in `combineHooks`, and when
the order writer has marked a store order paid (checkout completed, or an async payment
succeeded), it queues `Purchase` with event id `purchase:<checkoutSessionId>` and order id the
order number, in the same transaction, once (the event id is unique), and only when the order's
attribution says `tracked` (the buyer had said yes to marketing and wasn't staff or a bot when
checkout started; older orders send nothing). The buyer's email, phone and country go hashed.
`GET /api/store/meta/purchase?session=` gives the thank-you page the pixel's copy once the order
is paid, under the same consent and staff checks.

Queued events go in the background: right after a report or the webhook (`kick()`), and every
30 seconds, each platform's from its own queue (`createEventQueue` in `queue.ts`, one run at a
time per platform, claimed with `for update skip locked`). What a no means depends on its kind
(`metaErrorKind`, `pinterestErrorKind`, `tiktokErrorKind`, which reads TikTok's code before
its HTTP status, since TikTok answers most errors with a 200):

- **The token** (Meta's codes 190, 102, 10, 200 to 299, or an id it can't reach; Pinterest's
  401, 403 or 404; TikTok's 40001, 40102, 40104 or 40105): that platform's queue pauses for six
  hours with every event kept and not counted as an attempt (its `meta_settings` row, keyed by
  the platform: `paused_until`, `pause_reason`, and `paused_token`, a short hash of the token);
  the other platforms keep sending. Events shows it. A new token sends at once; after fixing the
  token's permissions in the platform, **Try again now** (`POST /api/admin/store/meta/resume`,
  `store.meta_resumed`, or `POST /api/admin/store/meta/platforms/{platform}/resume`,
  `store.ad_platform_resumed`; admins only) does.
- **One event** (Meta's code 100, Pinterest's 400 or 422, TikTok's other 4xxxx codes): the batch
  is split in halves until the bad event is alone; it fails and the rest go. Pinterest also says
  which events in a batch it refused, and only those fail.
- **Busy** (rate limits, 5xx, timeouts, TikTok's busy codes): backs off 1, 5, 30, 120 and 360
  minutes, then fails.
- Anything else fails at once.

An event older than 7 days fails without sending. `user_data` is removed from the row once it's sent or failed. Rows are
pruned after 30 days.

Pinterest's **Test mode** and TikTok's test event code are saved on their `meta_settings` rows
(`PUT /api/admin/store/meta/platforms/{platform}`, admins only,
`store.ad_platform_settings_updated`); a code for any other platform answers 400.

### The pixel

`features/feeds/pixel.ts` installs Meta's `fbq` loader only when `marketingAllowed()`
(lib/consent: the banner on opt-in and a yes), the dataset id is set and the banner is on
opt-in (`GET /api/store/meta/pixel`, public by nature, answers the id only then, and
`serverEvents` while Pinterest's or TikTok's events are on), the visitor isn't staff or
impersonating and the page isn't a preview. It turns off Meta's automatic events
(`autoConfig false`), sets Limited Data Use, `init`s and tracks PageView on site, cart and
checkout paths. Under the same checks, while `serverEvents` is on, it keeps the page address's
`epik` and `ttclid` as the first-party cookies `_epik` and `_ttclid` for a year
(`keepClickIds`), which the track route and checkout's attribution read. `trackMeta` posts the
report (with or without Meta's pixel) and fires the server's answer with `{ eventID }` when the
pixel is there; `trackMetaPurchase` does the same for the thank-you page once per session in
`sessionStorage`. A revoked yes deletes `_fbp`, `_fbc`, `_epik` and `_ttclid` (on the host and
each domain above it, `forgetAdCookies`) and reloads the page (`onRevoked`), as the pixel
can't be unloaded.
Calls sit in the product details block (ViewContent), the cart's add mutation (AddToCart), the
checkout page (InitiateCheckout, once per visit) and the complete page (Purchase).

A site with its own Content Security Policy must allow `connect.facebook.net` (script) and
`www.facebook.com` (image and connect) for the pixel.

### Settings

`META_DATASET_ID` turns the pixel on, plus `META_CAPI_ACCESS_TOKEN` the Conversions API, plus
`META_CATALOG_ID` pushes. `META_GRAPH_VERSION` (default `v27.0`) pins the Graph API version.
`metaConfig` reads them; `missingMetaSettings` names what's unset.
`PINTEREST_AD_ACCOUNT_ID` and `PINTEREST_CONVERSIONS_TOKEN` turn Pinterest's events on,
`TIKTOK_PIXEL_CODE` and `TIKTOK_EVENTS_ACCESS_TOKEN` TikTok's, `GA4_MEASUREMENT_ID` and
`GA4_API_SECRET` Google Analytics 4's Measurement Protocol, `SGTM_ENDPOINT` (with optional
`SGTM_PREVIEW_HEADER`) Server-Side GTM forwarding, `GTM_CONTAINER_ID` first-party GTM container
loading (Part C), and `GOOGLE_MERCHANT_ACCOUNT_ID`,
`GOOGLE_MERCHANT_DATA_SOURCE_ID`, `GOOGLE_MERCHANT_SERVICE_ACCOUNT` (the JSON key, or base64 of
it; an unreadable one is named, never shown) and `GOOGLE_MERCHANT_FEED_LABEL` the Google push,
with `GOOGLE_MERCHANT_LANGUAGE` (default `en`); each platform's `missing…Settings` names what's
unset. No token or key leaves the server: not in the bundle, the API, the audit or the logs.
The request log writes a feed's address as `/feeds/<id>/:token.xml` (or `.csv`, `.tsv`;
`loggedPath`). The test event codes and Limited Data Use are rows in `meta_settings`, one per
platform.

Ad spend (part B) takes `META_AD_ACCOUNT_ID` (digits, `act_` allowed) and a token with
`ads_read`: `META_ADS_ACCESS_TOKEN`, or the Conversions API token when that one has it. The
Graph call is the same as the feeds' (`createGraphCaller` in `feeds/meta.ts`); the import and
the report live in `modules/ads/` and are described in [Analytics](analytics).

## Where it lives

- `packages/contracts/src/feeds.ts`: limits, `feedItemId`, rules, labels, feed input and the
  no-defaults update schema, the health report, product details, Meta's status, settings,
  events and the browser's track input.
- `packages/db/src/schema/feeds.ts`, migrations `0076_meta-feeds.sql` and
  `0119_ad-platforms.sql` (`meta_events.platform`): `store_feeds`, `store_feed_fetches`,
  `store_feed_products` (a product's feed details), `store_feed_categories`, `meta_events`,
  `meta_settings`.
- `apps/server/src/modules/feeds/`: `build.ts` (rows, validation, XML, CSV and TSV),
  `destinations.ts` (each destination's columns, words, limits and rules), `service.ts`
  (feeds, builds, Meta's and Google's pushes, details), `events.ts` (track, Purchase, each
  platform's copy), `queue.ts` (the event queue, its pauses and backoff), `person.ts` (the
  neutral `ServerEvent` and hashing), `meta.ts` (the Graph adapter and settings),
  `pinterest.ts`, `tiktok.ts` and `google.ts` (each platform's payload, errors and adapter),
  `routes.ts` (admin, public and file routes), `index.ts` (`feedsFor`, `metaEventsFromEnv`).
- `apps/server/src/modules/agent-tools/feed-tools.ts`: `create_feed`, `update_feed_rules`,
  `feed_health`, `events_status`.
- `apps/server/src/modules/store/checkout-routes.ts`: records `tracked` (a marketing yes) on
  the order's attribution.
- `apps/server/src/modules/consent/gate.ts`: sets `marketing`; `packages/contracts/src/consent.ts`:
  `marketingAllows`.
- `apps/web/src/features/feeds/`: `pixel.ts`, `queries.ts`, `admin/list.tsx`, `admin/feed.tsx`,
  `admin/details.tsx`, `admin/events.tsx`, `admin/destinations.tsx` (each platform's name,
  where its address goes and its setup steps).

## Change it

### Add a field to the rows

Set it in `buildFeed`'s row and add it to the field list of each destination that takes it in
`destinations.ts` (`metaFields`, `googleFields`, ...), under that destination's name if it
differs (in its `write`); if a product sets it, add it to `feedProductDetailsSchema` and the
Feed details dialog. Every format picks it up.

### Add a hold-back rule

Push a problem in `buildFeed`'s variant loop with words an admin can act on; for one
destination only, return it from that destination's `check`. Add a unit test with a product
that trips it.

### Add an event

Add it to `metaEventNames` and `metaTrackSchema`, work its contents out on the server in
`track`, and call `trackMeta` where it happens. Never take a price or quantity the server can't
check.

### Add another destination

1. Read the platform's own spec and setup help; record what's confirmed, with links and the
   date, in `docs/MARKET.md` and the PRD.
2. Add it to `feedDestinations`, `feedDestinationLabels`, `feedDestinationFormats`,
   `feedTitleLimits` (and `feedIdField` or `feedTakesDigital` if it differs) in contracts.
3. Give it a spec in `destinations.ts`: its columns, limits, `needsBrand`, `stopped`, `write` and
   any `check`. Keep `feedItemId` as the id so its events match.
4. Give it a name, where its address goes and its setup steps in the web's
   `admin/destinations.tsx`.
5. Test its rows (a variant product, a compare-at price, a digital product, a missing brand and
   GTIN) in `tests/unit/feeds.test.ts`, and its files over HTTP in
   `tests/integration/feed-presets.test.ts`.

## Rules

- The feed's ids and the events' `content_ids` both come from `feedItemId`. Never build an id
  anywhere else.
- Purchase is raised only by billing's webhook hook, never by a browser request, and only for an
  order whose attribution says `tracked`.
- No pixel and no server event without a marketing yes (`marketingAllows`: opt-in and a yes),
  and none for staff, impersonation, previews or bots.
- Rows that leave a Meta feed are archived in the catalogue, never deleted; rows that leave a
  Google feed are deleted from the API data source. A push that would archive or remove a large
  share waits for an admin, as does one the platform refused; agents can't send either.
- Only a leased build pushes.
- Every platform's token and Google's key stay on the server. Tests never call a platform: they
  pass a fake `MetaGraph`, a fake `fetch` to Pinterest's and TikTok's adapters, and a fake
  `MerchantApi`.
- A platform that refuses its token pauses alone; the others keep sending.
- A bad row is held back with its reason; it never stops the rest of the feed.
- Digital products never go to Google. Only Meta and Google feeds push.
- Every value in the XML goes through `escapeXml`; every CSV cell through `csvCell` and every
  TSV cell through `tsvCell` (both `oneLine`, TSV guarding a leading quote too).
- Admin routes check the role on the server; viewers only read. Every write is audited
  (`store.feed_*`, `store.meta_settings_updated`, `store.meta_resumed`,
  `store.ad_platform_settings_updated`, `store.ad_platform_resumed`). Only admins read a feed's
  address.
- Update schemas carry no defaults (Zod's `.partial()` keeps them), so a save changes only what
  it sends.

## Check it

```sh
pnpm --filter @repo/server exec tsx --test tests/unit/feeds.test.ts tests/unit/ad-platforms.test.ts tests/unit/ad-platforms-ga4-sgtm.test.ts tests/unit/tracking-proxy.test.ts tests/unit/agent-tools.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test --test-concurrency=1 tests/integration/feeds.test.ts tests/integration/feed-presets.test.ts tests/integration/ad-platforms.test.ts tests/integration/store-checkout.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/meta-feeds.spec.ts
```

- `apps/server/tests/unit/tracking-proxy.test.ts`: strict PostHog path allowlist & traversal
  blocking, US/EU asset CDN resolution, GTM / sGTM / gtag script proxy headers & clean 502s,
  cookie & Authorization stripping, server-side consent blocking on PostHog ingest, and
  `POST /api/t/collect` validation.

- `apps/server/tests/unit/feeds.test.ts`: rows per variant with every field, templates and
  dropped separators ("Default alive tee, Bone, M"), labels, rules, hold-back reasons, duplicate
  SKUs, digital products, XML escaping and stripped control characters, CSV quoting and formula
  guarding in every column, hashing and `fbc`, `sitePage`, `metaErrorKind`, `batchStatusOf`, and
  the adapter (handles back from `items_batch`, batch status by GET with the token in a header);
  per destination: Google's exact row for a variant tee with a compare-at price, its TSV and its
  repeated XML images, Pinterest's quoted CSV and 30-character attributes, TikTok's `sku_id`,
  three category levels and `discontinued`, digital products never in Google's feed and warned
  in Pinterest's and TikTok's, a missing brand (held for Google and TikTok, not Pinterest), a
  brand Google refuses (and the site's name as one), clothing without a gender, an age group or
  a colour, an id over Google's 50, GTIN check digits, no `item_group_id` on Google for a product
  with one variant, TSV cells guarded against formulas and a leading quote, C1 controls
  stripped, and stopped variants left out of Google's and Pinterest's feeds, named on the
  product.
- `apps/server/tests/unit/ad-platforms.test.ts`: each platform's payload (names, click ids,
  hashed phone forms, money, Limited Data Use, a bare visitor) and error kinds; Pinterest's and
  TikTok's adapters over a fake `fetch` (address, header, test mode and code, Pinterest's
  per-event refusals, TikTok's 20001 as taken and its codes); `priceOf` and `productInputOf`;
  the service account read as JSON or base64; the Merchant adapter against a generated key (the
  JWT's claims and signature, the insert and delete addresses with the encoded name, a 404 on
  delete as fine, the token kept and fetched again near its end or after a 401, Google's
  `REASON`s as the error's code, a key that can't sign never shown).
- `apps/server/tests/unit/consent.test.ts`: `marketingAllows` in every mode;
  `page-preview.test.ts`: a feed's token left out of the request log.
- `apps/server/tests/integration/feeds.test.ts`: 401, 403 and read-only viewers who never see
  the address; a new feed that doesn't push until the admin's switch; Meta's batch results read
  back; XML and CSV over HTTP and the 404s; health, preview and fetches; a new address; feed
  details and Google categories in the background; a stock change pushing one row; another
  replica's lease; an unchanged catalogue skipped; a busy Meta backed off; a refusal held until
  an admin sends again (a viewer can't); a mass archive held, confirmed and sent as archive
  updates; the pixel's config only on opt-in; modes off, notice and opt-in yes and no for
  events and checkout's `tracked`; ViewContent and AddToCart ids matching the feed, the payload
  sent (fbp, fbc from fbclid, Limited Data Use, test code) and scrubbed, deduped; a switched-off
  variant and a foreign page address; staff, bots, drafts and Purchase from the browser
  refused; InitiateCheckout; Purchase from the webhook once, with hashed email and phone, and
  none for an untracked buyer or staff; a bad event split out of its batch; a refused token
  pausing the queue, a new token or an admin resuming it; everything off without the variables;
  the agent tools; the audit.
- `apps/server/tests/integration/ad-platforms.test.ts`: each platform's status without its
  keys; the consent and staff gates; one report fanned out to Meta, Pinterest and TikTok with
  their click ids from cookies or the page, scrubbed once sent and deduped; Pinterest's
  per-event refusal; TikTok's refused token pausing TikTok alone and resumed (401, 403 for
  others); test codes per platform; Purchase from the webhook once per platform; Google's push
  (changed rows only, a refused row not sent again, a removed row, a refused key held and sent
  again, 300 a run with the rest on the next, the removal guard and its yes held to the end, one
  sending Google feed); the audit.
- `apps/server/tests/integration/feed-presets.test.ts`: Google, Pinterest and TikTok feeds over
  HTTP (each format its platform reads, the rest 404), the TSV read back as the preview, a
  digital product never in Google's and a brand Google refuses held with its reason, pushes
  allowed for Google and refused for Pinterest and TikTok, a sending feed refused a new
  destination (409) and a moved one cleared of its push state, push state never shown or
  resumed on a feed that can't push, 401, 403
  and a viewer without the address, the agent tools with the destination and `byDestination`, the
  audit with the destination.
- `apps/web/tests/e2e/meta-feeds.spec.ts`: a Google feed picked when made (its XML and TSV
  addresses, Merchant Center's steps, `in_stock` in the preview, no Meta push card, the digital
  switch off) and a TikTok feed (a name of its own kept, one CSV address, TikTok's steps,
  `sku_id`, Google's push switch off until its variables are set); a first feed from the empty
  state, a held product fixed, the builder saved; a mass archive held and sent; a Google feed
  switched to send, and its held removal sent; the Events page, its consent warning and a paused
  queue resumed, Pinterest's test mode, TikTok's test code and paused token, and every
  platform's rows; a viewer without the address; the pixel and the click-id cookies only after
  a yes in opt-in, never with the banner off or a notice, never for staff.
