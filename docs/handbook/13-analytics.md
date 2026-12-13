---
title: Analytics
summary: The event registry, first-party capture into Postgres with sessions and bounces, Admin → Analytics, real-user speed (Core Web Vitals), MRR and revenue by month and plan, the conversion query experiments use, and PostHog as an optional extra.
area: Platform
order: 13
---

## What it does

Every event the product sends is named once, in a registry in code. Each event is stored in
our own database, from the browser and from the server, so the starter can answer the first
questions any launch or test needs with no third-party account: how many people visit each
page, how many bounce, where they come from, and how many of them go on to do something.

Admin → Analytics shows traffic, sessions, bounce rate, top pages, referrers and every
registered event with its count. A conversion query measures, for a page and a goal, how many
of the page's visitors went on to reach the goal. Experiments use it as their baseline, and
count their goals from the same stored events.

Admin → Analytics → Speed shows how fast the site is for real visitors: the 75th percentile of
each Core Web Vital for the site, each page and each test variant, in Google's bands. A page that
turns Poor for a day raises an alert, and a test's results say when a variant loads slower than
the control.

Admin → Analytics → Ads puts Meta ad spend beside the Stripe revenue its visitors brought, and
return on ad spend from that revenue, in total, each day and by campaign and ad. Meta's own
reported purchases sit beside it for comparison, never instead of it.

Admin → Analytics → Revenue shows MRR and ARR, MRR's movements (new, reactivated, expansion,
contraction, churned) by month and by plan, what else was paid less refunds (plan invoices,
store, courses, gifts and the newsletter's share), and why subscribers cancelled. It reads only
what Stripe's webhook and the store already wrote.

PostHog is optional. With a key, it gets every event as well, for funnels and retention.

What agents do with the site's MCP server is counted separately, in Admin → Agents → Analytics
(PRD 113, [Agent tools](agent-tools)). It goes to PostHog's MCP Analytics only with the server's
key set and that page's switch on.

## How it works

### The registry

`analyticsEvents` in `packages/contracts/src/analytics.ts` lists every event. Each has:

| Field | Meaning |
| --- | --- |
| `label`, `description` | How Admin → Analytics and the goal picker name and explain it |
| `source` | `client` (sent by the browser) or `server` |
| `category` | `site`, `account`, `organization`, `billing`, `affiliate`, `audience`, `form`, `course`, `store`, `booking`, `event`, `newsletter`, `community`, `support` or `gift` |
| `goal` | Whether an experiment can count it as a conversion |
| `goalFilter` | What a goal step can narrow it by: `path` (page views), `href` (link clicks), `form` (PRD 73) or `overlay` (PRD 79, part C); a form or overlay step picks one by id (`equals` only) |
| `properties` | The properties kept with it; anything else is dropped |

Videos played on site pages send `video_started`, `video_progress` (with its `milestone`) and
`video_completed` (PRD 132); their full event stream, views and curves are in
[Video analytics](video-analytics), and `analytics.sending()` is the gate its tracker checks.

The server's `AnalyticsEvent` type is the registry's server events (`ServerEventName`), and the
browser's `analytics.track` accepts its client events (`ClientEventName`). A name that isn't
registered is a type error, and the ingest endpoint drops it.

Browser events: `page_viewed`, `page_engaged` (10 seconds visible, once per page view),
`engagement` (each minute the site stays visible, counted across pages, PRD 141),
`link_clicked` (`href`, `external`), `auth_flow_completed` (`action`, `method`), `signed_out`,
`magic_link_requested`, `onboarding_step_completed` (`step`, `role`, `choice`, `invited`),
`onboarding_completed`, `two_factor_enabled`, `account_deleted`, `account_action_completed`,
`organisation_created`, `organisation_switched`, `organisation_action_completed`,
`billing_plans_viewed`, `affiliate_referral_visit`, `affiliate_applied`, `tool_used` (`slug`, once per
tool visit), `booking_opened` (`slug` on a tool page), and for overlays (PRD 79, part C, by the
overlay's page id) `overlay_shown` (`overlay`; `trigger`: click, address, api, anchor, load,
exit, delay, scroll, view, idle, pages, time, form, country, preview, teaser or place (an In
place overlay scrolled into view, PRD 95); and `path`, the
page it opened on, PRD 88 part B; from part C `device`, desktop, tablet or phone, and `source`,
search, social, email, direct or referral by `overlaySourceOf`), `overlay_closed` (`overlay`,
`how`: button, escape, backdrop, link, form) and `overlay_converted` (`overlay`, `action`: form or
link, once per showing; from part C also the showing's `trigger`, `device` and `source`). An
overlay's results page (Admin → Overlays → Results, `modules/overlays/results.ts`) counts these
from the start of the window's first UTC day, as the metrics below do, so its totals match Admin →
Analytics for the same window; see [Site editor](site-editor). For members-only content (PRD
94, part A, by the paywall's page id) `paywall_shown` (`paywall`, `lock`: page, folder, block or
code, `path`, `device`, `source`; once per page view, never from a preview or the editor) and
`paywall_clicked` (`paywall`, `target`: plan, signIn or, since part B, email, `plan`, `path`,
`device`, `source`); both are goals filtered by `path`. A locked answer's paywall reports `lock`
page. "Free with your email" also sends `subscribed` with `source` paywall. Server events: `account.*`, `session.*`,
`organization.*`, `billing.*`, `affiliate.*` (the table in Admin → Analytics lists each with
its meaning), and `paywall_converted` (`paywall`, `plan`, `path`, `device`, `source`,
`currency`, `amount`: the subscription's monthly amount in the smallest unit, `trial`, and
`subscription`: the Stripe subscription's id), which Stripe's
webhook sends once when a subscription a paywall's checkout started is created (see
[Billing](billing)), or once a store order a "Bought a product" paywall's Buy started is paid
(plan `product`, `order`, and `sale` in place of `amount`: what the paywall's products sold for,
see [Site editor](site-editor)). A subscription's carries `course`, the course's id, when it
started on a course's page or one of its lessons (PRD 135; see [Courses](courses)); a store
sale's doesn't, as a course's sales are its order lines. A paywall's results page (Admin → Overlays, a paywall's Results,
`modules/paywalls/results.ts`) counts the three the same way as an overlay's: from the start of
the window's first UTC day, so its shows, clicks, conversions (subscriptions and store sales),
new monthly revenue and store sales match Admin → Analytics for the same window.

### Storage

One append-only table, `analytics_events` (`packages/db/src/schema/analytics.ts`, migration
0011): `name`, `source`, `visitor_id` (the `exp_vid` cookie), `user_id`, `session_id`, `path`,
`referrer` (host only), `properties` (`jsonb`) and `occurred_at`. Events older than
`analyticsLimits.retentionDays` (400) are deleted once a day (`pruneEvents` in
`apps/server/src/index.ts`).

`apps/server/src/modules/analytics/store.ts` (`createEventStore`) writes rows in the
background, so analytics never holds up a request, then calls each listener registered with
`onRecorded` for every stored event. `flush()` waits for pending writes (shutdown and tests).

### Browser capture

`apps/web/src/lib/analytics.ts` exports the `analytics` singleton with three plugins:

- **First-party** (`lib/analytics-first-party.ts`), always on. It queues events and posts them
  to `POST /api/events` every 5 seconds, at 20 events, and when the page is hidden (with
  `sendBeacon`). Each event carries its age in milliseconds; the server dates it from its own
  clock, so a wrong client clock can't move it. The session id lives in `sessionStorage` and
  rotates after 30 minutes without an event.
- **GTM `window.dataLayer`** (`lib/analytics-datalayer.ts`), always on when tracking is allowed.
  Maps every registered event via `packages/contracts/src/tracking.ts` (`toDataLayerEvent`) to
  GA4/GTM standard event names with a shared `event_id` and `starter_event`, pushes
  `{ ecommerce: null }` before ecommerce payloads (`view_item`, `add_to_cart`, `begin_checkout`,
  `purchase`), and emits Google Consent Mode v2 `default` and `update` signals as cookie consent
  changes. Suppressed automatically in preview frames and impersonated sessions.
- **PostHog**, when `VITE_POSTHOG_PROJECT_KEY` is set. `page_viewed` is sent as `$pageview`
  with `$current_url`. Autocapture, recording and automatic page views stay off. By default,
  browser requests route through the site's first-party reverse proxy (`/api/t/ph/*`, set
  `VITE_POSTHOG_PROXY=false` to bypass it) so capture survives ad blockers while stripping
  session cookies and enforcing cookie consent server-side. On the server, when
  `POSTHOG_PROJECT_KEY` is set, `posthogServerListener` listens to `eventStore.onRecorded`
  so every stored server event (`store.*`, `billing.*`, `form.submitted`, `course.*`,
  `booking.*`, `event.*`, `community.*`, `gift.*`, `newsletter.*`) reaches PostHog cleanly
  without duplicating browser events.
- **First-party GTM / GA4 tag loader & reverse proxy** (`lib/analytics-tags.ts`,
  `modules/tracking-proxy/routes.ts`): when `GTM_CONTAINER_ID` or `GA4_MEASUREMENT_ID` is
  configured on the server, `useFirstPartyTags` loads `/api/t/gtm.js` (proxying from
  `SGTM_ENDPOINT`'s origin when set, else `www.googletagmanager.com`) or `/api/t/gtag.js`
  from the site's own origin once tracking is allowed. Browser conversion pings post to
  `POST /api/t/collect` (first-party, non-adblockable) and share `event_id` with
  `window.dataLayer` and all server conversion platforms.

`Root` in `app/router.tsx` tracks `page_viewed` on each new pathname and starts
`watchEngagement` for it, which sends `page_engaged` after 10 visible seconds on the page and an
`engagement` beat, with the page they're on, after every 60 visible seconds on the site
(`liveLimits.beatSeconds`), counted across pages so someone moving on every 40 seconds still
beats; a hidden tab counts no seconds and sends nothing. PostHog doesn't get the beat, and the first-party plugin sends it on its own (see
Who's on the site now), never in a batch. `watchLinkClicks` (one capture-phase listener) tracks every followed
link. `track` drops sensitive keys and non-scalar values before any plugin sees them.
`analytics.pause` drops every call while an admin impersonates someone or the address is a
preview link (`/preview/*`, PRD 81 part B), so neither records anything.

### Cookie consent (PRD 80, part D)

Admin → Site settings → Cookie banner is off, a notice, or opt-in (`site_settings.consent`,
`packages/contracts/src/consent.ts`). Only opt-in changes tracking, and only for a visitor the
banner asks: everyone, or with `regional` those in `consentCountries` (EU, EEA, UK,
Switzerland) and anyone whose country isn't known (`visitorCountry`, PRD 61). `consentAllows`
is the one rule both sides use.

- **The browser** (`lib/consent.ts`) reads the mode from `<meta name="site-consent">`, which
  the renderer writes into every page and the app shell (`off` included), and the answer from
  the `site_consent` cookie. A page without the tag (the dev server, or Caddy's static
  `index.html` when rendering failed) asks `GET /api/site/consent` (`{mode, regional,
  required}`) and allows nothing until it answers; with `regional` it asks whether this visitor
  is asked. The analytics singleton takes `allowed()` as its gate, so nothing reaches a plugin
  until then; PostHog's script loads on the first allowed event. `Root` holds `page_viewed` and
  engagement until `useConsent().allowed`, so the page the visitor accepts on counts once.
  Before hydration nothing is allowed.
- **Answers**: `yes` and `no` to opt-in, `seen` for a dismissed notice. Only `yes` counts as
  consent, so switching from notice to opt-in asks everyone again; a `no` stands even under a
  notice. A no after a yes (`onRevoked`) resets PostHog and opts it out, which drops its cookie
  and storage, and reloads the page when site code ran (`ran()` in `features/site/code.ts`).
- **The server**: `consentGate` (`apps/server/src/modules/consent/gate.ts`) runs on every
  `/api/*` request and sets `untracked` when the visitor may not be tracked. `ensureVisitor`
  then hands out no id and sets no `exp_vid`, so events are dropped, tests show control and
  nothing is stored, whatever the page sends. An `exp_vid` kept from before is taken out of the
  request (sign-up hooks, forms and vitals read the cookie themselves) and deleted in the
  browser. Unreadable settings count as untracked but leave the cookie alone.
- `POST /api/site/consent {choice}` keeps the answer for 180 days in `site_consent` (readable by
  the page, `SameSite=Lax`); a no also deletes `exp_vid`.

Meta's pixel and the server events to Meta, Pinterest and TikTok (PRD 103) ask more: a
marketing yes. `marketingAllows` needs the banner on opt-in and a `yes` (or, with `regional`, a
visitor it doesn't ask); with the banner off or only a notice nobody has said yes, so every ad
platform stays off for everyone. The browser's gate is `marketingAllowed()`
(`useConsent().marketing`), which also keeps Pinterest's and TikTok's click ids (`_epik`,
`_ttclid`) only after a yes; the server's `consentGate` sets `marketing` beside `untracked`, and
the events routes and checkout's `tracked` flag read it. A no after a yes deletes `_fbp`,
`_fbc`, `_epik` and `_ttclid` and reloads the page to drop the pixel. Purchase, raised by Stripe's webhook, goes only when the order's attribution
recorded `tracked` at checkout. See [Product feeds and Meta](product-feeds).

Not gated: the affiliate referral cookie (the program's terms), speed samples (path and timings;
no visitor id without a yes), an overlay's frequency record (`site-overlay:<id>` and
`site-overlays:quiet` in the visitor's own storage, never sent: functional, so it stops an
overlay nagging; the overlay events themselves are gated like any other), the visit facts
overlay rules read (`site-visit`, `site-visits`, `site-seed`, `site-forms-sent`,
`site-forms-sent-at` and `site-variants` in `lib/visit.ts`: kept in the browser and never
sent, PRD 88 part B), the server's own account events (`account.created`,
`session.created` and the like, sent from database hooks about accounts, not visitors), and an
unlisted tab saying it's open (`POST /api/presence`, PRD 141: a random id kept in the page's
memory, counted in the server's memory and never stored; see Who's on the site now).

### Ingest (`POST /api/events`)

Public, rate limited to 120 requests a minute per address, always 204. It sets `exp_vid` when
missing, then stores nothing for bots (`isBot`), signed-in admins or impersonations. A read-only
account (a `viewer`, the shared demo above all, PRD 106) is the signed-out visitor it is on the
public site: its events on site pages (`isSitePath`) are stored with no account, and those on the
app's screens it looks around are dropped (`customer` in `analytics/routes.ts`). Vitals count it
the same way. Otherwise each
event goes through `clientEvents`: only registered client events, properties filtered by the
registry (`eventProperties`), paths through `cleanPath` (ids replaced, query and hash dropped),
link addresses through `cleanHref` (a path on this site, else origin and path), referrers
reduced to a host other than our own.

### Server capture

`createAnalytics(env, logger, store)` fans each server event out to the store and, with
`POSTHOG_PROJECT_KEY`, to PostHog, behind `protectAnalytics`. Billing and affiliate events are
held until the webhook transaction commits. Webhook events without a known user (sent as
`organization:<id>`) are stored with no user id.

### MCP analytics and PostHog (PRD 113)

Agent tool calls aren't events in this registry.

- Their record is the agent tools' call log, with its daily rollups. Agents → Analytics reads it
  (see [Agent tools](agent-tools)).
- They are sent to PostHog only with `POSTHOG_PROJECT_KEY` set and "Send MCP events to PostHog"
  on in Agents → Analytics. The switch is on by default, but it does nothing without the key.
- `modules/mcp-analytics/posthog.ts` sends them. It uses its own `posthog-node` client, with GeoIP
  off, and doesn't go through `createAnalytics`, so `protectAnalytics`'s property list doesn't
  apply. The `$mcp_*` properties are PostHog's own.

What is sent:

- `$mcp_tool_call` and `$mcp_unknown_tool`, with `$mcp_tool_name`, `$mcp_duration_ms`,
  `$mcp_is_error`, `$mcp_error_type`, `$mcp_client_name`, `$mcp_client_version`,
  `$mcp_protocol_version`, `$session_id` (a UUIDv7 whose time is the agent session's start, or
  for a session the client names the start of its UTC day, as PostHog asks, and whose other bits
  come from the session's key; a derived session's key comes from the call log, so every server
  gives the same id) and the input's key names.
- `$mcp_tools_list` and `$mcp_initialize` as counts: after each write of the listing counts, an
  event per client and method written, with `count` and `day`, about no one (distinct id
  `mcp-server:<name>`, no person profile, no `$session_id`). Sum `count` in PostHog. The client name, user agent and `x-anthropic-client` are redacted
  before they're cut. The client version loses tokens, keys, emails and phone numbers, but not
  IP addresses or build numbers (131.0.6778.85), which a version is made of.
- Arguments and responses only with full capture on, and they are redacted. PostHog keeps them
  for as long as the PostHog project keeps events.
- A call's distinct id is the user id, or the hashed caller key. It is never an email.

How it is sent:

- The call log is written first, then the event goes through a bounded queue that drops events
  when it's full, and is sent 50 at a time. Turning sending off drops what's queued.
- `defineApp({ analytics: { beforeSend } })` may change or drop each event ([Hooks](hooks)).
- If `beforeSend` throws or takes longer than 50 ms, the event is dropped and a warning is logged
  once. A synchronous one that runs long blocks the server while it runs.
- Neither the queue nor PostHog can fail or slow an agent's call.

### Sessions, engagement and bounces

Following GA4: a session is *engaged* with two or more page views, a `page_engaged`, or any
event other than a page view. A *bounce* is a session that isn't engaged. Bounce rate is bounces
over sessions; a page's bounce rate counts the sessions that started on it.

### Metrics

`apps/server/src/modules/analytics/metrics.ts`, in SQL over UTC days:

- `overview(days)` (`GET /api/admin/analytics/overview?days=7|30|90`, default 30): totals,
  daily visitors, sessions, page views and bounces, top 25 pages, top 10 referrers, and every
  registered event with count, unique visitors and last seen. **The shared demo login**
  (`DEMO_EMAIL`'s account, while read-only) gets a sample report instead, `sample: true`, from
  `sampleOverview` in
  `sample-overview.ts`: a busy site's made-up visitors, the template's own pages, common
  referrers and every event, each day seeded by its date, so a day reads the same on every load
  and in every window. Admin → Analytics labels it Sample data. Admins, and any other viewer
  (someone who only needs the reports), see the real numbers.
- `conversion({ path, goal, days })` (`POST /api/admin/analytics/conversion`, read-only, so a
  viewer may ask it too: `adminReadPosts` in `middleware/admin.ts`): the
  visitors who viewed `path` in the window, how many reached the goal at or after their first
  view, the rate, visitors a day, and `reliable` once 100 visitors are measured. A visitor's own
  events count, and so do server events of accounts that visitor signed in as (joined through
  the visitor's signed-in browser events). A goal is one to five steps (`goalStepSchema`)
  matched `any` or `all`.
- `content({ days, page })` (`GET /api/admin/analytics/content?days=&page=`, PRD 38): the
  content report and funnel described below.

### First touch and the content report (PRD 38)

- **First touch.** A visitor's first stored `page_viewed` becomes a row in `first_touches`:
  landing path, referring host and the `utm_*` tags of the address it arrived on (the browser
  adds them to the first page view only; `utmKeys` in contracts; a tag holding an email address
  is dropped). The same first page view carries `click_id`, the name of the ad network's click
  id in the address (`fbclid`, `gclid` or `msclkid`, never its value), so Analytics → Ads can
  tell a Meta click that has no tags. Visitors already signed in aren't new arrivals and get no row. The row is kept past the
  events' retention window. At sign-up, `attributionPlugin` (Better Auth `user.create.after`,
  reading the `exp_vid` cookie) copies it to the account; at an organisation's first paid
  invoice, billing's `invoicePaid` hook copies the member's row (owners first) to the
  organisation. Each account and organisation is credited once (unique columns). A visitor who
  signs up on a browser the site never stored a page view from has no first touch. Attribution
  never fails ingest, sign-up or the webhook.
- **Content report.** Per path over the window: new visitors (first touches that landed there),
  sessions that viewed it, sessions that went on (an internal `link_clicked` or one of
  `nextStepEvents` on the page), exits (sessions whose last page view it was), and sign-ups
  and paying organisations in the window credited to their landing page. Published pages
  (except the header, footer and not-found page) and answers are listed even without visits,
  with `staleDays` once unchanged for `contentLimits.staleAfterDays` (180; a page's last
  publish, an answer's last edit), and `falling` when the page's new visitors are half or fewer
  of the window before (`earlierVisitors`, from at least `contentLimits.fallingFrom`, 10). The
  app's own screens (`reservedPaths` minus tools, answers,
  authors and topics) are left out. At most 200 rows.
- **Funnel.** Visitors first seen in the window, optionally only those who landed on `page`:
  first visits, those who took a step (`funnelStepEvents`: a tool, a booking, a download or the
  newsletter), signed up and paying, plus sign-ups split by whether they took the step.
- **Admin.** Admin → Analytics → Content shows the funnel, the page table (sort by value, new
  visitors or "Needs a look", stale pages then falling ones; choose a row to narrow the funnel) and the definitions. The user
  and organisation inspectors show a **First touch** panel
  (`GET /api/admin/analytics/first-touch?userId=|organizationId=`).

### Real-user speed (PRD 69)

The product claims tests run without flicker; this measures what visitors actually get, so a
regression is seen the day it ships (on 2026-11-29 every server-rendered page painted unstyled
for half a second and nobody noticed).

- **Browser** (`lib/web-vitals.ts`, started in `main.tsx`). A page load that lands on a site
  page (`isSitePath`: not one of `appPaths`) is sampled at `vitalsLimits.sampleRate` (25%).
  `web-vitals` reports LCP, CLS, INP and TTFB once each (`reportAllChanges` off); they go in one
  beacon to `POST /api/vitals` when the page is hidden or left, and a metric that settles later
  goes alone in the next. The landing page is the one measured: LCP and TTFB belong to it, CLS
  and INP add up from there. `SiteView` passes the ids of the tests the landing page drew a
  variant for (`noteExperiments`). No cookie is read or set by the browser for it, and PostHog
  gets nothing. Tests force sampling with `window.__vitalsSample = 1`.
- **Ingest** (`POST /api/vitals`, public, 120 a minute per address, 204). `vitalsIngestSchema`
  takes a path (300 characters) and one to four known metrics, each once and bounded
  (`vitalThresholds[metric].max`); anything else is 400. Only the path and numbers come from the
  browser: the path goes through `cleanPath` and must be a site path, the device is `mobile` or
  `desktop` from the user agent (`deviceClass`; tablets count as mobile), and each named test's
  variant is read from the visitor's stored assignment (the `exp_vid` cookie), so naming a test
  the visitor isn't in counts for nothing. Bots, signed-in admins and impersonations store
  nothing. The write is awaited (nobody waits on a beacon) and never fails the request.
- **Storage.** `web_vitals` (migration `0042_web-vitals.sql`): `metric`, `value` (ms; CLS has no
  unit), `path`, `device`, `experiments` (`jsonb`, experiment id → variant id, GIN-indexed) and
  `occurred_at`. No visitor id is kept. Samples older than `vitalsLimits.retentionDays` (90) go
  in the daily prune.
- **Summary** (`modules/analytics/speed.ts`, `createSpeed`). `percentile_cont(0.75)` per metric
  for the site and for the 100 most sampled pages over 7 or 28 UTC days, optionally one device
  (`GET /api/admin/analytics/speed?days=7|28&device=mobile|desktop`), and p75 LCP and CLS per
  variant of every test sampled in the window. Bands are Google's (`vitalBand`): LCP Good ≤ 2.5 s,
  Poor > 4 s; CLS ≤ 0.1 / > 0.25; INP ≤ 200 ms / > 500 ms; TTFB ≤ 0.8 s / > 1.8 s.
- **Experiments.** `compareSpeed` calls a variant `slower` when its p75 LCP is at least 10% and
  200 ms worse than the control's with 50 samples on each side, otherwise `fine`, or
  `not-enough` below 50. `GET /api/admin/analytics/speed/experiments/{id}` reads all of a test's
  stored samples for its results page (see [Experiments](experiments)).
- **Alert.** The hourly `watchSlowPages` job in `index.ts` raises `speed.poor` (Admin → Alerts)
  for each page whose p75 LCP or CLS was Poor yesterday or today from at least 50 samples of that
  metric, keyed `speed.poor:<path>:<day>` so it goes once per page and day.
- **Admin.** Admin → Analytics → Speed (`features/admin/speed-report.tsx`; `view=speed`, with
  `range=7` and `device` in the address): a tile per metric, the page table and a table per test.

### The store funnel (PRD 93, part C)

Admin → Analytics → Store (`features/admin/store-report.tsx`, `view=store` with the same
`days`) reads `GET /api/admin/analytics/store?days=7|30|90` (`analytics/store-funnel.ts`,
admin and viewer). The four steps count distinct visitors in the window, from the store's
events: `store.product_viewed` (sent by the browser with Meta's ViewContent, once per product
page, with the product, the variant in the address and its price), then `store.added_to_cart`,
`store.checkout_started` and `store.purchased` from the server. Orders and takings (total less
refunds, by currency) come from `store_orders` paid in the window, so they count buyers analytics
didn't. The products table is the ten most viewed, with how often each was added, and units sold
from paid orders less cancelled ones. A bad `days` reads as 30, as everywhere else here.

### Events (PRD 147, part C3)

Admin → Analytics → Events (`features/admin/events-report.tsx`, `view=events` with the same
`days`) reads `GET /api/admin/analytics/events?days=7|30|90` (`events/reports.ts`'s `across`,
admin and viewer): tickets issued in the window by day (UTC), the revenue of ticket orders paid
in it less refunds, sources, campaigns and discounts as an event's Report tab counts them, the
check-in rate of events that ended in it, and a row per event that sold or took place in it,
which opens that event's Report tab. It reads tickets and orders, not analytics events, so it
counts every sale. See [Events](events#reports-invoices-and-agent-tools-part-c3).

### Ad spend and return on ad spend (PRD 103, part B)

Admin → Analytics → Ads (`features/admin/ads-report.tsx`, `view=ads` with the same `days`, and
`campaign=<id>` for the open campaign, `none` for sales matched to none) reads `GET
/api/admin/analytics/ads?days=7|30|90` (`modules/ads/`, admin and viewer, counts and sums only).
**Import now** (`POST /api/admin/analytics/ads/import`, admins only) reads Meta at once; the
audit log records it as `analytics.ad_spend_imported`.

- **Spend.** With `META_AD_ACCOUNT_ID` and a token with `ads_read` (`META_ADS_ACCESS_TOKEN`,
  falling back to `META_CAPI_ACCESS_TOKEN`), a daily job from 04:00 UTC (`ads.tick`, checked
  hourly, claimed in `job_runs` as `ads:import` so one replica runs it) reads Meta's Insights by
  ad and day (`ads/meta-insights.ts`; the token travels in the Authorization header) and
  replaces the last 28 days in `ad_spend`, because Meta revises them. Each row keeps the
  campaign, ad set and ad names, spend, impressions, clicks, and Meta's own purchases and their
  value (the first of `omni_purchase`, `purchase` and the pixel's purchase, so none is counted
  twice), in the ad account's currency. A failed import keeps the spend and shows why on the
  page (`ad_accounts.error`); the next one clears it.
- **Exchange rates.** When the ad account or any order or invoice isn't in the store's currency,
  the import keeps the European Central Bank's daily rates in `exchange_rates`, through
  Frankfurter (`ads/rates.ts`, keyless). Amounts convert at the day's rate, or the latest before
  it (weekends). An amount with no rate yet is shown apart and left out of the totals.
- **Meta visits.** The event store hands each `page_viewed` to the ads module, which keeps it in
  `ad_visits` when its `utm_source` is one of Meta's (`metaAdSources`: facebook, instagram, fb,
  ig, meta and the rest) or its `click_id` is `fbclid`, with its campaign and content tags (a
  tag holding an email address is dropped). Visits are recorded only where Analytics is allowed
  (cookie consent), and count from the day this shipped.
- **Revenue.** Paid store orders (total less refunds and lost chargebacks) and plan invoices
  (`paid_invoices`, amount paid less `amount_refunded`, which automations' `invoiceRefunded`
  listener keeps from billing's refunds; an invoice reaches its buyer through the
  organisation's first touch). An invoice that paid a store order is that order's, so it's
  counted once. Each sale is credited to the buyer's Meta visit nearest before the payment
  within 7 days (`adLimits.attributionDays`), by visitor id or account, or, for an order with no
  such visit, to Meta's click cookie (`fbc`) when it was set in that window. Nothing reads
  Stripe.
- **Campaigns and ads.** A visit's `utm_campaign` and `utm_content` name the campaign and ad by
  id (Meta's `{{campaign.id}}` and `{{ad.id}}`, which the page offers to copy as URL parameters)
  or by name, case-insensitively, the latest of a reused name. A sale whose tags match nothing
  is "Not matched to a campaign" or "Not matched to an ad". Return on ad spend is revenue over
  spend, to two places; with no spend it's blank.
- Visits and spend older than Analytics' retention go with the day's import. The `ad_returns`
  agent tool reads the same report ([Agent tools](agent-tools)).

### Revenue per newsletter post (PRD 100, part B)

Admin → Analytics → Newsletter (`features/admin/newsletter-report.tsx`, `view=newsletter` with
the same `days`, and `touch=first` for first touch; last touch is the default) reads `GET
/api/admin/newsletter/revenue?days=` (1 to 365, 30 by default; the view sends its window;
`newsletter/revenue.ts`, admin and viewer, counts and sums only). A newsletter link to this site carries `utm_source=newsletter` and the post's
slug (or `welcome:<n>` for a welcome email) as `utm_campaign`; the event store hands each such
`page_viewed` to the newsletter, which keeps it in `newsletter_visits` (a campaign holding an
email address is dropped, as first touch drops it). A post's row counts its visits and
visitors, sign-ups and first paid plans (from `first_touches`), invoices (`paid_invoices`, which
billing's invoice listener writes) and paid store orders, with revenue by currency. Last touch
credits the newsletter visit nearest before the conversion, within 30 days
(`newsletterAttributionDays`); first touch credits the post the visitor first arrived from.
Visits are recorded only where Analytics is allowed (cookie consent). Invoice revenue is net
of tax and of the share refunded or lost to a chargeback (`paid_invoices.amount_refunded`, since
PRD 127); an order counts its total less the same. Nothing reads Stripe.

### Revenue (PRD 127)

Admin → Analytics → Revenue (`features/admin/revenue-report.tsx`, `view=revenue`, with
`months=6|12|24` (12 by default), `plan=<id>` and `currency=<code>` in the URL) reads `GET
/api/admin/analytics/revenue?months=&plan=&currency=` (`analytics/revenue.ts`, admin and
viewer). A bad `months` reads as 12, an unknown plan as every plan, an unknown currency as the
default. It writes nothing and reads nothing from Stripe. The maths is in `analytics/mrr.ts`,
with no database in it.

**Where the numbers come from.**

- `subscriptions`: each subscription as it stands, written by billing's webhook.
- `subscription_changes`: one row per Stripe event that changed a subscription's status, plan,
  price, interval or quantity, with what it was before and after. Billing's webhook writes it in
  the transaction that writes `subscriptions` (`recordChange` in `billing/webhook.ts`, migration
  `0141_revenue-analytics`). It has no foreign keys, so a deleted organisation's history still
  counts. The report reads all of it oldest first, by its one index, on `(at, recorded_at)`.
- `paid_invoices` (billing's invoice listener, in automations), `store_orders`,
  `store_order_items`, `store_order_instalments`, `store_payment_refunds`, `gifts`,
  `first_touches` and `newsletter_visits`, for what else was paid.

**The definitions.**

- **MRR** of a subscription is its plan price's unit amount times its quantity, over the
  price's period in months (`monthlyAmount` in `packages/contracts/src/revenue.ts`): a yearly
  price counts a twelfth, a weekly one 52/12. It's the price before discounts and tax; coupons
  and metered usage aren't stored on the subscription, so they aren't in it. ARR is MRR × 12.
- **What counts.** `active` and `past_due` (`mrrStatuses`, as Stripe counts its own MRR:
  past_due keeps counting while Stripe retries). `trialing`, `paused`, `unpaid`, `incomplete`,
  `incomplete_expired` and `canceled` count nothing. A subscription set to cancel at the period
  end counts until it ends. Stripe's `pause_collection` isn't stored, so a subscription paused
  that way counts while Stripe calls it active.
- **Not MRR.** Store payment plans (PRD 126: their subscriptions never reach `subscriptions`),
  one-off orders, prepaid plan terms from bundles and gifts. They're in "Paid, less refunds".
- **Movements** are a customer's (an organisation's, all its subscriptions together), in one
  currency, netted over each UTC day (`movementsOf`): from nothing to something is `new` the
  first time and `reactivation` after; something to nothing is `churn`; a rise or fall while
  still paying is `expansion` or `contraction`. So cancelling one subscription and starting
  another the same day is one expansion or contraction, and an upgrade undone the same day is
  nothing. Monthly to yearly at a saving is a contraction. A month's MRR is the month before's
  plus its movements, always.
- **By plan and the plan filter** run the same maths over one plan's subscriptions alone: a
  customer who changes plan churns from the one and is new to the other. A price that isn't in
  the plan config is counted under `other` ("Other prices").
- **Currencies** are never converted or added together. The report is in one: the one asked
  for, else the usual one (the one with the most MRR now, else the store's). `currencies` lists
  them all. A subscription with no currency on record (migration 0136 added the price's amount
  and currency together, so an older row has neither) is the usual currency's: it's counted in
  that report's `now.unpriced` and cancellations, never dropped.
- **Churn** on the tile is the last whole month's churned MRR over the MRR that month began
  with. The rate is null when the month began with none, and when `churn.incomplete`: a
  subscription with no price on record was paying as it began, so the opening MRR is short and
  the tile shows a dash and says why.
- **ARR** is the rounded MRR times twelve, not each yearly price added up, so a £190 yearly
  plan reads as £189.96 of ARR (£15.83 × 12).

**History that can't be rebuilt.** `subscriptions` holds only a subscription's latest state, so
plan, seat and price changes from before `subscription_changes` existed aren't on record.
`historyOf` draws what it can and says so on the page (`recordedSince`, the first change's
time):

- **No recorded change.** The subscription is drawn from its row (`drawn`): at the price it has
  now, from `created_at` (from `trial_end` when it had a trial). A canceled one paid until
  `ended_at`. An unpaid one stopped at the earliest of `payment_failed_at`, `current_period_end`
  and its last event (any later event moves `stripe_event_at` on, so that alone is only the
  latest it can have been). A paused one is a trial that ended with no card: it never counted.
- **Recorded changes** are the history from the first of them on. The past before a first
  change that has a "before" is drawn the same way, from the row as that event found it: each
  change keeps the overwritten row's `ended_at`, `stripe_event_at`, `payment_failed_at` and
  `current_period_end` beside its status and price. So a first change never rewrites the months
  before it: a subscription paying from January that went unpaid in November and pays again in
  December still churns in November, and December is a reactivation.
- **No price before.** When that "before" has no price and the event kept the plan (a renewal,
  a seat change, a cancellation), the event's own price is used for the earlier stretch
  (`withPrice`), so an older subscriber is new in the month they started, not on their first
  renewal. A change of plan says nothing of the old plan's price: that stretch stays unpriced.
- **A row that disagrees with its last change** (the webhook logs and carries on when it can't
  keep a change) has the row's state last, from its `stripe_event_at`: a lost cancellation still
  ends the MRR.
- **Unpriced** stretches (counting status, no `price_amount`) count as nothing, and are known
  (`unpricedIn`). `now.unpriced` is the live ones, which the page warns about in place of "No
  paid subscriptions yet". `incompleteBefore` is when the last one that's over ended: the page
  says months before it leave such subscriptions out. A subscription that ended before prices
  were kept never gets another event, so its months stay short for good.
- **A deleted workspace.** Its subscription rows go with the organisation. One with no
  recorded change vanishes from past months. One with changes keeps them, but loses the row's
  `trial_end`, so a trial before its first change is drawn as paid.

**Paid, less refunds** (`paid` in `analytics/revenue.ts`), by the UTC month of payment, tax
included:

- **Plans**: `paid_invoices`, `amount_paid` less `amount_refunded`. An invoice that paid a
  store order (a bundle that started a plan) is that order's.
- **Store** and **Courses**: paid `store_orders`, total less `amount_refunded` (refunds and
  lost chargebacks), split by `orderSplit` as affiliates' `courseSaleOf` splits it: the course
  lines' share of the total less shipping is the courses', and what's come back comes off the
  rest first (off the courses first once every course line was taken back). A payment plan's
  payments (`store_order_instalments`) count one by one in the month each was paid, less that
  payment's own refunds (`store_payment_refunds`), under Courses when the order holds a course.
- **Gifts**: `gifts` by `paid_at`, less what `store_payment_refunds` holds for its payment;
  nothing once it's marked refunded.
- **From the newsletter** is part of the others, not added to them (`creditedByMonth` in
  `newsletter/revenue.ts`): paid orders with a newsletter visit in the 30 days before, and
  every invoice of an organisation whose first payment had one, each in the month it was paid.
  A payment plan's order counts whole in the month of its first payment here.

**Cancellation reasons** count `subscriptions` whose `canceled_at` is in the window, by
`cancellation_feedback` (the reason picked in Stripe's portal, which the webhook stores from
`cancellation_details.feedback`), or else Stripe's own `cancellation_reason` (`payment_failed`,
`payment_disputed`), or "No reason given" (`cancellationReasonOf`). The typed comment isn't
stored.

**The demo login** gets totals and charts only. The latest movements carry `{ id, name }` of
the organisation for an admin. A read-only account isn't listed a real customer's movement at
all, named or not: a day, a plan and an amount point at a customer on a site with a handful of
them. `listedMovements` leaves it the demo seed's own organisations (`sample_` ids) and nothing
else, before the list is cut to the latest 20. `revenueReport` lists movements only when it's
handed the caller's `privacy` (the route passes `privacyOf(c)`): left out, the list is empty.
The `revenue_report` agent tool ([Agent tools](agent-tools)) passes the caller's too, and nulls
every organisation it's left with.
- **The stylesheet guard.** `pnpm verify` ends with `pnpm check:site-styles`
  (`apps/server/scripts/check-site-styles.ts`), after the build. It composes a page the way the
  server's renderer does (`composePage` and `stylesFor`) from the built `apps/web/dist/index.html`
  and `.vite/manifest.json`, and fails when the page wouldn't link a stylesheet that the entry or
  a site route module loads (`siteRouteModules` in `modules/seo/style-guard.ts`), or any
  stylesheet the build wrote, or when a listed route module is missing from the manifest (rename
  it there). The site page itself is merged into the entry's chunks, so it's reached from
  `index.html`.

### Who's on the site now (PRD 141, part A)

Admin → Live (`features/admin/live.tsx`, `/admin/live`, under Growth until Support arrives) and
the Right now strip at the top of Admin → Overview read `GET /api/admin/live` (`liveReport` in
`analytics/live.ts`, `adminLiveSchema` and `liveLimits` in `packages/contracts/src/live.ts`).
Admins only (`requireAdmin`): signed out gets 401, a content editor or a member 403. The
read-only demo gets the same rows with signed-in people's names and their workspaces as initials
(`privacyOf`) and a stand-in for each row's id (an HMAC under a key the server makes at start),
since a row's id can be a visitor's own analytics cookie; pages, countries and devices are left
as they are.

- **On the site now** is a visitor with a stored browser event in the last
  `liveLimits.nowMinutes` (5). One row per visit, the most recently seen first, at most `rows`
  (200; `visitors` counts all of them): each visitor id's latest event gives the visit (its
  session id, which is the row's `id`), the path and the account (none once they've signed
  out), and a visit seen under two visitor ids counts once, as the later. Each row has page
  views in that visit, the visit's first campaign (`utm_source · utm_campaign`) or else its
  first referring host, the time from the visit's first event to their latest, and when signed
  in their name, plan and workspace (one with an entitled subscription first), linking to
  Admin → Users and Admin → Organisations. Admins are never stored, so they never show.
- **The beat** keeps a reader on one page listed: `engagement` each visible minute, sent only
  where analytics is allowed, like every event, but on its own to `POST /api/events/beat
  {sessionId, path}` (`liveBeatSchema`) with its own budget, `liveLimit` (300 a minute per
  address block, `addressBlock`, so an IPv6 /64 is one), so beats never spend the 120 a minute
  `/api/events` gives a visitor's real events; `/api/events` drops any `engagement` sent to it.
  The browser sends it in the visit as it stands (`currentSession`, which reads
  `sessionStorage` without touching it) and not at all once that visit has gone 30 minutes
  without an event, so a tab left open never keeps a visit alive; the next real event starts a
  new one. The server takes it only from a visitor analytics already counts (`exp_vid` and,
  under opt-in, a yes), never sets the cookie, ignores bots, admins and impersonations, and
  takes the demo's on site pages only. Someone who closes the tab leaves within 5 minutes and a
  beat.
- **Country and device** aren't stored on events. Ingest notes them in the server's memory for
  each visitor id it takes events from (the country from the header Site settings names, PRD 61,
  and kept when a request lacks it; the device class from the user agent), forgotten 5 minutes
  after the last.
- **Tabs, counted apart.** Under an opt-in banner a visitor who hasn't answered sends no events,
  so `Root` starts `watchPresence` (`lib/presence.ts`) for them instead (not for admins, and
  not once they've said no: a no counts nothing): `POST /api/presence {tab}` with a random id
  made when the page loaded and kept in that page's memory only (no cookie, no storage, no page
  or referrer), when the tab is or becomes visible (and on `pageshow` back from the back-forward
  cache), then each visible minute, and `{tab, left: true}` on `pagehide` or when they answer.
  The read-only demo sends `{tab, site: true}` on site pages only and stops off them, as its
  events do. `createPresence` counts tabs heard from in the last 5 minutes, in memory, at most
  `liveLimits.tabs` in all and `tabsPerBlock` (20) from one address block, the block's closed
  tabs and then its longest unheard dropped first; nothing is written. The route has its own
  `liveLimit` budget per block too. It keeps each tab's stay (first heard, last heard, closed)
  for the chart's half hour as well, so `unlistedAt` can say how many were here at each
  minute; a tab quiet for 5 minutes starts a new stay when it's back. It ignores a tracked
  visitor, a `site_consent=no` cookie, bots and admins, and `left` always takes the tab off.
  `unlistedTabs` is that count. A tab isn't a person (one visitor may have several open), so
  it's never added to `visitors`: Live and the strip show it beside them as pages open with no
  cookie answer yet. The read-only middleware lets a viewer send it as a visitor. The count
  lives in one server process: a second replica would need a shared store.
- **Today** is the UTC day, counted with Admin → Analytics' own queries: sign-ups are
  `account.created` from `eventCounts` (the events table's), orders and takings less refunds
  from `paidOrders` (the store funnel's). Beside them: the community event on now (published,
  not cancelled, started and not ended; the first to start), the newest incident /status shows
  as open (anything not resolved), and `openChats`, null until support's chats fill it (PRD 141,
  part B), when the strip hides its tile.
- **Yesterday** is the same counts from yesterday's midnight to this time yesterday
  (`eventCounts` and `paidOrders` take an `until`), so "Up 2 on yesterday" compares like with
  like.
- **Trend.** `trend.minutes` is the last `liveLimits.trendMinutes` (30) minutes: for each minute
  of the clock, `visitors` with an event in the 5 minutes before its end, one per visit as above
  (one SQL pass over `generate_series`), and `unlistedTabs` at that instant. The last minute
  ends now and carries `visitors` itself, so the chart ends on the big number; on the very
  millisecond a minute turns, the minutes end on the one before, so no two end at once. `trend.hours` is
  today's hours so far: sign-ups from `eventCountsByHour` and orders and takings by currency
  from `paidOrdersByHour`, each with the same filters as the totals, so the hours add up to
  today exactly. The strip draws running totals from midnight (UTC) to now.
- Admin → Live asks every 10 seconds (`refreshMs`), the strip every 30 (`stripRefreshMs`); they
  share one query, so opening Live from the strip shows the strip's figures at once.
- **How they're drawn** (`features/admin/live-charts.tsx`): Live opens with the number on the
  site now (with the pages open with no cookie answer beside it) and the half hour's columns of
  visitors, read out on hover or tap with that minute's unanswered tabs, the devices of the
  visitors as a share bar, then the top pages,
  sources and countries of the listed rows. The strip's four tiles are on the site (with the
  half hour as a sparkline), sign-ups, orders and takings today, each with its change on
  yesterday and a running total sparkline; takings are in the currency that took most, with
  any others named. An event on now, an open incident and (part B) open chats sit under them
  as rows.

### Chats from Live (PRD 141, part B)

Part B joins Live to support (handbook page 51); the beat carries a greeting back.

- **Open chats.** `openChats` is now support's count of conversations waiting on the team
  (`supportOpenCount`, status open, blocked contacts left out), given to `analyticsRoutes` as
  `chat` (`createLiveChat` in `support/hello.ts`). The strip shows it as an Open chats row
  linking to Admin → Support, and leaves the row out at none. It's null only when the count
  fails.
- **Say hi.** Each Live row carries `hello` (`liveHelloStateSchema`): `can`, whether the bubble
  shows on that visitor's page (`bubbleOn`: Chat on the site and Which pages for a site page,
  Chat in the app for a signed-in person's app screen, never the app's Support page), and
  `said`, `waiting` or `opened` with the `conversationId` once their bubble took it, and
  `openChat`, the conversation not resolved that they already have: by their account, or by the
  support cookie their beats carry. Which screens are the app's is `supportAppPaths` in
  contracts, by whole path segments (`supportAppPathShows`; a web test checks it against the
  router). Live's Chat column (`features/admin/live-say-hi.tsx`) shows Say hi, "Waiting for
  their tab", Open chat (to the hello's conversation, or to the one they have open, in place
  of Say hi) or "No chat here"; the read-only demo sees none of the buttons.
- **The beat answers.** `POST /api/events/beat` answers 200 `{hello: true}` (`liveBeatAnswerSchema`)
  when a hello waits for that visitor (by `exp_vid`, or their account), else 204 as before.
  Support reads the beat too (`LiveChat.beat`): the contact their support cookie names, kept
  in memory while they'd be listed, for the row's `openChat`. The
  browser sends the beat with `fetch` (`sendBeat` in `lib/analytics-first-party.ts`), not
  `sendBeacon`, so it can read the answer, and passes it on (`helloWaiting` in
  `lib/live-hello.ts`) to the bubble, which takes the hello. The beat is sent only where
  analytics is allowed, so Say hi reaches only a visitor Live lists; a hello arrives within a
  visible minute.

## Where it lives

- `packages/contracts/src/analytics.ts`: `analyticsEvents`, `analyticsLimits`, `eventProperties`, goal schemas, `stepMatches`, `describeGoal`, response schemas.
- `packages/db/src/schema/analytics.ts`, `packages/db/drizzle/0011_analytics-events.sql`,
  `0018_measuring-content.sql` (`first_touches`).
- `apps/server/src/modules/analytics/attribution.ts`: first touch capture, sign-up and payment
  copies, `forUser`, `forOrganization`; `plugin.ts`: the sign-up hook.
- `apps/server/src/modules/analytics/analytics.ts`: `AnalyticsSink`, `createAnalytics`, `protectAnalytics`.
- `apps/server/src/modules/analytics/store.ts`: `createEventStore`, `clientEvents`, cleaners.
- `apps/server/src/modules/analytics/sample-overview.ts`: the demo login's sample traffic report.
- `apps/server/src/modules/analytics/metrics.ts`: `overview`, `conversion`, `content`
  (`contentReport`), `stepCondition`, `eventCounts` (the events table's counts, also today's
  sign-ups in Live).
- `packages/contracts/src/live.ts`, `apps/server/src/modules/analytics/live.ts`
  (`createPresence`, `liveReport`), `apps/web/src/lib/presence.ts`,
  `apps/web/src/features/admin/live.tsx`, `live-charts.tsx` and the `RightNow` strip in
  `overview.tsx`: who's on the site now (PRD 141, part A).
- `apps/server/src/modules/support/hello.ts` and `hello-routes.ts`, `lib/live-hello.ts` and
  `features/admin/live-say-hi.tsx`: open chats and Say hi from Live (PRD 141, part B; handbook
  page 51).
- `apps/server/src/modules/analytics/routes.ts`: ingest and admin routes.
- `packages/contracts/src/vitals.ts`, `apps/server/src/modules/analytics/speed.ts`,
  `apps/server/src/modules/seo/style-guard.ts`, `apps/server/scripts/check-site-styles.ts`,
  `apps/web/src/lib/web-vitals.ts`, `apps/web/src/features/admin/speed-report.tsx`: real-user
  speed and the stylesheet guard (PRD 69).
- `apps/web/src/lib/analytics.ts`, `analytics-core.ts`, `analytics-first-party.ts`.
- Consent: `packages/contracts/src/consent.ts`, `apps/server/src/modules/consent/`,
  `apps/web/src/lib/consent.ts`, `apps/web/src/features/site/consent/banner.tsx`,
  `apps/web/src/features/admin/site-consent.tsx`.
- `apps/server/src/modules/analytics/store-funnel.ts` (`storeFunnel`, `paidOrders`) and `apps/web/src/features/admin/store-report.tsx`: the store funnel (PRD 93, part C).
- `apps/server/src/modules/newsletter/revenue.ts` and `apps/web/src/features/admin/newsletter-report.tsx`: revenue per newsletter post (PRD 100, part B).
- `packages/contracts/src/revenue.ts` (`monthlyAmount`, `mrrStatuses`, `mrrMovements`,
  `cancellationReasons`, `revenueReportSchema`), `apps/server/src/modules/analytics/mrr.ts`
  (`historyOf`, `movementsOf`, `monthly`, `orderSplit`, `netOf`),
  `apps/server/src/modules/analytics/revenue.ts` (`revenueReport`, `listChanges`),
  `apps/server/src/modules/agent-tools/revenue-tools.ts` and
  `apps/web/src/features/admin/revenue-report.tsx`: MRR and revenue (PRD 127). The change
  record is billing's: `subscription_changes` in `packages/db/src/schema/billing.ts`.
- `packages/contracts/src/ads.ts`, `packages/db/src/schema/ads.ts`, `apps/server/src/modules/ads/`
  (`meta-insights.ts`, `rates.ts`, `report.ts`, `service.ts`, `routes.ts`),
  `apps/server/src/modules/agent-tools/ad-tools.ts` and `apps/web/src/features/admin/ads-report.tsx`:
  ad spend and return on ad spend (PRD 103, part B).
- `apps/web/src/features/admin/analytics.tsx`, `content-report.tsx`, `first-touch.tsx`,
  `features/analytics/queries.ts`. The page keeps its view, window, sort and filters in the URL,
  and changing one skips the app's page transition: while a transition plays the page takes no
  presses, so a quick second tap (a sort, then a view) would be lost.

## Change it

### Add an event

1. Add an entry to `analyticsEvents` in `packages/contracts/src/analytics.ts` with its label,
   description, source, category, `goal`, and allowed `properties`. Use `area.past_tense` for
   server events and `snake_case` for browser events.
2. If the event should also map to a standard GA4/GTM `window.dataLayer` event or one of the 11
   canonical ad-platform conversion events (`Lead`, `CompleteRegistration`, `Schedule`, `Search`,
   `ViewContent`, `Purchase`, `Subscribe`, `StartTrial`), add its mapping in
   `packages/contracts/src/tracking.ts` (`toDataLayerEvent` and `toConversionEvent`). That
   single mapping wires `window.dataLayer`, `adPlatformPlugin()`, and server-side
   `meta.recordServerEvent` at once.
3. Server: call `analytics.capture("project.created", userId, { organizationId })` after the
   write succeeds (inside a billing listener, in `context.afterCommit`). New property names also
   need copying through in `protectAnalytics`. Every stored server event automatically reaches
   PostHog (via `posthogServerListener`) and all connected server conversion platforms (via
   `events.onRecorded(meta.recordServerEvent)`).
4. Browser: call `analytics.track("project_created", { plan })` in the mutation's `onSuccess`.
   It automatically flows to Postgres (`/api/events`), `window.dataLayer`, PostHog (when
   configured), and `/api/t/collect` (when mapped as a conversion) under one shared `eventId`.
5. It shows in Admin → Analytics at once and, if `goal` is true, in the experiment goal picker.

### Change what counts as MRR

1. Statuses: `mrrStatuses` in `packages/contracts/src/revenue.ts`. Add `trialing` to count
   trials at full price, or drop `past_due` to stop counting on the first failed payment.
2. A price's worth a month: `monthlyAmount` in the same file.
3. How movements are netted and named: `movementsOf` in `analytics/mrr.ts`.
4. Update `tests/unit/revenue.test.ts`, the page's paragraph in `revenue-report.tsx`, the
   `revenue_report` tool's description and the public doc: they state the definitions.

### Use another provider (analytics, tags, or first-party proxy)

The starter separates first-party event capture from third-party destinations so you can add
**Plausible**, **Mixpanel**, **Amplitude**, **Segment**, **Snowplow**, or a custom warehouse
sink without modifying any product screen:

- **Browser plugin (`ClientAnalyticsPlugin`)**:
  Create a plugin implementing `{ name, track(event, properties, eventId), identify?(userId), reset?() }`
  (see `apps/web/src/lib/analytics-datalayer.ts` for a minimal example) and register it via
  `analytics.use(myPlugin())` in `apps/web/src/lib/analytics.ts`. The core dispatcher
  (`analytics-core.ts`) automatically enforces `allowed()` (cookie consent), `analytics.pause()`
  (preview links, embedded frames, impersonation), sensitive-key stripping, and passes the exact
  shared `eventId` used by `window.dataLayer` and server CAPI. Hook `onRevoked(...)` in
  `lib/analytics.ts` if the SDK stores cookies or local storage that must be cleared on opt-out.
- **Server analytics sink**:
  Attach a listener to `eventStore.onRecorded` in `apps/server/src/modules/analytics/analytics.ts`
  (mirroring `posthogServerListener`). Filter `if (event.source !== "server") return;` if your
  browser plugin already captures client events so nothing is double-counted, and keep network
  calls fire-and-forget so analytics never blocks a request.
- **Server-side ad / conversion platform (CAPI)**:
  Follow the 7-step adapter recipe in [Product feeds and conversion tracking](product-feeds#add-another-conversion-platform-server-side-capi--analytics)
  to plug into the durable `meta_events` retry queue alongside Meta, Pinterest, TikTok, GA4 MP,
  and Server-Side GTM.
- **First-party reverse proxy route (`/api/t/*`)**:
  To proxy another vendor's script or ingest endpoint through your own domain, add a route to
  `apps/server/src/modules/tracking-proxy/routes.ts` and follow the four non-negotiable SSRF and
  privacy rules in `proxy.ts`:
  1. Derive the upstream origin strictly from a validated server env var — never from request
     headers, query params, or path input.
  2. Enforce an explicit path allowlist and reject `..`, `\\`, `//`, null bytes, and encoded
     dots/slashes (`%2e`, `%2f`).
  3. Build outbound headers with `sanitizeUpstreamHeaders(...)` so session cookies,
     `Authorization`, and internal `Host` headers never leak upstream, and pass
     `proxyTimeoutSignal()` (returning clean `502` on failure).
  4. Gate ingest routes with `if (c.get("untracked") === true) return c.body(null, 204);` and
     add unit tests in `apps/server/tests/unit/tracking-proxy.test.ts`.

### Change speed sampling or thresholds

`vitalsLimits` in `packages/contracts/src/vitals.ts`: `sampleRate`, `retentionDays`,
`minSamples` (alerts and experiment lines), `slowerShare` and `slowerMs`. The bands are
`vitalThresholds`. Add a server-rendered route module to `siteRouteModules` so the stylesheet
guard checks it.

### Change sessions, retention or batching

`analyticsLimits` in contracts: `sessionIdleMinutes`, `engagedSeconds`, `retentionDays`,
`batch`, `baselineMinVisitors`, `baselineDays`.

## Rules

- Register every event; never send an unregistered name.
- No personal data in events: no emails, names, tokens or full URLs. The filters are a safety
  net, not a licence.
- Analytics never blocks or fails a request. Ingest answers 204; writes happen in the
  background.
- Bots and admins are never stored from the browser.
- A new public route that sets or reads a visitor id goes behind the consent middleware in
  `routes/index.ts`, and a new browser tracker goes through `analytics` (or checks `allowed()`).
- Metrics are computed on the server; the browser only lays them out.
- Revenue only reads. Subscription state and `subscription_changes` are written by billing's
  webhook alone; never write either from the Revenue view or a tool.
- A read-only account gets Revenue's totals and charts, and no customer's own rows: keep
  anything per customer behind `listedMovements`, and put no email or buyer's name in the
  report.
- Recording a change must never alter what the months before it read. Draw the past before a
  first change from what that change kept of the old row, as `historyOf` does.
- Never add amounts in different currencies, and never convert them for MRR.
- Nothing about MCP calls leaves the server without `POSTHOG_PROJECT_KEY` and the Agents →
  Analytics switch, and never with an email as the distinct id.
- A visitor who hasn't answered the opt-in banner is counted in Live by their open tabs, apart
  from the visitors and never listed: their tab sends its random id and nothing else, and the
  server never writes it down. After a no, nothing is sent. A beat never extends a visit. Today's figures in Live reuse
  Analytics' queries; don't count them a second way.

## Check it

```sh
pnpm --filter @repo/server exec tsx --test tests/unit/analytics.test.ts tests/unit/providers.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/analytics.test.ts tests/integration/measuring-content.test.ts
pnpm --filter @repo/web exec vitest run tests/analytics-first-party.test.ts tests/analytics.test.ts tests/posthog.test.ts
pnpm --filter @repo/server exec tsx --test tests/unit/speed.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/speed.test.ts
pnpm --filter @repo/web exec vitest run tests/web-vitals.test.ts
pnpm build && pnpm check:site-styles
pnpm --filter @repo/server exec tsx --test tests/unit/ads.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/ads.test.ts
pnpm --filter @repo/web exec playwright test tests/e2e/ad-returns.spec.ts
pnpm --filter @repo/server exec tsx --test tests/unit/revenue.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/revenue.test.ts
pnpm --filter @repo/web exec playwright test tests/e2e/revenue-report.spec.ts
pnpm --filter @repo/server exec tsx --test tests/unit/live-presence.test.ts tests/unit/live-beat.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/live.test.ts
pnpm --filter @repo/web exec vitest run tests/live.test.tsx
pnpm --filter @repo/web exec playwright test tests/e2e/live.spec.ts
pnpm --filter @repo/server exec tsx --test tests/unit/support-hello.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/live-hello.test.ts
pnpm --filter @repo/web exec vitest run tests/support-hello.test.tsx
pnpm --filter @repo/web exec playwright test tests/e2e/live-hello.spec.ts
```

- The integration test covers ingest filtering, bots, admins, server events, sessions and
  bounces by page, referrers, conversions with `any` and `all` across browser and server
  events, 401 and 403, and pruning. `measuring-content.test.ts` follows a visitor from a tagged
  landing to sign-up and payment and checks the report's rows, the funnel, stale flags and the
  first-touch endpoint. `tests/e2e/content-report.spec.ts` drives the Content view.
- `speed.test.ts` (integration) sends samples through `POST /api/vitals` and checks validation,
  bots, admins and app paths, device from the user agent, variants from stored assignments, p75
  per page against Postgres' `percentile_cont`, the device filter, the per-variant verdict, the
  Poor-page alert and pruning. `tests/e2e/speed.spec.ts` forces sampling, hides a site page and
  checks its beacon, then lays out Admin → Analytics → Speed. The unit test covers the bands,
  `compareSpeed`, ingest validation and the stylesheet guard, including the 2026-11-29 page.
- `ads.test.ts` (unit) covers reading Insights rows and pages with the token in a header,
  purchases counted once, minor units, rates and conversion, the click cookie's window, matching
  tags to campaigns and ads, and the tally. The integration test, on a database of its own,
  imports from a fake Meta (the window replaced, a failure shown), keeps Meta visits, credits
  orders, a refunded invoice and a click cookie, checks return on ad spend net of refunds in
  pounds from dollar spend, the daily claim and pruning, the routes' 401, 403 and 409, the
  agent tool, and a page view through `/api/events`. `tests/e2e/ad-returns.spec.ts` drives the
  Ads view.
- `revenue.test.ts` (unit) covers a price's worth a month (yearly a twelfth, seats, odd
  periods), which statuses count, a subscription's history from its row and its changes (an
  older subscriber's first renewal pricing its past, a first change after an unpaid or
  cancelled spell leaving closed months alone, a row that disagrees with its last change, where
  an unpaid one stopped, what's known to be unpriced), the five movements, upgrade, downgrade, cancel and return in one month, same-day netting, month
  boundaries in UTC, one plan alone, an order's split with refunds, a payment less what came
  back, cancellation reasons and what the demo login is shown. The integration test, on a
  database of its own, sends Stripe's signed fixtures through the webhook (a subscription
  started, switched to yearly, cancelled with a reason; seats on one from before the record),
  checks the rows the webhook kept, then the report month by month and plan by plan, takings
  less refunds for invoices, orders, a payment plan and gifts, the newsletter's share,
  subscriptions with no price or currency on record (warned about, their cancellations counted,
  then priced back to their start by a renewal), a change the webhook couldn't keep, the
  route's 401 and 403, a viewer listed only the demo seed's movements, the agent tool for an
  admin and for a viewer, and billing switched off. `tests/e2e/revenue-report.spec.ts` drives the view: loaded, by keyboard, on a
  phone, empty, as the demo login and failing.
- Who's on the site now: `live-presence.test.ts` (unit) covers the tab count's 5 minutes, its
  limits (20 a block, closed tabs first) and a visitor's country and device;
  `live-beat.test.ts` covers the beat stored in the named visit, its path cleaned, never
  making a visitor, `/api/events` dropping beats, and the beat's and the tab's own budget by
  address block. The integration test, on a database, checks 401 and 403 for signed out, a
  content editor and a member; a visitor from a campaign listed once on the page they're on
  with pages, campaign, referrer, country and device, kept there by a beat in the same visit;
  one visit under two visitor ids counted once; a
  signed-in member's name, plan and workspace, the demo's initials, and no account once signed
  out; today's sign-ups, orders and takings moving by one sign-up and one part-refunded order;
  thirty distinct minute ends on a minute's turn; the open incident; and under opt-in a tab
  counted apart from the visitors, a beat ignored, a no, bots, admins and tracked visitors
  ignored, the demo counted on site pages only, and `left`. `tests/live.test.tsx` covers the
  beat (on its own, in the visit as it stands, never past 30 idle minutes) and the tab's ping
  (on becoming visible, back from the cache, once a visible minute, only its id) and draws the
  table; `tests/e2e/live.spec.ts` drives the strip and Live on desktop
  and a phone.
- By hand: open the site in a private window, click around for a minute, then check Admin →
  Analytics. The events table should show `page_viewed`, `page_engaged` and `link_clicked`.

## AI agents & crawlers (PRDs 185 & 186)

Browser analytics drops bots via `isBot()` so human funnels stay clean — and AI assistants don't
execute JavaScript anyway. Server-side AI agent tracking runs completely separately:

- **Capture (`apps/server/src/modules/analytics/ai-crawlers.ts`):** A lightweight post-response
  middleware in `apps/server/src/app.ts` inspects `GET`/`HEAD` requests on public pages,
  `/llms.txt`, `/llms-full.txt`, `/sitemap.xml`, `/robots.txt`, and RSS feeds against the curated
  registry of 25+ AI user agents in `packages/contracts/src/ai-crawlers.ts` (`identifyAiCrawler`).
  Matched visits are written fire-and-forget into `ai_crawler_visits` (90-day retention, zero PII:
  no IPs, cookies, or user IDs).
- **Intent classification:** Every bot is classified as `user_fetch` (real-time lookup triggered by
  a user: `ChatGPT-User`, `Claude-User`, `Perplexity-User`, `MistralAI-User`, `DuckAssistBot`),
  `search` (AI search/citation indexer: `OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot`,
  `Applebot`, `Amazonbot`, `YouBot`), or `training` (`GPTBot`, `ClaudeBot`, `Google-Extended`,
  `Meta-ExternalAgent`, `Applebot-Extended`, `Bytespider`, `CCBot`, etc.).
- **AI-to-human referral loop & robots posture:** `GET /api/admin/analytics/ai-agents` (and
  `/export` CSV) pairs AI crawler hits with human visits and sign-ups referred from AI chat hosts
  (`chatgpt.com`, `perplexity.ai`, `claude.ai`, `gemini.google.com`, `copilot.microsoft.com`, etc.)
  and parses the live `robots.txt` to show `Allowed` / `Blocked` status for every bot.
- **Admin UI, Site Settings & MCP:** Open **Admin → Analytics → AI agents** (`/admin/analytics?view=ai`)
  to inspect KPI tiles, intent trends, `/llms.txt` & `/llms-full.txt` health, drillable Bots /
  Pages / Providers / Recent Visits tables, and CSV export. Admins can switch AI `robots.txt`
  policies in one click under **Admin → Site settings** (`Welcome all AI`, `Allow AI search, block
  training`, `Block all AI bots`), and connected agents can query the same report via the read-only
  `analytics_ai_agents` MCP tool.

