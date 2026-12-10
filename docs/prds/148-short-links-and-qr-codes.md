# PRD 148: Short links and QR codes

## Goal

The user, 2026-12-09: "Feature wave: Shareable short links & QR sharing with link tracking,
hotswappable."

Where things stand on 2026-12-09:

- **Affiliates have short links** (PRD 30, [Affiliates](../handbook/21-affiliates.md)):
  - `/r/<key>` goes to a path on the site and counts under the key as the campaign tag;
  - only an affiliate's own links work this way, and only to the site's own pages.
- **Site settings have redirects** (PRD 80): fixed from-to paths, with no tracking.
- **Emails track their links** through `/l/<token>`, per send.
- **First-party analytics** ([Analytics](../handbook/13-analytics.md)) already keeps:
  - sessions, with their source, device and country;
  - goals;
  - revenue by campaign (Analytics → Ads, Revenue).
- **Nothing makes a QR code.** No one can make a short link to anywhere, change where a printed
  code goes, or see what a shared link brought in.

Done means anyone running the site can:
- make a short link on their own domain to any page or address;
- get a QR code in their brand;
- share either anywhere;
- see every click and scan and the signups, orders and revenue they led to;
- change where the link or code goes at any time, so a printed flyer never goes stale.

Links never expire and never stop working because a bill went unpaid, and there are no click
limits. Those are the lines against Bitly and the QR generators.

## Locked decisions

### The link
- **Admin → Links**, in the Growth group:
  - built on the Pages list and grid like the other lists, with search, tags and archived;
  - each link shows its clicks and scans over the last 30 days, and what it brought in.
- **A short link** is `/go/<key>` on the site's own domain.
  - The key is random (6 letters and digits, no look-alikes) or one the admin types.
  - Keys are unique across short links and affiliates' `/r/` keys.
  - An archived link keeps its key, so it can't be reused for something else.
- **Where it goes:** a page on the site (picked from the site's pages, posts, products, courses
  and events) or any `https://` address.
  - The UTM builder adds source, medium, campaign, term and content, and shows the final address.
- **Hot-swappable.** The destination can be changed at any time and takes effect on the next
  click.
  - The redirect is a 302 with `Cache-Control: no-store`, never a 301, so browsers and printed
    codes always come back to ask.
  - Every change is kept in the link's history (who, when, from, to), and an earlier destination
    can be restored in one click.
  - **Scheduled swaps** change the destination at a set time (in the site's time zone), for
    example to the replay after a webinar ends.
- **Expiry is optional.** After a date or a number of clicks, the link goes to a fallback (the
  site's home page by default) instead of dying.
- **Link health.** Each destination is checked daily; one that answers 404 or 5xx, or whose
  page was unpublished, is flagged on the list, in Admin's alerts and in the weekly email.
- **Bots don't count.** Crawlers and link previews follow the link but aren't counted. The same
  rule as affiliate links applies.

### The QR code
- **Every link has a QR code**, made on the server as SVG and PNG. A code encodes the short link
  with a marker that says it was scanned, so scans and clicks are counted apart.
- **In the brand:**
  - the dots and eyes in the site's ink, or any colour that passes a contrast check against the
    background;
  - the site's logo or mark in the middle (error correction high when there is one);
  - dot styles (square, rounded, dots) and eye styles;
  - an optional frame with a call to action ("Scan to book").
  - The designer previews the code live and refuses a design a phone can't read.
- **Downloads:** SVG for print, PNG at 512, 1024 and 2048 px, and a print sheet (PDF) with the code
  at A6, A5 and A4 sizes with its short link written under it.
- **Changing the destination never changes the code.** That's the point of hot-swapping. The
  editor says so beside the destination.

### Tracking
- **Each click or scan records:**
  - when;
  - click or scan;
  - the referrer;
  - the country (as analytics gets it);
  - device, OS and browser;
  - whether it's the visitor's first time through this link (unique).
- **It starts the visit's attribution:**
  - the session is tagged with the link (and its UTM tags) as analytics' source;
  - signups, subscriptions, orders, ticket and course sales in that visit or within 30 days
    (last click wins, as affiliates do) count for the link.
  - Revenue is net of refunds, from Stripe's webhook data the site already keeps.
- **A link's page** shows:
  - clicks and scans over time (7 days, 30 days, 12 months, all time);
  - unique visitors;
  - top referrers, countries and devices;
  - QR vs link;
  - the conversions and revenue it brought.
- Across all links, Admin → Analytics gets a **Links** view: the top links by clicks and by
  revenue.
- **Kept for as long as the site exists.** Totals are rolled up by day; raw clicks are kept for
  13 months, like analytics events.

### Sharing (part B)
- **A Share button** on the things people share: pages and posts in the editor's top bar, and
  products, courses and events in their admin screens.
  - It makes (or reuses) a short link for that thing with the right UTM tags.
  - It shows the QR code, Copy and Download.
  - Changing the thing's address later keeps the link working.
- **Link previews per link:** a title, description and image for social cards, served to
  crawlers. Defaults to the destination's own.
- **Device targeting:** a different destination for iPhone, Android or desktop (for example the
  App Store, Play Store and the site).
- **Rotation:** split traffic between destinations by weight. It can be an experiment, with the
  conversion goals PRD 32 already measures, and it can pick the winner by revenue rather than
  clicks.
- **Bulk:** create links from a CSV (key, destination, tags, UTM), and export links with their
  numbers.
- **Agents** get link tools: create, swap the destination, read stats, make a QR code. The admin
  API gets the same.

### Your own short domain (part C)
- **A short domain** such as `go.yourbrand.com` can serve the same links. It is added as a custom
  domain on the host, with the DNS record shown. Adding it is Needs you, since it means DNS.
- **Affiliates' links** move onto the same system, with `/r/` kept working forever.
- **Switching kit:** import links from Bitly, Rebrandly, Short.io or Dub (CSV or their APIs)
  with their keys, destinations and tags. Only links on the buyer's own branded domain can keep
  working after the move; `bit.ly` links can't, and the import says so.
- **Link-in-bio page:** a page of links for a social profile, built in the editor, with each link
  tracked. This is optional and will be decided after part B.

### Not now (parked)
- Password-protected links.
- Geo targeting by country.
- NFC tags.
- Third-party pixels fired on the redirect: first-party only, consent rules as today.

## Parts

- **Part A: links and QR codes.**
  - Admin → Links, and `/go/<key>` with hot-swap, history, scheduled swaps and expiry with a
    fallback.
  - The UTM builder.
  - The brand QR designer with downloads and the print sheet.
  - Click and scan tracking with bots left out, and daily link health checks.
  - Attribution of signups, orders and revenue.
  - The link's page and Analytics → Links.
  - The handbook, the public doc and the changelog.
- **Part B: share everywhere.**
  - The Share button across the editor and admin.
  - Link previews per link.
  - Device targeting and rotation.
  - Bulk CSV and export.
  - Agent tools and the API.
- **Part C: your own short domain.**
  - The short domain.
  - Affiliates' links on the same system.
  - Import from Bitly, Rebrandly, Short.io and Dub.
  - The link-in-bio decision.

## Market

See `docs/MARKET.md`, "Short links and QR codes (scanned 2026-12-09)". In short: the QR
specialists switch dynamic codes off when payment stops (QR Code Generator Pro sends printed codes
to a service page after a trial; Uniqode's stop when the account is cancelled), Bitly puts an ad
page on free links, and everyone meters edits, tracked clicks, codes and retention. The closest
plan with conversion tracking costs $972 a year at Dub. Our headline: codes that never stop
working, no meters, and revenue attribution with no pixel.

## Implementation notes

### Part A (LIVE 2026-12-09, 59a93564c, #315)

- Migration `0158_short-links`: five tables (links, changes, swaps, clicks, daily roll-ups).
- Admin → Links makes `/go/<key>` links to any page, post, product, course or address, with history, restore, scheduled swaps, UTM tags, expiry with a fallback, tags and archiving. `GET /go/{key}` answers 302 with `no-store` and records the visit in the background (bots and admins not counted; `?qr` counts as a scan).
- Stats per link (clicks, scans, unique people, sources, and the sign-ups, orders and subscriptions it led to), Analytics → Links, the QR designer (refuses a design that would scan badly; SVG, PNG and print PDF), and a daily destination health check that alerts on a broken link.
- Production: Admin → Links opens empty for the demo viewer with its explainer; an unknown key answers 404 "Link not found".

### Part B1 (LIVE 2026-12-09, a10622868, #319)

- A Share button in the page and post editor's top bar and the product, course and event admin
  headers: `POST /api/admin/links/share` makes or reuses one link per thing (its slug as the key
  when free), which follows the thing when it moves (`subject_kind`, `subject_id`). Viewers see an
  existing link and can't make one.
- Share cards (title, description, image, falling back to the destination's own) for social
  preview bots, a destination per device, and rotation between destinations that can pick a winner.
- No migration. Checked in production as the demo viewer: Share sits in the page editor's top bar.
- Part B2 (bulk CSV, link agent tools reachable at `/api/agent/tools/{name}` and over MCP, in
  OpenAPI and the public doc) is building. "The admin API gets the same" is met by part A's
  session routes plus the tools; personal access tokens stay MCP-only (an auth change for its own
  row).

### Part B2 (LIVE 2026-12-09, 050f0f170, #322)

- Bulk: `POST /api/admin/links/import` makes up to 1,000 links from a CSV (key, destination,
  title, tags, the five UTM tags; other tools' header names read too), refusing bad rows, keys
  repeated in the file and keys another link or an affiliate has, each by line; the rest go in
  one transaction. `GET /api/admin/links/export.csv` writes every link with its 30-day clicks,
  scans and revenue in the import's columns, so the file is a template. The export is a content
  export (no one's details), so the demo viewer downloads it; only admins import.
- Agent tools: `list_links`, `get_link_stats` and `get_link_qr_code` read (viewers too);
  `create_link` and `set_link_destination` (now, or a scheduled swap) write, off until an admin
  turns them on, audited as the admin's change. All of them call the links service.
- "The admin API gets the same" is met by part A's session routes (`/api/admin/links/**`, in
  OpenAPI as "Short links admin") plus these tools, reachable at `/api/agent/tools/{name}` and
  over MCP, and covered in the public doc. Token access to the REST routes is out of scope here:
  personal access tokens stay MCP-only, and opening them to REST is an auth change for its own
  row.
- No migration.
- Production: no migration. As the demo viewer, Admin → Links shows Export (Import is admin-only)
  and `/api/agent/tools` lists the three read tools; the write tools stay hidden. Gates on the
  merge with #323: server 1700/1700 (the run included #321), web unit 1648, e2e links, compare,
  feature-pages and admin 66 passed.
- Next: part C (your own short domain), after PRD 149 A, which builds on the links' destinations.

### Part C1 (LIVE 2026-12-10, a9fda4a93, #328)

- Verified in production as the demo viewer: Admin → Links shows the Short domain button (read
  only: the dialog has Done alone), `GET /api/admin/links/domain` answers
  `{ domain: null, host: "manual" }` (no Railway token set yet), the probe path answers 404 on
  the site's own host, and an unknown `/go/<key>` still answers 404. Site patch dry run: 0 to
  add, 0 to replace.
- Fixed at the merge, from the security review: the short domain can't be one of the site's own
  addresses (its host, apex or `www.` twin, `api.` and `mcp.` on its apex, `MCP_URL`'s host);
  the router takes a host over only once it's live, not while it's waiting; the Railway adapter
  keeps no id for a domain that was already on the service, so Remove never deletes one this
  didn't add; and Remove clears the setting even when the host refuses.
- Open: no scheduled re-check of a live domain (it stays live until someone checks again);
  Rebrandly's import makes one tag call per link with no overall deadline; a deleted affiliate
  key answers 404 on the short host where `/r/` on the site sends people home.

- Short domain: Admin → Links → Short domain sets one host (`short_link_domains`). Saving adds it
  at the host through an adapter (`DomainHost`): Railway's GraphQL API for the `web` service when
  `RAILWAY_API_TOKEN` and `RAILWAY_WEB_SERVICE_ID` are set (Railway sets the project and
  environment ids), else the buyer adds it by hand from the CNAME shown. "Check again" reads the
  records and probes `https://<host>/.well-known/short-link-domain`, which must answer an HMAC
  of the host; only then is it live and do links, QR codes, print sheets and share cards use
  `https://<host>/<key>`. On that host `/<key>` (and `/go/<key>`) answers 302 to the site's
  `/go/<key>`, and an affiliate's key or code to `/r/<key>`, so recording, cookies and
  attribution stay on the site's own domain. `/go/` keeps working. `deploy/Caddyfile` sends
  `SHORT_HOST` wholly to the server; `apps/web/tests/demos/proxy.ts` mirrors it. Tests give
  fakes for the host and the probe.
- Switching kit: the import reads Bitly's, Rebrandly's, Short.io's and Dub's CSV exports, and
  `POST /api/admin/links/import/fetch` reads their APIs with a pasted key (used once, never
  stored, logged or audited) into the same CSV. Moved links keep their key where it's free and
  their old address (`short_links.imported_from`). The dialog says per domain that links on a
  shared domain can't keep working and links on the buyer's own domain can once it's the short
  domain. Tests use recorded fixtures (`apps/server/tests/fixtures/link-tools`).
- Migration `0165_short-domain.sql`: built as 0166 while 0165 was reserved for PRD 147 B2b, and
  renumbered by the lead at the merge since this part landed first (B2b takes 0166).
- Link-in-bio: not built; left for the user to decide (the spec made it optional, to be decided
  after part B).
- Left for part C2: affiliates' links on the same system, shown and tracked in Admin → Links.
  Today their `/r/` links keep working as they are and open on the short domain too.
- Needs you: adding the short domain's DNS record at the buyer's DNS provider, and setting
  `SHORT_HOST` on `web` (and `RAILWAY_API_TOKEN`, `RAILWAY_WEB_SERVICE_ID` on `server` for the
  automatic add).

### Part C2 (LIVE 2026-12-10, c739c184d, #331)

- Verified in production as the demo viewer: Admin → Links lists the sample affiliate's link
  alone, marked Affiliate (`counts.affiliates: 1`); an unknown `/r/` code still redirects. Site
  patch dry run: 0 to add, 0 to replace.
- Open, from the review (none blocking): `/r/` waits for one lookup before answering; every
  list read runs the four sync statements (the CSV export twice), so a throttle or one sync at a
  time would help a large programme; the sync sends one parameter per affiliate (a limit near
  65,000); the report filters the demo viewer's rows after taking the top N; affiliate clicks now
  take last-click revenue credit from earlier `/go/` clicks, rotation arms included. Before this
  part, fixed 2026-12-10 (90abe7757): Admin → Affiliates showed affiliates' codes, named link keys
  and coupon codes to the demo viewer unmasked; they now read as their first character (`q•••`),
  and the demo privacy sweep covers those routes with an approved affiliate.

- Affiliates' links on the same system: each approved affiliate's main link (`/r/<code>`) and
  named links (`/r/<key>`) are mirror rows in `short_links` (`subject_kind` `affiliate` or
  `affiliate_link`), so their clicks, scans, revenue, stats, Analytics → Links and QR codes use
  the short links' tables and code. `syncAffiliates` keeps them in step with the affiliates'
  tables (on each list read, the ten-minute tick and a first visit): archived when the link
  stops working, back when it works again, destinations copied. No migration.
- Admin → Links marks them **Affiliate**, filters with **Whose links** (`?kind=`), finds them by
  the affiliate's name, and opens each read-only (address, destination, a link to the
  affiliate, stats, QR downloads). Edits, swaps, restores and winners answer 409. They're left
  out of the export, the health check and `/go/`.
- `/r/` is unchanged: the affiliates' route answers (location, `affiliate_ref`, headers), then
  `affiliateLinkVisits` counts the visit in the background by `/go/`'s rules, and sets the
  analytics visitor cookie under consent after `affiliate_ref` so revenue can be credited. The
  sample affiliate's link counts nothing.
- The demo viewer sees only the sample affiliate's links: others are filtered from the list,
  the report and the tools, and their pages, stats and QR files answer 404. The demo-privacy
  test covers it with Margot approved for a moment.
- Open: Admin → Affiliates itself already shows affiliates' codes to the demo viewer unmasked
  (before this part; not changed here). An affiliate's link numbers in Admin → Links follow the
  short links' rules, so they can differ from the affiliate's own visit count (admins, unique
  visitors).
