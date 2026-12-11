# PRD 162 — Complete Analytics Events, `window.dataLayer` (GTM & Consent Mode v2), Multi-Platform Conversion Dispatcher & First-Party Proxy

## Goal

Make analytics and conversion tracking genuinely complete, client-ready, and ad-blocker resilient across every feature and major marketing platform:

1. **Complete first-party event registry & PostHog parity**: Every revenue flow and soft/engagement action across Bookings, Events & Tickets, Newsletter, Community, Site Search, Support, and Gifts is registered in `@repo/contracts` and captured consistently to both Postgres (`analytics_events`) and PostHog.
2. **Structured `window.dataLayer` (GTM + GA4 Enhanced Ecommerce + Consent Mode v2)**: Every browser event pushes clean, GA4/GTM-standard payloads (with `ecommerce: null` resets before ecommerce events, shared `event_id` for deduplication, and Google Consent Mode v2 default/update calls wired into the cookie banner).
3. **Universal multi-platform server-side conversion dispatcher**: Expand the durable server event queue beyond the 4 store-only ecommerce events to cover **all revenue events** (`Purchase`, `Subscribe`, `StartTrial`, `InitiateCheckout`) and **soft/lead/funnel events** (`PageView`, `ViewContent`, `AddToCart`, `Lead`, `CompleteRegistration`, `Schedule`, `Search`) across **Meta CAPI + Pixel**, **Pinterest CAPI**, **TikTok Events API**, **GA4 Measurement Protocol**, and **Server-Side GTM (`sGTM`)**.
4. **First-party server-side tracking proxy (`/api/t/*`)**: Allowlisted, SSRF-proof first-party proxy for PostHog (`/api/t/ph/*`), GTM/GA4 scripts (`/api/t/gtm.js`, `/api/t/gtag.js`), and unified server-side event collection (`/api/t/collect`), so first-party analytics and server-side events stay reliable under ITP and ad blockers without exposing API secrets.

## Locked decisions

- **No database migration required**: `meta_events.platform` and `meta_events.event_name` are `text` columns, and `order_id` is nullable, so adding `"ga4"` / `"sgtm"` platforms and non-store conversion events (`Subscribe`, `StartTrial`, `Lead`, `CompleteRegistration`, `Schedule`, `Search`, `PageView`) works cleanly on the existing durable queue schema.
- **Consent & privacy strictly enforced**:
  - First-party analytics, `window.dataLayer` event pushes, and PostHog obey `allowed()` (opt-in cookie banner + preview-frame/impersonation suppression via `analytics.pause`).
  - Marketing ad platforms (Meta Pixel/CAPI, Pinterest CAPI, TikTok Events API, GA4 ad signals, sGTM marketing events) obey `marketingAllowed()` (opt-in `"yes"`, or regional visitors not asked).
  - Google Consent Mode v2 pushes `consent default` (`denied` when opt-in is required and unanswered) and `consent update` on banner choice changes.
  - Sensitive keys (`password`, `token`, `secret`, `email`, `authorization`, `cookie`) are stripped from client analytics and `window.dataLayer`; server-side PII (`email`, `phone`, `country`, `external_id`) is SHA-256 hashed before leaving the server.
- **SSRF-proof first-party proxy (`/api/t/*`)**:
  - Upstream origins come strictly from validated server environment variables (`POSTHOG_HOST`, `GTM_CONTAINER_ID`, `GA4_MEASUREMENT_ID`, `SGTM_ENDPOINT`), never from request parameters.
  - Paths are strictly allowlisted, session/auth cookies are stripped before forwarding upstream, and proxy endpoints return `404`/`503` cleanly when their provider env vars are unset.
- **Single source of truth for event mapping (`packages/contracts/src/tracking.ts`)**:
  - One typed mapping table translates canonical `analyticsEvents` into GTM/GA4 `dataLayer` payloads and canonical ad-platform conversion events (`Meta`, `Pinterest`, `TikTok`, `GA4 MP`, `sGTM`).

## Parts & acceptance criteria

### Part A — Complete Event Registry, PostHog Server Parity & `window.dataLayer` (GTM + Consent Mode v2)
- WHEN a visitor or member triggers Bookings (`booking.booked`, `booking.cancelled`, `booking.rescheduled`, `booking.package_purchased`), Events (`event_viewed`, `event.registered`, `event.ticket_purchased`, `event.checked_in`), Newsletter (`newsletter_post_viewed`, `newsletter_poll_voted`, `newsletter_podcast_played`, `newsletter.referral_converted`), Community (`community.joined`, `community.post_created`, `community.reply_created`), Site Search (`site_searched`), Support (`support_started`, `support_rated`), or Gifts (`gift.purchased`, `gift.redeemed`), the event SHALL be registered in `analyticsEvents`, recorded in `analytics_events`, and selectable as an experiment goal where `goal: true`.
- WHEN ANY server event is stored in `analytics_events` (including `store.*`, `form.submitted`, `course.*`, `booking.*`, `event.*`, `community.*`, `gift.*`, `billing.*`) and `POSTHOG_PROJECT_KEY` is configured, PostHog SHALL receive it automatically via `eventStore.onRecorded` without double-sending.
- WHEN any client analytics event fires while tracking is allowed, `dataLayerPlugin()` SHALL push a structured GA4/GTM event to `window.dataLayer` (with `event_id`, `starter_event`, and a preceding `{ ecommerce: null }` reset for ecommerce events).
- WHEN consent mode initializes or changes (`onAllowed` / `onRevoked`), `window.dataLayer` SHALL receive Google Consent Mode v2 `consent default` / `consent update` entries.
- WHEN a page runs inside a preview iframe or impersonated session (`analytics.pause(true)`), `window.dataLayer` SHALL receive no event pushes.

### Part B — Multi-Platform Conversion Dispatcher (Meta, Pinterest, TikTok, GA4 MP, sGTM) & Revenue / Soft Event Mapping
- `metaEventNames` SHALL support all 11 canonical conversion events: `PageView`, `ViewContent`, `AddToCart`, `InitiateCheckout`, `Purchase`, `Subscribe`, `StartTrial`, `Lead`, `CompleteRegistration`, `Schedule`, `Search`.
- `adPlatforms` SHALL support `meta`, `pinterest`, `tiktok`, `ga4` (`GA4_MEASUREMENT_ID` + `GA4_API_SECRET`), and `sgtm` (`SGTM_ENDPOINT`, optional `SGTM_PREVIEW_HEADER`).
- WHEN Stripe's webhook confirms a SaaS subscription (`billing.subscribed` / `paywall_converted`), the server dispatcher SHALL queue `Subscribe` (or `StartTrial` for trials) across all configured platforms with `value`, `currency`, `plan`, and hashed user data.
- WHEN server-authoritative soft/lead/revenue events occur (`form.submitted`, `account.created`, `booking.booked`, `booking.package_purchased`, `event.registered`, `event.ticket_purchased`, `course.enrolled`, `gift.purchased`, `billing.checkout_started`) OR browser soft/commerce events report through the first-party endpoint (`PageView`, `ViewContent`, `AddToCart`, `InitiateCheckout`, `Lead`, `Schedule`, `Search`), the server dispatcher SHALL map and queue them cleanly to every configured platform (Meta CAPI, Pinterest CAPI, TikTok Events API, GA4 MP, sGTM) with one shared `event_id` for browser+server deduplication, strictly gated by marketing consent.
- First-party click ID cookies SHALL capture `_gclid` (and read `_ga` client ID) alongside `_fbp`, `_fbc`, `_epik`, `_ttclid`, and clear them on consent revocation.

### Part C — First-Party Tracking Proxy (`/api/t/*`) & Admin Visibility
- `POST/GET /api/t/ph/*` SHALL reverse-proxy strictly allowlisted PostHog endpoints to `POSTHOG_HOST` (stripping auth cookies) when `POSTHOG_PROJECT_KEY` is set; browser PostHog SHALL route through `/api/t/ph` by default.
- `GET /api/t/gtm.js` and `GET /api/t/gtag.js` SHALL serve cached first-party GTM/GA4 scripts from Google (or `SGTM_ENDPOINT` origin) when `GTM_CONTAINER_ID` / `GA4_MEASUREMENT_ID` is set, returning `404` when unset, and loaded by the browser tag host only after consent.
- `POST /api/t/collect` SHALL act as the unified first-party server-side conversion proxy endpoint (accepting typed browser events with `eventId`, enriching with first-party cookies/IP/UA, queueing across all configured server platforms, and returning the deduplicated client pixel payload).
- `Admin → Store → Feeds → Events` (`/admin/store/feeds/events`) SHALL display connection status, missing env var names, test/preview settings, and counts for **all 5 platforms** (`Meta`, `Pinterest`, `TikTok`, `GA4`, `Server-Side GTM`), plus first-party proxy & `window.dataLayer` status, with recent server events rendered in `@repo/ui`'s paginated 10/page `DataTable`.

## Implementation Notes

- **Part A (PR #373, `5efd91d22`, live 2026-12-11, zero migrations):**
  - Expanded `packages/contracts/src/analytics.ts` with 6 categories (`booking`, `event`, `newsletter`, `community`, `support`, `gift`) and 20 new first-party events; added `packages/contracts/src/tracking.ts` (`canonicalConversionEvents`, `toDataLayerEvent`, `toConversionEvent`, `consentModePayload`, `minorToMajor`).
  - Wired server emitters across Billing Gifts, Bookings, Events & Tickets, Community, and Newsletter; wired client emitters across Site Pages, Site Search, Newsletter Polls/Podcasts, and Support.
  - Added `posthogServerListener` on `eventStore.onRecorded` in `apps/server/src/modules/analytics/analytics.ts` for zero-duplicate server-side PostHog parity.
  - Added `apps/web/src/lib/analytics-datalayer.ts` (`dataLayerPlugin`, `pushConsentMode`, `pushDataLayerEvent`) with Google Consent Mode v2 and ecommerce `dataLayer` pushes sharing `event_id`.
  - Verified: lint, check-types, build, server unit `analytics.test.ts` (7/7), integration `analytics.test.ts` (1/1), web unit `datalayer.test.ts` (6/6), Railway `web` + `server` `SUCCESS`.
- **Part B (PR #374, `0b36eb2e2`, live 2026-12-11, zero migrations):**
  - Expanded `packages/contracts/src/feeds.ts` to 11 canonical events (`PageView`, `ViewContent`, `AddToCart`, `InitiateCheckout`, `Purchase`, `Subscribe`, `StartTrial`, `Lead`, `CompleteRegistration`, `Schedule`, `Search`) and 5 server platforms (`meta`, `pinterest`, `tiktok`, `ga4`, `sgtm`).
  - Added `apps/server/src/modules/feeds/ga4.ts` (GA4 Measurement Protocol `/mp/collect` + `/debug/mp/collect`) and `apps/server/src/modules/feeds/sgtm.ts` (Server-Side GTM collector + `X-Gtm-Server-Preview`), wired `events.onRecorded(meta.recordServerEvent)` in `app.ts`, and added `_gclid`/`_ga` capture + `adPlatformPlugin()` sharing `eventId` with `window.dataLayer`.
  - Added GA4 and Server-Side GTM cards to Admin → Store → Feeds → Events.
  - Verified: lint, check-types, build, server unit (23/23), integration `ad-platforms.test.ts` & `feeds.test.ts` (2/2), Playwright `meta-feeds.spec.ts` (28/28), Railway `web` + `server` `SUCCESS`.
- **Part C (PR #375, `f4e5f883f`, live 2026-12-11, zero migrations):**
  - Built allowlisted, SSRF-proof first-party tracking reverse proxy in `apps/server/src/modules/tracking-proxy/{proxy,routes}.ts` mounted at `/api/t/*`: `GET /api/t/config`, `POST /api/t/collect`, `GET /api/t/gtm.js`, `GET /api/t/gtag.js`, and `ALL /api/t/ph/*` (strips session cookies & `Authorization`, enforces server-side consent gate on PostHog ingest).
  - Routed browser `posthog-js` through `/api/t/ph` by default (`VITE_POSTHOG_PROXY !== "false"`), switched browser conversion posts to `/api/t/collect`, and added `apps/web/src/lib/analytics-tags.ts` (`useFirstPartyTags`) to auto-load `/api/t/gtm.js` or `/api/t/gtag.js` once consent is granted.
  - Upgraded Admin → Store → Feeds → Events with the **First-party tracking & proxy** status card and a sortable, searchable, platform-filterable 10/page `@repo/ui` `DataTable`.
  - Verified: lint, check-types (7/7), build, server unit `tracking-proxy.test.ts` + `ad-platforms*.test.ts` + `analytics.test.ts` (32/32), web unit `datalayer.test.ts` (6/6), integration `ad-platforms.test.ts` & `feeds.test.ts` (2/2), Playwright `meta-feeds.spec.ts` (28/28 desktop + mobile), `check:site-styles`, `docs:coverage --check`, Railway `web` + `server` `SUCCESS`, live HTTP verification of `/api/t/*` and `/api/admin/store/meta`.
