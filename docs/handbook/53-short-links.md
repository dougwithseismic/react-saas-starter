---
title: Short links and QR codes
summary: Admin → Links (PRD 148, parts A and B) makes /go/<key> links that send people to a page of the site or an https:// address that can change while the printed QR code stays the same; history with restore, scheduled swaps, expiry with a fallback; clicks and scans recorded in the background with daily counts, unique visitors, referrers, countries and devices; sign-ups, subscriptions and orders within 30 days credited to the last link followed, net of refunds; QR codes in SVG, PNG and print-sheet PDF, checked to scan; a daily health check with an alert and a line in the weekly report; Analytics → Links. Part B adds a Share button on pages, posts, products, courses and events that makes (or reuses) a link that follows the thing to a new address, share cards for social apps, a destination per device, and rotation between destinations by weight or by a bandit on a PRD 32 goal or revenue, with the winner picked by hand or automatically. Part C1 adds the site's own short domain (go.example.com/<key>, added at the host through an adapter and live once it answers as this site) and moving links from Bitly, Rebrandly, Short.io and Dub by their CSV export or a pasted API key. Part C2 lists each approved affiliate's /r/ links among them, read-only and marked, with the same clicks, scans, revenue, stats and QR code, while /r/ itself (cookie, attribution, commissions) stays the affiliates' route.
area: Product
order: 52
---

## What it does

A short link is `/go/<key>` on the site's own domain. It sends people on to a page of the site
or any `https://` address, and where it goes can change at any time: the link and its QR code,
once printed, never do. Admins make and change links in **Admin → Links** (Growth); viewers,
including the demo account, read everything and change nothing.

- **Destination, tags and UTM.** A destination is a site path or an `https://` address. A site
  page gets the admin's UTM tags plus defaults for the empty ones (`utm_source` `link` or `qr`,
  `utm_medium` `short-link` or `qr`, `utm_campaign` the key), so first-party analytics attribute
  the visit; an address elsewhere gets only the admin's. The editor shows the final address
  (`linkFinalUrl`, shared with the server).
- **History and swaps.** Every change of destination is a row in `short_link_changes`
  (`created`, `edit`, `restore`, `schedule`) and can be restored. A swap is a destination for a
  time; the server's minute tick applies due swaps.
- **Expiry.** A date, a number of clicks and scans, or both. An expired link goes to its
  fallback, or `/`.
- **Archive, never delete.** An archived link leaves the list and keeps redirecting.
- **The key locks after first use.** Once a link has a click or scan, its key can't change
  (409). Keys are unique across short links and affiliates' `/r/` links and codes, checked
  both ways.
- **Stats.** 7 days, 30 days, 12 months or all time: clicks and scans per day or month,
  unique visitors, top referrers, countries, devices, systems and browsers, and conversions.
- **Attribution.** A sign-up, a subscription invoice or a store order (products, courses and
  tickets) counts for the link the same visitor or account followed last, within 30 days
  before it. Revenue is invoices net of refunds (store-order invoices left out, as the order
  counts) plus orders' totals less their refunds.
- **QR codes.** SVG, PNG at 512, 1024 or 2048 px, and a one-page PDF on A6, A5 or A4 at
  300 dpi. Ink is the site's neutral colour unless the admin picks one that contrasts; dots,
  eyes, a mark in the middle (the app icon, else the favicon, or a library image) with high
  error correction, and a frame with a call to action. A design that fails the contrast check
  or doesn't decode is refused (422) with the reason.
- **Health.** Once a day every live link's destination is checked. A broken one is flagged in
  the list and on its page, raises the `link.broken` alert when it newly breaks, and is listed
  in the weekly report.

Part B:

- **Share.** A Share button in the page and post editor's top bar and in a product, course or
  event's admin header makes a link for that thing on its first press and reuses it after:
  the slug as the key when it's free (else a random one), the title as the name, the slug as
  the campaign tag. The dialog shows the QR code, the address to copy (and the system share
  sheet where there is one), SVG, PNG and print-sheet downloads, and a way into the link. A
  viewer sees the link if there is one and makes nothing. Parts, overlays and mode pages have
  no address and get no button; an event only gets one when it's public with a slug.
- **Following.** A link made with Share stores its subject (`subject_kind`, `subject_id`). If
  the thing's address changes (a new slug, a product moved onto its own page), the next visit
  goes to the new address and the link's destination is updated with a `follow` change.
  Sending the link anywhere else stops it following.
- **Share cards.** A title, description and image for the card social apps and chats draw.
  Empty fields are the destination's own: for a page of the site its title, description and
  `/og/<path>.png` share card. Only when the link has a field of its own do social apps get a
  card page; search engines always get the redirect.
- **Devices.** A destination for iPhones and iPads, one for Android and one for computers.
  An empty one goes where the link goes; other phones always do. An expired link goes to its
  fallback whatever the device. An address elsewhere gets only the link's own tags.
- **Rotation.** The link's destination is arm A; up to four more (B to E) split new people by
  weight, each person kept on theirs. "Shift to the best" makes it a bandit: once every arm
  has had 100 people it sends more to the one most likely best, by people reaching a goal
  (registered events, as experiments use) or by revenue per person. Results show visitors,
  the goal or revenue per visitor, the chance each is best and its share now. **Send
  everyone** moves the link to an arm and stops the rotation (a `winner` change); with "Send
  everyone to the winner" on, the tick does it once one is 95% likely best.

Part B2:

- **Import.** Admin → Links → Import takes a CSV (chosen or pasted, up to 1,000 links): a header
  row naming the columns, then a link a row. Destination (or URL, Long URL…) is needed; Key,
  Title, Tags (split at commas, semicolons or `|`) and the five UTM tags are read too. A blank
  key gets a random one. Rows that can't be links, a key used twice in the file and a key
  another link or an affiliate has are refused with their line and why; the rest are made
  together, each with a `created` change. The dialog counts as you paste, with the server's
  parser; only the server knows which keys are taken.
- **Export.** Every link, live then archived, as CSV: the import's columns first (so the file
  is a template), then the short link, clicks, scans and revenue over 30 days, clicks and
  scans ever, health, archived and the day it was made. A content export: the demo viewer
  downloads it too.
- **Agent tools.** `list_links`, `get_link_stats` and `get_link_qr_code` read (viewers too);
  `create_link` and `set_link_destination` (now, or a scheduled swap with `at`) write, off
  until an admin turns them on, and are audited as the admin's change. A tool names a link by
  its key or id. Over MCP the QR code comes back as a PNG image beside its JSON.
- **The API.** The admin routes (`/api/admin/links/**`, tagged "Short links admin" in
  `/api/openapi.json`) are the public API for a signed-in admin. A personal access token
  reaches the same operations through MCP's tools; tokens don't open the REST routes.

Part C1:

- **Short domain.** One host of the buyer's (`short_link_domains`, one row), set in Admin →
  Links → Short domain. Saving adds it at the host (`DomainHost`: Railway's API when
  `RAILWAY_API_TOKEN`, `RAILWAY_WEB_SERVICE_ID`, `RAILWAY_PROJECT_ID` and
  `RAILWAY_ENVIRONMENT_ID` are set, else by hand), stores the DNS records to show and checks
  once; **Check again** reads the records and probes the domain. It's `live` once
  `https://<host>/.well-known/short-link-domain` answers this site's token. Only then do links
  (`url`, `qrUrl`), QR codes, print sheets and share cards use `https://<host>/<key>`;
  `/go/` on the site keeps working forever. Removing it takes it off the host (only if this
  added it there) and goes back to `/go/`. The site's own addresses are refused (422): its host,
  its apex or `www.` twin, `api.` and `mcp.` on its apex, and `MCP_URL`'s host.
- **Its addresses.** On the short domain, once it's live, `/<key>` and `/go/<key>` answer 302
  to `<site>/go/<key>`, an affiliate's link key or code to `<site>/r/<key>`, `/` to the site's
  home, with the query kept (`?qr`). The visit is recorded, attributed and given its cookies
  by the site's own `/go/` and `/r/`, on the site's domain, so nothing about counting,
  cookies or commissions changes.
- **Moving from another tool.** The import reads Bitly's, Rebrandly's, Short.io's and Dub's CSV
  exports as they are, and `POST /api/admin/links/import/fetch` reads an account's links from
  their APIs with a key pasted for that request (never stored or logged) into the same CSV
  (Old short link, Destination, Title, Tags), up to 1,000. A moved link keeps its old key
  (lowercased) where it's free, else gets a random one (`newKeys`); its old address is kept in
  `short_links.imported_from` and shown on its page; an `http://` destination becomes
  `https://`. The dialog says per domain whether the old addresses can keep working: never on
  a shared domain (bit.ly, rebrand.ly, short.gy, dub.sh and the rest in `sharedDomains`),
  and on the buyer's own branded domain once it's the short domain here.

Part C2:

- **Affiliates' links.** Every approved affiliate's main link (`/r/<code>`, to their group's
  landing page) and each named link they made (`/r/<key>`) is in the list, marked
  **Affiliate**, with its 30-day clicks, scans and revenue. **Whose links** (All, Short links,
  Affiliates; `?kind=` in the URL) filters to them; search matches the affiliate's name too.
- **Read-only.** A link's page shows its address, where it goes, its affiliate (a link to them
  in Admin → Affiliates), its stats and its QR code (SVG, PNG and print sheet, which hold
  `/r/<key>?qr`). Changing it, swaps, restores, rotation and archiving are refused (409):
  affiliates' links change where they always have.
- **Counted like a short link.** A visit to `/r/` is still answered by the affiliates' route
  (cookie, attribution, commissions as before) and is then counted by `/go/`'s rules: bots and
  link previews, signed-in admins and impersonations left out, `?qr` a scan, the visitor kept
  for last-click revenue across all links. The demo's sample affiliate's link counts nothing.
- **In step with Admin → Affiliates.** A paused, suspended or rejected affiliate's links, and a
  deleted named link, move to Archived with their numbers; they come back if the affiliate is
  approved again. A new destination or group landing page shows on the next read.
- **Left out.** The CSV export (your own links only), the daily health check, and `/go/<key>`
  (an affiliate's key is a 404 there; on the short domain it goes to `/r/<key>`, as in C1).
- **The demo viewer** sees only the sample affiliate's links among affiliates': others are
  left out of the list, Analytics → Links and the tools, and their pages, stats and QR codes
  answer 404, since codes and keys often carry a name.

PRD 149, part A (links that pick a page's variant):

- **Variant.** Wherever a destination is a page of the site with a test on it that isn't
  completed (the link's own destination, each device's, each rotation arm's, a scheduled
  change's, and the Share dialog), a **Variant** field offers "Whatever the test shows" (the
  default) and each test's variants, control first. A variant pins it: everyone that
  destination sends sees that variant and is kept out of the test's results. Product-page
  tests aren't offered.
- **Pins follow their page.** Saved as the test's id and the variant's key. A destination
  moved to another page drops its pin; the same page with another query or hash keeps it.
  A scheduled change carries its pin to the link when it applies; **Send everyone** gives the
  link the arm's pin.
- **Stale pins.** Once the test completes, or the variant is gone, the pin opens the page as
  published. The link says so in the list (a **Variant ended** badge and a count), on its page
  and in the Share dialog; the daily check raises `link.broken` once per pin; saving the link
  unchanged keeps the pin, and a new pin on an ended test is refused.
- **Results.** The link's stats page splits the people it brought into each test on its pages
  by variant, and says whether it pins one. The experiment's **By audience** has a **Link**
  view (see [Experiments](24-experiments.md)).
- **Agents.** `create_link` and `set_link_destination` take `variant` (a key) and, when the
  page has more than one test, `experiment`; `set_link_destination` without `variant` leaves
  it to the test.

PRD 149, part B:

- **Links for each variant.** On a running or paused test's page in Admin → Experiments, one
  click makes a pinned link and QR code per variant, or reuses one that already exists, and
  shows each with its downloads and numbers (see [Experiments](24-experiments.md)).
- **Learn per link.** A contextual bandit can learn a best variant per link that sends people.

## How it works

### The redirect

`GET /go/{key}` (`routes.ts`) resolves the link (`service.resolve`), works out the target
(`redirect.ts`: `locationFor` picks the destination or the fallback, with `isExpired` and the
tags from `linkVisitTags` in contracts) and answers 302 with `Cache-Control: no-store`. An unknown key is
a 404 page with `noindex`. Recording happens after the response, in the background:

1. Bots and link previews (`isBot` from the affiliates module) are sent on and not recorded.
2. A signed-in admin, or an impersonated session, isn't recorded. The session is only looked
   up when the request carries Better Auth's session cookie.
3. A `?qr` on the address makes it a scan; otherwise a click.
4. The visitor (`visitorKey`) is the analytics cookie's `visitor_id` when there is one, else a
   hash of the IP and user agent salted with the day, so untracked visitors count once a day
   with no cookie.
5. The row goes into `short_link_clicks` (referrer host from analytics' `referrerHost`, country from the proxy header,
   device, system, browser) and `short_link_days` is upserted with the day's counts, unique
   clicks and scans included; `short_links.total` is incremented for expiry by count.

In part B the resolve query also reads the link's subject's current address (one lateral
union over pages, posts, products, courses and events), and `routeFor` picks the target in
this order: the fallback if expired, the visitor's device's destination (`linkDeviceOf`), a
rotating link's arm (`pickArm` on `unitOf(link id | visitor key)`, by weight or by the
bandit's stored `rotation_shares`), else the destination. The click row keeps its `arm`. A
social app's request (`isPreviewBot`: Facebook, X, LinkedIn, Slack, Discord, WhatsApp,
Telegram and the like, not search engines) for a link with a card of its own gets
`previewPage` (Open Graph and Twitter tags, `noindex`, a meta refresh to the target) with 200
and isn't counted. A followed thing that moved is written back in the background
(`service.follow`, conditional on the old destination).

PRD 149's `Route` also carries the pin of the destination it took (the device's from
`target_pins`, an arm's from its JSON, else the link's columns; the fallback has none). For a
visitor (not a bot) sent to a page of the site, `locationOf` adds `lt`, a token from `token.ts`:
base64url JSON of the link id, the pin's test and variant and an expiry a day out, signed with
HMAC-SHA256 under `BETTER_AUTH_SECRET` (22 characters of it). It's an address parameter, not a
cookie, so it keeps working on a short domain later. The site's router strips it before the
page reads the address (`captureLinkToken` in `features/experiments/runtime.ts`, beside
`captureReferral`) and sends it with the next `POST /api/experiments/assign` as `linkToken`,
once. `readLinkToken` ignores anything that doesn't verify, has expired or is over 500
characters; the assign rules are in [Experiments](24-experiments.md).

Caddy (`deploy/Caddyfile`) and the Vite dev server proxy `/go/*` to the API; `/go` is in
`reservedPaths` and `backendPath` in `packages/contracts/src/site.ts`, so no site page can take
it.

### The short domain

`domain.ts` holds it. `createShortDomain` keeps the row and reads it at most every ten seconds
for the router and the links (`configured()`, `live()`; a failed read counts as none).
`set` refuses the site's own addresses, calls `host.add` (which reuses a domain the host
already has, keeping no id for it, so `remove` never deletes a domain this didn't add), replaces
the row and runs `check`; `check` calls `host.records` (a host's refusal becomes
the reason) and `probe`, and sets `live` (keeping `live_at`) or `waiting` with the reason.
`remove` asks `host.remove` and deletes the row even when the host refuses (a revoked token,
a domain already gone there), so Admin → Links is never stuck; the domain may then need
removing at the host by hand. The adapters:

- `railwayDomainHost`: Railway's public GraphQL API (`domains`, `customDomainCreate`,
  `customDomainDelete`) for the web service, its `dnsRecords` mapped by `railwayRecords`.
- `manualDomainHost`: a CNAME to the site's host; DNS (`resolveCname`) marks it found.
- `httpsDomainProbe`: `GET https://<host>/.well-known/short-link-domain` through the webhooks'
  `resolveTarget` (public addresses only, the connection pinned to the address checked, no
  redirects), 1 KB at most; the body must be `probeToken(BETTER_AUTH_SECRET, host)`, an HMAC.

`shortDomainRouter` is the first middleware in `app.ts` after the request id and log. The
site's host (and `www.`) skip it. Any other host gets the probe's token at the probe path (so
the check never depends on the setting being cached); the configured host gets the redirects
above, else a 404 page; other hosts go on. Every answer is `no-store` and `X-Render: on` (so
Caddy's catch-all passes it through if `SHORT_HOST` isn't set). `keyKind` reads
`short_links`, `affiliate_links` and `affiliates.code` in one query.

`deploy/Caddyfile` sends the whole of `SHORT_HOST` to the server (`@short`, beside `@api` and
`@mcp`), so no built file answers there; `apps/web/tests/demos/proxy.ts` mirrors it with
`shortHost`. Links read `live()` through `links.usesShortDomain` (called in `app.ts`), QR codes
through `createQrCodes`' third argument, share cards through `GoOptions.shortHost`.

### Moving from another tool

`link-switch.ts` in contracts: `sharedDomainOwner` (the shared domains), `linkOrigin` (an old
address's domain and key), `keptKey`, `movedTags`, `linkMoveSummary` and `linkMoveText` (the
dialog's words). `parseLinkCsv` reads a file's old short link only when it has no Key column:
a custom back-half (`Custom bitlink`) before the tool's own (`Bitlink`, `Short URL`,
`Shortlink`, `Short link`, `Secure short URL`…), never the destination's column. Each row gets
`move: { origin, keyKept, upgraded }`. `switch.ts` (`createLinkSwitch({ fetch })`) pages each
API: Bitly's `/v4/user` then the default group's bitlinks (`search_after`), Rebrandly's
`/v1/links` (`last`) and each link's tags two at a time, Short.io's domains then each one's
links (`pageToken`), Dub's `/links` (`startingAfter`). A 401 or 403 is a 400 ("didn't accept
that key"), a 429, another failure or an answer it can't read a 502, all in words. Reading
stops one past the limit to say there were more.

### Affiliates' links

Part C2 keeps affiliates' links in `short_links` as mirror rows, with no migration: the
`subject_kind` is `affiliate` (the main link: key `affiliates.code`, subject the affiliate,
destination their group's `landing_path`) or `affiliate_link` (key `affiliate_links.key`,
subject the link, its destination). Their clicks and daily counts then sit in
`short_link_clicks` and `short_link_days` like any link's, so the list, stats, conversions,
Analytics → Links and QR codes read them unchanged. The partial unique index on
(`subject_kind`, `subject_id`) and the unique key keep one live mirror each. The `affiliates`
and `affiliate_links` tables stay the source of truth; a mirror's key never changes, since
codes and link keys don't.

`service.syncAffiliates(now)` brings them in step in four statements: archive mirrors whose
link stopped working (`liveAffiliateLink`: approved, a code, a named link not deleted, and
not the demo's `sample_` affiliate), unarchive revived ones, insert missing ones (`on conflict
do nothing`), and copy changed destinations. It runs before every list read, on the ten-minute
tick (`health.ts`), and on a first visit whose mirror isn't there yet. `affiliateRow` (the SQL
for a mirror) keeps them out of `resolve` (so `/go/` 404s), the short domain's `keyKind` link
branch (so its key goes to `/r/`), `destinationsToCheck` and the export (`list({ kind: "links"
})`). `editable(id)` refuses `update`, `addSwap`, `restore` and `pickWinner` with a 409.
`shape()` builds the URL with `prefixOf` (`/r/` for mirrors) and adds `affiliate` (`id`,
`name`, `main`) from `affiliatesOf`; an affiliate who is gone shows as "Removed affiliate" with
no id.

`affiliateLinkVisits` (`routes.ts`) is middleware on `/r/*`, mounted before the affiliates'
`shortLinkRoutes` in `routes/index.ts`. It runs after `next()`, only for a GET the route
answered with a 302, so the route's location, `affiliate_ref` cookie and headers are untouched.
For a key that `affiliateTarget` finds live it runs the consent `tracking` middleware and
`ensureVisitor` (so the analytics visitor cookie follows the referral cookie, under the same
consent rules as anywhere), then records through the same background `visitKeeper` as `/go/`:
the rate limit, the session check (admins and impersonations out), `isBot`, `?qr`.

The guard on `/admin/links/*` and `privacyOf(c).shows` hide other affiliates' mirrors from a
viewer (404); `list`, `report` and the link tools take the same `shows`.

### Stats and attribution

`stats.ts` reads `short_link_days` for the series and totals and `short_link_clicks` for
uniques and the top lists. `conversionsByLink` joins first touches (sign-ups), paid invoices
and store orders to the nearest click or scan before each, by visitor or account, within 30
days, and sums them per currency (`MoneyTotals`). The latest click is read twice, once by
visitor and once by account, so each lookup uses its own index. The list's 30-day numbers
(`countsByLink`) and Analytics → Links (`linksReport`) use the same queries; the list and a
link's stats pass their link ids, so only those links' days and visitors are read.

### Rotation results

`rotationResults` (`stats.ts`) counts each arm's distinct visitors since the rotation was
turned on (`rotation_started_at`), the goal reached after each visitor's first click on the
arm (PRD 32's `stepCondition` over `analytics_events`, by visitor or account), and payers and
revenue from the same conversions query as the stats, in the currency most of it came in.
It hands them to the experiments' `armResults` (Thompson sampling, `minVisitors` 100,
`winnerChance` 0.95). Every ten minutes the tick's `updateRotations` stores a bandit's shares
(null while any arm is short of 100 people, so the weights decide) or, with auto-pick on,
calls `pickWinner`.

### QR codes

`qr.ts` encodes with `qr` (`ecc: "high"` when there's a mark, a one-module border), draws the
modules and eyes as SVG paths, lays out the frame's text with satori, renders PNG with resvg,
reads the code back with `qr/decode.js` (`scanProblems`) and writes the PDF by hand (Flate,
300 dpi). `codes.ts` (`createQrCodes`) puts it together with the site's brand
(`siteQrBrand`: ink from the published site styles, mark from site settings, images from the
media library). The preview route draws an unsaved design; the file routes draw the saved one.

### Variant pins

`pins.ts` holds the rules. `testsOnPages` reads the tests (not completed, `product_id` null) on
destinations' page slugs (`linkPageSlug`, the slug pages are stored under), for the
destination list's `tests` and the editor's Variant field. `settlePins` checks every slot a
save touches (main, devices, arms, a swap) in one read: a pin equal to the slot's stored one is
kept while the page is the same (stale or not, so an unrelated edit never fails); a new one must
name a test on that page that isn't completed and one of its variant keys, or the save is a 422
saying why. A device's pin needs a device destination; one without is dropped. `moveTo` drops
the link's pin unless the page is the same or the caller passes one. An applied swap gives the
link the swap's pin, none meaning "Whatever the test shows", even when it lands on the
destination the link already has. Restoring a past destination from the history resets the
variant: `short_link_changes` keeps no pins. `pinFor` turns an agent's
variant key (and optional test id) into a pin. `pinProblemOf` names a stale pin `ended` or
`gone`; `livePins` lists the pins a visitor can still reach (arms only while rotating), which
the list, detail and `stalePins()` read. `linkVariantResults` reads one link's assignments
(`experiment_assignments.link_id`) by test and variant for the stats page.

**A link for each variant** (part B, `variant-links.ts` and `variantLinks` /
`makeVariantLinks` in `service.ts`). `variantLinkTest` reads the test, its page and variants;
it has a `problem` (and `POST` answers 422) for a product's test or a completed one. A
variant's link is the oldest live (not archived) link pinned to that test and variant whose
destination is the test's page, by `linkPageSlug`, whatever its query; links made by hand
count, but not one that rotates or has device destinations. `makeVariantLinks` makes the
missing ones through `createPreferring` (as Share does): key `variantLinkKey`
(`<slug>-<variant>`, from `shareKey`, cut to fit 32), or a random key if that's taken; title
"<page title> · <variant>"; destination the page's path; UTM `variantLinkUtm` (the page's
`shareUtm` plus `content: variant-<key>`); the pin. They don't follow a subject, since a page's
Share link is its one subject link; a renamed page still redirects. `pinnedByLink` counts each
link's pinned assignments and conversions in the test. `GET /api/admin/links/variant-links
?experimentId=` reads them; `POST` with `{ experimentId }` makes what's missing (201 when it
made any, else 200).

Columns: `short_links.pin_experiment_id` and `pin_variant_key`, `short_links.target_pins`
(jsonb by device), a `pin` inside each rotation arm, `short_link_swaps.pin_experiment_id` and
`pin_variant_key` (migration `0163_variant-links.sql`). No foreign key on the test: a deleted
test makes the pin `gone`, not an error.

### Jobs

`health.ts` exports `createLinkJobs(db, links, deps)`, ticked every minute from
`apps/server/src/index.ts`: due swaps first, rotations every tenth minute, then once a day (claimed in `job_runs` as
`links.daily`, so one server runs it) `checkLinkHealth`. A site path must be published, an app
screen or a redirect; an address elsewhere goes through the site audit's probe
(`automations/links.ts`: public addresses only, no redirects followed), broken on 404, 410, 5xx
or no answer. Results land on the link (`health_state`, `health_status`, `health_reason`,
`health_checked_at`). The weekly report (`automations/report.ts`) adds `brokenLinks`. The same
daily run then reads `links.stalePins()` and enqueues `link.broken` keyed
`link.pin:<link>:<test>:<variant>`, so each stale pin alerts once, ever.

### Admin screens

`features/links/list.tsx` is the list (search, tag and archived in the URL, a table or a grid
of QR codes) with the New link dialog. `link.tsx` is the editor: a draft compared field by
field with the saved link, saved with ⌘S as one PATCH; swaps, restores and archiving are their
own calls and apply at once. `qr-designer.tsx` previews through
`/api/admin/links/qr-preview` with the draft debounced. `stats.tsx` is the stats page
(`range` in the URL). `features/admin/links-report.tsx` is Analytics → Links (`view=links`).
Part B's cards in the editor are `preview-card.tsx` (Share card), `devices.tsx` and
`rotation.tsx` (with its results and Send everyone), all part of the same draft and PATCH.
`share.tsx` is the Share button: it reads `GET /api/admin/links/share` and, for an admin with
no link yet, makes one with one `POST`. Its `CopyLink` and `QrDownloads` are shared with
`variant-links.tsx`, Links for each variant on a test's page (part B).
`variant.tsx` is the Variant field (`VariantSelect`, shown only where the destination's page has
a test or a pin is saved; `pinAfter` drops a pin when its destination changes page), used by
the editor, `devices.tsx`, `rotation.tsx`, the scheduled change form and the Share dialog
(which saves its choice at once with a PATCH).
`import.tsx` is the Import dialog (`parseLinkCsv` counts as you paste; `POST
/api/admin/links/import` makes them; part C's **With an API key** fills the box from `POST
/api/admin/links/import/fetch`, and moved links get a line per domain), and the list's Export
is an `ExportLink` to `/api/admin/links/export.csv`. `domain.tsx` is part C's Short domain
button (in the filter row) and dialog: the domain, its state and reason, the DNS records with
copy buttons, Check again, Change and Remove; read-only for viewers. Key fields show the short
domain (`keyPrefix`) once it's live; the editor's final address stays on the site's origin.
Part C2: the list's **Whose links** control and the `AffiliateBadge` on rows and QR cards
(`shared.tsx`, with `linkPath` and `linkName`); a mirror opens as `AffiliateLinkView`
(`link.tsx`), read-only, with `QrDownloads` from `qr-designer.tsx`.

### Bulk and agents

`bulk.ts` (`createLinkBulk(db, links)`) imports and exports. The import parses with
`parseLinkCsv` (`packages/contracts/src/link-csv.ts`, over the shared `parseCsv`), refuses keys
taken in `short_links`, `affiliate_links` or `affiliates` in three queries, draws random keys
in batches, then inserts the links and their `created` changes in one transaction, 200 a
statement. A moved link whose key is taken gets a random one instead of being refused. A key taken meanwhile fails the lot (409). The audit entry (`link.imported`)
holds counts, never the file. A cell the export guarded with `'` is read back as typed. The
export reads `links.list` twice (live, archived; `kind: "links"`, so no affiliate's) and writes `toCsv` (formula-guarded), revenue
as `12.50 GBP; 3.00 USD` (`moneyCell`).

`agent-tools/link-tools.ts` calls the same service: `idOf(keyOrId)` finds a link,
`create`, `update` and `addSwap` change it, `stats` and `detail` read it, and
`qrCodes.draw` draws the code (`withImages` adds the PNG for MCP; the SVG comes back as text
when it's under 64 KB).

## Where it lives

| Path | What it holds |
| --- | --- |
| `packages/db/src/schema/links.ts` | `short_links`, `short_link_changes`, `short_link_swaps`, `short_link_clicks`, `short_link_days`. |
| `packages/db/drizzle/0158_short-links.sql` | The migration. |
| `packages/db/drizzle/0161_share-links.sql` | Part B: subject, preview, targets, rotation, shares, the click's arm. |
| `packages/db/drizzle/0163_variant-links.sql` | PRD 149: link, device, arm and swap pins; the assignment's link and `pinned`. |
| `packages/db/drizzle/0165_short-domain.sql` | Part C1: `short_link_domains`, `short_links.imported_from`. |
| `packages/contracts/src/link-domains.ts` | Part C1: the short domain's host rules, states, DNS records, status, `recordName`. |
| `packages/contracts/src/link-switch.ts` | Part C1: the tools, shared domains, old addresses, the move summary and its words, the API read's request and result. |
| `apps/server/src/modules/links/domain.ts` | Part C1: the short domain (store, Railway and manual hosts, the HTTPS probe, the request router). |
| `apps/server/src/modules/links/switch.ts` | Part C1: reading links from Bitly's, Rebrandly's, Short.io's and Dub's APIs. |
| `packages/contracts/src/links.ts` | DTOs, limits, keys, UTM, QR design and its checks, stat ranges, `linkVisitTags`, `linkFinalUrl`; part B's subjects, `shareKey`, previews, devices, rotation and its results. |
| `packages/contracts/src/link-csv.ts` | Part B2: the CSV's columns, `parseLinkCsv`, the import's limits and result, `moneyCell`. |
| `apps/server/src/modules/links/service.ts` | Create, update, restore, swaps, list, detail, resolve, record a visit; share, follow, rotation results, pick a winner, the tick's rotations. |
| `apps/server/src/modules/links/redirect.ts` | Pure: where a visit goes (`routeFor`: device, arm), expiry, the visitor key, scan or click, stored UTM and targets, share-card bots and page. |
| `apps/server/src/modules/links/stats.ts` | Series, uniques, top lists, conversions, Analytics → Links, `rotationResults`. |
| `apps/server/src/modules/links/qr.ts` | Drawing, contrast and read-back checks, PNG, the PDF sheet. |
| `apps/server/src/modules/links/codes.ts` | QR codes with the site's brand; `siteQrBrand`. |
| `apps/server/src/modules/links/health.ts` | The minute tick: swaps, rotations every ten minutes, and the daily health check. |
| `apps/server/src/modules/links/bulk.ts` | Part B2: the CSV import and export. |
| `apps/server/src/modules/links/pins.ts` | PRD 149: the tests on a page, checking and settling pins, stale pins, a link's results by variant. |
| `apps/server/src/modules/links/token.ts` | PRD 149: signing and reading the `lt` link token. |
| `apps/server/src/modules/links/variant-links.ts` | PRD 149 part B: a test for its variant links, and each link's pinned visitors. |
| `apps/server/src/modules/agent-tools/link-tools.ts` | Part B2: `list_links`, `get_link_stats`, `create_link`, `set_link_destination`, `get_link_qr_code`. |
| `apps/server/src/modules/links/routes.ts` | `/go/{key}` and `/api/admin/links/**`, `/api/admin/analytics/links`; part C2's `affiliateLinkVisits` on `/r/*`. |
| `apps/server/src/modules/affiliates/links.ts` | `keyTaken` also reads `short_links`; `/r/<key>`'s resolve, unchanged by part C2. |
| `apps/server/src/modules/automations/report.ts` | Broken links in the weekly report. |
| `packages/contracts/src/alerts.ts` | The `link.broken` alert. |
| `apps/web/src/features/links/` | List, editor, destination picker, QR designer, stats, queries; the Share button, share card, devices and rotation; the Import dialog. |
| `apps/web/src/features/{editor,newsletter/admin,store/admin,courses/admin,events/admin}` | Where the Share button sits. |
| `apps/web/src/features/admin/links-report.tsx` | Analytics → Links. |
| `apps/server/tests/unit/short-links.test.ts`, `apps/server/tests/integration/short-links.test.ts` | Pure rules, QR decoding, the redirect, attribution, swaps, health. |
| `apps/server/tests/unit/short-links-share.test.ts`, `apps/server/tests/integration/short-links-share.test.ts` | Part B: keys, devices, arms, cards; share, follow, targets, cards, rotation, the bandit and the winner. |
| `apps/server/tests/integration/short-links-bulk.test.ts` | Part B2: import, export, the agent tools over REST and MCP, and their audit entries. |
| `apps/server/tests/unit/variant-links.test.ts`, `apps/server/tests/integration/variant-links.test.ts`, `apps/web/tests/link-token.test.ts` | PRD 149: the token, routes' pins, pin rules, every assign rule, exclusion from results, by-link results, stale pins and the agent tools; variant link keys. |
| `apps/server/tests/integration/variant-links-each.test.ts` | PRD 149 part B: a link for each variant, and a bandit learning per link. |
| `apps/server/tests/unit/short-links-domain.test.ts`, `apps/server/tests/integration/short-links-domain.test.ts`, `apps/server/tests/fixtures/link-tools/` | Part C1: host rules, the adapters with fakes, the router, QR codes on the short domain, each tool's CSV export and API from recorded fixtures; the routes, live links, redirects to `/go/` and `/r/`, moved links and the audit entries. |
| `apps/server/tests/integration/short-links-affiliates.test.ts`, `apps/web/tests/short-links-affiliates.test.ts` | Part C2: mirrors listed and filtered, `/r/` visits counted (and not: bots, admins, the sample affiliate) with its answer unchanged, revenue, read-only, QR codes at `/r/`, the viewer, the export, keeping in step; `linkPath`, `linkName`, `?kind=`. |

## Change it

### Add a destination kind

1. Add it to `linkDestinationKinds` and its label in `packages/contracts/src/links.ts`.
2. Map the SEO source that lists its pages to the kind in `kindOfSource` (`service.ts`);
   `destinations` reads every source.
3. The picker groups by kind, so nothing else changes in the web app.

### Credit another kind of conversion

1. Add a `union all` to the conversions CTE in `stats.ts` with `kind`, the subject, the
   visitor and account ids, the time, currency and amount.
2. Add the count to `linkConversionsSchema` and show it in `stats.tsx` and `links-report.tsx`.
3. Cover it in `tests/integration/short-links.test.ts`.

### Share another kind of thing

1. Add it to `linkSubjectKinds`, its label and `linkSubjectPath` in contracts.
2. Add a `union all` for its table to `subjectsSql` and to the lateral in `resolve`
   (`service.ts`), both returning its title or slug and path kind.
3. Put `<ShareButton kind="…" id={…} title={…} />` in its admin header.

### Read another CSV column

1. Add the field and its header names (as `headerKey` makes them) to `linkCsvColumns`, and
   read it in `parseLinkCsv` into the `createShortLinkSchema` input.
2. Insert it in `bulk.ts`, and add it to `linkCsvHeader` and the export's row so the export
   stays a template.

### Add a link tool

Add it to `link-tools.ts` with `defineTool`, calling the links service, never the database. A
write is `annotations: writes` with an `auditAlso` entry using a `link.*` action; add its name
to `apps/server/tests/unit/agent-tools.test.ts`, the tool tables in
`docs/handbook/32-agent-tools.md` and `covers-tools` in the public page.

### Add a QR style

1. Add the id and label to `qrDotStyles` or `qrEyeStyles` in contracts.
2. Draw it in `qr.ts` and keep the read-back test passing for it.

## Rules

- Never delete a link: archive it. Codes in print must keep working.
- Never let a used key change. The server refuses it; keep it that way.
- Keys share a namespace with affiliates. Check both tables when either side makes a key.
- Record visits after the response, never before it: the redirect must not wait on the
  database.
- Don't count bots, link previews, admins or impersonations.
- Downloads draw the saved design. Only the preview draws a draft.
- Viewers read; only admins write. The demo account is a viewer.
- Share cards go to social apps only, never to search engines: they get the redirect like
  everyone else.
- Keep the redirect to one query: the subject's address is read in `resolve`, and a bandit's
  shares are worked out by the tick, never on a visit.
- A rotation keeps each person on one arm (the seeded hash). Don't pick at random per visit.
- Picking a winner changes the destination through history (`winner`), like any change, so
  it can be restored.
- An import is all its good rows or none: refused rows are reported, and a key taken
  meanwhile fails the lot. Record counts, never a row, in the audit log.
- The export carries no one's details; keep it that way (it's in `csvExports.content`, so
  the demo viewer downloads it).
- Agent tools call the service, so a tool's change follows the editor's rules (history,
  swaps, unfollowing). A link tool's write is off until an admin turns it on.
- A pin is only ever a variant of a test on its destination's page. Check it on every save
  path (editor, swaps, Share, agents) through `settlePins` or `pinFor`, never in the browser
  alone.
- The link token is the only way a pin reaches assignment: signed, a day long, and never
  trusted when it doesn't verify. Don't put pins in cookies or unsigned parameters.
- The short domain only forwards: recording, cookies and attribution happen on the site's
  own `/go/` and `/r/`. Don't record or set cookies on the short domain itself, or they land
  on a domain the site can't read.
- Links use the short domain only once it's live (the probe answered). A waiting domain
  routes, so it can be checked, but nothing hands its addresses out.
- Never call Railway, DNS, the domain or a link tool from a test: give `createApp` fakes
  (`linkAdapters`) and use `tests/fixtures/link-tools/`.
- A pasted API key is used for one read: never store, log or audit it. The audit entry holds
  the tool and a count.
- Say plainly that links on a shared domain (bit.ly and the rest) can't keep working after a
  move; only the buyer's own branded domain can.
- `/r/` belongs to the affiliates module: its answer, cookie and attribution never depend on
  the links module. Count its visits after the response, as `affiliateLinkVisits` does, and
  never let a failure there touch the redirect.
- Affiliates' mirrors are read-only here and follow the `affiliates` and `affiliate_links`
  tables through `syncAffiliates`. Never write a mirror's key or destination anywhere else, and
  keep them out of `resolve`, the export and the health check.
- Only billing's invoice listeners write commissions; nothing here does.
- A viewer sees no affiliate's link but the demo's sample one. Pass `shows` to every new read
  of links (list, report, a tool) and keep the `/admin/links/*` guard.

## Check it

```bash
cd apps/server && DATABASE_URL=$TEST_DATABASE_URL TEST_DATABASE_URL=$TEST_DATABASE_URL BETTER_AUTH_SECRET=$(openssl rand -hex 32) pnpm -s tsx --test tests/unit/short-links.test.ts tests/unit/short-links-share.test.ts tests/integration/short-links.test.ts tests/integration/short-links-share.test.ts tests/integration/short-links-bulk.test.ts tests/unit/variant-links.test.ts tests/integration/variant-links.test.ts tests/integration/variant-links-each.test.ts tests/unit/short-links-domain.test.ts tests/integration/short-links-domain.test.ts tests/integration/short-links-affiliates.test.ts tests/integration/demo-privacy.test.ts
```

```bash
cd apps/web && pnpm exec playwright test tests/e2e/links.spec.ts
```

Then open Admin → Links, make a link to `/pricing`, open `/go/<key>` in a private window and
see the click in its stats; add `?qr` and see a scan. Press Share on a course, change the
course's address and open the link again: it follows. Export the list, add a row to the file
and import it: one link made, the rest refused as taken. Start a test on `/pricing`, set the
link's Variant to B, open `/go/<key>` in a private window: B shows, `lt` is gone from the
address, and the test's **By audience → Link** lists the visitor under "Pinned by links".
On the test's page, **Make the missing link** under Links for each variant: A's link appears
beside the one you pinned to B, each with its QR code.
