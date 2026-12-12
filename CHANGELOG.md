# Changelog

## 2026-12-12

### Whop Payments adapter, Payment Providers & Leaving Lemon Squeezy guides, and MoR comparison updates (PRD 178, PRD 154 part B) · New
- Implemented the **Whop Payments** Merchant of Record adapter (`PAYMENT_PROVIDER=whop`) with hosted checkout (`POST /api/v2/checkout_configurations`), membership portal resolution, Standard Webhooks (`webhook-id`, `webhook-timestamp`, `webhook-signature` + 5-minute replay guard) and legacy `x-whop-signature` HMAC-SHA256 verification, and full normalization into subscriptions, payments, failures, and refunds.
- Published operator guides at `/docs/payment-providers` (comparing Direct Stripe, Stripe Managed Payments, Paddle, Lemon Squeezy, and Whop with env configs and mixed-cart fallback rules) and `/docs/leaving-lemon-squeezy` (zero-downtime migration guide).
- Updated all 6 competitor comparison pages (Gumroad, Patreon, Skool, Teachable, Thinkific, and Lovable) to reflect built-in Merchant of Record support across Stripe Managed Payments, Paddle, Lemon Squeezy, and Whop.
- Try it: `/docs/payment-providers`, `/docs/leaving-lemon-squeezy`, and **Admin → Subscriptions → Payment providers** (`/admin/subscriptions?tab=providers`).

### Paddle Billing & Lemon Squeezy Merchant of Record adapters (PRD 177) · New
- Implemented the **Paddle Billing** MoR adapter (`PAYMENT_PROVIDER=paddle`) supporting sandbox/production environments, hosted checkout (`POST /transactions`), Customer Portal sessions (`POST /customers/{id}/portal-sessions`), and cryptographically verified `Paddle-Signature` (`ts=...;h1=...`) HMAC-SHA256 webhooks with a 5-minute replay guard and full normalization into subscriptions, payments, failures, and refunds.
- Implemented the **Lemon Squeezy** MoR adapter (`PAYMENT_PROVIDER=lemonsqueezy`) supporting JSON:API hosted checkouts (`POST /v1/checkouts`), customer portal links, and timing-safe `X-Signature` HMAC-SHA256 webhooks with deterministic event deduplication and full subscription/order/refund normalization.
- Wired both adapters into the `PaymentProviderRegistry` so `POST /api/billing/webhooks/paddle` and `POST /api/billing/webhooks/lemonsqueezy` feed the unified subscription, credit, dunning, and affiliate pipelines.

### Pluggable Payment Providers & Stripe Managed Payments (MoR) foundation (PRD 176, PRD 154 part A) · New
- Added a pluggable `PaymentProviderAdapter` architecture (`PAYMENT_PROVIDER=stripe|stripe_managed|paddle|lemonsqueezy|whop`) with provider-agnostic normalized billing events, idempotent webhook ingestion (`payment_provider_events`, migration `0190_payment-providers.sql`), and unified `POST /api/billing/webhooks/:provider` routing.
- Added **Stripe Managed Payments (Merchant of Record)** support (`STRIPE_MANAGED_PAYMENTS=on` or `PAYMENT_PROVIDER=stripe_managed`) on SaaS plan checkouts and eligible digital store carts, with pure mixed-cart eligibility checks that automatically fall back to standard Stripe Checkout for physical goods, event tickets, coaching/bookings, or instalment payment plans.
- Added the **Admin → Subscriptions → Payment providers** tab (`/admin/subscriptions?tab=providers`) showing the active provider, MoR status, configuration checklist, copyable webhook URLs for all 5 providers, and recent normalized webhook deliveries.
- Try it: **Admin → Subscriptions → Payment providers** (`/admin/subscriptions?tab=providers`).

### Customer & Organisation MCP Server (`/api/v1/mcp`) + 18-tool suite (PRD 174) · New
- Launched an isolated, tenant-pinned **Customer MCP Server** at `POST /api/v1/mcp` (Streamable HTTP JSON-RPC 2.0 across `2026-07-28` and `2025-11-25`) authenticated with `org_live_...` / `org_test_...` API keys, with zero admin tool exposure, scope-filtered `tools/list`, DNS-rebinding origin checks, per-key rate limits, and `apiCalls` metering.
- Shipped 18 built-in customer/organisation tools covering Workspace, Members, Billing, Credits (including idempotent `spend_credits`), Feature Flags, Roadmap, Published Catalog (Store, Courses, Events, Bookings), and SSRF-guarded Webhooks (with signing secrets redacted).
- Added the self-serve **MCP Agent Access** card on **Organisation → API & Webhooks** (`/organisation/api`) with one-click copyable Claude Code, Cursor (`mcp.json`), and HTTP JSON-RPC configs plus a searchable `DataTable` of all 18 tools and their required scopes.
- Try it: **Organisation → API & Webhooks** (`/organisation/api`).

### MCP & API security guardrails, prompt-injection framing, kill switches & docs (PRD 175) · New
- Added an automatic **untrusted-content safety layer** for MCP tools returning user-submitted data (support tickets, forms, comments, community posts, reviews, roadmap items): strips invisible Unicode bidirectional spoofing/control characters, flags suspicious indirect prompt-injection patterns in telemetry, and wraps outputs with explicit `_security` data-boundary framing.
- Added persisted **API & MCP Security Policies** (`api_security_policies` and 30-day auto-pruned `api_security_events` telemetry) with instant session-only master kill switches for Customer API v1, Customer MCP, Admin API keys, and Admin MCP keys, plus automatic Approval Queue routing for destructive admin MCP calls.
- Added the **Admin → Developers → Security** tab (`/admin/developers?tab=security`) with 24h security KPIs, live kill-switch toggles, and a searchable, filterable security events `DataTable`.
- Published light-mode syntax-highlighted developer guides at `/docs/customer-and-admin-api` and `/docs/mcp-security`.

### Public Customer REST API v1 & fine-grained organisation API scopes (PRD 173) · New
- Added a dedicated, tenant-isolated **Customer REST API v1** at `/api/v1/*` with endpoints for workspace overview (`/me`), members (`/members`), billing (`/billing`), credit wallet & idempotent spend (`/credits`, `/credits/ledger`, `POST /credits/spend`), feature flags (`/flags`), roadmap (`/roadmap`), published catalog (`/catalog/products`, `courses`, `events`, `bookings`), and self-serve webhooks (`/webhooks`).
- Upgraded organisation API keys (`org_live_` / `org_test_`) with 12 fine-grained scopes (`org:read`, `members:read`, `billing:read`, `credits:read/write`, `flags:read`, `roadmap:read/write`, `catalog:read`, `webhooks:read/write`, `mcp:invoke` — backward-compatible with `read`/`write`), one-click scope presets, IPv4/IPv6 CIDR allowlists, per-key sliding-window rate limits (`X-RateLimit-*` headers), and `Idempotency-Key` deduplication.
- Published a clean customer-only OpenAPI 3.0 spec at `/api/v1/openapi.json` and interactive Scalar reference at `/docs/api-v1` (with zero admin routes exposed).
- Try it: **Organisation → API & Webhooks** (`/organisation/api`) and `/docs/api-v1`.

### Scoped Admin API keys, dual-auth Admin API & scoped Admin MCP (PRD 172) · New
- Admins can now mint least-privilege **Admin API keys** (`adm_live_...` / `adm_test_...`) with 16 fine-grained domain scopes (`admin:read`, `content:read/write`, `commerce:read/write`, `growth:read/write`, `billing:read`, `credits:write`, `users:read/write`, `analytics:read`, `ops:read/write`, `mcp:invoke`, and explicit `admin:destructive`), optional IPv4/IPv6 CIDR allowlists, expiry dates, and per-key sliding-window rate limits (`X-RateLimit-*` headers).
- Programmatic callers can now authenticate against `/api/admin/*` REST routes and `POST /api/mcp` with `Authorization: Bearer adm_live_...`, with fail-closed scope and destructive-action enforcement, full audit-log attribution, session-only key management, and an emergency **Revoke all** kill switch.
- Try it: **Admin → Developers → API Keys** (`/admin/developers?tab=api-keys`).

### Unified DataTables across Events, Newsletter, Audience, Affiliates, Links & Paywalls + Admin Select polish (PRD 171, part D2) · Improved
- Migrated all remaining legacy `<Table>` surfaces across **Admin → Events** (`list`, `report`), **Admin → Newsletter** (`posts`, `results`, `sending`, `grow`, `recommendations`, `import`), **Admin → Audience** (`subscribers`, `enquiries`, `downloads`), **Admin → Affiliates → Commissions**, **Admin → Links** (`list`, `stats`, `rotation`), **Admin → Paywalls** (`overview`, `results`), **Admin → Agents** (`tools`, `recent calls`), and **Admin → Support → Import** onto `@repo/ui`'s `DataTable` with server pagination, loading skeletons, dense report tables, and preserved URL params, bulk selection, CSV exports, and drawers.
- Replaced all remaining native HTML `<select>` controls across **Admin → Affiliates**, **Affiliate Groups**, **Agents Intents**, **Agent Jobs**, **Automations** (`conditions`, `people`, `admin`), **Admin → Docs** mobile page picker, **Admin → Community** (`page`, `join`, `profile-fields`), **Admin → Comments**, **Admin → Reviews**, **Admin → Events** (`list`, `editor`, `shared`), and **Admin → Newsletter** (`fields`) with accessible `@repo/ui` `Select` controls.
- Added a static regression guard (`apps/web/tests/admin-tables-guard.test.ts`) enforcing zero legacy `<Table>` or native `<select>` regressions across the entire admin panel.

### Unified DataTables across Content, Store, Bookings, Courses & Forms (PRD 171, part D1) · Improved
- Upgraded **Admin → Pages**, **Admin → Docs → Coverage**, **Admin → Answers** (Answers, Authors, Topics), **Admin → Glossary** (terms + CSV import preview), and **Admin → Media** (list view) from legacy `<Table>` layouts to `@repo/ui`'s `DataTable` with sortable columns, integrated search, loading skeletons, and preserved folder trees, bulk selection, and inspectors.
- Upgraded **Admin → Store** (**Products**, **Orders**, **Categories**, **Discounts**, inline **Variants** matrix, **Feeds** + feed preview with `KpiGrid`/`KpiCard`, and **Licenses** + key activations) onto `DataTable` with server-side `manualPagination` and controlled URL-backed `?q=` search where applicable.
- Upgraded **Admin → Bookings** (bookings list + package buyers), **Admin → Courses** (courses list + Kajabi/Teachable import preview & history), and **Admin → Forms** (forms list, server-paginated inbox submissions with keyboard shortcuts and bulk actions, results sources, and scored attribution breakdown) onto `DataTable`.

### Unified DataTables across Admin Analytics & all reporting suites (PRD 171, part C) · Improved
- Replaced all 25 legacy `<Table>` instances across **Admin → Analytics** (Traffic, Revenue, Content, Events, Ads, Links, Newsletter, Store, Speed, Videos), **Admin → Live**, **Admin → Support → Reports**, **Overlay Results**, and **Admin → Agents → Analytics** with `@repo/ui`'s sortable, searchable `DataTable` (`dense`, 10 rows/page default, `hideFooterWhenSinglePage`, right-aligned `tabular-nums` metrics, and consistent bordered framing).
- Added live search and category filtering to large report tables (pages, registered events, live visitors, products, videos, short links, posts, campaigns, and MCP tools/clients/sessions) while preserving all existing charts, period windows, CSV exports, sample notices, row navigation, and "Say hi" chat actions.
- Replaced the raw HTML `<select>` harness filter in **Admin → Agents → Analytics** with `@repo/ui` `Select`.

### Unified DataTables across People, Billing, Audit, Emails & Integrations (PRD 171, part B) · Improved
- Upgraded **Admin → Users**, **Admin → Organisations**, **Admin → Subscriptions** (main tab + Retention KPI cards), **Admin → Audit**, and **Admin → Gifts** from legacy flat `<Table>` + custom pagers to `@repo/ui`'s server-paginated `DataTable` with integrated URL-backed search, sortable columns, animated loading skeletons, and consistent `KpiGrid`/`KpiCard` styling.
- Upgraded **Admin → Emails** list view to `DataTable` (preserving collapsible stream sections, grid view, and row actions) and replaced the native `<select>` in `CampaignSegmentField` with `@repo/ui` `Select`.
- Upgraded **Admin → Integrations** webhook endpoints list to a searchable, paginated `DataTable` with KPI summary cards matching its Delivery log.

### DataTable v2 & shared KpiGrid primitives (PRD 171, part A) · Improved
- Extended `@repo/ui`'s `DataTable` with first-class `manualPagination` (server-side paging), controlled `searchValue`/`onSearchChange` (for URL-backed `?q=` filters), animated skeleton loading rows (`loading` / `loadingRows`), and `hideFooterWhenSinglePage` for compact multi-table report views.
- Added shared `KpiGrid` and `KpiCard` primitives (with workshop states) in `@repo/ui` matching **Admin → Health** and **Admin → Credits** so every admin surface shares one consistent stat header strip.

### Credit wallet & prepaid top-up packs (PRD 169) · New
- Added an atomic **organisation credit wallet** (`credit_balances` and append-only `credit_ledger`) with monthly plan allowances (`Free`: 100/mo, `Pro`: 2,500/mo, `Team`: 10,000/mo with rollover), row-locked `SELECT ... FOR UPDATE` spending that never allows negative balances, per-organisation idempotency deduplication, `402 INSUFFICIENT_CREDITS` responses, and once-per-drop low-balance in-app notifications to workspace owners.
- Added **one-click GBP prepaid top-up packs** (`500 credits` / £10, `2,500 credits` / £40, `10,000 credits` / £120) powered by Stripe Checkout (`mode: "payment"`) and fulfilled exclusively via verified Stripe webhooks (`checkout.session.completed`), alongside automatic monthly allowance grants on `invoice.paid`.
- Added a **Credits & Top-Ups** card on **Organisation → Billing** showing available balance, allowance progress, top-up packs, and a searchable credit ledger `DataTable`, plus **Admin → Credits** (`/admin/credits`) with circulating KPI tiles, workspace balances, audited manual adjustments (`credits.adjusted`), and the global ledger.
- Added `ctx.credits` (`balance`, `spend`, `grant`, `refund`) to `defineApp` hooks, jobs, and agent tools, plus `requireCredits(amount, reason)` middleware and `spendCredits(c, input)` for `/api/app/*` routes.
- Try it: Organisation → **Billing** → **Credits & Top-Ups**, and **Admin → Credits**.

### Activation checklist, customer health radar & in-app NPS (PRD 170) · New
- Added a persistent **Get started** activation checklist (`org_activation_state`) on `/dashboard` that merges live auto-detected signals (verified email, >1 workspace member, active/trialing paid plan, non-revoked API key, and roadmap vote/submission) with manual step completion and workspace dismissal.
- Added a pure deterministic **Customer Health Score** (`computeHealthScore` in `@repo/contracts`) and snapshot engine (`org_health_snapshots`, scheduled every 15 minutes on `health.refresh` plus on-demand refresh) combining 7d/30d session recency, activation %, subscription/dunning health, open support chats, latest NPS, and ≥80% seat/API expansion signals.
- Added an unobtrusive **in-app pulse NPS** prompt (`nps_responses`) in `AppShell` with a 0–10 scale, optional comment, 90-day cooldown after response or dismissal, promoter link to `/roadmap`, and automatic best-effort admin notifications on detractor scores (0–6).
- Added **Admin → Health** (`/admin/health`) with 4 summary KPI tiles, a **Refresh scores** action, and tabbed searchable 10/page `DataTable` views for **Churn radar** (band & expansion filters, score bars, factor badges) and **NPS feedback** (category filters, scores, comments).
- Try it: `/dashboard` (**Get started**), the in-app pulse prompt, and **Admin → Health**.

### Light syntax highlighting, interactive API hover cards & updated Hooks docs · Improved
- Added a lightweight, zero-dependency syntax highlighter and light-first code block frame (`CodeBlock`) with filename headers, line numbers, one-click copy, and automatic dark-mode adaptation across `/docs/*`, `/answers/*`, `/glossary/*`, **Admin → Docs**, and **Admin → Developers**.
- Added IDE-style **API reference hover cards** on dotted-underlined symbols (`defineApp`, `Hook`, `Guard`, `Job`, `appRoute`, `defineTool`, `ctx.*` helpers, route middleware, CLI commands, and every lifecycle event automatically hydrated from `@repo/contracts`).
- Updated `/docs/hooks` and the internal hooks handbook with `ctx.notify(...)`, organisation API key (`Bearer org_live_…`) authentication on `/api/app/*`, `meterUsage("apiCalls")`, and `requireFlag(key)` / `isFlagEnabled(c, key)`.
- Try it: open `/docs/hooks` and hover any dotted-underlined symbol inside a code block.

### Unified notification center & B2B Stripe Tax / VAT ID collection (PRD 168) · New
- Added an app-wide **Notification Center** (`user_notifications` and `notification_preferences`)
  with a bell inbox popover in the app shell (desktop sidebar and mobile header), unread count
  badge, All/Unread filters, click-to-mark-read navigation, **Mark all read**, and live SSE updates
  over `/api/notifications/stream`.
- Added a **Notifications** tab under **Account** (`/account?tab=notifications`) with per-category
  `In-app` and `Email` switches (`Billing`, `Team`, `Security`, `Product`, `System`), plus
  `ctx.notify(...)` and `notify(c, ...)` helpers for buyer hooks, jobs and `/api/app/*` routes.
- Added **B2B Stripe Tax & VAT/GST ID collection** (`STRIPE_AUTOMATIC_TAX` defaulting to `false`,
  `STRIPE_TAX_ID_COLLECTION` defaulting to `true`, and `customer_update: { name, address }`) on
  subscription Checkout, alongside a workspace **Tax & VAT details** card on Organisation → Billing
  (`billing_tax_profiles`, `GET/PUT /api/organizations/{id}/billing/tax-profile`) with best-effort
  Stripe customer sync.
- Try it: the **Notifications** bell in the app shell, Account → **Notifications**, and
  Organisation → Billing → **Tax & VAT details**.

### Public roadmap & MRR-weighted feature voting board (PRD 167) · New
- Added a public **Product Roadmap** at `/roadmap` where visitors can filter by status (`All`,
  `Under review`, `Planned`, `In progress`, `Shipped`), search, filter by category, sort by votes
  or recency, and inspect item discussions.
- Signed-in members can upvote items atomically, submit new feature requests (auto-upvoted with
  their verified organisation recorded), and post comments (with **Official** badges on admin
  replies).
- Added **Admin → Roadmap** (`/admin/roadmap`) with KPI summary tiles, a searchable 10/page
  `DataTable` displaying **Voter MRR** (automatically weighted by distinct voting organisations'
  active/trialing Pro and per-seat Team plans), quick inline status changes with best-effort email
  notifications to verified voters, Create/Edit/Delete controls, full audit logging, and read-only
  viewer protection.
- Try it: `/roadmap` and **Admin → Roadmap**.

### Organisation-scoped customer API keys & self-serve org webhooks (PRD 164) · New
- Added **Organisation-scoped API keys** (`org_live_…` / `org_test_…`) stored as SHA-256 hashes with
  `read` and `write` scopes, optional expiry, one-time plaintext reveal, and instant revocation.
- Updated `/api/app/*` routes behind `requireEntitlement` to accept `Authorization: Bearer org_…`
  alongside session cookies, enforcing scopes and the `apiAccess` entitlement, updating `lastUsedAt`,
  and metering `apiCalls` automatically.
- Added **self-serve organisation outbound webhooks** (`member.joined`, `member.removed`,
  `billing.plan_changed`, `api_key.created`, `api_key.revoked`, `test.ping`) with SSRF address
  protection, HMAC-SHA256 signing (`X-Webhook-Signature`), secret rotation, test pings, exponential
  retry backoff on the background scheduler, delivery logs, and manual retry.
- Added the **API & Webhooks** tab to **Organisation settings** (`/organisation/api`) with a plan
  upgrade nudge when `apiAccess` isn't included and 10/page `@repo/ui` `DataTable` views for keys
  and deliveries.

### Runtime feature flags & gradual rollouts (PRD 166) · New
- Added a database-backed **runtime feature-flag system** (`feature_flags`) with instant kill
  switches, deterministic percentage rollouts (`0–100%`), plan-tier targeting (`free`, `pro`,
  `team`), and explicit organisation/user allow and deny lists evaluated in strict precedence
  order (`evaluateFlag` in `@repo/contracts`).
- Added `GET /api/flags` (public/session-aware with active organisation and live billing plan
  resolution) and audited admin CRUD endpoints (`/api/admin/flags`, `/api/admin/flags/{key}`) with
  an in-memory TTL cache invalidated immediately on writes.
- Added `useFlag()` and `useFlags()` React hooks (`apps/web/src/features/flags/queries.ts`) plus
  `requireFlag()` and `isFlagEnabled()` server helpers for buyer `/api/app/*` routes.
- Added the **Admin → Flags** (`/admin/flags`) console with a searchable 10/page `DataTable`,
  inline quick-toggle kill switches, rollout sliders, targeting rule editor, delete confirmation,
  ⌘K command-bar indexing, and read-only viewer protection.
- Try it: Admin → **Flags**.

### Failed-payment dunning, 1-click card updates & cancel-save pause flow (PRD 165) · New
- Automated **failed-payment dunning emails** now schedule Day 0, Day 3 and Day 7 reminders to
  workspace owners and admins whenever a renewal payment fails, and cancel pending reminders the
  moment payment succeeds or the subscription ends.
- Upgraded the app-wide **payment-failure banner** and Billing page with a direct **Update payment
  method** button that opens Stripe's card-update step in one click.
- Added a two-step **Cancel or pause** flow on Organisation → Billing that captures why a workspace
  is considering leaving and offers a 1-month billing pause before opening Stripe's cancel flow.
- Added a **Retention & dunning** tab to **Admin → Subscriptions** showing exit surveys, save rate,
  saved monthly revenue, and active/recent dunning reminders.
- Try it: Organisation → Billing → **Cancel or pause**, and Admin → Subscriptions → **Retention & dunning**.

### Live background workers monitor & cleaner server architecture (PRD 163, part A) · Improved
- Added a **Workers** tab to **Admin → Developers** showing live health for every periodic server
  sweep, queue and pruner (status, interval, run count, errors, last duration and admin-only error
  details), refreshing every 15 seconds.
- Consolidated all periodic server tasks onto one overlap-guarded scheduler with leak-free graceful
  shutdown, fixing eight background timers that previously stayed active during shutdown.
- Unified billing webhook hook wiring so paid newsletter welcome emails now fire reliably in
  production alongside tests, and eliminated redundant startup logger allocations.
- Try it: Admin → Developers → **Workers**.

## 2026-12-11

### First-party tracking reverse proxy (`/api/t/*`) & Admin Events upgrade (PRD 162, part C) · New
- Added an allowlisted, SSRF-proof **first-party tracking reverse proxy** mounted at `/api/t/*` on
  the app's own origin:
  - `POST /api/t/collect`: first-party, non-adblockable server conversion collector wired to Meta
    CAPI, Pinterest CAPI, TikTok Events API, GA4 Measurement Protocol, and Server-Side GTM.
  - `ALL /api/t/ph/*`: strict allowlisted PostHog reverse proxy (routes `posthog-js` capture and
    flags first-party by default, strips session cookies and `Authorization` headers, and enforces
    cookie consent server-side).
  - `GET /api/t/gtm.js`, `GET /api/t/gtag.js`, and `GET /api/t/config`: first-party GTM (or sGTM)
    and GA4 script proxies with automatic browser tag bootstrapping once consent is granted.
- Upgraded **Admin → Store → Feeds → Events** with a **First-party tracking & proxy** status card
  (`window.dataLayer`, Consent Mode v2, `/api/t/collect`, PostHog proxy, GTM/GA4 script proxy) and
  converted the recent server events log to a sortable, searchable, platform-filterable 10/page
  `DataTable`.

### Multi-platform server conversion dispatcher: GA4 Measurement Protocol, Server-Side GTM & full revenue/soft events (PRD 162, part B) · New
- Added **Google Analytics 4 Measurement Protocol** (`GA4_MEASUREMENT_ID`, `GA4_API_SECRET`) and
  **Server-Side GTM** (`SGTM_ENDPOINT`, `SGTM_PREVIEW_HEADER`) alongside Meta CAPI, Pinterest CAPI,
  and TikTok Events API on the durable server event queue — all configurable and inspectable in
  **Admin → Store → Feeds → Events**.
- Expanded ad-platform and server conversion coverage from 4 store-only events to **all 11
  canonical revenue & soft funnel events**: `PageView`, `ViewContent`, `AddToCart`,
  `InitiateCheckout`, `Purchase`, `Subscribe`, `StartTrial`, `Lead`, `CompleteRegistration`,
  `Schedule`, and `Search`.
- Server-authoritative SaaS subscriptions (`billing.subscribed`, `paywall_converted`), paid
  bookings & packages, event tickets & registrations, form submissions, sign-ups, course
  enrolments, community joins, and gift purchases now automatically fan out to all configured
  server platforms with hashed user data and shared `event_id` deduplication across `window.dataLayer`,
  Meta Pixel, CAPI, Pinterest, TikTok, GA4 MP, and sGTM.
- Added first-party `_gclid` click-ID cookie capture (cleared on consent revocation) and `_ga`
  client-ID parsing alongside `_fbp`, `_fbc`, `_epik`, and `_ttclid`.

### Complete analytics event registry, PostHog server parity & GTM `window.dataLayer` (PRD 162, part A) · New
- Expanded the canonical `analyticsEvents` registry across all modules with first-party revenue and
  soft events for **Bookings** (`booking.booked`, `booking.cancelled`, `booking.rescheduled`,
  `booking.package_purchased`), **Events & Tickets** (`event_viewed`, `event.registered`,
  `event.ticket_purchased`, `event.checked_in`), **Newsletter** (`newsletter_post_viewed`,
  `newsletter_poll_voted`, `newsletter_podcast_played`, `newsletter.referral_converted`),
  **Community** (`community.joined`, `community.post_created`, `community.reply_created`),
  **Site Search** (`site_searched`), **Support** (`support_started`, `support_rated`), and
  **Gifts** (`gift.purchased`, `gift.redeemed`) — all selectable in Admin → Analytics and A/B test
  goals.
- Fixed server-side PostHog parity by forwarding every stored server event via `eventStore.onRecorded`
  so `store.*`, `form.submitted`, `course.*`, `booking.*`, `event.*`, `community.*`, and `gift.*`
  reach PostHog automatically without duplicates.
- Added a first-class **`window.dataLayer`** plugin (`analytics-datalayer.ts`) and **Google Consent
  Mode v2** (`default` on boot, `update` on cookie banner accept/reject), pushing GA4/GTM-standard
  event names, `{ ecommerce: null }` resets before ecommerce events, and shared `event_id`s for
  browser ↔ server deduplication while staying suppressed in preview frames.

### Resilient A/B comparison viewports, preview-frame isolation & chunk-load recovery (PRD 161) · Fixed
- Fixed a crash in **A/B Comparison** (`/admin/experiments/$experimentId/compare`) where switching
  from desktop to mobile (`390px`) could trigger a lazy `install-prompt` chunk load inside the
  preview iframe and drop the frame to a `"Something went wrong"` error screen.
- Preview iframes (Experiment comparison, Design screen previews, and embedded variant/overlay
  previews) now share one unified isolation layer (`embed-frame.ts`), suppressing top-level PWA
  install prompts, support bubbles, tours and analytics tracking cleanly across all viewport sizes.
- Dynamic chunk-load errors across browsers (`Failed to fetch dynamically imported module`,
  `Importing a module script failed`, `ChunkLoadError`) are now recognized as stale-build errors:
  optional ambient hosts degrade cleanly without crashing the page, and route/feature chunk errors
  automatically reload onto the latest build once instead of stranding users on a broken retry
  button.
- Refactored A/B Comparison onto a reusable `<ScaledPreviewFrame />` component and modular
  `compare-state.ts` / `compare-pane.tsx` architecture with deterministic scroll-listener cleanup,
  a quick **Swap sides** button, and per-pane **Reload preview** controls.

### Newsletter canvas paywall break and consistent Design page buttons (PRD 159, part B) · New
- The Framer-style newsletter post canvas now includes a **Paywall break** block (`Insert → Content`),
  so paid newsletter issues can be designed visually on the canvas without dropping back to raw Markdown.
- Blocks below the paywall break are sealed strictly server-side for locked web readers and free
  subscriber emails (showing the site's paywall card or email upgrade panel in their place), while
  switching a paid Markdown post onto the canvas preserves both parts and the break automatically.
- **Admin → Newsletter** and **Admin → Bookings** now surface a consistent **Design page** button in
  their toolbars (matching Answers, Glossary, Courses, Events and Store) to open their page template
  directly in the Framer page designer.
- Try it: Admin → Newsletter → open any post → **Design it on the canvas** → Insert → **Paywall break**,
  or click **Design page** from Admin → Newsletter / Bookings.

### Design your Answers and Glossary pages in the Framer page designer (PRD 159, part A) · New
- Answer pages (`/answers/<slug>`) and Glossary term pages (`/glossary/<slug>`) can now be designed
  visually in the page editor via the **Answer** (`answers/answer`) and **Glossary term**
  (`glossary/term`) system pages, with typed `{answer.*}` and `{term.*}` fields for questions,
  short answers, definitions, aliases, topics, reading time, updated dates and authors.
- **Insert → Answers** adds modular blocks (**Answer body** with glossary auto-linking and paywall
  support, **Sources**, **Topics**, **Author**, **Next step**, **Related answers**), and
  **Insert → Glossary** adds **Term explanation**, **Sources**, **Topics**, **Author**,
  **Related terms & answers**, and **Next step** (with A–Z pager).
- A **Previewing** bar over the canvas lets you preview any answer or term (admins see published
  and drafts, content editors see published items only, and the demo viewer gets a sample), while
  preserving SEO structured data, translations, glossary auto-linking and paywall locks on the live
  site, falling back cleanly when unpublished.
- **Admin → Answers** and **Admin → Glossary** now include a **Design page** button that opens the
  Answer or Glossary term template straight in the page designer.
- Try it: Admin → Answers or Admin → Glossary → **Design page**.

### Paginated logs and searchable action filter across Audit, Integrations and Automations (PRD 158, part B) · Improved
- **Admin → Audit** now filters actions through a searchable, grouped combobox instead of a long
  scroll menu, so you can find any audit action by name or code in a couple of keystrokes.
- **Admin → Integrations** webhook deliveries and **Admin → Automations** run logs now render in
  paginated, sortable, searchable tables showing **10 rows per page** by default.
- Try it: Admin → Audit, Admin → Integrations → Deliveries, or Admin → Automations.

### Top-bar Compare variants, homepage scroll-reveal Intro statement, and sample experiment refresh · Improved
- **Compare variants** now sits directly in the top bar of every experiment detail page (no longer
  tucked inside the overflow `⋯` menu), so you can jump straight into the side-by-side comparison
  with one click.
- Added the scroll-reveal **Intro statement** section (*"We help teams launch a real product sooner
  by handing them the accounts, billing and admin work every SaaS needs."*) back onto the main
  homepage template right under the hero, with the scroll-linked letter fill and two-column story
  layout.
- Added `--refresh-experiment` to `demo-sample-data` (and bundled it for production runs) so the
  demo site's sample headline test can be rebuilt cleanly from the current live homepage without
  affecting other demo data.
- Try it: visit the homepage (`/`) and open any experiment in Admin → Experiments.

### Better Experiments workflow, searchable page pickers and multi-page drafts (PRD 158, part A) · Improved
- **New experiment** replaces the long unsearchable page dropdown with a searchable, grouped
  **Combobox** showing every page's title and `/slug` path across Marketing, page folders and
  System & templates.
- Blank experiments can now target **Multiple pages** with a multi-select combobox, creating one
  clean draft experiment per selected page (`"<Name> — <Page title>"`) so each page keeps honest
  conversion metrics.
- Templates are now visual selectable cards instead of a bare dropdown, and single-page whole-page
  tests offer **Create & edit variant** to jump straight into editing Variant B in the page editor.
- **Goal builder** and **Compare variants** now use the UI kit's searchable `Combobox` and
  `Select` pickers, and Compare previews product and header/footer tests on their real page paths.
- **Admin → Experiments** upgrades the tests table to the paginated, sortable and searchable
  **DataTable** (10 rows per page by default).
- Try it: Admin → Experiments → New experiment.

### Tabbed Admin → Developers and paginated Job runs tables (PRD 157, part B) · Improved
- **Admin → Developers** is now organized into tabs (**Hooks**, **Jobs**, **Delivery log**,
  **Guards**, and **Tools & blocks**) with live counts so you don't have to scroll past every
  section to reach what you need; deep links open the right tab automatically.
- **Job runs**, **Hook runs**, **Delivery log**, and **Admin → Agents → Jobs** now render in
  paginated, sortable, searchable tables showing **10 rows per page** by default with Previous /
  Next controls and a rows-per-page selector (10 / 25 / 50).
- Try it: Admin → Developers → Jobs, or Admin → Agents → Jobs.

### Design pages' search, password and sitemap settings apply to their items · Fixed
- An event on its own published design is now listed in the sitemap and found by site search even
  while the default Event page is unpublished, matching products, categories and courses.
- A design page's own **noindex**, **leave out of site search** and **password** settings now
  carry over to every event, product, category, course and `/shop` page drawn with it: locked
  design pages stay sealed until unlocked from the item's address, and leave-out-of-search or
  noindex designs keep their items out of site search or the sitemap.
- In the page editor, a block pinned to a draft event now tells the read-only demo and content
  editors it can't be shown here instead of saying the event is gone.
- On a course's **Page design** card, choosing a draft design while a split test is running or
  paused now shows both the draft-design hint and the split-test note together.

### Paginated data tables and searchable comboboxes in the UI kit (PRD 157, part A) · New
- The shared UI kit now includes a paginated, sortable and searchable **DataTable** (showing 10
  rows per page by default with page controls and row-count switching) and searchable single- and
  multi-select **Combobox** pickers with grouped options.
- Both appear with live interactive states in the public component showcase and Admin → Design.
- Try it: `/ui-kit` or Admin → Design → Components.

### A design per course (PRD 156, part C2) · New
- Your courses can have several course page designs, and each course picks one: a big cover
  for one course, a long sales letter for another. Courses without a design of their own use
  the default.
- **Admin → Courses → Designs** shows every design drawn with your newest course, how many
  courses use it, and which is the default or still a draft. Make a new one (it starts as a
  copy of the default), duplicate, rename or set one as the default. Deleting a design names
  the courses using it, and they move to the default.
- A course's **Details** tab has a **Page design** card: choose its design, open it in the
  editor showing this course, preview its page, or see all designs. A choice saves straight
  away, apart from the rest of the details.
- A design that's still a draft isn't shown to visitors: its courses show the default until
  you publish it.
- Agents can list the course designs and choose one for a course, once you turn those tools
  on in Admin → Agent tools.
- Try it: Admin → Courses → Designs, then New design.

### Design your booking pages like any page (PRD 156, part D) · New
- Each booking type's page at `/book/<slug>` is now a page you design in the editor: open
  **Booking type** in Admin → Pages. Its words can show the type's name, description, length,
  price ("Free" or what booking charges), where it happens ("Zoom", "Google Meet"), and the
  host's name and photo. Type `{` in any words, or use **Insert field**, to pick one.
- **Insert → Booking** has **Times**, the open times and the booking form, and **Host**, the
  host's photo and name linked to their profile. Booking works exactly as before: the same
  times, holds and payment.
- The host is the account with the notify email in Admin → Bookings → Hours.
- A **Previewing** bar draws the page with any of your booking types, or a sample type to
  design with. Admins can pick hidden types too; content editors get the open ones. Times
  in the editor are made up, so nothing gets booked.
- The page starts as the booking page you have today, so visitors see no change until you
  edit it. A site gets it with the next site update.
- Try it: Admin → Pages → Booking type, open the editor, and pick a type in the Previewing
  bar.

### Store and Newsletter tabs mark only the page you're on · Fixed
- In Admin → Store and Admin → Newsletter, the first tab (Products, Posts) no longer stays
  highlighted on every other tab, such as Designs or Sending.
- Try it: Admin → Store → Designs.

### Drafts stay with admins · Fixed
- A draft event, or the poll in a draft newsletter post, no longer opens for the read-only
  demo account or a content editor on your site. Like draft products, posts and courses, they
  show only to admins.
- In the editor's **Previewing** bar on the Event and Product pages, content editors now pick
  from published events and products on sale, as they already did for posts and courses.
  Admins still see drafts there; the read-only demo designs with the sample.

### Courses and products on their own design are in the sitemap · Fixed
- A course, product or category that uses a published design of its own is now listed in
  the sitemap and found by site search even while the default design for its kind is
  unpublished. Ones on the unpublished default stay out, since their pages aren't live.

### A course's Page design card says when its page is being tested · Fixed
- When a split test is running or paused on the page a course is drawn with, the course's
  **Page design** card says so: choosing another design, or another default, takes the
  course out of the test. A product's card already said this.
- Try it: Admin → Courses, open a course, Details tab.

### Admin → Bookings read-only note lines up · Fixed
- The read-only demo no longer sees an extra note stuck to the left edge of Admin → Bookings
  → Types, Packages and Hours; the read-only banner at the top of every admin page says it.

## 2026-12-10

### A design per product and per category (PRD 156, part A2) · New
- Your store can have several product page designs and several category page designs, and
  each product or category picks one: a big photo for prints, another layout for courses, a
  lookbook for one category. Anything without a design of its own uses the default.
- **Admin → Store → Designs** shows every design drawn with your newest product or category,
  how many use it, and which is the default or still a draft. Make a new one (it starts as a
  copy of the default), duplicate, rename or set one as the default. Deleting a design names
  the products or categories using it, and they move to the default.
- A product's editor and a category's dialog have a **Page design** card: choose its design,
  open it in the editor showing this product or category, preview its page, or see all
  designs. A choice saves straight away.
- A design that's still a draft isn't shown to visitors: its products show the default until
  you publish it. The shop's own page, /shop, uses the category default.
- A product in a running or paused split test of its own page keeps showing the Product page
  until the test ends, and its Page design card says so.
- Agents can list the designs and choose one for a product or category, once you turn those
  tools on in Admin → Agent tools.
- Try it: Admin → Store → Designs, then New design.

### Design your newsletter's post page like any page (PRD 156, part B) · New
- On the newsletter's **Post** page, any words, picture or link can show the post's own
  details: its title, subtitle, excerpt, cover, date, reading time, topics, its authors,
  whether it's paid, and links to the post and its first topic. The first author's name,
  role, bio, photo and page are there too. Type `{` in any words, or use **Insert field**,
  to pick one.
- Anything showing a detail a post doesn't have, such as a subtitle or a cover, is left off
  that post's page. In the editor it shows faded, with why.
- A **Previewing** bar over the Post page in the editor draws it with any of your posts,
  drafts and scheduled ones too, or a sample post to design with. The paid part never shows
  there: you see the paywall your readers without it see.
- **Insert → Post** has the post page in pieces: **Authors** (a byline, or cards with each
  author's bio), **Topics**, **Post body** (the post, then the paid part or the paywall,
  as before) and **Comments** (members' comments, under the signup as before).
- The paid part of a post never goes into a detail: the excerpt comes from the free part.
- The template's Post page is now built from these pieces. A site that hasn't changed its
  Post page gets the new one with the next site update; one you changed keeps yours, and
  Newsletter post still works.
- The demo account no longer sees draft posts on the site, as visitors don't.
- Try it: Admin → Pages → Newsletter post, open the editor, and pick a post in the
  Previewing bar.
### Design your course pages like any page (PRD 156, part C1) · New
- On the **Course** page, any words, picture or button can show the course's own details:
  its name, summary, "2 modules · 3 lessons · 34 min", the price ("Free", or nothing for a
  course only a plan opens), the was price and the saving, instalments, what it's included
  with, the instructor's name, role, bio and photo, the cover, and links to enrol, the first
  free lesson and the instructor's page. Type `{` in any words, or use **Insert field**, to
  pick one.
- Anything showing a detail a course doesn't have, such as a price on a plan-only course, is
  left off that course's page. In the editor it shows faded, with why.
- A **Previewing** bar over the Course page in the editor draws the page with any of your
  courses (admins see drafts too), or a sample course to design with. The link keeps the one
  you picked.
- **Insert → Course** has the course page in pieces: **Lessons**, **Enrol box**, **Price**
  and **Instructor**.
- The template's Course page is now built from these pieces: the Home / Courses trail, the
  course's name, facts, teacher and cover beside a card with the price and the Enrol box,
  then the lessons, the instructor and the questions. A site that hasn't changed its Course
  page gets the new one with the next site update; one you changed keeps yours, and the
  older course blocks still work.
- A draft course's page and its lessons show only to admins. Lessons only enrolled students
  can open never show their content on the course page or in the editor. A free course never
  shows a price or Buy, even if its product is still on sale in the store.
- Try it: Admin → Pages → Course, open the editor, and pick a course in the Previewing bar.

### Design your product pages like any page (PRD 156, part A1) · New
- On the store's **Product** page, any words, picture or button can show the product's own
  details: its name, price ("From £20" when its options cost different amounts), the was
  price and the saving, **Sale**, stock ("3 left", "Sold out"), its rating, its category,
  its pictures, and links to Add to cart or Buy now. The **Category** page can show the
  category's name, description, picture and product count. Type `{` in any words, or use
  **Insert field**, to pick one.
- Anything showing a detail a product doesn't have, such as a sale price, is left off that
  product's page. In the editor it shows faded, with why.
- A **Previewing** bar over the Product and Category pages in the editor draws the page with
  any of your products or categories, drafts too, or a sample product to design with. The
  link keeps the one you picked.
- **Insert → Product** has the product page in pieces: **Gallery**, **Buy box**, **Price**,
  **Stock**, **Product reviews** and **Bundle contents**. Picking a colour in the Buy box
  changes the gallery's picture and the price. Each piece is left off a product that has
  nothing for it, such as Product reviews when there are none.
- Put a product piece on any other page and pick its product in the panel: a Buy box on your
  home page, or the reviews of your best seller on a landing page. Its words can name that
  product.
- The template's Product page is now built from these pieces: the Home / Shop / category
  trail along the top, a **Sale** chip, the rating, and the description below. A site that
  hasn't changed its Product page gets the new one with the next site update; one you
  changed keeps yours, and Product details still works.
- Links to `{product.addToCart}` and `{product.buyNow}` work with Product details as well as
  the Buy box.
- Try it: Admin → Pages → Product, open the editor, and pick a product in the Previewing bar.

### Put your event's details in its emails (PRD 155, part E) · Improved
- An event's emails can show its details: its title, when it is, where, the price, the host,
  and links to register or add it to a calendar. This works in the registration confirmation
  and reminders, the tickets email, the email after the event, and messages to attendees.
- **Insert → Personalise** lists the details under When, Where and the other groups, with what
  each holds. Type **{{event.** in any words, the subject line or the preview text to pick one
  as you type, such as `{{event.when}}`.
- Each email gets its own event's details as it sends, so one design works for all your
  events. A detail an event doesn't have, like a doors time, is left out of that email.
- The canvas shows the email with your next event. The **Previewing** bar over it shows which
  event that is, and can switch to any other or a sample one. A test send uses the same event.
- Checks catches a mistyped detail before it goes, in the subject line and preview text too,
  and suggests the one you probably meant.
- A long detail, like a full description, stays on one line in a subject or preview text.
- Try it: in **Admin → Emails**, open **Event**, select **Insert** and pick **When** under
  Personalise.

### Build the event page from event blocks, and two more designs (PRD 155, part B) · New
- The Event details block now comes in pieces too: **Register**, **Add to calendar**,
  **Hosts**, **Agenda**, **Venue**, **Questions**, **Event text** (the description or the
  refund policy) and **Event countdown**, in **Insert → Event**. Each looks as it did in Event
  details, and you can move, restyle or leave out any of them.
- A block is left off an event's page when that event has nothing for it, such as no hosts,
  and the countdown goes once the event starts. In the editor it shows faded with why.
- The template's Event page is built from these blocks and the event's own details, with an
  **On now** or **Ended** chip, **Watch the replay** once there is one, and a **Register**
  button on phones that jumps to the form. A site that hasn't changed its Event
  page gets the new one with the next site update; one you changed keeps yours, and Event
  details still works.
- Put an event block on any other page and pick its event in the panel: a Register box on the
  home page, or a countdown to your launch night. Its words can name that event, and someone
  who registers there stays on the page and sees their place in the box. Drafts show in the
  editor, marked.
- **New design** in **Admin → Events → Designs** can start from two more designs: a workshop
  that leads with a big date and a countdown, and a conference that puts the speakers first.
  Either keeps your default design's page password, access and search settings.
- Try it: Admin → Pages → Event, open the editor, and look under **Insert → Event**.

### Give each event its own page design (PRD 155, part C) · New
- An event's page can have a design of its own: a workshop led by a big date, a conference with
  its speakers first. **Admin → Events → Designs** shows each design drawn with your next
  event, and how many events use it.
- **New design** starts from your default design and opens it in the page editor, with the
  event's details and the Previewing bar as on the Event page.
- One design is the **default**: every event you haven't chosen a design for uses it. **Set as
  default**, **Duplicate** and **Rename** are on each design's menu.
- **Delete** asks first and lists the events that use the design; they go back to the default.
- In an event's editor, the **Page design** card shows the design with that event's details.
  Choose another, or **Default**, and it saves straight away. A repeating event's date can take
  the dates after it with it. **Edit design** opens the design previewing that event, and
  **Preview** opens its page.
- Your events' pages don't change until you choose: the Event page you have is your first
  design and the default.
- Agents can list the designs and choose one for an event, once you turn the tools on in
  Admin → Agents.
- Try it: in **Admin → Events**, switch to **Designs** and select **New design**.
### Type {{ in an email to pick its values as you type · Improved
- In the email builder, type **{{** in an email's words to pick a value as you type, as **{**
  does on site pages. The list shows each value with its sample, such as First name and Sam,
  and narrows as you type more (`{{fir`). Arrow keys choose one, Enter or Tab puts it in, and
  Escape closes the list. It shows as a blue chip on the canvas.
- It works on the canvas, in the Style panel's words, and in the subject line and preview
  text, wherever the email has values to offer: an automation's email, a message to an event's
  attendees, or an account email.
- Try it: open an automation's email, double-click its text and type **{{**.

### Design the event page with the event's own fields (PRD 155, part A) · New
- Any layer on the Event page can show the event's details: a heading made of its title and
  when, a picture that is its cover, a button that opens its registration or tickets. Type
  **{** in any words to pick one as you type, search them with the **{ }** button, which shows
  what each holds for the event, or use **From the event** on a picture and **Link to → From
  the event** on a button. Filled-in details show as blue chips, as in the email builder.
- The **Previewing** bar over the page shows which event it's drawn with, and searches any of
  your events, drafts too, or a sample one, so you can see the design with real details before
  anyone else does. It links to that event's page and to edit it. Nothing is saved by
  switching.
- A detail an event doesn't have, such as `{event.name}`, says which one you meant and fixes
  it in one click.
- A line whose detail an event doesn't have, such as a doors time, is left off that event's
  page, and shows faded in the editor with why.
- Try it: Site → Pages → Event, then open the editor.

### Write an event's description as it will look (PRD 155, part D) · Improved
- An event's description, and after it ends its notes and the chat's summary, are written in
  the same editor as a product's description: headings, lists, links, images and tables as
  they'll look, with no Markdown to type. Type / for more, or switch to Markdown if you prefer.
- What you wrote before opens unchanged, and the event's page and replay show it as they did.
- Try it: in **Admin → Events**, open an event and select some words in **Description** to
  make them bold or a link.

### Sell packages of sessions, booked with nothing more to pay (PRD 153, part B2) · New
- **Admin → Bookings → Packages** sells several sessions of one type at one price, such as
  five coaching calls for the price of four. Set the name, the session, how many, the price,
  and, if you like, how many days they last from the purchase. Turn **On sale** off to stop
  selling one; people who bought it keep their sessions.
- Packages on sale show on `/book` under your sessions. Buying one needs an account, and it's
  paid once through your store's checkout. The buyer gets an email with how many sessions they
  have and until when, and you're told who bought it.
- Signed in, the session's page says how many they have left and books from the package with
  no checkout. **Account → Orders** lists each package with the sessions left and **Book a
  session**.
- Cancelling a session booked from a package gives it back while the package lasts; moving it
  keeps it. Refunding the package in full cancels the sessions not yet booked, and ones already
  booked stay booked.
- Press a package to see who bought it, with sessions booked and left. Add a session to
  someone's package or take one off; each change is in **Admin → Audit**.
- Two bookings at the same moment can never use the same last session.
- Your agent can list your packages and who bought them, and sees when a package paid for a
  booking. The read-only demo sees buyers as initials with emails masked, and can't change
  anything.
- Try it: in **Admin → Bookings → Packages**, add **Five coaching calls** for one of your paid
  sessions, then buy it on `/book` while signed in and book your first session from it.

### Add a ready-made job for your agent in one click, and have Claude Code check in every hour (PRD 152, part B) · New
- **Admin → Agents → Jobs** has four ready-made jobs: draft the weekly newsletter, draft
  replies to support, summarise last week's numbers, and check for broken links. **Add** makes
  one a schedule at its usual time, and you can change its day, hour or words afterwards.
- Each card says when it runs, what it does and what to turn on first, and shows the exact
  instructions your agent gets. Posts and replies wait as drafts and page fixes as proposals
  for you to review, and every change follows that tool's own Off, Approval or On mode.
- **Check in every hour** gives you a routine to paste into Claude Code, with your site's
  address in the connect command, and two ways to run it every hour: in an open session, or
  from cron on a computer that stays on. Your agent then claims the waiting jobs, does them and
  says what it did.
- Try it: in **Admin → Agents → Jobs**, add **Summarise last week's numbers**, press **Run
  now**, then paste the routine into Claude Code.

### Invoices for your orders, and reports and agent tools for your events (PRD 147, part C3) · New
- Every order paid in one go now has an invoice: products, tickets and door sales. Payment
  plans keep Stripe's invoice for each payment. The confirmation email, **Account → Orders**
  and the order in **Admin → Store → Orders** link to it, and **Print or save as PDF** prints
  it.
- Each invoice gets the next number (`INV-0001` and on) the first time it's opened, and keeps
  your details as they were then. Add your legal name, address, VAT number and a note for the
  foot under **Invoices** in **Admin → Store → Settings**. With a VAT number and tax charged,
  it's a **VAT invoice**.
- Turn on **Ask for a company and VAT number** and checkout asks business buyers for them; they
  go on the invoice. **Correct buyer details** on an order fixes them afterwards, and the
  invoice says it was corrected.
- An event's new **Report** tab shows tickets sold by tier and by day, revenue less refunds,
  discount codes and the group discount, where buyers came from (UTM source, the site that sent
  them or their first visit) and the check-in rate, with no-shows once it's over. **Export
  CSV** downloads it.
- **Admin → Analytics → Events** shows the same across all your events over 7, 30 or 90 days,
  with a row per event that opens its report.
- Agents can draft an event (`create_event`), publish it (`publish_event`), read its report
  (`get_event_report`) and list who's coming (`list_event_attendees`). The two that write are
  off until you turn them on in **Admin → Agents**, where they can wait for your approval.
- The read-only demo sees the reports in full and attendees masked, and gets no invoices.
- Try it: open an event in **Admin → Events** and choose **Report**, or open a paid order in
  **Admin → Store → Orders** and choose **Open invoice**.

### License keys with your plans, webhooks when keys are used, and agent tools (PRD 150, part B) · New
- A paid plan can come with a license key: in **Admin → Store → Licenses**, turn it on for Pro
  or Team and set how many devices one key can be on. Every workspace on the plan gets one key,
  those already subscribed included. Turning it off asks first, and turning it back on brings
  the same keys back.
- A plan's key works while the subscription does. It keeps working while a failed payment is
  retried, and one set to cancel works until the period ends. When the subscription ends the
  key reads expired, and if the workspace subscribes again the same key comes back. A trial,
  and a subscription bought during gifted months, gets its key straight away; it reads expired
  if the trial ends unpaid. A gift with no subscription gets no key.
- The workspace's **Billing** page shows its key with **Copy**, the devices it's on and when it
  ends. Owners and admins take a device off to free its place; other members can read the key.
- Four new events for webhooks and hooks: a key was activated, a device came off a key, a key
  stopped working (refunded, disabled, or its plan ended), and a key works again (the workspace
  subscribed again, or the plan's keys or the key itself were turned back on). Each carries the
  key, its product or plan, and its activations.
- Agents can list and read keys, and disable or turn one back on once you allow it in
  **Admin → Agents**, with each change in the audit log. The demo account and its agents see
  other people's keys cut to their last group.
- Try it: turn on Pro's key in **Admin → Store → Licenses**, subscribe a workspace to Pro with
  a Stripe test card, and copy the key from its **Billing** page.
### Bookings: your calendar's busy times, reminders, and agent tools (PRD 153, part B) · New
- Connect your own calendar in **Admin → Bookings → Hours → Your calendar** by pasting its
  private address (Google's secret iCal address or Outlook's published ICS link). No sign-in to
  Google or Microsoft. Its busy times come off the times people can book.
- All-day events close the day, repeating events count every time they happen, and events
  shown as free don't count. It's read every 15 minutes, or now with **Read now**.
- If a read fails, the card says why and when it last tried, and the busy times from the last
  good read still count. A calendar that takes longer than 5 seconds to read is stopped.
- An event that can't be read, usually a repeating one with an unusual rule, is left out and
  the rest still count; the card says how many were left out.
- The address stays secret: once saved, only its site shows, and the read-only demo doesn't
  see even that.
- Each session type can send up to three reminders, from 15 minutes to a week before, to the
  booker and, with **Remind me too**, to you. A new type starts with a day and an hour before.
  A moved booking gets reminders for its new time; a cancelled one gets none.
- The reminder is a new email, **Booking reminder**, in **Admin → Emails**.
- Your agent can list and read bookings, session types and your availability, and cancel a
  booking once you turn that on in **Admin → Agents**. Every cancellation waits for your
  approval.
- Packages of sessions are coming next.
- Try it: paste your calendar's secret iCal address under **Hours**, then open `/book` and see
  your busy times gone.


### Hand work to your agent (PRD 152, part A) · New
- A new automation step, **Ask your agent**: write instructions, and each person who reaches
  it leaves a job about them for your own AI agent, then moves straight on. The site runs no
  model and needs no model key.
- Schedules leave a job every day or every week at an hour you choose, in UTC, such as a
  summary of yesterday's support chats or a weekly digest to draft. **Run now** leaves one at
  once. A schedule never has two jobs open, and a time it misses while its last job is still
  open is skipped.
- Your agent claims jobs over MCP with three new tools: list the waiting jobs, claim one (for
  30 minutes, so two agents never take the same job) and finish it with a summary. A claim
  that runs out puts the job back with the waiting ones. A job claimed three times without
  being finished fails, and one nobody finishes within 14 days expires.
- Whatever your agent does for a job follows each tool's own Off, Approval or On mode, so a
  post it drafts under Approval waits for you. Claiming and finishing are Off or On only, and
  on by default.
- **Admin → Agents → Jobs** has the schedules and the log of every job: where it came from,
  who it's about, its status, who claimed it and what your agent said it did, filtered by
  status. Cancel a job that's still open. Viewers see people's names and emails hidden.
- Try it: in **Admin → Agents → Jobs**, press **New schedule**, add one for every day and press
  **Run now**, then ask your connected agent to claim the job.

### Event emails show everything they carry on the canvas · Improved
- The after-event email now shows its "How was it?" row of scores from 1 to 5 in the email
  editor, and the ticket email its time, place and a sample QR code, where they sit in the
  message and as they arrive, in your email styles.
- Your site fills these in for each reader, so they can't be changed on the canvas, and
  clicking a score or link there doesn't leave the editor. **Images off** shows the QR code's
  description in its place, as it does for your own pictures.
- Try it: **Admin → Emails**, then open **After an event**.

### Paid one-to-one sessions, booked from your own hours (PRD 153, part A) · New
- **Admin → Bookings → Hours** sets the days and hours you take sessions, in your time zone,
  and the days you're away.
- **Admin → Bookings → Types** adds the sessions people book: a title, a length, a price or
  free, your meeting link, time kept clear after each, the notice you need, how far ahead and
  until when it can be moved or cancelled.
- Your sessions are at `/book`, each with its own page in your site's design. People see the
  open times in their own time zone, pick one and give their name and email.
- A free session is booked at once. A paid one goes through your store's checkout, without
  leaving the page, with the time held for 15 minutes while they pay.
- Two people can never book the same time: whoever comes second is told plainly and picks
  another.
- The confirmation email has the meeting link and a calendar file. The booking's own page
  moves it to another open time or cancels it, and a paid one is refunded in full.
- **Admin → Bookings** lists bookings to come and past ones, and cancels one with a full
  refund. The read-only demo sees bookers as initials.
- Try it: set your hours, add a free 30-minute intro call in **Admin → Bookings → Types**, and
  book it from `/book/intro-call` in a private window.

### Email your event's attendees, remind ticket holders, and ask how it went (PRD 147, part C2) · New
- **People → Email attendees** opens a message on the same email canvas as campaigns. Choose
  who gets it in the right panel (some tiers, or only the people who were or weren't let in),
  watch the count, send yourself a test, then send it once. Its **Results** tab shows who got
  it, who was left out and why.
- Each message carries a link that stops that event's messages only, and skips anyone who has
  unsubscribed from your newsletter.
- Ticket holders get a reminder a day and an hour before, with their QR codes for a venue or
  the link for an online event, and an email if the start time moves.
- Two hours after it ends, everyone who came gets a thank-you with the replay or the event's
  page, your next few events, and "How was it?" from 1 to 5 with room for a comment. Anyone
  with a ticket the door didn't scan gets a sorry-we-missed-you instead. The People tab shows
  how it went: the average, the spread and each comment.
- Automations can start when someone **buys a ticket** or **checks in**, for any event or
  one. Tag them, add them to a segment or send them a sequence.
- Try it: **Admin → Events**, open an event, then **People → Email attendees**.

### Win back abandoned checkouts automatically (PRD 151) · New
- A new ready-made automation, **Win back an abandoned checkout**: an hour after someone leaves
  your store's checkout unpaid, an email with their cart and a **Return to your cart** button,
  then a day later a reminder.
- Tick **Add a single-use code** on the second email to include a discount: each email makes
  its own code for the percentage you choose, good once and only while its link lasts, and
  it's already in the cart when they come back.
- The button puts their cart back at today's prices and stock. Anything no longer sold or sold
  out is left out, and the email and the page both say so. Each link works once, for 30 days.
- Only people who agreed to marketing email get these: checkout now shows Stripe's box for
  offers where the law needs one, and anyone already subscribed to your newsletter counts.
  Anyone who buys since is taken out, unsubscribing stops them, and nobody gets them more than
  once a week.
- Both emails open on the email canvas as they'll arrive, in your email styles, ready to
  reword.
- **Store → Orders** shows the last 30 days' abandoned checkouts, how many may be emailed, the
  orders recovered and the revenue they brought, and a recovered order says where it came from.
- Try it: in **Admin → Automations**, choose **Win back an abandoned checkout** under
  **Starters**, press **Use this**, open the second email and tick **Add a single-use code**.

### License keys with each sale, checked from your app (PRD 150, part A) · New
- A download or bundle can issue license keys: on its page in **Admin → Store → Products**,
  turn on **Issue a license key**, set how many devices one key can be active on (or leave it
  blank for no limit), and whether it lasts forever or a number of days from the order.
- Each copy sold makes one key, free orders included: 25 characters in five groups, without
  letters and digits that look alike. Buyers get them in the order email, on the page after
  checkout and in **Account → Orders**, each with **Copy**.
- Your app checks a key with three calls that need no sign-in and answer any website or app:
  validate, activate on a device, and deactivate. Answers say whether the key is active,
  expired, disabled or refunded, its product, expiry and activations, and never who bought
  it. The docs have examples in curl, JavaScript and Python.
- **Admin → Store → Licenses** lists every key, searched by key, product or buyer and filtered
  by status. A key's page shows its activations: disable it, turn it back on, or remove an
  activation to free its place. An order's page lists its keys.
- A full refund turns the order's keys off; a partial refund leaves them working.
- Try it: turn on **Issue a license key** on a download, buy it with a 100% discount code, and
  check the key from your terminal with the curl example in the docs.

### A door page for your event: scan tickets, sell at the door, and export who came (PRD 147, part C1) · New
- Open the door page from an event's **People** tab to check people in from your phone: scan
  their ticket's QR code, or search by name or door code. Each ticket gets in once; a second
  phone is told when and by whom, and a mistaken scan can be undone.
- It keeps working when the signal drops. Scans wait on the phone and go through, in order,
  when it's back.
- Give door staff their own link without an account. Making a new one, or turning it off,
  shuts the old one.
- Sell at the door for cash or card. The ticket is let in at once and emailed if they give an
  address, and the order shows as paid at the door.
- The People tab filters by name, tier and who's in, shows when each person arrived and who let
  them in, and exports everyone as a CSV.
- Try it: **Admin → Events**, open an event with tickets, then **People → Open the door page**.

### The demo account no longer sees affiliates' referral codes · Fixed
- In **Admin → Affiliates**, the read-only demo account sees real affiliates' referral codes,
  named links and coupon codes as their first letter only (`q•••`), as it already did for their
  names. Codes are often a person's name. The demo's sample affiliate still shows in full.

### Your affiliates' links beside your own in Admin → Links, with their clicks, scans, revenue and QR codes (PRD 148, part C2) · New
- Each approved affiliate's referral links are listed in **Admin → Links**, marked
  **Affiliate**: their main link and every named link they've made.
- **Whose links**, above the list, shows everything, only your own short links, or only
  affiliates'. Search finds an affiliate's links by their name.
- Each one has the same numbers as your links: clicks, scans, sign-ups, orders and revenue,
  its stats page, and a QR code to download as SVG, PNG or a print sheet.
- An affiliate's link opens read-only, with a way through to the affiliate in **Admin →
  Affiliates**. Where it goes is still set as before.
- A paused affiliate's links, and links they delete, move to **Archived** with their numbers,
  and come back if the affiliate is approved again.
- Their `/r/` addresses work exactly as before: the referral cookie, attribution and
  commissions don't change.
- Try it: open **Admin → Links**, choose **Affiliates** under **Whose links**, and open one to
  see its clicks and download its QR code.

## 2026-12-09

### Tickets for members only, tickets that need your yes, a waitlist for sold-out events, and refunding everyone when you cancel (PRD 147, part B2b) · New
- A ticket can be for members only: the members of a space, people on one of your paid plans,
  or people on a course. Everyone sees it and whose it is; only a signed-in member can buy it.
- A ticket can need your yes. People ask for it, and you approve or decline each request on
  the event's **Tickets** tab within 7 days. For a paid ticket the card is only authorised when
  they ask, and charged when you approve; declining, or not answering, releases it.
- When every ticket is sold, people can join the waitlist. Each place that frees up is offered
  to the first in line by email and kept for them for 24 hours, then passed on.
- Cancelling an event emails everyone holding a ticket. Tick **Refund every ticket in full**
  to refund every paid order too, or use **Refund everyone** on the Tickets tab afterwards. An
  order is never refunded twice. Someone still paying as you cancel gets no ticket: their card's
  hold is released, or their payment refunded in full.
- Fixed: a discount code's usage limit now counts a payment that's still settling; a cancelled
  ticket's order note says the refund is being asked for, not done; cancelling a ticket while
  Stripe's refund arrives can no longer fail one of the two.
- Stripe: add `payment_intent.succeeded` and `payment_intent.canceled` to your webhook endpoint
  for tickets that need your yes.
- Try it: on an event's Tickets tab, turn on **Needs your yes** for a free ticket, save, ask for
  one on the event's page, and approve it under **Waiting for your yes**.

### Your own short domain for links, and your links brought over from Bitly, Rebrandly, Short.io or Dub (PRD 148, part C1) · New
- **Short domain**, above the list in **Admin → Links**, gives your links a domain of your own,
  like `go.yoursite.com/spring-menu`. Type it and save: it shows the DNS record to add and
  whether it's found. **Check again** once you've added it; when it's **Live**, new links,
  copies, QR codes, print sheets and share cards use it.
- On Railway, with a Railway token set on the server, the domain is added to your site for
  you. Without one, the dialog says where to add it.
- Addresses with `/go/` keep working, so codes already printed still open. An affiliate's
  referral key works on the short domain too, with their attribution, as `/r/` does.
- **Import** reads the CSV that Bitly, Rebrandly, Short.io and Dub export, as it is: each
  link's destination, title, tags and old address. Or choose **With an API key**, pick the
  tool and paste a key: your links are read in, up to 1,000 at a time. The key isn't kept.
- Each link keeps its old key where it can, and its page shows where it came from.
- The dialog says plainly which old addresses can keep working: links on bit.ly or another
  shared domain can't after the move; links on your own branded domain can, once it's your
  short domain here.
- Try it: open **Admin → Links**, press **Import**, paste a Bitly export and see which of its
  links can keep working.

### Discount codes, a booking fee and questions for your event's tickets, and tickets their holders can pass on or cancel (PRD 147, part B2a) · New
- Make a discount code for one event's tickets, or only some of them, in **Admin → Store →
  Discounts**: set **Works on** to the event. Buyers type it on the event's page.
- **Ticket options**, under the tickets in Admin → Events, add a group discount (a percentage
  off when someone buys at least so many paid tickets), a booking fee on each paid ticket, and
  questions asked once per order or for each ticket.
- Buyers see each price with its fee, then the discount, the fees and the total before they
  pay. A code and the group discount don't add up: they get whichever takes more off.
- A buyer can leave the names out and put one on each ticket later, from its page.
- From a ticket's page its holder can change the name or answers, send it to someone else (the
  old link and door code stop working, and the buyer's order page no longer opens it), and
  cancel it if you allow it, with the price refunded to their card.
- A code with a usage limit counts checkouts still being paid for, so two buyers can't both
  take its last use.
- **People** shows each ticket's answers.
- Try it: open an event with a paid ticket, turn on a booking fee in **Ticket options**, save,
  and see the fee on the event's page.

### A link and QR code for each variant of a running A/B test (PRD 149, part B) · New
- On a running test's page in **Admin → Experiments**, **Make links** gives every variant its
  own short link and QR code, each opening its variant, and reuses any you've already made.
  Each shows its QR code with SVG, PNG and print-sheet downloads, its scans and clicks, and
  the visitors and sign-ups it sent.
- A bandit can now learn per link: set **Learn per** to **Link** and it finds the best variant
  for the people each short link or QR code sends.

### Point a short link or QR code at one variant of a page's A/B test (PRD 149, part A) · New
- When a link goes to a page with an A/B test on it, a **Variant** field lets it open one
  variant for everyone it sends, or leave the choice to the test. Device destinations,
  rotations, scheduled changes and the **Share** dialog have it too.
- People a link sends to one variant are left out of the test's results, so a poster or a
  campaign can't skew the winner. Their sign-ups and purchases still count for the link.
- Under **By audience**, a test's results show each link's visitors and conversions by
  variant, with the people links sent to one variant listed apart. The results say so when
  those are more than a tenth of the test's visitors.
- A link's stats page shows the people it brought into each test by variant.
- When a test ends, its links are marked **Variant ended** and raise the broken-link alert,
  and open the page as published until you pick again.
- Connected agents can choose a link's variant when they make it or change where it goes.
- Try it: start a test on a page, open a link to that page in **Admin → Links**, set its
  **Variant** to B and scan its code.

### Admin → Emails is easier to read and safer to edit · Improved
- Each group of emails says under its heading what it is, and why it's off when it is. Click
  anywhere on a row or card to open the email; folded groups stay folded while you work.
- An account email open in the editor says when it's off and why, shows the real sender, and keeps
  your words if saving the subject fails. Back to emails returns to the list as you left it.
- Styles reads like the page editor's, and says what to fix when a value isn't right.
- Keyboard fixes: closing a panel or sheet puts you back where you were, and pressing Enter twice
  on a phone no longer deletes the selected block.
- Try it: **Admin → Emails**, then open **Reset password**.

### Tickets for your events, free or paid by card (PRD 147, part B1) · New
- An event for anyone can sell tickets instead of free registration. Open it in
  **Admin → Events**, choose **Tickets** and add each kind you sell, like Early bird, Standard
  and VIP.
- Each ticket has its price (free, fixed or pay what you want), a description, its own places
  if you like, the dates it's on sale, the least and most per order, and an optional access
  code that keeps it hidden until someone types it.
- The event's page sells them: visitors choose how many of each, can name who each ticket is
  for, and pay by card on the page through your store's Stripe checkout. Their places are kept
  for 15 minutes while they pay, so nobody buys a place that's gone.
- Everyone gets their ticket by email with a QR code for the door, and a page of its own with
  the code, when and where, Add to calendar and, for an online event, the link to join.
- Paid orders are in **Admin → Store → Orders** and the buyer's **Account → Orders**, with a
  link to each ticket. Refunding a ticket cancels it. If a payment lands after its places were
  sold to someone else, it's refunded in full and the buyer is told.
- **People** lists every ticket by name and kind, and the Tickets tab shows how many are sold
  and being paid for now.
- Try it: open an event for anyone in **Admin → Events**, add a free ticket, save, and get one
  from the event's page. Your ticket arrives by email.

### Make short links in bulk, export them with their numbers, and let agents run them (PRD 148, part B2) · New
- **Import** in Admin → Links makes up to 1,000 links from a CSV: where each goes, its short
  link, name, tags and UTM tags. It counts them as you paste and says which rows can't be used
  and why.
- **Export** downloads every link with its clicks, scans and revenue over the last 30 days,
  in the same columns, so the file doubles as a template.
- Connected agents can list your links, read a link's stats and get its QR code. Switch on
  the writing tools and they can make links and send one somewhere new, now or at a set time.
  Every change is in the audit log.
- On the read-only demo you can export the list, but not import.
- Try it: in **Admin → Links**, press **Export**, add a row to the file and import it again.

### Share anything with a short link, send phones to their app store, and let links pick a winner (PRD 148, part B) · New
- Pages and posts have a **Share** button in the editor, and products, courses and events have
  one in their header. One press makes a short link and QR code for it, named after it; every
  press after shows the same one, ready to copy, share from your phone or download.
- A link made with Share follows what it was made for: change the page's address and the link
  goes to the new one by itself.
- Choose the title, description and image people see when the link is pasted into Facebook,
  X, LinkedIn, Slack or WhatsApp. Leave them empty to use the page's own.
- Send iPhones, Android phones and computers somewhere of their own, like the App Store, Google
  Play and your website, from one link and one printed code.
- Split people between up to five destinations, each person always landing on the same one.
  Let it shift people to whichever gets the most sign-ups (or any goal you pick) or the most
  revenue, and send everyone to the winner with a click, or by itself once it's clear.
- On the read-only demo you can see every link's card, devices and results, but not change them.
- Try it: open a course in **Admin → Courses**, press **Share** and scan the code. Then open
  the link from **Admin → Links** and turn on **Split people between destinations**.

### The demo shows the sample events, and keeps an owner's event details private · Fixed
- In the demo, the two sample events in Admin → Events show their real titles, venues, agendas
  and questions instead of "Hidden in the demo".
- An owner's own event keeps its summary, hosts, agenda, questions and refund terms private in
  the demo, as its description already was.
- Who saved an email template or the email look shows as initials in the demo.
- An email built in the editor can no longer be overwritten through the old words-only API.

### Seventeen more comparisons, and an alternatives page for every platform (PRD 115, part B) · New
- **/compare** now compares WithSeismic Starter with 27 platforms, in six groups:
  - creators: Kajabi, Skool, Circle, Teachable, Thinkific, Podia, Mighty and Patreon;
  - newsletters: Substack, Ghost, beehiiv and Kit;
  - sites: Webflow, Framer, WordPress, Squarespace and Wix;
  - commerce: Shopify and Gumroad;
  - AI and no-code builders: Lovable, Bubble, Bolt and v0;
  - other starter kits: ShipFast, MakerKit, supastarter and Open SaaS.
- Every platform also has an **Alternatives to** page, like `/alternatives/kajabi`. It covers
  why people look elsewhere, the platforms worth a look with who each suits, when to stay put,
  a cost chart across all of them and how to move. The hub links to all of them under
  **Alternatives to the platforms you know**.
- Each page says plainly who should pick the other platform, and where it costs less. Kit's
  free plan always does; so do Teachable Builder, Squarespace Advanced, Podia Shaker and Wix
  Business Elite above a certain level of sales, and their pages show the figure.
- Every price and fee was read from the platform's own pages on 9 December 2026, and each page
  lists its sources with that date.
- They're ordinary pages on your site: edit, translate or delete them in the editor. They're
  in the sitemap and llms.txt. The footer's Compare column lists the same ten platforms as
  before.
- The four starter-kit comparisons (ShipFast, MakerKit, supastarter and Open SaaS) compare the
  licence and who keeps the code up to date, since both sides give you code you own. In the
  editor, the **Own vs rent** block's column labels can now be changed too.
- Try it: open **/compare**, scroll to **Alternatives**, pick Teachable and move the slider.

### Short links and QR codes you can change after printing (PRD 148) · New
- **Admin → Links** makes a short link on your own domain, like `yoursite.com/go/spring-menu`,
  for any page, post, product, course or address, with a QR code to print.
- Change where it goes whenever you like: the link and every printed code keep working. Every
  change is kept, so you can put back an old one in a click, and you can schedule one for later,
  like a lunch menu that becomes the dinner menu at 5pm.
- Add UTM tags and see the exact address people land on. On your own site, visits through a
  link or its code show in Analytics as coming from it.
- End a link on a date or after a number of visits, and choose where it goes after that.
- Design the QR code in your site's colours with your icon in the middle and a call to action
  under it, and download it as SVG, PNG or a print-ready PDF on A6, A5 or A4. A design phones
  can't read is refused, with the reason.
- Each link shows its clicks, scans, different visitors, where they came from and on what, and
  the sign-ups, subscriptions and orders it brought in within 30 days, less refunds.
  **Analytics → Links** ranks them by visits and by revenue.
- Links are checked every day. One that goes somewhere broken is flagged in the list, sends an
  alert and is listed in your weekly report.
- On the read-only demo you can look at every link and its stats, but not change them.
- Try it: open **Admin → Links**, press **New link**, pick your pricing page and scan the code
  with your phone. Then change where it goes and scan again.
### Account emails, designed posts, history and share links in the email editor (PRD 146) · New
- Your account emails (the password reset, sign-in link, invitation, receipts and the rest, 17
  in all) now open in the email editor, made from the words they send today. Design them like
  any other email.
- The parts an email can't go without stay put: the button carrying its link (to reset the
  password, confirm the address and so on) and, in emails that carry a message, the message.
  You can change the button's words and look but not its link, neither can be deleted, and
  Checks says when one is missing.
- Changes to an account email are a draft until you choose **Publish**. **Discard changes**
  goes back to what sends now, and **Start over** goes back to the template the site came
  with. An email you never design keeps sending its words.
- The old "Edit the words" form is gone: every account email opens as itself on the canvas.
- There's no sample email any more. The **Styles** tab in every email's editor shows the email
  you're editing, searching the admin for **Email styles** opens the password reset email on
  it, and the old Email styles page takes you to **Admin → Emails**.
- Newsletter posts can be designed on the canvas too: choose **Design it on the canvas** under
  a post's words. Subscribers get the design, and the post's page on your site draws the same
  design in your site's styles. Posts you write in Markdown are unchanged, **Write it in
  Markdown again** goes back, and a post with a paywall break stays in Markdown for now.
- Every email in the editor has **History**: a version for each stretch of edits and each time
  it's published or sent. See one as it arrived, or beside how it is now, and restore it.
- Pin comments on an email and mention another admin, as you do on a page.
- **Share** makes a link that shows the email as it would arrive to anyone, without signing in,
  for a day, a week or 30 days. Revoke it whenever you like.
- AI agents connected to your site can read an email's design, add and change its blocks,
  check it and send you a test. Their changes to an account email wait as a draft until someone
  publishes it, and the tools that change things are off until you turn them on.
- On the read-only demo you can open every email, its history and its comments, but not change
  them.
- Try it: open **Admin → Emails**, choose **Reset password**, change the button's words, then
  choose **Publish**.
### Save a course for offline on your phone (PRD 137) · New
- Students can now save a whole course, or one module, to their phone and take the lessons
  where there's no signal. **Save for offline** is in the course's syllabus, and each module
  has its own save button.
- Before anything is stored, it says how many lessons it will save and roughly how much space
  they take, and how much is free on the phone. Then it shows the files as they save.
- The lesson's words, pictures and files are saved. Videos from your media library are saved
  only if the student ticks **Include videos**, up to 500 MB in all, with a warning to use
  Wi-Fi from 100 MB. Videos from YouTube, Vimeo or Loom are never saved and say they need a
  connection.
- Offline, a saved lesson opens in the same player with a **Saved** mark. Lessons that aren't
  saved say **Not saved** in the syllabus.
- Ticks and quiz answers made offline are kept on the phone and sent when the connection comes
  back, counted once. A quiz with a file upload or a bot check waits until they're online.
- **Saved on this phone** lists each save with its size and date, with **Update** and
  **Remove**. Saves are checked against the course every few hours online, so a changed lesson
  is saved again.
- Only lessons the student can open are saved: a lesson that hasn't opened yet, or that their
  plan doesn't include, never is. A refund, an ended plan or signing out removes the save, and
  so does someone else signing in on the phone.
- Try it: enrol in a course, choose **Save for offline** in its syllabus, then turn on
  airplane mode and open a lesson.

### Every email in one list (PRD 146) · Improved
- **Admin → Emails** now shows every email your site sends in one list, laid out like Admin →
  Pages: account emails, newsletter posts and welcome emails, campaigns, automation emails and
  reports, and templates.
- Each group says in one plain line what it is and when it sends, and folds away. If a whole
  group is off, say because email isn't set up yet, one quiet line above the list says so.
- Each row says who it goes to, whether it's on (or why it's off), and when it last went, with
  how many people a sent post or campaign reached, opened and clicked.
- Switch to the grid to see each email drawn as it arrives, in your design.
- Campaigns and Templates are now tabs of the list, with the search and the grid kept in the
  address, so a link opens the same view. Old links to their pages still work.
- Click anywhere on an email's row or card to open it. **New** starts a campaign or a template,
  or takes you to Newsletter or Automations for a post or an automation, and each row's **⋯**
  menu sends you a test, or renames or deletes a saved template.
- Your email styles are in every email's editor, so the list has no separate Design button.
- On the read-only demo you see the list and the grid, without New or the row menus.
- Try it: open **Admin → Emails**, pick the **Campaigns** tab, then the grid button beside the
  search.

### Events anyone can register for, at /events (PRD 147) · New
- An event can now be for **Anyone** (listed at `/events`), **Unlisted** (anyone with the
  link), or **Members of a space** as before. Your existing events stay in their spaces.
- `/events` lists what's coming up as cards, filtered by category, online or in person, and
  month, with past events below. Each event has its own page with its cover, when (in its own
  time zone and the visitor's), where with a map link, hosts and speakers, an agenda, questions,
  a refund policy and Add to calendar. Search engines read it as an event.
- Anyone can register for free with their name and email, no account needed, and tick a box for
  your newsletter. They get a confirmation with the calendar file and a link to their
  registration, where they can cancel. A full event takes a waitlist, and reminders go out a
  day and an hour before.
- **Admin → Events** is new in the menu: every event in a list or a grid, each edited on its
  own page with who it's for, the venue and directions, hosts, agenda, questions, places,
  Publish, Unpublish and Cancel. **People** shows who registered. Community events moved here
  from Admin → Community.
- The events page and every event's page are designed in the site editor, with **Event list**,
  **Event details** and **Event card** blocks in Insert.
- A new site comes with a sample meetup and an online workshop on `/events`.
- Try it: open **Admin → Events**, choose **New event**, pick **Anyone** and publish it, then
  register for it at `/events`.

### Build emails like pages (PRD 146) · New
- Campaigns, your saved templates and automations' emails now open in the same editor as your
  pages: the canvas, Insert, Layers, the Style panel, drag and drop, undo and the keyboard
  shortcuts you already know, with blocks made for email.
- The canvas is the email itself, 600px wide on an inbox's grey, drawn the way it will arrive.
  Switch between **Desktop**, **Phone**, **Dark** (as a mail app's dark mode shows it) and
  **Images off**.
- **Insert** has sections, two or three columns, dividers and space; headings, text, images,
  buttons and your social links; cards for your published posts and products; and, in an
  automation's email, the reader's first name.
- Type the subject line and preview text at the top, with how many characters are left. See
  how it sits in a Gmail and an Apple Mail inbox, and send yourself a test.
- **Checks** lists anything that stops it sending, such as a button with no link, and things
  worth a look: no preview text, colours that are hard to read, or an email big enough for
  Gmail to cut off. Tap a row to go to it. **Send** waits until the problems are fixed.
- Every email ends with a footer saying why they're getting it, with Unsubscribe and your
  address. It can't be deleted.
- Your email styles (colours, fonts, logo, button shape and footer) are the editor's **Styles**
  tab, shown on the email you have open.
- An email you wrote as words opens as blocks, ready to change, and stays words until you
  change it there. A template built with blocks gives every email started from it a copy of
  them, and a newsletter post started from it their words.
- On a phone, Insert and the Style panel come up as sheets over the email, and over your page
  in the page editor too.
- Try it: open **Admin → Emails → Campaigns**, choose **New campaign**, then add a button from
  **Insert** and look at **Checks** before you send.

### Emails look like your site · Improved
- Every email the site sends, from a password reset to a newsletter issue or a campaign, is
  now drawn the way the site is: a white card with soft corners on the site's grey, your logo
  or mark beside your name across the top, headlines in the site's display type, and buttons as
  the site's yellow pills with dark words.
- Links are in the site's blue. Quotes and panels are soft grey cards, pictures have rounded
  corners, and cards for a post or product, social links and poll answers look like the site's.
- In dark mode the email turns to the site's night blue, and the yellow buttons stay yellow.
- On a phone the words come in closer to the edges, the headline gets smaller, and columns,
  the header and wide cards go one under the other.
- Apple Mail, iPhones and Thunderbird show the site's own fonts. Gmail and Outlook show the
  nearest fonts they have, with the headlines still in capitals. Outlook on Windows gets
  rounded buttons too.
- If you've saved your own design, its colours and fonts stay as they are in the new layout.
  The plain-text version of every email reads exactly as before.
- Try it: open **Admin → Emails**, pick **Sign-in link** or a newsletter post, and choose
  **Send me a test**, or open a campaign and switch the canvas to **Phone** and **Dark**.

### Export everything your site owns as one zip (PRD 134) · New
- **Export everything** builds one zip of your whole business: the orders, customers, students
  and members spreadsheets, your products, your courses with every lesson's words, your pages,
  newsletter posts and subscribers, affiliates and their commissions, community posts and
  support conversations, each as a spreadsheet and as JSON.
- It's built in the background. We email you a link when it's ready, and it's kept for 24 hours,
  then deleted. One is built at a time, and your site can have three a day.
- Every admin sees the latest one, with who asked for it, and can download it. Nobody else can.
  The demo's sample content is left out, and so are passwords and other secrets, where each
  affiliate is paid, your paid files' private addresses and Stripe's event ids.
- A build that stops part-way, runs past 15 minutes or comes to more than 200 MB fails with a
  message saying so, rather than retrying.
- On the read-only demo the button is off and says why.
- Try it: open **Admin → Site settings → Export** and press **Export everything**. The four
  spreadsheets are on the same page, one at a time.

### Faster pages on a phone · Improved
- Visitors reading your site no longer download the admin panel, the checkout, the page editor
  or the agent tools. Each loads when someone opens it.
- A page's sections load with the page that uses them, rather than every section on every page.
- On a slow phone connection the home page now downloads 255 script files (808 KB) rather than
  276 (1,043 KB), and asks for 111 of them up front rather than 181.
- The home page now shows its first content after 4.0 seconds rather than 4.8, and its main
  content after 6.7 seconds rather than 7.6. The pricing page shows after 3.9 seconds rather than
  4.5.
- Try it: open your home page on your phone without Wi-Fi.

### Campaigns: one email to a segment of people (PRD 145) · New
- **Admin → Emails → Campaigns** sends one email to a segment of people, now or at a time you
  pick: a launch to everyone on a trial, an offer to people who haven't bought.
- Start one from a template, write it in the newsletter's editor, and see who it goes to before
  it goes: how many people, the first few by name, and how many in the segment it leaves out
  and why.
- It goes only to people who agreed to marketing email by subscribing to your newsletter, each
  with one-click unsubscribe. Anyone else in the segment is left out: an account that doesn't
  subscribe, someone who never confirmed, someone who unsubscribed, or an address that bounced.
- Once it's sent, the list shows how many it went to, opens, clicks and unsubscribes, and the
  campaign's **Results** show what a newsletter post's do, revenue included.
- The email opens with your words: a campaign's name is only for you, and never shows as a
  headline.
- A segment now says which unsent campaigns use it, and can't be deleted from under one.
- A scheduled campaign or newsletter post that isn't ready when it's due (its words emptied
  since, say) doesn't go out: its send waits and says why. Fix it, then choose **Resume**, and
  it goes as it is then.
- Try it: open **Admin → Emails → Campaigns** and choose **New campaign**.

### Export your orders, customers, students and members as CSV (PRD 134) · New
- **Export orders** gives a spreadsheet with a row for every line of every paid order: the
  buyer, what they bought, the price, discount codes, refunds, and when it was fulfilled,
  cancelled or shipped.
- **Export customers** gives a row for each buyer, with how many orders they've placed, what
  they've spent and had refunded, their first and last order, and whether they have an account.
  Someone who paid in two currencies gets a row for each.
- **Export students** gives a row for each enrolment across all your courses, with how they
  got in, lessons done, percent complete, when they were last active, finished and got their
  certificate.
- **Export members** gives a row for everyone who has taken part in your community, with their
  handle, level, points, posts and replies, first and last visit, and whether they're banned.
- Amounts are in the currency they were paid in, never converted. Dates are in UTC. The
  demo's sample orders and made-up people are left out. Only admins can download them: on the
  read-only demo the buttons are off and say why.
- Try it: open **Admin → Store → Orders** for **Export orders** and **Export customers**,
  **Admin → Courses** for **Export students**, and **Admin → Community** for **Export members**.

### The free lesson teaches, with worked examples · Fixed
- **Start the free lesson** used to open a short recording of the course page you had just
  left, with chapters about that page. The sample course's first lesson now shows its picture
  where its own clip will play once one is recorded, like every other lesson, and gets straight
  to the lesson.
- The scoring exercise is worked through for two made-up businesses: an oat milk brand's five
  kinds of customer scored and totalled, with why the top total still isn't the answer on its
  own, and a shorter example for a small booking software team.
- The oat milk scores also appear as a spreadsheet, with the formula that adds them up.
- If your site already has the sample course and you haven't changed that lesson, it gets the
  new version too. Its old copy stays in the page's history.
- Try it: on the home page, press **Start the free lesson** and scroll to **Two worked
  examples**.

### A sample chat space, and the demo's community in use · New
- A new site's community now comes with **Lounge**, a chat space for everyone signed in,
  beside the sample spaces. Its pinned welcome message says what the chat is for, and a short
  thread under it shows how replying to a message opens a thread beside the chat.
- It comes once, from your first admin, and only to a community with no chat space yet. Edit
  it, move it or delete it in **Admin → Community** like any space; once removed it stays gone.
- On the demo site, the introductions and questions threads now have replies: three people
  introducing themselves, and a question asked, answered and thanked. They don't move those
  threads up or show in anyone's digest, and nobody is notified about them.
- The people the demo made up are marked **Sample data** beside their name wherever the
  community shows who wrote something, search results and quotes included, so nobody mistakes
  them for real members. They're never notified or emailed.
- Try it: open **Community**, then **Lounge**, and choose **2 replies** under the welcome message.

### An onboarding sequence any site can turn on (PRD 145) · New
- **Admin → Automations → For people** has a new **Onboarding** starter for everyone who signs
  up: a welcome, getting started the next day, a nudge on day 3 for anyone who hasn't done your
  site's key action yet, and a check-in on day 7.
- With billing on, it ends with a plan reminder on day 10 for anyone still on Free, with the
  free trial when your plans have one.
- A branch or condition can now ask **They've done something**: whether someone's account has
  finished onboarding, used a free tool, created a workspace or done anything else your product
  records. Pick your site's key action there.
- Tick **It markets something** on an automation's email about a plan or an offer. It then goes
  only to people who agreed to marketing email by subscribing to the newsletter. The plan
  reminder comes ticked.
- Try it: open **Admin → Automations → For people** and choose **Use this** on **Onboarding**.

### Bring your support history in, take it with you, and forget a customer who leaves (PRD 143) · New
- **Download all conversations**, under **Admin → Support → Reports**, builds a zip of every
  conversation since the first: contacts, messages with your team's notes, and ratings, as
  JSON and CSV. Files are listed by name and size. Only admins can ask, and only the admin who
  asked can download it, within 24 hours.
- A customer's **Download my data** now holds their chats as they saw them: their messages,
  your replies and their ratings, never your notes or who had the conversation.
- When someone deletes their account, support forgets them: their name, address, words and
  files go, and Reports read the same as before. The inbox shows them as **Deleted account**,
  and if they come back on the same browser they start as a new visitor.
- **Import past conversations** from your old help desk, in **Admin → Support → Settings**: a
  CSV with a row per message, checked first so you see what it adds and which rows can't be
  used. The same file twice adds nothing twice.
- Try it: **Admin → Support**, the chart button, then **Download all conversations**; or
  **Settings → Import** with the sample file.

### A newsletter with issues to read, and a demo with traffic to look at · Improved
- A new site's newsletter now has three issues: a tour of what's on the site and two sample
  issues, on pricing and on a member's first month. Each sample says it's one, and none is ever
  emailed. They're added once, even if you've started a draft, and never come back after you
  publish your own issue or delete one of them.
- The demo login's **Analytics** shows a busy site's sample traffic, labelled Sample data, so you
  can see how the report reads. Your own site always shows its real visitors.
- Try it: open **/newsletter**, or sign in to the demo and open **Admin → Analytics**.

### Templates and email blocks for newsletters and automations (PRD 145) · New
- **New post** now offers six starting templates beside a blank post: an announcement, a product
  update with screenshots, a digest of your latest posts, an offer with a code, an event invite
  and a plain letter. Each is drawn in your email design, and the digest and offer use your own
  posts and products.
- **Save as a template…** in a post's menu, or **Save as a template** on an automation's email,
  keeps its subject, preview line and words for later posts and automation emails.
- An automation's email can **Start from a template** too.
- **Admin → Emails → Templates** shows every template drawn live. Rename or delete the ones
  your team saved.
- Type `/` in a post or an automation's email to add a **button**, a **card** for one of your
  posts or products (its picture, name, summary or price, and a link) or **two columns** that
  stack on a phone. On your site, a post's buttons and cards read as plain links.
- The pre-send check now warns about a block that isn't written right and a card whose post or
  product is no longer there.
- Try it: **Admin → Newsletter → New post**, pick **Digest**, then type `/` in the post for a
  button.

### The support chat on a phone · Improved
- On a phone, Enter starts a new line in a support message, as it does elsewhere on a phone's
  keyboard. The Send button sends it.
- The chat bubble rises above the "Add to home screen" card instead of hiding under it, and
  notifications stack above the bubble rather than over it.
- Try it: open the chat bubble on your phone and write a message over two lines.

### Tidier footer, Store tabs and Pages list on a phone · Fixed
- The footer no longer links to X's or LinkedIn's home page while your social links are still
  the template's placeholders. Each one shows once you set your own profile.
- The Store's tabs wrap onto a second row on a phone instead of running off the screen.
- On a phone, **Pages** shows each page's address under its title, so the title has room.
- Try it: open **Admin → Pages** on your phone.

### A course's revenue counts what it really earned, and where people who left stopped (PRD 135) · Improved
- A course's **Analytics** tab counts its subscriptions after you change the course's address,
  on pages in another language, and from before the change.
- Your team's own checkouts and orders, test ones included, are left out.
- **Cancelled** shows how many of the course's subscriptions were cancelled, and how many
  renewed at least once.
- **Store sales, less refunds** shows what the course earned sold on its own in the store, its
  share of each order by currency, and **Refunded** how many of those sales were refunded.
- Under each step of the funnel, see how many people stopped there and how many of them
  cancelled or were refunded.
- **Download CSV** gives the course's revenue row by row for the window, with the lesson each
  buyer reached and no names or email addresses, so the read-only demo can download it too.
- Try it: open a course in **Admin → Courses**, then **Analytics**, and choose **Download CSV**.

### Smaller fixes across styles, levels, referrals and the site · Fixed
- When an update to the site template adds a group of features, a /features page you edited
  gets the new group in its draft, ready to look over and publish, as it already did in the
  site's earlier look.
- In Admin → Pages' grid, a card that opens the page (for a content editor, and in Admin →
  Design) no longer tells screen readers it's a toggle switched off. A card that selects the
  page still says whether it's selected.
- The changelog comes ten changes at a time on a computer too, not as one very long page, with
  **Newer** and **Older** under them. Above them the days are listed by month: pick one to go
  straight to it.
- On /pricing the plans start right under the opening section, without the empty band there
  was between them, and on a phone the first plan's price is on the first screen: each card
  now shows its price right under the plan's name.
- The last pages and files that called the product "the starter" now call it WithSeismic
  Starter: the "Why build on" section on /pricing, the /features introduction, the launch
  checklist (its popup on the guides, the download and the checklist itself) and the
  description of the tour clip. A page or popup you edited keeps your words.
- Removing a colour that's still used on a page, component, form or saved template now shows
  where it's used and asks before it goes.
- If another admin changes the site's styles while you're editing them, your change no longer
  overwrites theirs: the Styles tab tells you and lets you reload their version.
- Preview links, and editing a page on the live site, now show your draft styles, so you can
  share a new look before publishing it.
- Your agent can now read and change your community's levels and correct a member's points,
  recorded in the audit log just like changes made in Admin.
- The levels page, the leaderboard and the member directory load faster in a busy community:
  points from reactions and answers are kept, not counted again on every visit.
- Someone who arrives through a subscriber's referral link and gives their email to read past a
  paywall, or ticks "send me new tools" on a free tool, now counts as that subscriber's referral.
- Newsletter visits older than 400 days are now deleted, as old analytics events already are.

## 2026-12-08

### Every email you send looks like your site (PRD 145) · New
- Set your emails' design once in **Admin → Emails → Design**: your logo, an accent colour for
  buttons and links, background, card and text colours, heading and body fonts, the buttons'
  shape, and a footer with your postal address and social links.
- It starts from your site's own colours, fonts and icon, so emails match the site before you
  change anything.
- Every email uses it: sign-in links, password resets, receipts and the rest, newsletter posts
  and welcome emails, automation emails, and the weekly report and site audit.
- A colour that would be hard to read is refused, and you're told why.
- The preview beside the form redraws as you change it, on any email, in light mode, dark mode
  or with images off. Without images, your site's name stands in for the logo.
- **Admin → Emails** now lists every email the product sends, grouped into account, newsletter,
  automations and reports: a live preview of each, who gets it, what sends it, whether it's on
  (and why not), and **Send me a test**.
- The email preview in the post editor now shows exactly what subscribers will get, design and
  all.
- Try it: **Admin → Emails → Design**, change the accent, then **Send me a test** on the
  sign-in link.

### See how your support is doing, and let customers keep a copy of a chat (PRD 143) · New
- **Admin → Support → Reports** shows the last 7, 30 or 90 days: conversations started, how
  long customers waited for a first reply and for it to be resolved (the median and the
  slowest tenth), and how they rated you.
- Times count your office hours only, so a question left over a weekend counts only the open
  minutes either side. With no office hours, every minute counts.
- A chart shows conversations started and resolved each day. A table shows each person on the
  team, and your agent, with their conversations, replies, first reply time and ratings.
- **Download CSV** gets the same figures for a spreadsheet.
- Signed-in customers can choose **Email me this chat** in the chat bubble or on the app's
  Support page to get the conversation at their confirmed address, without your team's notes.
  They can do it 3 times an hour.
- A hello from **Admin → Live** isn't counted as a reply, and a chat you resolved without
  answering isn't counted as waiting.
- The link in a reply email now opens the conversation it's about, not just their latest. A
  resolved one opens to read, so it isn't reopened by accident.
- Try it: **Admin → Support**, then the chart button at the top of the inbox.

### Say hi to someone on your site, and tell visitors you're here (PRD 141) · New
- In **Admin → Live**, **Say hi** next to a visitor sends them a message that pops up from
  their chat bubble within a minute. It starts a conversation assigned to you, and it's never
  emailed.
- You can only say hi where the chat bubble shows on the page they're reading. The row then
  says it's waiting, and **Open chat** once it has reached them.
- Someone already chatting with you shows **Open chat** on their row instead, so you answer
  their question in **Support**. A hello never marks a waiting question as answered.
- While anyone on your team has the admin open, the bubble says **We're here** instead of
  your office hours.
- **Right now** on **Overview** shows how many chats are waiting and opens **Support**.
- Try it: open **Admin → Live** and choose **Say hi** on a row.

### Customers can keep several support chats, with one open at a time (PRD 140) · Improved
- Once a chat is resolved, the bubble keeps it on screen with its whole history, and offers
  **Start a new chat**.
- **Your chats**, at the top of the bubble, lists every chat someone has had with you, the open
  one first, to read again.
- Only one chat is open at a time, so nothing gets lost between two threads: a new one starts
  once the open one is resolved.
- Try it: open the bubble after you've resolved a chat in **Admin → Support**.

### Support chat takes pictures and PDFs, and tells customers when you reply (PRD 140) · Improved
- Send images and PDFs both ways, up to 10 MB each: with the paperclip, or paste a screenshot.
  Files stay private to the conversation, and a note's files stay with your team. A blocked
  customer can't send files, and one address can upload up to 200 MB a day.
- Signed-in customers hear a short sound when you reply, and can mute it.
- They can turn on notifications from the bubble or their Support page, so a reply they
  haven't seen reaches their phone or computer and opens the conversation.
- A new site's inbox starts with a sample conversation, marked **Sample data**, so you can try
  it before a customer writes.
- Support chat has its own page under Features, with a clip of it working.
- Try it: **Admin → Support**, then reply to the sample conversation with a picture.

### Support chat greets people, keeps office hours and shows who's typing (PRD 140) · Improved
- Write the bubble's greeting, say how quickly you usually reply and show your team's faces,
  from **Admin → Support → Settings**.
- Set office hours. Outside them the bubble says you're away and when you'll be back, in the
  visitor's own time, and asks for an email so you can answer later.
- Choose which pages show the bubble: all of them, only some, or all but some.
- While a visitor types a question, the bubble suggests matching help pages and answers.
- Each side sees when the other is typing, and visitors see "Seen" once you've read their
  message.
- Signed-in customers get a **Support** page in their account with all their conversations,
  where they can pick up an old one or start a new one.
- Try it: **Admin → Support → Settings**, then the bubble on any page.

### See who's on your site right now (PRD 141) · New
- **Admin → Live**, under Growth, opens with how many people are on your site right now and
  the last half hour minute by minute, their devices, and their top pages, sources and
  countries.
- Under that it lists everyone with a page open in the last five minutes: the
  page they're on, how many pages they've seen this visit, where they came from (a campaign,
  the site that sent them, or Direct), their country, their device and how long they've been
  on the site. It updates every 10 seconds.
- A signed-in visitor shows their name, plan and workspace, and a click opens them in
  **Users** or **Organisations**.
- Someone reading one page for a long time stays on the list: while the page is visible it
  says so once a minute, and a hidden tab says nothing. A tab left open for 30 minutes without
  a click doesn't keep that visit going in Analytics.
- Your cookie banner still decides. With an opt-in banner, pages open by visitors who haven't
  answered yet are shown beside the count as pages, never added to it and never listed. Once
  someone says no, their tabs aren't counted at all. No new cookie is set.
- **Right now** at the top of **Overview** shows who's on the site, today's sign-ups, orders
  and takings (the same figures as Analytics for today), each with a small chart of the day so
  far and how it compares with yesterday by the same time. The community event on now or an
  open incident on your status page shows under them when there is one. Each one opens its
  screen.
- Only admins can open Live. The read-only demo sees initials instead of names.
- Try it: open **Admin → Overview**, then **On the site** to see who's there.

### Your own agent answers support, and good answers become help pages (PRD 142) · New
- Connect your own agent, such as Claude Code, and it can read your support conversations, look
  the answer up in your docs and **Answers**, and reply under a name you give it, like "Ada, the
  assistant". Nothing on the server calls an AI model, so there's no charge per answer.
- Choose how much it does in **Support → Settings → Agent**: **Off**, **Approval** or **On**.
  With Approval its reply waits above the reply box with **Send**, **Edit** and **Discard**, and
  the customer sees nothing until you send it. With On it replies straight away.
- Customers can always ask for a person, by writing "talk to a person" or with the button in the
  chat. The conversation goes back to Open with nobody assigned, and the agent stops replying
  there.
- In a resolved conversation, **More → Make it an answer** drafts a page in **Answers** from the
  question and your team's reply, with the customer's name, email and phone number taken out.
  Edit it, then publish it when it's ready.
- Try it: **Admin → Support → Settings**, pick **Approval**, and paste the prompt shown there
  into Claude Code.
### Answer support faster, share it round the team and hear how you did (PRD 143) · New
- **Saved replies.** Keep the answers you give most often in **Admin → Support → Settings**, shared
  by the whole team. In the reply box, type `/` and a few letters of a title to put one in, with
  `{first_name}` filled with the customer's first name. Your own agent can use them too.
- **Round robin.** In **Settings → Team**, choose who gets new conversations: nobody, as before,
  or each available admin in turn. Mark yourself or a teammate away and they're skipped.
- **Nobody keeps a customer waiting.** When a customer has waited 10 minutes for a reply in your
  office hours, whoever has the conversation gets an email, or every admin when nobody has it.
- **Snooze** a conversation from its status for an hour, until tomorrow, for 3 days, until next
  week or a time you pick. It waits under **Snoozed** and comes back as open on time, or as soon as the customer
  writes. They never see it.
- **"How did we do?"** Once a conversation is resolved, the chat asks the customer for Good, Okay
  or Bad and a comment, and so do the app's Support page and the reply email. You see the
  answer, and who had the conversation, at the top of it.
- Try it: **Admin → Support → Settings**, then type `/` in a reply.

### The product is now called WithSeismic Starter (PRD 144) · Improved
- The product has a new name, **WithSeismic Starter**. It was Operator Stack for three days, and
  that name turned out to belong to several other products, so search engines and AI assistants
  mixed them up.
- The header, the footer, every page's title and description, the comparisons, the answers, the
  glossary and the emails say WithSeismic Starter. The home page describes it once as "the
  operator stack", in lower case.
- The home page tells search engines the two earlier names, Operator Stack and React SaaS
  Starter, so they can join them to the new one.
- The site calls its code public, or free with the code on GitHub, rather than open source.
- The address, the repository and the comparisons' addresses are the same as before.
- A site that's already running gets the new name when its site patch runs: pages you haven't
  edited are replaced, and the answers, the glossary, **Get started**'s second step and the free
  guide popup's note are renamed. Anything you've changed keeps your words.
- Try it: open **Compare**, then **WithSeismic Starter vs Kajabi**.

### Chat with your visitors and customers from Admin → Support (PRD 140) · New
- A chat bubble sits in the corner of the site and of the app. Visitors can ask a question
  without an account, and people who are signed in keep one history across devices. If a
  visitor signs up later, their earlier chat comes with them.
- **Admin → Support** lists every conversation: open, waiting on the customer and resolved,
  with Mine and Unassigned filters. Beside each thread you see who it is: their plans, orders,
  courses and other conversations. You can reply, leave a note only your team sees, assign it
  and resolve it.
- Replies arrive in the bubble as they're sent. If someone has left and doesn't read a reply
  within five minutes, they get an email with a link straight back to the chat.
- Block a contact who spams you, and switch the bubble off on the site or in the app from
  **Support → Settings**.
- Try it: the bubble on any page, then **Admin → Support**.

### Every feature underneath, your design on top · Improved
- The home page and **Features** have a new section on making the site your own: every feature
  stays underneath, and the look is code you change with Claude Code, down to the last pixel.
  Then clients and teammates who don't code edit the pages in the browser.
- The home page's **Websites** use now reads "A site designed in code, edited without it".
- Both pages' questions answer "Can I make it look like my own?".
- A site that's already running gets the new section when its site patch runs, unless you've
  edited those pages.
- Try it: open the home page and scroll past **Who it's for**.

## 2026-12-07

### The comparisons and the changelog in the Operator Stack look, and the changelog in pages on a phone (PRD 133) · Improved
- **Compare** and every comparison open on a photograph, with the two names in white and the
  figures in cards beside them, then **Get the code** and **Open the demo**. They end on the
  same photograph and buttons as the feature pages.
- The comparisons call the product Operator Stack, and the cost chart shows it as free: its bar
  is the $20 a month of hosting on Railway and Stripe's fees in your own account, as before.
- **Alternatives**, the comparison with building it yourself and the **Changelog** take the
  same look. The case study of this site calls the product by its name too.
- **Pricing** opens on "Free. The code is on GitHub", with **Get the code** and **Open the
  demo**. Its Free, Pro and Team plans are the demo's samples of what your own product can
  charge through Stripe, and they work as before.
- Contact, the blog, the guides, use cases, integrations, the answers, the glossary and the
  "Ready to build your product" band at the end of many pages now say Operator Stack instead of
  "the starter". **Partners** says it's the affiliate programme your own product gets, running
  here as a sample.
- A site that's already running gets these words in its answers and glossary when its site
  patch runs, along with a corrected paragraph on **Get started**'s second step and a clearer
  note in the free guide popup. Get started's answers lead to the code, the demo or a new
  account instead of the old feature pages. Anything you've changed keeps your words.
- On a phone the changelog comes ten entries at a time, with **Newer** and **Older** under them,
  instead of one very long page. A link to a day opens the page that day is on. Computers still
  list everything.
- Try it: open **Compare**, then **Operator Stack vs Kajabi**, and the **Changelog** on a phone.

### The features page, every feature's page and the demos in the Operator Stack look (PRD 133) · Improved
- **Features** opens on a full-width photograph, then takes each group of features in turn: its
  own photograph, a list to jump to any feature in it, and each feature's clip, points, page and
  docs side by side.
- Each feature's page opens on its group's photograph, with a trail back to Features and the
  group, then shows what it does beside its clip, how it works in three steps, related features
  and a closing photograph with **Get the code** and **Open the demo**.
- Once a feature's clip is published it plays in a small card on the photograph and opens full
  screen with sound. Until then there's no empty frame for it.
- **Demos** lists every clip by group on white, with the same filter as before.
- Operator Stack is free, and its code is on GitHub. **Get the code** is now the first button on
  the home page, Features, Demos, About and at the end of every feature's page, with **Open the
  demo** beside it. It's the header's button too, and it's in the footer, where the GitHub icon
  goes there as well. **Open the demo** now signs you into the demo without another click.
- The home page calls its shop and plans what they are: the **sample shop** and the demo's
  **sample plans**, showing what your own site can sell.
- These pages, the header's menus and About now say Operator Stack instead of "the starter".
  About no longer lists image upload and page history as still to build, and its Explore
  sticker no longer covers the heading.
- Grey text on these pages is darker and easier to read. On a phone nothing scrolls sideways
  and headings wrap between words.
- Pages you haven't edited take the new look; a page you've edited keeps your words. Either way
  you edit them in the page editor like the home page.
- Try it: open **Features**, then a feature such as **Forms**, on a phone and on a computer.

### Give a copywriter a seat that changes words and pictures, not your design (PRD 83) · New
- A new **Content editor** role in Admin → Users, like Framer's content editor seat. A content
  editor changes the words and pictures on your pages, blog posts, header and footer, and
  uploads pictures.
- They can't add, move or delete layers, change layout, styles or formatting, or touch code,
  components, page settings, site settings or users. They can change a link's words, never
  where it goes. Their Admin has Pages and Media only, with a note saying what the role allows.
- In the page editor they write straight on the canvas or in the **Content** panel, and pick a
  picture from your media library or upload one. Insert, Styles, History and the layer and
  canvas menus aren't there for them, and Layers only selects. Selecting a component says it's
  shared, so only you can change it.
- A change that isn't theirs, like a web address typed into the words, isn't saved, and the
  reason shows under the top bar on any screen, with **Reload**. Their other changes still
  save.
- Their changes save as a draft for you to publish. Turn on **Can publish** under their role to
  let them publish pages you've published before, when only words and pictures changed.
- The server checks every save and publish, not just the app, and refuses every other part of
  Admin. Their media library shows your public files only, not members' private profile photos
  or the bin. Role and Can publish changes are in the audit log.
- Try it: Admin → Users, pick someone, choose **Content editor**, then sign in as them and open
  a page.

### Yearly on the pricing page now carries through sign-up to checkout · Fixed
- Choosing **Yearly** on the pricing page, then a plan's button, now takes a new visitor through
  sign-up and naming their workspace straight to checkout at the yearly price. Before, the choice
  was lost at sign-up and the billing page opened on Monthly. Someone already signed in goes
  straight to checkout.
- Checkout opens by itself only after that button was clicked in the same tab. A link to the
  billing page with a plan in it, from an email or a bookmark, now shows the plan and the
  workspace with a **Continue to checkout** button, so nobody lands on Stripe unasked.
- Sign-up names the plan they picked: "then checkout for Pro, billed yearly". On a site that
  hasn't connected payments yet, it says the billing page comes next, and that page opens with
  the plan picked and a line saying payments aren't connected, so nothing promises a checkout
  that can't open. A paywall's plan still says checkout, as it goes back to the article.
- The read-only demo account choosing a plan goes to sign-up with the plan kept, where before
  it reached a billing page it couldn't use.
- On the starter's own demo, the plans are samples of how your product would bill, and sign-up,
  naming the workspace, the billing page and Stripe's checkout now say so: "Sample plan: this is
  how your customers would subscribe." The starter itself is free. It shows only where
  `DEMO_EMAIL` is set for a read-only demo login, so your own product never says it.
- **Get started** now ends at a real next step. Building it now or already selling opens the
  code on GitHub; still an idea opens the demo to look around, or, for a course or a
  membership, sign-up to try the community and courses as a member. Its question is the page's
  main heading.
- A new account's dashboard starts with **What you can do here**, a member's home with the
  community, courses, purchases and account, each a link, and on the starter's demo a small
  card offering the code to anyone who wants this for their own product. The note about Stripe
  keys and where your product goes now shows only to admins and in development.
- The dashboard's Plan card says payments aren't connected only when that's so. While it loads,
  if it can't load (with **Try again**), or with no workspace yet (with **Create a workspace**),
  it says that instead.
- One interruption at a time: popups that open by themselves, such as the free guide offer,
  wait until the cookie banner is answered, including where it only asks in some regions, and
  don't open on the pricing page unless you made them for it. On a phone, one that slides up
  from the bottom acts as a dialog: it's announced, Escape closes it and focus goes back.
- On a computer the cookie banner sits in the bottom right corner, clear of the home page's
  **Get started** and **See the features**.
- A lesson on a phone has the site's narrow side margins instead of the desktop's wide ones.
- `/login` and `/signup` go to the sign-in and sign-up pages, unless you published a page there
  before: that page keeps its address.
- The demo tour's conversion rate no longer fails with "not allowed" for the demo account.
- A finished A/B test without a winner says "No clear winner" and why, instead of "No clear
  winner yet" beside **Completed**.
- The getting-started guide was run again on a fresh copy and now covers the passkey the first
  admin change asks for, opening `localhost` rather than `127.0.0.1`, the start-up warnings that
  are expected, what works with no third-party keys, and storage for uploads on Railway.
- Try it: on the pricing page, choose **Yearly**, then **Start free trial** on Pro, and sign up.

### Cap what one referral or one month can earn · New
- An affiliate group can now cap commission: **Cap per referred customer** is the most an
  affiliate earns from one customer they refer, ever, and **Cap per month** is the most they
  earn in a calendar month. Set either or both, or neither. Groups start with no caps and pay
  exactly as before.
- A commission past a cap is cut to what's left under it, down to nothing. The affiliate sees it
  on their dashboard with what it would have been and why: "This month's limit of £500.00 was
  reached".
- An affiliate's page in Admin → Affiliates shows their caps, the room left this month and on
  each customer they referred, and the commissions a cap cut. The commissions table and its
  drawer show the amount before the cap.
- A new cap applies to payments from then on and shows in the group's rate history with who
  set it. Commissions already earned keep their amount.
- A refund still shrinks a capped commission in proportion, and frees room for later payments.
  Two payments landing at the same moment can't pass a cap together.
- Course sales count toward both caps. Caps are in the programme's currency (GBP); commission
  in another currency isn't capped.
- The default group's caps are the programme's: affiliates see them with their terms, and the
  partner page mentions a cap only when there is one.
- Try it: open a group in Admin → Affiliates → Groups, fill in **Cap per month**, and save.

### Take one feature from the starter into your copy (PRD 136) · New
- Once you've customised your copy, `pnpm starter:take` lists what the starter has shipped
  since your copy started, grouped by PRD, oldest first, with each one's title, which ones
  change the database and what you've already taken.
- `pnpm starter:take <PRD>` brings that one feature across onto a new branch, commit by commit
  in the starter's order, and leaves everything else alone. Your current branch doesn't move.
- Database changes are written again in your copy, so the starter's new migration comes after
  your own instead of clashing with it. SQL the starter wrote by hand is copied in and marked
  for you to review.
- The starter's own changelog, backlog and plans stay out of your copy. New packages are
  installed, then `pnpm verify` runs and says whether it passed.
- `--dry-run` shows the commits, files and migrations first and changes nothing.
- When a commit clashes with your changes it stops and names the files: resolve them, then
  `--continue`, or `--abort` to go back to your branch as it was.
- It won't start with uncommitted work, never pushes or merges, and remembers what you've taken
  so it isn't taken twice, even a fix you cherry-picked yourself.
- Try it: in your copy, run `pnpm starter:take`, then `pnpm starter:take <PRD> --dry-run`.

### Find anything in the admin with ⌘K (PRD 139) · New
- Press **⌘K** (Ctrl+K on Windows) anywhere in the admin, or **Search** in its header, and type
  what you're after: a screen, a tab, a setting, or a page, product, course, post, person,
  affiliate, order, form or experiment.
- Settings are found by the words people use, not only their names: "gdpr" finds the cookie
  banner, "smtp" the newsletter's email provider, "favicon" the site's icons, "tax" the
  store's tax settings. A slip still finds it: "cokie" and "redirct" work.
- Choosing a setting opens its page, scrolls to it, puts the cursor in it and makes it glow for
  a moment. The address says where you landed, so Back and a shared link work.
- People, orders and the rest come from the server, five of each kind with **See all in …**
  for the rest, and only what your account may see: the read-only demo finds its sample
  people, never real ones, and a content editor finds the Pages and Media screens and your
  pages.
- **New page**, **New product**, **New post** and **New experiment** start from the bar for
  admins, and **Invite someone** for any account that can make changes.
- An empty box lists the last eight places you opened, then the admin's screens. **⌘Enter**
  opens a result in a new tab.
- In a formatted text field ⌘K still makes a link. The full-screen editors have the bar too;
  in the page editor ⌘K stays quick actions, where **Search the admin** opens it.
- Courses and the Affiliates tab gained a search box, which **See all** fills in.
- On a phone the bar fills the screen, with **Cancel** at the top.
- Try it: open the admin, press ⌘K and type "cookie".

### Chat threads open beside the chat · Improved
- **Reply in thread** on a chat message, or its reply count, opens the thread in a panel beside
  the chat, where it was a separate post page. The chat stays where you were.
- The panel shows the message, its replies and a box like the chat's: Enter sends, Shift+Enter
  starts a new line, and **Mention** brings someone in. Replies from others arrive as they're
  written.
- Escape, the **×** button or your browser's Back closes it, and you're back on the message.
  Escape leaves it open while you're halfway through a reply. The thread has its own address,
  so you can share it or reload it.
- What you've typed in a thread stays there if you close it and come back, or turn your phone.
- On a phone the thread takes the whole screen, with a button back to the chat.
- Links to a chat message, from the bell, emails or search, open its thread beside the chat
  too. Someone signed out comes back to the same thread after signing in.
- The thread has the chat's own actions: reactions, edit, delete, report and earlier versions,
  and for moderators approve, hide, restore and mute.
- Edit a message in the chat, or a reply in its thread, in the same box you write in: Enter
  saves and Escape leaves it as it was.
- Moderators pin or close a message from its thread. A closed thread says "Replies are closed."
  where the box was.
- Replies that came in while you weren't looking say **New**, and the thread counts as read
  once you've seen them.
- Try it: open a chat space in your community and choose **Reply in thread** on any message.

### The community on a phone, the live room, join questions and members-only pages · Fixed
- In Admin → Community, a **chat** space now says what it is: one running conversation, newest
  at the bottom, where members reply to a message in its own thread.
- A join question you've just added waits for you to write it, without "Write something" under
  it. Saving a blank one says "Question 1: Write the question" and saves nothing.
- The community's search box keeps room for its words on a phone: Messages, Moderation and
  Settings move to a row of their own instead of squeezing it.
- In an event's live room the pinned message shows once, above the chat, with **Unpin** beside
  it, rather than twice, and a pinned question isn't counted in the Q&A tab.
- Hosting as an admin, the **Edit page** bar at the bottom of the screen slides away while you
  type in the room, so it no longer covers the message box.
- When your community approves new members first, members-only profiles open only to the people
  you've let in, not to everyone signed in. Someone you've banned from the community doesn't see
  them either way. The member, admins and moderators still do, and the profile's setting says
  "Only members of the community see your page."
- Try it: turn on **Approve new members first** in Admin → Community → Joining, then open a
  member's page from an account that's still waiting.

### Phones show "Get started" on the first screen · Improved
- A visitor on a phone now sees the site's **Get started** button in the header, beside the
  menu, instead of only inside the menu. A long site name shortens to make room.
- Someone signed in still finds **Your account** in the menu.
- An announcement bar across the top of a phone leaves out its "Built with" line, so it takes
  less of the first screen.
- Try it: open the site's home page on a phone.

### Members start a private message by typing a name · Improved
- **New message** in a member's community inbox finds people as they type a name (two letters
  or more) and opens a conversation with the one they pick. Before, the only way in was
  **Message** on a member's card, so a new community where nobody had a profile yet had none.
- It only offers people who've made a profile or posted in the community, so someone who has
  only looked around can't be found by name. Of those, it leaves out anyone who hides their
  profile, is banned, is still waiting on your join questions or doesn't take messages from
  the member, and anyone they've blocked. It searches names only, never email addresses.
- A member who can't send messages (muted, or taking messages from nobody) is told why instead
  of shown names.
- An empty inbox now says how to start a conversation, and an empty member directory links
  straight to **New message**.
- Try it: open **Messages** in the community, choose **New message** and type part of a
  member's name.

### Reviews from real buyers, students and members (PRD 129) · New
- Only someone who **bought the product**, **finished the course** or has been **a member of
  your community for 30 days** can review it, once. Each review shows why it's verified:
  "Bought this", "Finished the course" or "Member for 3 months".
- People are asked once: in their members' home, and by one email 7 days after an order is paid
  or when they finish a course. **Not now** stops the ask, and every email has a link that stops
  them.
- The new **Reviews** block shows the average, the real count and the newest reviews. It's on
  every product's page, every course's page and your community's home, and you can put it on any
  page from Insert → Marketing. It shows nothing until there's a review.
- A product's and a course's page tell search engines the rating and count, only once there's
  one.
- A refunded or cancelled order's review leaves your pages and the average, and comes back if
  the order counts again.
- **Admin → Reviews** lists every review. **Hide** one with a reason and it's gone from your
  pages and the average at once; the reviewer is told why. Nobody can edit a review.
- The demo login sees reviewers by their initials.
- Try it: Admin → Reviews, then Settings to choose when buyers and members are asked.
### Sign-up and sign-in carry your site's name and mark · Improved
- Sign-up, sign-in, the password pages, the two-factor step and onboarding show your site's
  own mark and the name in its header, where they showed the starter's blue logo.
- Beside the form on wide screens are your site's name and your home page's description, in
  place of a sample quote and customer count.
- The words fit what brought the person there: "Join the community" on the way to the
  community, "Create your account to start learning" on the way to a course, and the plan's
  name with "Cancel any time" only when they chose a paid plan. Otherwise it's "Create your
  account".
- The form asks for an email, not a work email, and the design system link is gone.
- Try it: open `/sign-up`, then `/sign-up?redirect=/community`.

### Welcome new members with a ready-made automation · New
- **Admin → Automations → For people** has a new starter, **Welcome a new member**: a welcome
  email to everyone who signs up, then a check-in three days later. It needs no billing or
  courses.
- A starter whose trigger can't happen on your site yet says why under it: the plan and payment
  starters while billing is off, the course one before there's a course.
- The editor says so too, and **Turn on** asks first. You can still turn it on, and it starts
  people once your site can set it off.
- An automation that's on but can't start anyone shows "Can't start anyone yet" in the list.
- Try it: Admin → Automations → For people, before your Stripe keys are added.

### Short podcast episodes show their length in seconds · Fixed
- An episode under a minute reads "4 sec", where it read "1 min". Longer ones still read to
  the nearest minute.
- Try it: a short episode's card in the newsletter archive, its page, or its email's Listen
  button.

### Signed-in people see Your account in the site's header · Improved
- The header's button reads **Your account** for someone signed in, in place of **Get
  started**, on the bar and in the phone menu. Members go to their members' home (or the app,
  when that's where your site sends them), and staff to the app.
- It's right from the first paint, with no swap as the page loads.
- Change its words in the site editor: the header's **Button when signed in**.
- Try it: sign in, then open any page of your site.

### Charts with nothing to show no longer repeat an amount on their axis · Fixed
- An empty trend chart draws its zero line alone, where **Analytics → Revenue** with no MRR
  yet read £0.00, £0.01, £0.01 up its axis. A chart whose top is one penny shows two amounts,
  not the same one twice.
- Try it: Admin → Analytics → Revenue before the first paid subscription.

### See a payment plan and an order bump on the sample products (PRD 126) · Improved
- The sample product Investor Update Templates can be paid for in three monthly payments. Its
  page says "or 3 monthly payments of £3.00 (£9.00 in all)" under the price, and the cart
  offers **How to pay** when it's the only thing in it.
- The sample product The Pricing Playbook has an order bump. With it in your cart, checkout
  offers The Retention Field Manual for £12.00 instead of £19.00, with one tick box.
- Both show before Stripe is connected, when checkout is still a preview. Nothing can be paid
  for until it is.
- A store that already had the sample products gets both on its next update, each only on a
  sample you never changed. A sample you edited stays as you left it, and if you take the plan
  or the bump off afterwards, it stays off.
- Try it: open `/products/investor-update-templates` for the payment plan. For the bump, open
  `/products/pricing-playbook`, choose **Add to cart**, then **Checkout**, and tick the box
  under your order.

## 2026-12-06

### See your MRR, churn and revenue by plan (PRD 127) · New
- **Admin → Analytics → Revenue** shows MRR and ARR, paying customers and last month's churn,
  over 6, 12 or 24 months.
- Each month's change is split into new, reactivated, expansion, contraction and churned, for
  all plans or one. A yearly price counts a twelfth a month.
- **Paid, less refunds** puts plan invoices, store orders, courses and gifts beside it, by the
  month they were paid, with the part your newsletter brought in.
- **Why subscribers cancelled** counts the reasons people pick when they cancel in Stripe's
  portal.
- Upgrades, downgrades and seat changes are recorded from the day you update. Earlier months
  count each subscription at the price it had that day, and the page says so.
- Revenue per newsletter post now takes refunds off plan invoices too.
- Subscribers from before prices were kept are counted from their next renewal, back to the
  month they started; until then the page says how many it can't count yet.
- The demo login sees the totals and charts, and no customer's changes. Agents read the same
  numbers with the `revenue_report` tool.
- Try it: Admin → Analytics → Revenue.

### Replace everywhere holds with an editor open, and old versions follow it (PRD 131, part D) · Fixed
- After **Replace everywhere**, a page, component, form, answer, glossary term, course,
  newsletter post, product or category that someone had open before it, or a translation of
  one, has to be reloaded before it can be saved. An old tab used to be able to save the
  replaced file back without a word. Other admin screens have no such check, and the dialog
  now says to reload those tabs yourself. Nothing new shows as waiting to be published
  because of a replace.
- Restoring an older version of a page or a component now shows the file you replaced its
  pictures with, not the one you replaced. A file that version uses comes back from the bin
  with it, and if one has been deleted since, the restore still goes through and tells you
  which. Before you restore, the history says when a version's preview shows a file that
  was replaced since.
- An image address copied from your bucket keeps its size when the image is replaced. It used
  to become the largest size.
- When the preview can't finish, it says why: something that uses the file is being saved, or
  the check took too long. A replace that meets a save half-way says the same and changes
  nothing, instead of failing.
- Under **Used on**, a file in a page's custom code is listed beside the page, and a
  translation or a test's variant that changes only in part is listed under its own name.
- Try it: Admin → Media → open a file that's in use → Replace everywhere…, then restore an
  older version of a page that used it.

### Units on type sizes, borders on the sides you choose, your images in Insert (PRD 130) · Improved
- Font size, line height and letter spacing each have a unit beside the number: px, rem, em or
  %, and × for a line height that follows the font size. Changing the unit keeps the number.
- A border can sit on any of a layer's sides: tick Top, Right, Bottom or Left under its width.
- The Insert tab's Images show your newest library images first, then the template's.
- Try it: Admin → Pages → open a page in the editor and select some text or a Stack.

### Replace a file everywhere, and empty the bin (PRD 131, part B) · New
- **Replace everywhere**, in a used file's details, points every place that uses it at another
  library file of the same kind. You see every place that will change first, and the few to
  change by hand. A place that changes only in part is in both lists, marked "in part".
- **Used on** names the page when a file is only in its custom head code ("About: custom
  code") and links to that page's editor.
- **Empty the bin** removes binned files now instead of after 30 days. A file something uses
  is kept and goes back to the library.
- In Admin → Media, Escape clears your selection and ⌘A (Ctrl+A) selects every file the
  filters show.
- Try it: Admin → Media → open a file that's in use → Replace everywhere…

### Delete or move many files at once in the media library, with a bin (PRD 131, part A) · New
- Tick files with the box on a tile, a ⌘/Ctrl-click or a ⇧-click, or **Select all** for
  everything the filters show. A bar then offers **Move to folder** and **Delete**.
- **Delete** moves the files nothing uses to a bin, where they keep working for 30 days. It
  keeps every file that's in use and every file uploaded in the last day in the library, then
  lists each one it kept with why: the places that use it, each a link to where you'd take it
  off.
- **Bin** lists what's there and when each file is removed, with **Restore**. After 30 days a
  file is removed for good, unless something is using it by then, when it comes back instead.
- A new **Unused** filter lists only the files nothing uses, and tiles in use are marked
  **In use**, in the library and in the editor's picker.
- **Used on** now also finds courses, community posts and events, glossary terms, newsletter
  posts and welcome emails, automations, email templates, redirects, orders and members'
  profile photos, so those files can't be deleted from under them.
- Try it: Admin → Media → Unused → Select all → Delete.
### Video analytics: see how every video is watched (PRD 132) · New
- Videos on your pages, from your library, YouTube or Vimeo, play through the site's own player:
  play, the time, a timeline, mute, captions, full screen and keys.
- Each view is measured: plays, pauses, seeks and skips, time watched, how far people get and
  the parts they watch again. It follows the cookie banner, and admins and bots aren't counted.
- Admins get a **Stats** switch on each video. Under it: this page's last 30 days, where
  viewers drop off, what they rewatch and skip, and the most-replayed part, with a switch to
  every page's views.
- Add markers to a video's timeline; the ones you make public show to visitors too.
- **Admin → Analytics → Videos** lists every video played, with the video above its curves.
  Click a marker or a point on a curve to jump there.
- Try it: as an admin, play a video on one of your pages and turn on **Stats**.

### Editing an article in place keeps its lines where they were · Fixed
- On a phone, opening an article to edit it no longer rewraps its text. The editor had dropped
  the font's ligatures, so a word like "field" got wider and pushed a line over.

### A new home page: Operator Stack · New
- The home page is rebuilt: a photo hero, a tour film, a picker of what you'd use it for, and
  every feature as a row, biggest first. Point at a row and its clip plays beside the list.
- Plans, the shop and the build, run and sell paths follow, with square video frames and
  headings in Tanker; body text is Geist.
- Moving between pages keeps the current one on screen until the next is ready, instead of a
  black flash.
- Sites from an earlier release keep their own home; **Install site template** or the site
  patch's `--replace home` brings the new one in, with the old one kept in page history.
- Try it: open the home page and point at a feature in the list.

### Right-click does more in the page editor (PRD 130, part E) · Improved
- **Copy style** and **Paste style** (⌥⌘C, ⌥⌘V) give one layer's look to any others, in one
  undo step.
- A layer's menu also selects its parent or the first layer inside, moves it up or down, and
  hides or shows it (⇧⌘H). Every item shows its keys, and what doesn't apply is dimmed.
- Right-click a row's name in the Style panel to reset it, or to copy its value and paste it
  into another row.
- Try it: Admin → Pages → open a page in the editor and right-click a layer.

### Images to click or drag in, in the Insert tab (PRD 130, part D) · New
- The Insert tab shows the template's images as pictures. Click one to add it to the page, or
  drag it where you want it. **Library…** adds one from your media library.
- Right-click a picture to swap it into the Image you have selected, or to copy its address.
- Try it: Admin → Pages → open a page in the editor → Insert.

### Choose images by looking at them (PRD 130, part D) · Improved
- An image field in the page editor shows the image it holds, not a menu of file names. Click
  it and the template's art and your media library open as pictures to pick from.
- An address or removing the image is in the **⋯** beside it; Upload and Library are unchanged.
- Try it: Admin → Pages → open a page in the editor and select an Image.

### Borders, shadows and type you set with controls (PRD 130, part C) · Improved
- **Border** is a colour from the site's palette, a width and a line style. **Shadow** is a
  preset, or its own offset, blur, spread and colour. Neither is a line of CSS to type any more.
- **Type** shows the font a layer's text style gives it, and adds named weights, underline and
  strikethrough, and lower case and capitalised text.
- The Style panel is shorter: max width, min height, grow, self align, position, inset and
  layer order show once they're set, and the **+** on Size and position adds one.
- Try it: Admin → Pages → open a page in the editor, select a layer and look at Fill and border.

### Layers that show how the page is built (PRD 130, part B) · Improved
- A Stack's icon in Layers shows whether it runs down, across or wraps, at the width you're
  editing.
- Each row marks what its layer carries: hidden, a link, a motion, a hover or pressed state, or
  styles of its own on Tablet or Phone.
- Point at a row to hide or lock that layer without opening a menu. The layers inside your
  selection are tinted, so you can see where it ends.
- **Search** above the tree finds layers by name or by what they say.
- Try it: Admin → Pages → open a page in the editor → Layers.

### See the padding, gaps and size you're changing, on the canvas (PRD 130, part A) · Improved
- Point at **Padding**, **Margin** or **Gap** in the page editor's Style panel and the canvas
  shades that space on the selected layer, with its pixels on every side or between each pair
  of layers. The selection shows its size under its outline, in real pixels at any zoom.
- **Padding** and **Margin** are one value or four sides, and **Radius** one value or each
  corner: a button in the row switches. **Gap** and **Opacity** have sliders.
- **Width** and **Height** take a sizing mode (Auto, Fixed, Fill, Fit, Relative), and a size you
  haven't set shows what the layer measures.
- Numbers step with the arrow keys (Shift for ten) and scrub when you drag their label. Align
  and Distribute are icons that follow the stack's direction; text can be justified.
- Try it: Admin → Pages → open a page in the editor, select a Stack and point at Padding.

## 2026-12-05

### Sell a digital product or a course in monthly payments (PRD 126) · New
- Give a download or a course a payment plan of 2 to 12 monthly payments. Its page shows
  "or 3 monthly payments of £8.00" under the price.
- Buyers choose **Pay in full** or the monthly payments in the cart. What they bought opens
  with the first payment, and Stripe stops taking payments after the last.
- If a payment fails, access pauses and the buyer is emailed a link to pay it, which opens
  everything again. A plan Stripe stops early stays closed. Account → Orders shows each plan.
- Store → Orders shows each payment. Refunding everything paid cancels the rest; a partial
  refund keeps the plan running. Affiliates earn on each payment inside their window.
- Try it: Admin → Store → a download or course → Payment plan.

### Pay monthly or yearly on every paid plan (PRD 125) · New
- **Monthly and Yearly** on the pricing page, on paywalls and in Billing, with what a year saves
  against twelve monthly payments ("Save 16%"). Pro is £150 a year and Team £80 a seat a year in
  the example; a plan gives the same seats and features either way.
- **Switch to yearly** in Billing for owners and admins paying monthly. Stripe makes the change,
  taking the unused part of the month off the first yearly payment, and Billing shows it once
  Stripe has confirmed it. A free trial carries on and is billed yearly when it ends.
- **A yearly offer before a renewal.** A week before a monthly renewal, owners get one email
  and Billing shows the offer, with **Not now**, at most once a year.
- Usage allowances stay monthly on a yearly price, gifts are still priced from the monthly
  price, and affiliates earn on yearly payments as on monthly ones.
- Set up: create a yearly price in Stripe and set `STRIPE_PRICE_PRO_YEARLY` or
  `STRIPE_PRICE_TEAM_YEARLY`. Without Stripe keys, Billing stays switched off.
- Try it: open the pricing page and choose **Yearly**.
### Automations that branch, two billing triggers, and segments of people (PRD 123, part B) · New
- **If, otherwise**: a step that takes people one of two ways, on a plan, a tag, a purchase, a
  segment, an overdue payment or whether they opened an earlier email, then on to the step
  after it. It decides once, so a restart never changes someone's path, and it shows how many
  went each way.
- **Two triggers**: **Changes plan** (from any plan or one you pick, to any or one you pick) and
  **A payment fails**, both for the organisation's owners. They read what billing already
  records; nothing about payments is written. A new starter, **Recover a failed payment**,
  emails them, waits three days and, if it's still overdue, emails again and tells the admins.
- **Segments**: Admin → Automations → **Segments** keeps groups of people by plan, tags, purchases
  (ever or in the last so many days) and newsletter subscription, with a live count as you edit.
  A newsletter post can go to just one segment, and an automation can check one. A segment in
  use can't be deleted.
- **Opens**: each automation email counts its opens, shown as a hint, since some mail apps open
  every email.
- Saving an automation that's on now moves only the people the change touches, so it no longer
  sends a rush of emails, and "goes quiet" is looked for in one query for every automation.
- Try it: **Admin → Automations → For people**, **Use this** on **Recover a failed payment**; then
  **Segments → New segment**.
### Try the lesson player on the sample course · Improved
- The sample course's free first lesson, "Pick the customer you can win first", now plays a
  short tour of courses from your media library, with five chapters. You and your visitors can
  try the speed, the 15-second skips, **Listen**, and the chapters and their `?t=` links there.
- A site that already had the sample course gets it on its next update, as long as you never
  edited that lesson. An edited lesson stays as you left it.
- Try it: on the home page, **Start the free lesson**, then press a chapter under the video.
### Experiments' status filter fits a phone · Fixed
- On a phone, All, Running, Drafts, Paused and Completed fit the screen, so the row no longer
  slides sideways and every tap picks the status you touched.
- Try it: Admin → Experiments on a phone, then tap a status above All tests.
### Offer one more thing at checkout with an order bump (PRD 126) · New
- Pick a download or a course for any product to offer at checkout, with a tick box, its own
  line and an optional lower price.
- Buyers add it with one tick and pay for it in the same payment; it's granted and refunded
  like the rest of the order and marked "Added at checkout".
- It's only offered to buyers who aren't already getting it, and the price can't drift if the
  cart changes.
- Try it: Admin → Store → a product → Order bump, then check out with that product in the cart.

### A new member's home starts in the right place · Improved
- A member with nothing yet sees **Start here** straight under the welcome, not below the
  profile form, and "Nothing here yet" once instead of twice.
- The welcome says "Welcome", which reads right on a first visit too.
- When the site isn't sending email yet, an unverified member isn't told to look for a link in
  an email that never came.
- Try it: sign up, then open your members' home at /home on a phone.

### The lesson player on phones (PRD 128) · New
- **Controls under every lesson's video**, sized for a thumb: back and forward 15 seconds, play
  and pause, and the speed from 0.75× to 2×, kept for every lesson. On a computer K plays and
  pauses, J and L skip, and < and > change the speed.
- **Chapters.** Add a lesson's chapters in the editor's **Lesson** section as lines like
  `2:15 Pricing`, pasted straight from a YouTube description, or have an agent set them with
  `set_lesson_chapters`. They list under the video, jump there when pressed, and go into the
  lesson's structured data so search can show them as key moments. A link ending `?t=2m15s`
  starts the lesson there.
- **Listen** plays a video you uploaded as audio from the same second. It keeps going with the
  screen off, with the lesson, play, pause, skips and chapters on the lock screen.
- **Pick up on another device.** Stop on a phone, come back on a laptop, and the video is where
  you left it.
- It wraps the video already there: Media uploads, YouTube and Vimeo (YouTube and Vimeo get the
  controls and chapters, not Listen).
- Try it: give a lesson with an uploaded video some chapters in the editor's **Lesson**
  section, then open it on a phone, change the speed, press **Listen** and lock the screen.

### Joining the community goes straight in · Improved
- Signing up from **Join with a free account** now lands you in the community. The workspace,
  invite and tips steps are for the app, and wait until you open it.
- The verification email links back to the community too.
- Try it: on the home page, **Join with a free account**.

### A fresh install comes with a community and a newsletter to look round · Improved
- **Install site template** now also adds the sample community spaces with their posts, events
  and a poll, and the newsletter's first issue with its poll, so a new site's community and
  newsletter aren't empty. Each is added only where that part has nothing in it yet.
- Try it: on a new site, **Admin → Pages → Install site template**, then open **/community**.

### Polls, the podcast player and message boxes fixed · Fixed
- A newsletter post's poll draws its answers as rows to tick again, and its podcast player shows
  the scrubber's track. The site's own form styles had flattened both.
- In chat spaces, direct messages and an event's live room, anything you type while a message
  is still sending stays in the box instead of being wiped.
- Poll choices no longer look already ticked on a phone in dark mode: the site's radios and
  checkboxes are always drawn in its light colours.
- Try it: vote in the poll at the end of the newsletter's first issue.

### Automations take people through emails and steps (PRD 123, part A) · New
- **Admin → Automations → For people**: start someone when they sign up, subscribe, buy, start
  or cancel a paid plan, enrol in or finish a course, attend an event, get a tag or go quiet,
  then take them through steps in order: waits, emails, tags, plan access and notes to the
  admins. Conditions (a plan, a tag, a subscription, an unfinished course) are checked before
  every step, and anyone who stops matching leaves.
- Four starters to begin from: welcome to Pro, welcome to Team, win back a cancelled customer,
  and nudge an unfinished course.
- Each step shows how many people are on it, done, passed and failed; each email how many were
  sent, unsubscribed and what it earned in the 7 days after. People and Activity show where
  everyone is and what happened.
- Emails go through the newsletter's sending, with a one-click unsubscribe, and never to anyone
  who bounced or unsubscribed. Steps run once, on time, through restarts and on every server.
- Turning one off lets the people in it finish, or takes them out now. Agents can draft and edit
  automations; only an admin turns one on.
- Try it: **Admin → Automations → For people**, then **Use this** on a starter.

### A live room on an online event's page (PRD 118, part C) · New
- **The stream, the chat and the Q&A in one place.** From 15 minutes before an online event
  starts until it ends, its page plays the YouTube or Vimeo stream (any other link, such as a
  Zoom webinar's, opens in a new tab) beside a live chat and a **Q&A** tab, where members upvote
  the questions they want answered.
- **The host runs the room.** The host, the space's moderators and admins pin a message above
  the chat, mark questions **Answered**, and hide or delete messages. Mutes, bans, slow mode
  and held first posts carry over from the space.
- **Who's in the room** shows as photos and a count, and **Who answered** in Admin → Community →
  Events now marks who came.
- **Afterwards** the pinned message, the top questions and the chat become the event's
  **From the chat** summary, unless you wrote one, and go into its replay lesson. The demo login
  sees how busy the room is, never what anyone wrote.
- Try it: add an online event starting in a few minutes with a YouTube link as its stream, then
  open its page as a member and as the host.

### Chat spaces: members talk live, with a thread on any message (PRD 118, part B) · New
- **A chat kind of space.** In Admin → Community pick **Chat** for a space and members talk
  there live: messages appear as they're sent, newest at the bottom, with a line where the new
  ones start and **Load older messages** to read back.
- **Threads, reactions and mentions.** **Reply in thread** opens a conversation under a
  message, where replies arrive live too. Members react to messages and bring others in with
  **Mention**.
- **The space's rules apply.** Who can read and write is the space's access rule, and its
  moderators, slow mode, held first posts, mutes and bans work on each message. Moderators pin
  messages to a strip at the top, hide and delete them.
- Chat messages stay out of the home feed and the digest; mentions and thread replies still
  notify. The demo login sees there are messages, never what they say.
- Try it: make a **Chat** space in Admin → Community, then open it as two members side by side.

### Give a membership as a gift (PRD 121, part A) · New
- **Give a plan as a gift** at `/gift`: one, three, six or twelve months of Pro (or a paid
  newsletter's plan), paid once in Stripe Checkout, priced from the plan's own monthly price.
  The giver adds the recipient's email, a message and the day it should arrive, up to a year
  ahead. Pricing cards link a giftable plan to it.
- **The recipient redeems it from a link**, signing in or creating an account first. The plan
  goes on the workspace the page names (they choose, if they run more than one) for the
  gift's months, after any prepaid term of it they already have. Without a workspace they set
  one up and come straight back.
- **Near the end they're invited to subscribe**: an email a week before, and **Keep Pro after …**
  on the Billing tab, which subscribes now with the first payment on the day the gift ends.
  Nothing renews by itself.
- **Your gifts** at `/gifts` lists what you've given, where each one is, and its link to copy.
- **Admin → Gifts** counts gifts sold, redeemed, waiting and refunded, and lists each one.
- A full refund or a lost chargeback in Stripe takes a gift back, and its plan comes off the
  workspace. A gift earns no affiliate commission.
- Gifts stay off sale until Stripe's keys are set, and work without email: the giver sends the
  link themselves until an email provider is set up.
- Try it: open `/gift`, pick 3 months and give one to yourself at another address.

### Every part of the product has a doc (PRD 117, part C) · Improved
- **The docs and the handbook** has its own doc: how the docs at `/docs` are written, dated and
  translated, what Admin → Docs → Coverage shows, and the handbook in Admin → Docs.
- **Deploy to Railway** explains the server's own settings: `NODE_ENV`, `PORT`, `LOG_LEVEL`,
  `TRUSTED_PROXY_IPS` and server rendering.
- **The media library** explains where uploads are kept, in a folder or an S3-compatible bucket,
  with every storage setting, and lists fonts among the files it takes.
- New sections cover resetting a forgotten password, importing a course from Kajabi or Teachable,
  building a page variant for a test, scheduling a test to start and stop by itself, growing the
  newsletter with referrals, the community's address and join questions, the site's styles,
  importing an old site with an agent, and translating an answer with an agent.
- Every agent tool, screen, setting, API area and server setting is now covered by a doc, and the
  docs check holds them all.

### The inbox screen says how long your link works · Fixed
- After **Forgot password**, "Check your inbox" said the link expires in 15 minutes. It works
  for an hour, which is what the reset page says. After asking for a sign-in link, it now says
  5 minutes, which is how long that link works.
- Try it: **Forgot password?** on the sign-in page.

### Docs for the design workspace, the status page and comments (PRD 117, part C) · Improved
- **The design workspace** has its own doc: the Components, Pages, Map, Explore and Reviews
  views, one component at every width and state, asking your agent for variants, pinning notes
  for it to fix, and sending changes to a review board before they're published.
- **The status page** has its own doc: what visitors see at `/status`, what's checked every
  minute, and how to post, update and resolve an incident in Admin → Status.
- **Comments on lessons and posts** has its own doc: who can comment, what waits for approval,
  the queue and its keys, mutes and the emails members get.
- The affiliate program doc covers payout details, and the overlays, glossary, newsletter and
  affiliate docs say what an agent can do with each. Docs for the starter, deploying, the audit
  log, members-only content, the admin panel, the store and the community are brought up to date.

## 2026-12-04

### Members message each other, live, with an inbox (PRD 118, part A) · New
- **Message** on a member's card in the directory and on their profile opens a private
  conversation. Replies arrive while it's open, without a reload, over your own server (no chat
  service to pay for).
- **An inbox** at `/community/messages`, newest first with unread counts, linked from the
  community's toolbar, the Notifications page and the bell. Unread messages count in the bell and
  the phone tab bar, are pushed to members' devices, and anything left unread for 15 minutes
  comes in one email that says who wrote, never what.
- **Who can message me** (everyone in the community, people I've messaged, or nobody) and
  **Block** on the Notifications page. A blocked person isn't told.
- **Reports**: a reported message goes to the moderation queue with the messages around it, for
  admins and moderators of every space, who can remove it, mute the sender or ban them. Nobody
  else on your team reads members' messages, and the demo login sees counts only.
- Agents can read the signed-in member's own messages (`my_messages`, `read_my_conversation`).
  An admin acting as a member can't read their messages, here or anywhere else.
- If your community already had a space at `/community/messages`, it moves to
  `/community/messages-space`: the inbox lives there now.
- Fixed: on a phone, the site's header stayed hidden after a link from far down one page to a
  page too short to scroll, so there was no way to bring it back. A new page shows it again.
- Try it: open `/community/members` as two members in two browsers and message one from the
  other.

### Podcasts, with a private feed for each paying member (PRD 122, part A) · New
- **Give a post audio and it's a podcast episode.** Upload an MP3 or M4A to the media library,
  choose it in the post's **Podcast episode** field, and add its episode and season numbers,
  its type and whether it's explicit. It keeps everything a post has: its page, the archive,
  the paywall and the email.
- **A player on the episode's page**, with back 15 seconds, on 30 seconds and speed. The
  archive shows the episode's length, and the email has a **Listen to the episode** button.
- **A public feed for Apple Podcasts and Spotify** at `/newsletter/podcast.xml`, with the tags
  Apple asks for. **Admin → Newsletter → Podcast** describes the show (artwork, category,
  owner), lists what Apple and Spotify still need, and says when it's ready to submit.
- **Members-only episodes.** Tick **Members only** and the post's lock decides who hears it.
  Everyone else sees the player locked, with the paywall below, and the audio never has a
  public address.
- **A private feed for each paying member.** **Listen in your podcast app** gives a signed-in
  member their own feed address, with the members' episodes their plan opens. It's checked on
  every fetch, so a cancelled plan stops getting them, and **Make a new address** replaces one
  that's been shared.
- Try it: upload an MP3 in Admin → Media, give a post that audio, publish it, then open
  Admin → Newsletter → Podcast.
### The docs cover more, and an agent can keep them up to date (PRD 117, part B) · New
- **What's in the starter** lists every part of the product, grouped as on `/features`: building
  your site, growth, selling, teaching and community, and running it, with a link to each doc.
  Its list of outside accounts now includes Cloudflare Turnstile, S3-compatible storage and the
  ad platforms.
- **Deploy to Railway** says which samples the site patch adds and when, how to leave each out,
  and how to make an edited page the template's again with `--replace`.
- **Courses** says what an agent can do with them: read and start courses, add lessons, translate
  a course page and check a Kajabi or Teachable export before you import it.
- For developers, the docs autopilot is a project skill: ask an agent to "run the docs autopilot"
  and it documents what isn't covered and refreshes docs that have fallen behind, one pull request
  at a time, until nothing is left. `pnpm docs:coverage --next` shows the next piece of work, and
  the checks now fail when a live feature has no doc that covers it.
### Events that repeat, sample events on a new site, and an events page (PRD 102, part E) · New
- **Repeat an event** every week, every two weeks or every month: pick **Repeats** in Admin →
  Community → Events when you add one, and a last date if it has one. Dates are added eight
  ahead as it goes on, and each keeps its own answers, reminders and calendar entry.
- Members **answer one date or every date** (**Answer for**), and can still change one date.
- **Change one date or the ones after it**: editing, cancelling or deleting a date of a series
  asks **This date** or **This date and the ones after it**. A date's notes, summary and
  recording stay with that date.
- A past event's page now shows **What was covered**: its notes and the chat's summary.
- **Sample events on a new site**: weekly office hours on Thursdays and a past live lesson with
  its notes, hosted by your first admin. They have no meeting link until you add yours, and the
  site patch adds them only to a community that has never had events.
- **A features page for events** at `/features/events`, with its docs page.
- Try it: open Admin → Community → Events, add an event and set **Repeats** to **Every week**.
### The docs show when they changed, and what they don't cover yet (PRD 117, part A) · New
- Each doc at `/docs` shows the day it last changed, taken from the project's history rather
  than typed by hand, and `/docs` shows when the docs as a whole last changed.
- **What changed in the docs** at `/docs/changes` lists every change, newest first, by day: the
  doc and what changed, with new pages marked. Feed readers can follow it at
  `/docs/changes/rss.xml`.
- **Admin → Docs → Coverage** shows how much of the product the docs cover: features, screens,
  settings, agent tools, API areas and server settings, each as covered of total, with what no
  doc covers yet. It also lists docs that have fallen behind, with the changes to the code they
  describe since.
- Agents can read the same report with the `docs_coverage` tool, and developers with
  `pnpm docs:coverage`. Checks fail when coverage drops below what was recorded.
- Try it: open **Admin → Docs → Coverage**, or `/docs/changes`.

### Paid subscribers keep paying when you import them (PRD 100, part C3) · New
- **Bring your paying subscribers over at their price.** Substack, Ghost and beehiiv bill
  through your own Stripe account, so their subscriptions are already there. Import the
  subscriber list with its Stripe customers and each paying person's subscription joins their
  workspace here once they sign in with that address: no new charge, no checkout again, and no
  "thanks for upgrading" email.
- **Check** says it row by row before anything is written: "pays £5.00 a month on Pro: moves
  when they sign in", or why it can't (another address in Stripe, nothing live, not paying, a
  price that's on no plan yet, or no Stripe customer, as for comped subscribers).
- An old price that's on no plan says so: add its id to the plan's price setting after a comma
  and check again.
- Earlier imports show how many paid subscriptions are linked, moving, waiting for their
  person, or refused by Stripe and being tried again.
- While someone's subscription is on its way, their workspace's checkout waits a minute rather
  than charging them twice.
- Fixed: agents' links to a newsletter post opened a page that doesn't exist; they open its
  editor now.
- Fixed: the Substack, Ghost and WordPress comparison pages said importing was planned and
  that readers had to confirm again. They now say what the importer does, paid subscribers
  included.

### An installed site is labelled with its name, not its first word (PRD 102, part D) · Fixed
- On a phone's home screen the site's name now stops before its tagline and keeps whole words,
  so "React SaaS Starter: the platform you own" reads **React SaaS**, not **React**.
- Try it: add the site to your home screen from a phone.

### Members put your site on their phone's home screen, with a tab bar, offline reading and notifications (PRD 102, part D) · New
- **Add to home screen**: on a phone, signed-in members who've come back a few times are offered
  it, never on a first visit: an Install button in Chrome and Edge, Safari's two steps on iPhone
  and iPad. It opens at members' home (the dashboard until you publish it) with your App icon
  and colours.
- **A tab bar** when it's opened from the home screen: Home, Community, Courses, Notifications
  (with the unread count) and Profile.
- **Offline**: pages they've opened stay readable, and anything else shows the last lesson they
  opened. Signing out clears it.
- **Notifications on their devices**: under Notifications, **Turn on notifications** sends what
  lands in their bell to that phone or computer. It needs `VAPID_PUBLIC_KEY`,
  `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` on the server (`pnpm --filter @repo/server
  push:keys`); until then the page says it isn't set up.
- The Notifications page now leads with your recent notifications, and the Circle and Kajabi
  comparisons say the starter installs on phones.
- Try it: open your site on a phone, add it to the home screen, and open it from there.
### Newsletter posts in your other languages, and newsletters you recommend (PRD 100, part C2) · New
- **Translate a post** in its editor's new **Translations** panel: each of your site's other
  languages, with the title, subtitle, body, the paid part and the search words beside the
  original. Save a draft, publish it, and readers find it at `/fr/newsletter/<post>`, in the
  French archive at `/fr/newsletter`, in your sitemap and in search. Fields whose original
  changed since are marked **Original changed**.
- The part below the paywall break stays behind the post's lock in every language. Emails
  still go out in your main language.
- Agents can translate a post with `get_post_text` and `save_post_translation`; their draft
  keeps the post's links exactly and waits for you to publish it.
- **Recommendations** in Admin → Newsletter → Grow: up to twelve other newsletters you vouch
  for, in your order, with how many readers clicked through to each.
- The archive page shows them in a new **Newsletter recommendations** section (any page can
  add it from Insert → Newsletter), and the first three appear right after someone subscribes.
  With none, visitors see nothing.
- Try it: add a language in Site settings → Languages, open a post and choose
  **Translations**; then add a newsletter under Grow → Recommendations and open `/newsletter`.

### Plans include usage, with a usage bar, warnings and overage billed by Stripe (PRD 70) · New
- Each plan can include an amount of something your customers use every billing period (API
  calls in the example: Pro 10,000, Team 100,000) and then either bill what's past it through
  Stripe or stop at the limit.
- **Billing → Usage** shows every member how much is used against what's included, any overage
  so far and where the period is heading at this rate.
- At 80% and 100%, owners and admins see a banner on every page, and owners get an email when
  email is set up. A plan that stops at its limit says which plan gives more.
- Usage is counted once, even when the same work is retried, and reaches Stripe in the
  background, retried until Stripe takes it, so a slow Stripe never holds up a request.
- Try it: **Organisation settings → Billing**. Developers count usage with one line on their
  own API routes.

### Pinterest and TikTok server events, and Google feeds that send their changes (PRD 103, part C2) · New
- With Pinterest's or TikTok's keys on the server, the store's ViewContent, AddToCart,
  InitiateCheckout and Purchase go to Pinterest's Conversions API and TikTok's Events API as
  well as Meta's, with the same product ids as their feeds and the same consent: nothing goes
  for a visitor until they say yes to the cookie banner, and Purchase only once Stripe confirms
  the payment.
- After a yes, the click id a Pinterest or TikTok ad adds to the address is kept and sent with
  the events, so the platform can tell which ad brought the sale.
- **Events** (Admin → Store → Feeds → Events) now shows every platform: a card each for
  Pinterest and TikTok with their counts or the settings they need, Pinterest's **Test mode**
  and TikTok's test event code, and recent events marked with where they went. A platform that
  refuses its token pauses on its own, every event kept, while the others carry on.
- A Google feed can **Send changes to Google**: with Google's Merchant API connected, changed
  rows reach Merchant Center within minutes and rows that leave the feed are removed. A large
  removal waits for you, as Meta's archive does.
- Try it: set the platform's keys from `deploy/RAILWAY.md`, then open Admin → Store → Feeds →
  Events, or a Google feed's page.

### The site shows the newsletter, the community and members' home (PRD 106, part B) · New
- **The newsletter's first issue**: a new site's `/newsletter` opens with "Everything on this
  site is the starter", a short tour of the features running on it with a link to each. It's
  published on the web only, so nobody is emailed it, and it's added only to a newsletter with
  no posts, once. Admin → Newsletter edits or deletes it like any post.
- **Newsletter** in the header's Resources menu and the footer, and "Built with Newsletter"
  under the archive.
- **The community on the home page**, under the sample course: **Join with a free account**
  makes an account and opens the community.
- **Members' home has its own feature page** at `/features/members-home`, with its docs page,
  and Feature spotting outlines it.
- Try it: open `/newsletter`, or scroll the home page to "Ask, share and hear from the team".
### Bring your newsletter over from Substack, beehiiv, Ghost or Kit (PRD 100) · New
- **Posts**: choose Substack's export zip, beehiiv's posts CSV, Ghost's JSON export or Kit's RSS
  feed. Published posts arrive with their own dates and paywalls and are never emailed again.
  Drafts stay drafts.
- **Subscribers**: choose the platform's subscriber CSV and confirm they subscribed to you
  there. They join your list as they stood: unsubscribes and bounces stay off it, and nobody
  gets an email until your next post.
- **Check** first: you see what would come over, row by row, and nothing is written until you
  import. Importing the same export again adds only what's new.
- People paying on the old platform keep paying in your Stripe, untouched, and get the free
  posts for now.
- Try it: Admin → Newsletter → Import.

### See what your Meta ads really earn (PRD 103, part B) · New
- **Admin → Analytics → Ads** shows what you spent on Meta ads beside what Stripe took from the
  people they sent, and return on ad spend from that: in total, each day, and for each campaign
  and ad. Refunds and lost chargebacks come off. Meta's own number sits beside it, so you can see
  how far apart they are.
- Spend is read from Meta every morning (the last 28 days, since Meta revises them), or at once
  with **Import now**, and converted to your store's currency at each day's rate.
- A sale counts for an ad when its buyer came from that ad up to 7 days before paying. Paste the
  URL parameters the page gives you into each ad, and every sale names its campaign and ad.
- Connect it with your ad account id and a token with `ads_read` on the server; until then the
  page says what to set. Agents read the same numbers with the `ad_returns` tool.
- Try it: **Admin → Analytics → Ads**.

### Points, levels, a member directory and a leaderboard in the community (PRD 102, part C) · New
- **Points** come from what others found useful: a reaction from someone else on a post or
  reply, a reply marked as the answer, a finished course and an event someone went to. Only a
  few reactions a day from one person count, and taking a reaction back or removing a post takes
  its points with it.
- **Nine levels**, like Skool's, with a badge beside members' names on posts, profiles and the
  directory. Members see their level, how far it is to the next and what earns points under
  **Leaderboard**.
- **A level can open a space or a course**: choose **Members at a level** for a space, or a
  level under **Or community members at this level** in a course's access. Members below it see
  "Unlocks at level 3", and the levels list shows what each one opens.
- **Members** at `/community/members`: everyone whose profile shows to members, with search and
  filters for location, level and when they joined, and each person's latest posts.
- **Leaderboard** at `/community/leaderboard`: the top ten for 7 days, 30 days or all time, and
  where you stand. Turn it off under Levels if it doesn't suit your community.
- **Admin → Community → Levels**: name the levels, set the points each starts at and what each
  thing is worth. **Members' points** finds a member, shows how they earned their points and
  lets you correct them with a reason, kept in the audit log.
- **Possible reaction rings**: two members reacting to each other a lot in a week show in
  Moderation, to correct their points or mark as fine.
- Try it: name your levels in Admin → Community → Levels, then open `/community/leaderboard`.
### The Ghost comparison's example session names today's email setup · Fixed
- Its "add Postmark" walkthrough now reads the shared email sender and the one provider setting,
  so it matches the code since newsletters and account emails moved to one sender.
- See it: `/compare/starter-vs-ghost`, under "Ask for a change. Review it. Ship it."
### Compare a variant with what it would replace, and site tests on the right page (PRD 110, part C) · Improved
- Every variant in **Admin → Design** now has **Compare**: it opens beside Current, as a
  slider, overlay or side by side. That covers a reusable component's variants and a code
  component's variant files, including the ones agents make from Explore or a design task.
- A header or footer test now compares on your home page rather than an empty page with only
  the header, and **Page it's drawn on** shows it on any other published page.
- A test on one product's page compares on that product's page, as shoppers see it.
- Try it: open a component with variants in **Admin → Design** and press **Compare**.

### Events in the community: RSVPs, reminders, calendars and replays (PRD 102, part B) · New
- **Events** at `/community/events`: a month calendar on wide screens and an agenda on phones,
  in each member's own time zone, with past events below. Each event sits in a space, so only
  the people who can read that space see it.
- Members answer **Going**, **Maybe** or **Can't go**. Set a limit on places and going past it
  joins a **waitlist**; when someone drops out, the next in line gets the place and is told.
- For an online event, **Join the meeting** shows to the people going from 15 minutes before it
  starts. The link is never in an email or a calendar file. A stream's link shows to everyone.
- **Reminders** a day and an hour before, in the bell and by email, and a note to everyone who
  answered when you cancel an event or change its time. Members turn the emails off under
  Notifications → Events you answered.
- **Add to calendar** (a file, Google Calendar or Outlook) on each event, and **Your calendar**
  under Notifications: a private address a calendar app subscribes to, which a member can
  replace.
- **Admin → Community → Events**: make, edit, publish, cancel or delete events, see **Who
  answered**, and after an event add its recording and notes, then **Replay as a lesson** to
  put it in a course module. The event's page links to the replay.
- Agents can draft an event with `create_community_event`; it waits unpublished for you.
- Try it: in Admin → Community → Events choose **New event**, then open `/community/events`
  and answer Going.
### Email setup hints name your provider's settings · Fixed
- With Amazon SES chosen, the messages that say email isn't set up (Admin → Audience, store
  order emails, course invitations) now name SES's settings instead of Resend's.
- Try it: Admin → Audience on a server without email set up.

### Your own React blocks in the page editor (PRD 105, part C2) · New
- Write a block in code: a React component and a zod schema of its props. It appears in the
  page editor's **Insert** tab under **Your blocks**, with a Style panel made from the schema:
  text, links, images, icons, numbers, switches, choices and lists of items.
- Pages render it on the server like the built-in blocks, and editors can move it, space it and
  hide it on a screen size like any section.
- Every save is checked against the schema, and the editor says which prop to fix. Take a block
  out of code and its pages keep working: the editor says it's gone, visitors see nothing in its
  place, and it's back when the block is.
- Agents find your blocks with `list_blocks` and can use them when they import a page.
  **Admin → Developers** lists each block with the pages using it.
- Try it: open a page in the editor, then **Insert → Your blocks → Quote**.

### Sell with overlays: free delivery, cart reminder, back in stock and a first-order code (PRD 95, part C) · New
- The overlay gallery has **Sell in the store**, with four starting points, none shown on the
  cart or at checkout: a **Free delivery bar** with the order total that ships free where the
  visitor is, a **Cart reminder** for returning visitors with something in their cart, **Back in
  stock** on a sold-out product's page, and a **First-order discount** with one of your codes
  for visitors who haven't ordered.
- **Free delivery** and **Discount code** blocks, in Insert → Store (Discount code in overlays
  only). Free delivery says the amount, then how far the cart has to go with a bar that fills,
  then that it ships free. Change each line in its settings. Discount code shows a code from
  Store → Discounts with its terms, and `{code}` or `{discount}` anywhere in the overlay is
  filled in from it.
- A first-order discount shows only while its code works. Switch the code off, let it run out,
  or turn Discount codes off, and the overlay stops showing within a minute. Until you choose a
  code, it isn't shown and Publish says so.
- **Who sees it** has four rules under **Their shopping**: items in the cart, has ordered,
  product sold out, and free delivery reaches them. Would it show? asks about each.
- **Tell them when it's back**, a new Connect step: each address waits for the product and gets
  one email with a link once it can be bought again, then isn't kept. A product's
  **Inventory** shows how many people are waiting. Until the server's email is set up,
  addresses are saved and wait.
- A link to an overlay with nothing to say yet (Social proof with no count, old news in What's
  new) no longer opens an empty card: it opens nothing, as the page leaves the overlay out.
- Try it: in Admin → Overlays choose **New overlay**, then **Sell in the store**, and use the
  First-order discount with a code from Store → Discounts.
### Download a copy of your data (PRD 71) · New
- **Account → Privacy → Download my data** builds a zip of everything held about you: your
  profile, sign-ins and devices, organisations, consents, affiliate records, orders and
  analytics, as JSON and CSV. Passwords, tokens and other secrets are left out, and so is
  anything about other people.
- An organisation's owners can export its records from **General → Export**: members,
  invitations, subscription and invoices, and the audit log on plans that include it, with
  secrets left out.
- Exports build in the background. The page shows the link when it's ready, and an email says
  so when email is set up. Each one is deleted after 24 hours; up to three a day, one at a
  time, and every request goes in the audit log.
- Try it: Account → Privacy → **Ask for my data**.



### The closing section and page hero are components (PRD 78, part B3) · Improved
- The **Let's talk** section most pages end with, and the plain **Page hero** at the top of
  pages like Pricing and Changelog, are now components on every site built from the template.
  Change the heading or button on Let's talk once, publish it, and every page that ends with it
  changes; pick its **Sky** variant for the pale card.
- Each page's hero keeps its own title and intro as the instance's words; **No mark** hides
  the mark after the title. A hero with breadcrumbs or buttons, or a Let's talk you've
  rewritten, stays as it was.
- The site update replaces the pages you haven't edited and leaves your edited pages alone.
  **Detach all and delete** on Let's talk turns it back into plain layers on every page, which
  look the same.
- Try it: open **Insert → Components**, find **Let's talk** ("On 88 pages"), open it, change the
  button, and publish.

### Reword any email in the admin, with a live preview and its history (PRD 116, part B) · New
- **Admin → Emails** lists every account email: password resets, sign-in links, invitations,
  orders, course emails and the rest. Open one to change its subject, preview line and words in
  a proper email editor, with headings, buttons, lists and columns. Your site's name and footer
  stay the same in every email.
- Each email shows the values it's given, such as `{{name}}` and `{{url}}`; click one to add it.
  An email that can't work without one, like a reset email without its link, isn't saved until
  you put it back.
- The preview beside the editor is the email as it arrives, with sample values, and warns when
  it nears the size where Gmail clips it. **Send me a test** sends your draft to you.
- Save, and the next email of that kind uses your words. **History** keeps every version, and
  **Reset to default** goes back to the original. Saves are in the audit log; the read-only demo
  login can look but not change.
- Try it: **Admin → Emails**.
### Real numbers, the latest news and a plan quiz for your site (PRD 95, part B) · New
- **Social proof** says how many people use your product, in your own words ("Join {count}
  people already using it."), from real numbers only: verified sign-ups, or organisations
  paying for a plan. It rounds down ("1,200+") and says nothing until there are at least 100
  people or 10 customers, so a new site never shows a small or made-up number. The editor tells
  you what visitors see.
- **What's new** shows the newest changelog entry, its date and a link to that day on the
  changelog, and hides once it's older than you choose (a week to three months, or never).
- **Plan quiz** asks how many people, how many projects and which features, and recommends the
  plan that fits, with its price, why it fits, a button to start (with the free trial when there
  is one) and a link to compare every plan. Past your biggest plan it suggests getting in touch.
- All three are in the Insert panel's new **Marketing** group, and fit a page or an overlay.
- Three new overlay starters use them: **Join the others**, a corner for signed-out visitors;
  **Which plan is right for you?**, on the pricing page; and **What's new**, a corner with your
  latest news. An overlay with nothing to say yet (no count, old news) isn't shown.
- Each day on the changelog can now be linked to on its own.
- Try it: Admin → Overlays → New overlay, search "plan", and use Which plan is right for you?.

### Components inside components (PRD 78, part B2) · New
- A component can now hold other components: a button inside a card, a card inside a pricing
  section. Open a component and add one from **Insert → Components**, or paste one in. Edit the
  inner component once and it changes everywhere, inside every component that holds it too.
- Loops are refused: a component can't hold itself or anything that holds it, and components
  go five deep at most. **Insert** and **Swap** leave those out and say why.
- **Where it's used** and the component's settings list the components that hold it, with
  **Open**. Publishing a page asks about the components inside its components too, a
  component's **Publish** names any inside it that aren't published yet, and
  **Detach all and delete** turns the instances inside other components into plain layers so
  live pages look the same.
- Try it: open a card component, add a button component inside it from **Insert →
  Components**, publish both, and see the button on every page that shows the card.

## 2026-12-03

### Every email goes through one provider, with its templates in the code (PRD 116, part A) · Improved
- Password resets, invitations, order and course emails and the other account emails now go
  through Resend, the same provider as the newsletter, so there's one account to set up. Set
  `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` and `EMAIL_FROM` (an address on a `mail.` subdomain)
  and all 15 kinds of email send. Set `EMAIL_PROVIDER=ses` to send them, and the newsletter,
  through Amazon SES instead.
- Each email is a template in the code, with a plain-text part beside the HTML and your site's
  name in the footer. Change one in its file and preview them all with
  `pnpm --filter @repo/emails preview`. There are no template ids to copy into settings.
- **Admin → Newsletter → Sending** now checks account mail's domain beside the newsletter's.
  Account emails that bounce or are marked as spam are logged as warnings, without the address.
- Without a provider, each feature says email isn't set up, and **Admin → Setup** names the
  settings still missing.
- Breaking: Loops is no longer used. Remove `LOOPS_API_KEY`, `LOOPS_AUDIENCE_SYNC` and the 15
  `LOOPS_*_TEMPLATE_ID` settings, and rename `NEWSLETTER_PROVIDER` to `EMAIL_PROVIDER` (the
  old name still works for this release). Confirmed subscribers are no longer copied to a Loops
  audience; they stay in Admin → Audience.
- Breaking: in hooks, `ctx.email.send` takes a template's name instead of a Loops id, for example
  `ctx.email.send("notice", to, { subject: "Welcome aboard", body })`. TypeScript lists the names.
- Try it: open **Admin → Setup** and look at **Account emails**.

### Comments on course lessons and newsletter posts (PRD 101, part B) · New
- Lessons and posts now have a **Comments** section. Members ask questions and say what helped,
  reply one level deep, and heart the comments that helped them, with a real count. Your
  teachers' and authors' comments are marked, and you can pin one to the top.
- Comments are written in a small editor with bold, italic, links, code and lists. Members can
  edit theirs for 15 minutes, delete their own and report someone else's.
- On lessons, whoever can open the lesson comments. On posts, anyone signed in, or only members
  on a paid plan. A post's comments come with its page, so readers and search engines see them.
- A member's first comment waits for approval, and so does one with a blocked word or a link from
  a new account. Only its author sees it, marked "Waiting for approval", and admins hear about it
  in their alerts. Busy commenters are slowed down.
- **Admin → Comments** has a queue of held and reported comments with one-key actions: A to
  approve, H to hide, L to leave it up, P to pin and D to delete. You can mute someone for a day,
  a week or for good. All shows every comment with filters, and Settings has the rules. Every
  action is in the audit log, and the menu shows how many wait.
- Turn comments off for a course in its Details, for a post with its Comments switch, or for the
  whole site in Settings. Nothing is deleted.
- Members get an email when someone replies to their comment. Teachers and authors get one when
  someone comments on their lesson or post. Either can be turned off in members' home.
- Agents can list comments, read the queue, moderate a comment (once you turn that on) and sum
  up what members said about a lesson to draft its update.
- Try it: open a newsletter post signed in, leave a comment, then approve it in Admin →
  Comments.
### Hover and Pressed for whole components, Swap component, and where each component is used (PRD 78, part B1) · New
- A component's **Hover** and **Pressed** can now play for the **whole component**: point
  anywhere on a card and its title, fill and button all change together, with each layer's own
  transition. Choose it in the component's settings under **States**; new components start that
  way, and components you already have keep playing layer by layer until you change it.
- While editing a component, **Rest / Hover / Pressed** above the canvas shows every layer in
  that state; select a layer and change its styles to set them for that state. Each variant can
  have its own.
- **Swap component**: click an instance's component name in its panel to put another
  component in its place. It keeps the variant with the same name, the prop values that fit and
  the overrides of layers the new one has, and tells you what it couldn't keep, with Undo.
- **Where it's used**: every page with an instance, live or draft only, each instance with its
  variant, filtered by variant, and **Show** to open the page with that instance selected. Open
  it from the instance count under an instance's name, the variants bar or the component's
  settings.
- Try it: open a component, set **States** to Whole component, pick **Hover** above the canvas
  and change a layer's colour, then hover an instance on the live page after publishing.

### The demo site's plans are priced in pounds · Improved
- Pro is now £15 a month and Team £8 a seat a month, in pounds like the shop, so the pricing page,
  Billing, the cart and checkout show one currency. Billing says "Prices are in GBP (£)".
- **Admin → Store → Settings** no longer warns about two currencies while the shop sells in
  pounds. Choose another currency and it says the plans bill in GBP.
- The comparison pages' cost charts stay in US dollars, as the platforms publish their prices,
  and now say so under the formula.

### See what agents are helping people do, and what they couldn't find (PRD 113, part B) · New
- Every MCP tool now offers agents an optional `context` input: in 15 to 25 words, what the
  person they're helping is trying to do. The tool never sees it; the call keeps it, with contact
  details taken out. Turn it off with **Ask agents what they're doing** under the Overview.
- **Admin → Agents → Analytics → Intents** groups what agents said, alike wordings together, with
  the tools used for each and sessions to open. A tool's details list its top intents, and each
  session shows what it was doing.
- A new `request_capability` tool lets an agent say what it was trying to do and what would have
  helped. It gets back the closest tools it can use, and can rate your server and leave a note.
  With PostHog sending it's `get_more_tools`, so PostHog's missing-capability view fills too.
- **Missing** lists what agents asked for and tool names they called that don't exist, most asked
  first. Mark each **Planned**, **Built** (with the tool it became) or **Won't do**; agents'
  ratings and notes are below.
- Your agent's `get_mcp_usage` now includes the top intents and missing tools.
- Fixed: Sessions was headed "Started" but listed sessions by their latest call. It's now headed
  **Last call**, with that call's time.
- Try it: open **Admin → Agents → Analytics** and choose **Intents**.

### Open a pull request through your agent, and publish only approved reviews (PRD 112, part B) · New
- **Open a pull request** in Ship's menu, or on a review board, hands the code your agent wrote
  for design tasks back to it. Your agent commits it on its branch and opens the pull request with
  its own tools, with the board's brief, screenshots and link. The site never holds a GitHub token.
- Once it's open, the board links it (`acme/site#42`), and so does the task in Explore. Until then
  the board says it's not opened yet.
- Your agent can also write a board's brief for the reviewers. That makes a new version, which
  needs approving again.
- **Publish needs an approved review**, in **Admin → Design → Reviews**, makes Ship publish only a
  board whose version is approved, with no draft moved since. It's off unless you turn it on, and
  the server enforces it. Each editor's own Publish is unchanged.
- Try it: in Admin → Design → Reviews, turn on **Publish needs an approved review**, then open a
  board: Publish waits for an approval.

### Ask until they answer, and again after a while (PRD 95, part B) · New
- **Sent a form** in an overlay's Who sees it can now count only sends in the last so many days,
  or only sends more than so many days ago. "Hasn't sent the NPS form in the last 90 days" asks
  someone again 90 days after they answer.
- New NPS overlays ask signed-in or returning visitors who haven't answered in 90 days. New How
  did you hear about us? and Which best describes you? overlays stop once they're answered.
  Overlays you already have keep their rules.
- **Would it show?** asks how many days ago the form was sent, and says so in its answer.

### See what people told you beside each subscriber (PRD 95, part B) · New
- Answers to Which best describes you? and How did you hear about us? are saved on the visitor's
  record and shown under **What they told us** on their subscriber in Admin → Audience, and as
  columns in the CSV export. The newest answer wins.
- Turn on **Remember** in a question's Audience settings in the form builder to keep the
  answer to any other short question, choice or rating the same way. It's off unless you turn
  it on, apart from those two starter questions.
- A visitor who answers first and joins your newsletter later in the same browser, through the
  signup form or a newsletter overlay, has their answers shown on their subscriber.
- Nothing is saved for a visitor your cookie banner hasn't cleared, or from a form that keeps
  only its answers. Deleting a subscriber deletes what they told you. The read-only demo sees
  their choices but not what they typed.

### How did you hear about us? beside what Analytics tracked (PRD 95, part B) · New
- The question's results now list each answer beside where those visits came from (search,
  social, email, another site or direct), and how many came direct: word of mouth, podcasts and
  links pasted in chats, where what people say is the only record.

### Forms keep the campaign a visit came from · Fixed
- A form that first appeared after a visitor's landing page, such as an overlay on their second
  page, could miss the campaign tags the visit arrived with. Forms now keep the first page's
  referrer and tags.

### A public status page (PRD 72) · New
- **/status** shows whether your product is working. The site checks the API, the database,
  the website, email and payments every minute, and a part that fails twice in a row shows as
  degraded until a check passes again.
- The top line says "All systems operational" while everything is up. Each part shows its
  uptime and a bar for each of the last 90 days, so visitors can see how reliable it's been.
- Email and payments are only checked for their settings: no email is sent and Stripe is never
  called. If you haven't set one up, it's left off the page.
- **Admin → Status** is where you open an incident, post updates as you learn more, and resolve
  it with a closing note. Visitors read each note on /status, and in an RSS feed they can follow.
  This page also shows why a check failed, which /status never shows.
- Your agent can draft an incident or an update, but it always waits for an admin to approve it
  in **Admin → Agents**, and the audit log records it as posted by that admin.
- The footer links to Status, with a dot beside the link while something is wrong. A footer
  you've edited gets the link as a draft to publish.
- Try it: open /status, then post an incident in Admin → Status and open /status again.
### The community emails, reports and moderation queue (PRD 102, part A2) · New
- **Notifications** in the community (the gear by the search, or the link under the bell) lets
  each member choose a digest of the most active posts, every day, every week or never; emails
  for mentions and replies; and, for each space, whether they hear about new posts, only
  replies and mentions, or nothing, in the bell and by email apart. Members' home has the
  digest choice too.
- Every community email has a link that turns that kind of email off in one click, with no
  sign-in. Emails go out through the newsletter's sending, so nothing is sent until it's set up,
  and an address that bounced or was marked as spam gets none.
- Members can **Report** a post or reply, with a reason and a note. Moderators see reports in a
  **Moderation** queue, grouped per post, never with who reported it, and can leave the post
  up, hide it or delete it. The people who reported it hear what happened in the bell. A report
  nobody acts on goes to every admin, by email too, after 24 hours (you choose how long), and at
  once in a space with no moderator.
- In Admin → Community: **slow mode** per space, **Hold new members' first post** for a
  moderator to approve, **mutes** for 1 to 30 days or until lifted, and **bans** from the whole
  community, all in the audit log. Agents can draft posts for an admin to publish as their own.
- **Admin → Analytics → Community** shows active members, posts and replies each week, how many
  new members join in during their first week, and whether customers whose members take part
  stay and pay more.
- A thread shows new replies while you read it, and the feed tells you when there's new
  activity.
- The community now has its own feature page, docs page and place in the Features menu.
- Try it: open the community, choose the gear, then report a post as one member and open
  Moderation as an admin.

### Pin notes on app screens and on the Map, clear resolved ones, and get a daily notes email (PRD 111, part B) · New
- An app screen's map in **Admin → Design** now has **Screen and notes**: the screen as you see
  it, at a phone's, a tablet's or a desktop's width, with its notes beside it. On your own
  machine, **Annotate** pins a note on the part you click, as on a component; anywhere, your team
  can read, reply and resolve.
- **Annotate** on the Map, or the `A` key, pins a note on a component's or a screen's card where
  you click. Open notes show as pins on their cards and move with them; click one to answer it
  in that component's view.
- **Clear resolved** in the Notes tab tidies away the resolved notes. Nothing is deleted.
- Once a day, after 08:00 UTC, each admin gets one email listing the mentions they haven't read
  and the notes ready to review, with links. A quiet day sends nothing.
- Notes on a screen stay with your team: **Fix with agent** is for components, and your agent can
  still read a screen's notes.
- Try it: open the Map, press `A`, and click the Button's card.

### Checkout says which currency it charges · Improved
- The cart and checkout's order summary now end with the currency you're charged in, by its
  code: "Charged in GBP (£)." A "$" alone could be US, Canadian or Australian dollars.
- While billing is on, Billing says what currency plan prices are in, under the plans.
- **Admin → Store → Settings** warns when your shop sells in a different currency from your
  plans, so you know the site shows two currencies. Choose the plans' currency to show one.

### Sell a page on its own, or open a lock with any store purchase (PRD 94, part C) · New
- **Bought a product** is a new rule for members-only content: pick up to 20 of your store's
  products, and anyone who bought one of them gets in, whatever plan they're on. It works on
  pages, folders, Locked sections and answers.
- Its paywall lists each product that's on sale with its price and a **Buy** button. Buy puts it
  in the basket and goes to checkout, and once it's paid the order's page has a link back to the
  page they were reading.
- **Pay to unlock** sells one page by itself. In the page's Access settings, choose **Pay to
  unlock** and set a price, and the page is on sale at once. Its paywall offers "This page" with
  its price. Buying needs an account, each account buys it once, and **Account → Orders** links
  to the page. The Access settings show how many people bought it.
- The page's own product shows in **Admin → Store** as a **Page**, linked to the page, and never
  appears in your shop, its search, your product feeds or bundles.
- A full refund, a cancelled order or a line taken back locks the page again. A guest's purchase
  counts once they sign up with the same email address and confirm it.
- Choosing another rule takes the page off sale; its buyers' orders stay, and selling it again
  reuses the same product at the new price. A page's product can't be deleted in Admin → Store,
  since its buyers own the page through it.
- Try it: open a page's Page settings, choose Access, pick **Pay to unlock**, set a price and
  save, then open the page in a private window.

### Compare the starter with the platforms you know (PRD 115) · New
- **/compare** lists a comparison with each of ten platforms, grouped as creators (Kajabi,
  Skool, Substack, Circle, Ghost), sites (Webflow, Framer, WordPress), commerce (Shopify) and
  builders (Lovable), beside building it yourself and the alternatives. The footer has a
  Compare column that links each one.
- Each page puts the two names face to face with a one-line answer, then shows what you rent
  on the platform against what you own here, the features that answer it, and the two side by
  side row by row. Every platform wins at least three rows, and each page says who should pick
  the other one.
- Where you'd sell through the platform, a cost chart with a sales slider shows what each
  costs a month as you grow, cheapest first, and says the yearly difference in words. Our bar
  counts $20 a month of hosting on Railway and Stripe's fees; only email is left out. The
  formula, every input and the dated sources sit under the chart.
- An example Claude Code session plays in a terminal window, with the line that connects your
  agent to the site's own tools. Then come the steps to move over and straight answers,
  including how you take the starter's new features when you want them.
- Every claim about a platform links its source and the date it was read. Names are plain
  text, never logos.
- Try it: open /compare, pick Kajabi and move the slider.

### The home page says what the starter is · Improved
- The home hero now reads "The platform you own, down to the code". Under it, one line says
  the site, newsletter, store, courses and community are one best-practice codebase: you
  extend it with Claude Code, take new features into it when you want them, and run it from
  the editor. The page's title and description say the same.
- A site that has never edited its home page gets the new hero with the next site update. On
  a home page you've edited, the new words wait as a draft, and only if you kept the hero the
  template gave you.
- Try it: open the home page.

### See your agent's code variants beside the component, and apply one (PRD 109, part B) · New
- A UI kit, site block or feature component's view in **Admin → Design** now shows the variants
  your agent writes for it, as files beside the component: Current, then each variant, drawn
  live at the width and state in view, with the agent's one-line reason for it. On your own
  machine a variant shows a moment after the agent writes it, with no restart.
- Click a variant's name to see it in every state and at every width, in place of the
  component. **Back to Current** puts it back.
- **Apply** asks your agent to make that variant the component and remove the others, on its
  branch. **Discard** asks it to delete one when it next picks the task up, and **Keep** takes
  that back. A finished task stays finished either way.
- A part such as a card's header shows its variants drawn inside the card, and each
  component in a shared file lists only its own.
- **Try a new feature** in Design → Explore now has your agent write a new component with its
  own workshop page, and the task links to it there once it's in your build.
- Try it: ask your agent for three alternatives of the Button from its view's Explore tab, then
  watch them appear above its frames.

### Publish from a component's variants row can take draft variants and forms live · Improved
- Publish in a reusable component's variants row lists its draft variants, to tick any that
  should go live too, and the draft forms it shows, which go live with it unless you untick
  them, as Publish in the component editor does. Publish stays available while a draft variant
  is waiting, and only publishes once there's something new to put live.

### Asking for many design tasks at once never passes the limit · Fixed
- Two asks for your agent sent at the same moment could both take the last of the 50 open
  places. They're now counted one at a time, and so is asking again for a closed task.

### Images in answers load at the right size, and uploads lose hidden details (PRD 75) · Improved
- Library images in an answer, an Article and a product's or category's description now load at
  the size the reader's screen needs, keep their space while they arrive, show a blurred
  preview first and use the library's alt text when the image has none.
- Previewing a draft A/B test's variant on the live site now shows its library images as
  visitors will see them, at their proper sizes.
- An uploaded SVG drops its comments and hidden author details, and an uploaded MP4 drops its
  location, device and other tags, so they aren't published with the file. PDFs and WebM videos
  still keep theirs: clear them before uploading if that matters.
- Old copies of replaced files that were left behind when the server restarted are now cleared
  from storage on their own after a day.
- Try it: in Admin → Answers, add a library image to an answer's text, publish it, and open the
  answer: the image comes in sharp on a phone and on a wide screen.

### MCP analytics starts with sample agent activity, and today reads as so far (PRD 113, part A2) · Improved
- **Admin → Agents → Analytics** now opens with a month of sample agent activity, so you can see
  how the board reads before your own agents call: sessions in Claude Code, Cursor, VS Code and
  ChatGPT by three sample teammates and a few visitors, with the errors, slow calls and missing
  tools real use has. New calls arrive every hour, so the board stays a month deep.
- A note above the board says how many of the calls in view are samples. They count like any
  call, as sample orders do in the store, and they never go to PostHog or tick off Setup's
  **Connect an agent** step. **Remove sample activity** deletes them all and stops new ones;
  your agents' own calls stay. Once removed, they don't come back with a site update.
- The read-only demo account sees the same board, without the button.
- The day (or, over 24 hours, the hour) still under way is drawn dashed on the chart and on each
  sparkline, and its tooltip says "so far", so a day half over no longer looks like a fall.
- Changes over 24 hours and 7 days now compare with the same hours a day or a week before, so
  today so far meets the same part of a day, on the same weekdays. A note under the figures
  says so.
- Try it: open Admin → Agents → Analytics, hover the last day on the chart, then open a session
  by Priya in Claude Code.

### Site blocks' pictures in Admin → Design show what's in them · Fixed
- Some site blocks' cards in Components, such as Intro statement, Services grid and Contact,
  showed an empty white picture: the parts that fade in as you scroll had not appeared when the
  picture was taken. Each card now shows the block as it looks once everything has appeared.
- Try it: open Admin → Design, pick Site blocks and search for "Services".

### Admin → Design draws much faster and pans smoothly · Improved
- Components fills its canvas about three times as fast the first time, and in about a second
  after that: each card shows a picture of the component's live default state, taken once and
  kept in your browser until the next update to the app or a change to your site's styles.
- The Map draws its pages in about a fifth of the time, and panning it no longer stutters: site
  pages and their blocks draw in the page itself, and nothing new starts drawing until you stop
  panning or zooming.
- Pages' list and grid, and a page's map, draw their page previews the same way, and use far
  less memory.
- Clicking a card or a preview still opens it for editing. A component that can't be pictured
  draws live, as before.
- Double-clicking a Map card right after changing the search opens it, rather than taking you
  back to Design.
- Try it: open Admin → Design, then switch between Components, Pages and Map, and pan the Map.

### The cookie banner no longer draws a white strip across the page · Fixed
- On a laptop or desktop, a first visit showed a white band along the bottom of the window,
  over the page, beside the cookie card. Now only the card shows, and the page around it stays
  in view. Pop-ups, search and the basket's drawer are kept clear of the same thing.

### The site's own features sit where they should (PRD 106) · Fixed
- A **Built with** mark inside a card, like the one under a guide's launch checklist, no longer
  rides up over the button above it. Only a mark between sections gets a band of its own.
- The **What's new** bar opens over the room the page keeps for it even while the cookie banner
  is asking, instead of leaving an empty strip above the header until you answer. Other
  pop-ups still wait for your answer.
- On screens narrower than a laptop, the **Feature spotting** bar rises above the cookie
  banner's card while it asks, so you can reach both.
- Try it: open a guide in a private window, or add `?spot=1` to any page.

### Send your design changes for review, then publish them in one go (PRD 112, part A) · New
- A **Ship** button at the top right of Admin → Design counts what you've changed since you last
  shipped: reusable components, the site's colours and type, and pages whose drafts differ from
  what's live.
- **Submit for review** lists those changes, draws any of them before and after, and makes a
  **review board** with your title and brief. The notes you've resolved and the code your agent
  wrote come along.
- A board shows each change's live version beside its draft, or under a slider, at phone,
  tablet and laptop widths. It takes screenshots of both as it opens and keeps them privately
  with the board. Click either side to open the full compare, or the editor.
- **Approve** covers exactly what's on the board. Change a draft afterwards and the board says
  **Changed since approval** until you update it and someone approves the new version.
  **Request changes** asks for a comment saying what should change.
- **Publish** puts every change on a board live through the usual publish, with its versions,
  history and audit log, and tells you if anything didn't go. You can publish straight from Ship
  too, and that's kept on the record as well.
- Design → **Reviews** lists every board with its first screenshot.
- The demo account can open boards but can't submit, approve or publish, and sees people's names
  as initials.
- Try it: change a component or a page's draft, open Admin → Design and choose Ship → Submit
  for review.

### The site runs its own features (PRD 106, part A1) · New
- The site template now shows the features working, set up the way you'd run them, rather than
  only describing them. Install site template adds them to a new site, and the next site update
  brings them to yours.
- A **What's new** bar across the top links to the changelog. It makes room so nothing jumps,
  scrolls away with the page, and stays gone once closed, after which pages load none of the
  overlays' code unless another overlay can still open.
- Each guide ends with the **launch checklist** as a content upgrade: leave an email and the
  download link arrives by email. The docs and answers end with **Was this helpful?**, whose
  follow-up is a choice rather than typed text. Both are in the page as it loads, so nothing
  jumps.
- Returning visitors who aren't signed in get one **Welcome back** slide-in, six seconds in and
  never on a phone, that opens the demo tour where they left it. It's the only pop-up that
  opens by itself, and it's gone once closed or followed. The What's new bar doesn't hold it
  back.
- **Get started** in the header now asks "What are you building?" in two steps and takes each
  answer to the page that fits, with Create your account beside it.
- A **members' guide**, chapter 2 of Fit for Business, opens to anyone and is free to finish
  with an email, or as one of the month's free reads.
- The home page shows the shop's **four newest products** (none, and nothing of the shop, while
  it has none) and the **sample course** with its free lesson one click away. The header has **Shop** and **Courses**, and a
  Community link that appears once the community is live.
- Nothing is made up: no counts, testimonials or countdowns. Every overlay can be closed, waits
  while the cookie banner asks, and keeps still for visitors who ask for reduced motion.
- If you've edited, moved or deleted any of these, the update leaves your version as it is and
  says so in its report. One whose form you deleted, or whose form's address another form has,
  is left out rather than shown with an empty form, and a page of your own at one of their
  addresses (your own /get-started) is left as it is. The forms they add are in the audit log
  as whoever installed them.

### What's built in? and Built with (PRD 106, part A1) · New
- Turn on **What's built in?** in the footer to outline every feature running on the page; the
  Features menu gets the same switch. Off in the footer, there's no switch anywhere. Each outline's name links to that feature's page, and a bar at the foot
  counts them, lists them and turns it off. Nothing on the page moves.
- It's in the address (`?spot=1`), so you can share a page with it on. Escape turns it off. On a
  phone the outlines show without names, and the list opens as a sheet.
- The new **Built with** block (Insert → Sections) is a quiet "Built with Overlays →" line that
  links to the feature's page. It shows nothing for a feature that isn't live.
- An Article with **Title and lead** off carries on from the one above it, for the part of a
  guide that's for members.

### Try it here, and one click into the demo (PRD 106, part A1) · New
- Feature pages have a **Try it here** button that runs the feature in place: open a live
  overlay, fill in a form, see Fit for Business in the shop, read the members' guide or start
  the free lesson.
- The form you try is a **sandbox**: its answers stay in its own inbox and never reach your
  audience, webhooks or hooks, or count as a conversion. The form's Connect tab says so.
- A form can **keep only its answers** (Settings): no account, email, campaign, device or
  country with them, just what it asked and the page it was sent from. A sandbox always does,
  and so do the showcases' forms.
- **Try it** for an admin screen now opens the read-only demo at that screen without typing a
  password. An admin already signed in goes there as themselves; anyone else signed in is asked
  first. In the demo the public site still works as it does for a visitor (the newsletter, a
  members' read, Add to basket), and only admin changes are refused. The demo's sessions keep
  no visitor's IP address or device. Search engines don't follow these links.
- Forms can send visitors to a page by their answers: Settings → After sending → **By their
  answer**. The first match wins, and with none the form does what After sending says.
- In place overlays now show on the docs and answers too, after the text, when a page condition
  names them, like "in /docs". One set for every page stays on your pages.

### A top banner that makes room no longer moves or slows the page as it opens · Fixed
- A top banner set to make room and scroll away with the page now keeps its room from the first
  paint, like one that stays. Before, its room was empty, so the header jumped down as it opened.
- A page with a top banner that makes room no longer redoes its whole layout as it loads and as
  the banner opens: on a phone that was about 100 ms of extra work before the page answered.

### Grow your newsletter: welcome emails, referrals, subject tests and revenue per post (PRD 100, part B) · New
- **Welcome emails.** Admin → Newsletter → Grow holds up to three emails that go after someone
  confirms (straight away or a few days later) and three more for members who upgrade to a paid
  plan. Write them in the same editor as posts, send yourself a test, and see how many went,
  how many are waiting, and who clicked, opened or unsubscribed, as counts. They follow the
  same sending rules as posts: your domain's checks, warm-up, suppressions and one-click
  unsubscribe. While sending isn't set up, Grow says so and nothing piles up.
- **Referrals.** Turn them on and every email gets a "Refer a friend" link. It opens the reader's
  own page with their referral link, how many friends have confirmed, and the milestones
  they've reached. You choose the milestones and what each unlocks: a download, a course, a
  promotion code you made in Stripe (like a month of Pro), or a thank-you.
- Only friends who confirm their email count. Signing yourself up, under any spelling of your
  own address, doesn't count, and throwaway inboxes are refused. Each reward is given once and
  recorded in the audit log. Referrals are separate from affiliates and never earn commission.
- **Subject line tests.** Give a post a second subject and choose how much of your list to test
  on and how long to wait. Each subject goes to half the sample, and the one more readers click
  goes to everyone else. The post's results show both subjects and the winner.
- **Revenue per post.** Each post's results now show what its readers went on to do: visits from
  the email, sign-ups, first paid plans, store orders and the revenue. Admin → Analytics →
  Newsletter compares every post and welcome email, by last or first touch.
- **"Sent by a friend" overlay.** A new starter in Admin → Overlays → New greets visitors who
  arrive on a subscriber's referral link and signs them up. When they confirm, it counts for
  their friend. Signups through your other forms and overlays count for the friend too.
- The demo login sees Grow and the revenue report as counts, with coupon codes hidden.
- Try it: open Admin → Newsletter → Grow, write the first welcome email, and add a milestone at
  three referrals.

### Member profiles and a page for each member (PRD 101, part A2) · New
- Members' home has a **Profile** section. Members add a photo, a display name, a handle, a
  short bio, where they are and up to five links, and choose who sees it: other members (the
  default), anyone, or no one.
- Each member gets a page at `/members/<handle>` in your site's look, with their photo, name,
  bio and links. Search engines are told not to index it. Visitors who may not see it get a
  "No profile here" page you can reword in the editor, with Sign in and Create an account.
- A handle is theirs alone and can change once a month. The old address keeps working, and
  nobody else can take it.
- Photos are cropped to a square, without hidden details such as where they were taken. They're
  kept private: a public profile's photo shows to anyone, but its link opens nothing else.
- Community posts show the author's profile name, photo and a link to their page, as their
  profile allows. A hidden profile shows the name only.
- In Admin → Users, a user's panel shows their profile. Admins can change it, take the photo
  off or reset it, and each change goes in the audit log.
- The demo login sees real members' profiles the way it sees everyone else: names by their
  initials, without their handle, bio, location, links or photo. It can't open their
  members-only pages, and the media library leaves their photos out.
- Try it: open members' home, fill in Profile, choose Public and press **View your page**.

### Component thumbnails show the finished design · Fixed
- In the editor's Insert tab, the Stat card's thumbnail read 0% or a figure partway through
  counting, depending on where the list was scrolled. Thumbnails now show every component as it
  ends: figures at their value, headings filled, and anything that slides, fades or scrolls in
  already in place.
- The same goes for a component's version history, components used on a page while you edit it,
  and the overlay cards in Admin → Overlays. Your published pages animate as before.
- Try it: open a page in the editor, open Insert, scroll to Components and look at the Stat card.

### Figures that count up read right before they move · Fixed
- Stats that count up, like the about page's "Counted in the code", now carry their real figure
  in the page itself. Search engines, link previews and anyone without JavaScript read 20%, not
  0%.
- A figure further down the page still counts up from zero when you scroll to it. One already on
  screen when the page opens shows its figure straight away.
- Try it: open /about and scroll to "Counted in the code".

### Dragging a block from Insert drags the block you pressed · Fixed
- The editor's Insert tab lists its blocks once your site's components have loaded. Before, the
  blocks showed straight away and jumped down when the components arrived, so a press on Text
  at that moment could drag or add whichever block slid under your pointer instead.
- Try it: open a page in the editor, open Insert and drag Text onto the canvas.

### Two sample components to start from (PRD 78, part A2) · Improved
- Insert → Components now starts with two published components: a Feature card (Default and
  Highlighted, with icon, colour, title, text and link props) and a Stat card (Default, Mint,
  Rose, Lemon and Dark, with value and text props).
- The about page's feature cards and stats are made of them, and look exactly as before. Click
  one in the page editor and choose Edit component to see its variants and props on its own
  canvas. The read-only demo shows them too.
- They come once, with the next site update. One you've edited stays as you left it, and one you
  delete doesn't come back. If you've changed one, a later update to the about page draws its
  cards as the template has them, not from your version.
- If you use one on your own pages, a later update changes it only when everything your copies
  set still fits, and the update names those pages. Otherwise it stays as it is.

### The demo login no longer shows real people's details (PRD 114, part A) · Improved
- Anyone can use the demo login on the sign-in page, so it now shows your real people masked
  everywhere: an email reads `j•••@e•••.com`, a name its initials, and what someone wrote
  "Hidden in the demo". Addresses, phone numbers, IP addresses and browsers aren't shown.
- That covers users, organisations, subscribers, enquiries, form answers, orders, students
  (imported ones too), affiliates and payouts, the community, page comments, notes on components
  and the design tasks made from them, who asked for a design task, the audit log, alerts, webhook
  deliveries, automation and hook runs, the agent log and proposals, Agents → Analytics (who
  called, what their agent sent and got back, and the names agents gave themselves), and the agent
  tools and MCP server the demo account can use.
- Counts, dates, statuses and amounts stay, so every screen still reads as real, and the demo's
  own sample people read in full.
- That includes what the audit log keeps about a change (a ban reason, a note, a token's or a
  workspace's name), members and invitations in a workspace the demo account belongs to, and
  pictures and avatars members uploaded, which the media library leaves out for it.
- A search or filter from the demo account only finds sample people, so typing someone's address
  confirms nothing. Its buttons for exports of people (subscribers, form answers, affiliates, an
  audit log) are off, and say why when you point at them, and form files and payout details
  answer "This account is read-only". Exports with no one in them, like the glossary and an
  overlay's results, still download.
- Opening a new form answer from the demo account no longer marks it read, and its list of
  signed-in devices shows only its own.
- A note's part and state only take the names the app gives them ("Menu item", `hover`), since
  everyone who can see the note reads them, the demo account too.
- You and your other admins see everything as before.

### Pin notes on any component and send them to your agent (PRD 111, part A) · New
- Press **Annotate** (or A) in a component's view in Admin → Design, click any part of it and
  type a note. The pin snaps to the button, card or heading you clicked and names it, and
  remembers the width, state and theme you were looking at.
- The **Notes** tab groups notes by the part they're on, says which ones are on screen, and
  shows how many are open and resolved. Filter by yours, open, waiting for your agent or ready
  to review. Reply, mention someone, or resolve a note there.
- **Fix with agent** sends a note to your own coding agent as a design task, with your words
  and where it's pinned. Tick a few and **Fix all with agent** sends them at once.
- Each note follows its task: waiting for your agent, in progress, then ready to review.
  **Ready to review** opens a side-by-side compare of what your agent made against the
  current version. Your agent can reply and mark a note fixed, but only you resolve it.
- Compare now shows a reusable component's variants against Current, or against each other.
- A new inbox in the admin header counts requests waiting for your agent, notes ready to
  review and mentions you haven't read, and links to each.
- On a phone, you pin with a tap, type in a sheet at the bottom of the screen, and every pin
  is big enough for your thumb.
- Try it: open a component in Admin → Design, press A, click its button and pin a note.

### Your glossary in every language, imported from your old site, and on your partners' sites (PRD 96, part B) · New
- A term's editor in Admin → Glossary ends with a **Languages** panel, one row per language your
  site offers. **Translate** opens a full-window editor with the original above each field and
  a preview of the page in that language. It saves as you type, and **Publish** puts it at
  `/fr/glossary/<term>`. `/fr/glossary` lists every term you've translated into French.
- On a translated page, mentions of other terms link to their translations, and related terms,
  the previous and next terms and related answers stay in that language. Translated answers,
  docs and pages link terms in their language too.
- Search engines are told about each language a term is in, and the sitemap and llms files list
  every translation. A row says **Original changed** when you edit the original after
  translating it, until you choose **Mark as up to date**.
- Each name belongs to one term per language, so two French translations can't share a name.
  Agents can read a term and save a translation as a draft for you to publish.
- **Admin → Glossary → Import** brings terms over from a CSV, or a Framer or Webflow CMS
  export. Before anything is saved, the preview shows every row as Add, Update, Unchanged or
  Skip, and why it's skipped. Rich text comes over as formatted text, new terms arrive as drafts
  unless you tick **Publish new terms**, and importing the same file again changes nothing. A
  file can be up to 2 MB and 2,000 terms.
- **Export CSV** downloads every term in the same columns, ready to edit and import back.
- The **Term of the day** block shows one term a day as a card that leads to its page. Everyone
  sees the same term that day, the day turns at midnight in your site's time zone, and every
  term takes its turn before any repeats.
- **Embed** in a term's editor gives partners a snippet that shows its definition card on their
  site, linking back to you. It's an `<iframe>` with no script, so nothing of yours runs on
  their page and nothing of theirs can reach your site. Only published terms can be embedded,
  and only that card can be shown inside another site.
- Try it: in Admin → Site settings → Languages add French, open a term in Admin → Glossary,
  choose Translate under Languages, then Publish and open `/fr/glossary`.

### Renaming a page no longer lets you save over someone else's edit · Fixed
- If an agent or another tab saved the page while you had it open, changing its title, address,
  description, sharing or custom code now says the page changed elsewhere and offers Reload, as
  editing the canvas already did. Before, it saved, and your next canvas edit could replace
  theirs without a warning.
- Try it: open a page in the editor and change its title in the right panel.

### Ask your agent for variants of any component (PRD 109, part A) · New
- Every component's view in Admin → Design has an **Explore** tab. Ask your own coding agent,
  such as Claude Code, to generate alternatives (3 by default, up to 6), polish it, match a
  screenshot or a Figma frame, show all its states, or try a new feature. Add your own words and
  an image to any of them. Screenshots of what's in view go with it.
- Your agent does the work, not our server: it picks the request up over MCP, reads the
  component, its states, your tokens and styles, where it's used and the images in one go, and
  saves what it makes. The panel shows each request as it goes, from waiting to in progress to
  done, with any question it has for you.
- No agent connected yet? Explore shows the prompt to paste and the command that connects Claude
  Code, and the request waits for it.
- A reusable component's view now shows Current and each variant live, side by side, each with
  the agent's one-line reason for it. Click one to see it large. **Apply** makes it the main,
  **Edit** opens it in the component editor, and **Discard** drops it (with Undo).
- Nothing on your site changes until you publish. **Publish** names the live pages it updates,
  and **Versions** brings an earlier one back.
- **Design → Explore** shows every reusable component live, every request, and a form to ask
  for a new component. The tokens panel's **Ask your agent** opens Explore with your token
  changes ready to send, and a component on a page map has **Open in Explore**.
- Images you add are checked, kept privately and never published, and what an agent saves goes
  through the same checks as your own edits.
- Try it: open a component in Admin → Design, choose Explore, pick Generate alternatives and
  press Ask your agent.

### See the UI kit live on your site (PRD 108, part C2) · New
- A new **UI kit** page at /ui-kit shows every component the app is built from, drawn live by
  the app itself: buttons, forms, menus, dialogs, tables, charts, the app's chrome and the rest,
  in groups, each on a card of its own.
- Each card switches its component between its states (hover, focus, disabled, open, an error
  and more). Light and Dark switch every card's theme at once, without loading anything again.
- Cards draw as they come near the screen, a few at a time, so the page stays quick on a phone.
- The heading, the intro and the labels are yours to edit in the page editor. The components
  come from the code, so the page always shows the kit as it ships. The site patch adds the page
  to your site.
- For developers, `pnpm test:visual` screenshots every workshop state at each of its widths and
  fails on any pixel that changed from the committed baselines. `pnpm test:visual --update`
  writes them again.
- Try it: open /ui-kit, press Dark, then pick a state on the Button's card.

### Compare a test's variants, an agent's suggested edit, and share a compare with a link (PRD 110, part B) · New
- An A/B test's **More actions → Compare with control** opens its first variant over the control
  in Compare, on the slider, the overlay with Difference or side by side. Either side can be any
  of the test's variants, named as the test names them.
- **Compare variants** now has Compare's widths: 390, 768 or 1280 px, or type any width. Its new
  button opens the same pair in Compare. Links from before still open on the phone width.
- A suggested edit in the editor has a new compare button. It opens the page with the agent's
  changes applied over your draft, so you can see what accepting it would do before you do.
- **Share** in Compare makes a link to the two sides you're looking at, for someone who isn't
  signed in. It opens the same pair, mode and width, and they can switch modes and widths
  themselves. The link shows those two sides only, and changing its address can't show
  anything else. It expires when you choose, like a preview link.
- Your compare links are listed with your page's preview links in the editor's **Share**, marked
  Compare, and you can revoke them there. A revoked or expired link says so.
- A shared compare is never indexed by search engines, counts towards no test and isn't
  tracked. Members-only parts of the page stay locked.
- For developers, on their own machine: run `pnpm design:main` and a component's view in Design
  gets **Compare with main**, drawing the component as it is on `main` beside your branch's.
  It never reaches production.
- The read-only demo account can compare variants and suggested edits too, but can't make a share
  link.
- Try it: open an A/B test, choose **More actions → Compare with control**, press `2` for the
  slider, then **Share** and open the link in a private window.

### See what agents do with your MCP server (PRD 113, part A) · New
- **Admin → Agents → Analytics** shows which agents call your MCP server and how each tool holds
  up: calls, error rate, how slow the slowest calls are, sessions and callers, over the last 24
  hours, 7, 30 or 90 days, each against the same length of time before.
- **Tools** ranks every tool by calls, error rate or speed. Open one for its errors by type, its
  slowest calls, the agents that call it and the inputs they send. **Clients** lists each agent
  and version, and **Sessions** shows each agent's run of calls in order.
- Each agent is named from what it sends: Claude Code, Cursor, VS Code, ChatGPT, Codex and a
  dozen more. Anything else shows as "Other" with its own name, and nothing is guessed.
- Calls to tools that don't exist, or that the caller may not use, are now logged, so you can
  see what agents went looking for.
- Only the names of a call's inputs are kept. An admin can turn on keeping inputs and responses
  in full, up to 2 KB each and never for admin tools, with secrets (passwords, tokens, keys,
  one-time codes), emails, phone numbers, card numbers and IP addresses taken out. The setting
  lists exactly what's removed.
- Calls are kept 30 days; after that only daily counts remain, never who called. Deleting an
  account takes the person out of their calls.
- An admin's agent can ask for the same numbers with the new `get_mcp_usage` tool.
- With PostHog set up, the calls also go to PostHog's MCP analytics, in its own format. Your app
  file can change or drop each event first with `analytics.beforeSend`. Without a PostHog key,
  no MCP data leaves your server.
- The range, view, filter and whatever you have open are in the address, so a link opens the
  same view. It works on a phone too.
- New docs: MCP analytics, and what goes to PostHog in Hooks.
- Try it: connect Claude Code or Cursor to your MCP endpoint, ask it to call a tool or two, then
  open Admin → Agents → Analytics.

### See the whole product on one map (PRD 107, part C) · New
- **Admin → Design → Map** puts every site page, site block, app screen, layout, feature
  component and UI kit component on one canvas, in a column each. Solid lines show what renders
  what (a page's blocks, a screen's components) and dashed lines show what links to what (a
  page's buttons, menus and text, and the app's links between screens).
- Zoom in and the nodes draw live: a page's draft, an app screen as you'd see it, a component's
  default state. Zoomed out, each shows what it holds and where it lives in the code.
- Click a node to light up everything it's joined to and get its actions: open the page's map,
  edit it in the page editor, open the live page or the screen, open a component's view or all
  its states, or see where it's used. Double-click to open it.
- Show everything, just the site or just the app, pick which lines to draw, and search to find a
  node (Enter jumps to the first match). All of it is in the address, so a link opens the same
  view.
- Drag nodes where you want them. The Map remembers where you put them and where you left the
  view, in this browser, until **Reset layout**.
- On a phone the Map pans and pinches, and a selected node's actions sit along the bottom.
- Running the starter on your own machine, nodes whose files changed since `main` get a
  coloured border, and **Open in editor** opens the file at the right line. A live site never
  shows either.

## 2026-12-02

### Reusable components with variants and props (PRD 78) · New
- Make any layer a component: select a card, a button, a row of logos or a whole section and
  press ⌥⌘K (Alt+Ctrl+K on Windows), or right-click it and choose Create component. It looks
  exactly as it did, and it's in Insert → Components with a live thumbnail and the number of
  pages it's on, ready to drag onto any page.
- Edit it once and every copy follows. Edit component opens it on its own canvas; changes reach
  visitors when you publish it, and its Publish tells you how many live pages it updates. When
  you publish a page that uses a component with unpublished changes, you choose whether to
  publish the component too, and how many settings for layers you removed it drops. Scheduling
  a page asks the same, and does it when the page goes live. A preview link shows the page as
  publishing it with its components would.
- Variants such as Primary and Secondary: add, rename, duplicate, reorder and delete them from
  the bar over the component's canvas. Keep one as a draft and live pages show Default in its
  place until you publish it.
- Each copy picks its variant, sets the component's props (its text, image, link or colour) as
  plain fields, and can change any other setting of a layer inside. Those changes survive edits
  to the component.
- Detach (⌥⌘B) turns one copy back into plain layers. Detach all and delete does it on every
  page, drafts and live alike, and in split tests, audiences and templates, says how many copies
  and pages first, and is in Admin → Audit. Anyone with the page open is asked to reload, and an
  old version you restore later brings the layers back, never a blank space.
- Remove a layer from a component and ⌘Z: its props and its variants' changes come back too.
- Every publish of a component is kept with restore, and you see who else has it open, as with
  pages. Live pages get plain HTML, so nothing extra loads for visitors.
- Copy a component on one page and paste it on another: it stays a component. Pasted where the
  component can't go, it arrives as plain layers.
- Translations translate the words in a component's copies, in that language only. If an agent
  translates a page while you have its translation open, you're asked to reload rather than
  saving over or publishing its words.
- Agents can list and read your components, and place one, with a variant and its props, on a
  page they draft.
- Try it: in the page editor, select a card, press ⌥⌘K, name it, then Edit component, add a
  variant and publish.

### Sell your plan in a bundle, and a fair price for buyers who own part of it (PRD 93, part D2) · New
- A bundle can now include a plan. Pick **Add a plan** in its editor, then a term: **Months,
  prepaid** (1 to 36), which simply ends on its date, or **Starts the subscription**, where
  checkout bills the bundle together with the plan's first month and the plan renews until the
  buyer cancels.
- The plan goes to the buyer's workspace once Stripe confirms the payment, never before. Months
  bought back to back add up. Members' home shows "Pro prepaid until …" with its end date, and
  the order, receipt email and the admin's order list the plan.
- Refund a bundle in full, lose a chargeback on it, or cancel the order, and the plan comes back
  too: months end at once, and a subscription the bundle started is cancelled at Stripe straight
  away. If Stripe can't be reached, the order says to cancel it in Stripe.
- Turn on **Fair upgrade price** on a bundle and a signed-in buyer who already owns some of its
  downloads or courses pays the bundle's price less what they paid for them (after any discount
  code or refund), never below the floor you set. The bundle's page and cart show their price
  and why. Two bundles in one cart holding the same item take it off once.
- Bundles now go in your product feeds at their own price (not one that starts a subscription,
  since feeds take one-time prices only).
- **A/B test its page** on a bundle's editor starts a page test for that bundle's page only.
- Agents can add a plan and a fair upgrade price with `create_bundle`, and see them in
  `bundle_results`.
- Months that end early (a refund, a cancel or a lost chargeback) move any months bought after
  them up, so the workspace has no gap.
- Nobody pays twice: while prepaid months of a plan run, the workspace can't subscribe to that
  plan or a lower one ("Pro is prepaid until 2 Mar 2027"), from the billing page or a bundle.
  A higher plan is still on offer.
- A bundle that starts Team (or another per-seat plan) charges a seat per member, as the
  billing page does.
- A bundle with a plan needs the buyer signed in with a workspace they manage, and a plan's
  months can't go to a workspace that already has a subscription. A bundle that starts a
  subscription can't hold anything to post.
- Try it: Admin → Store → Products, open a bundle, choose **Add a plan**, set Months to 3, save,
  then buy it signed in and open your members' home.

### Bring your courses over from Kajabi or Teachable, and teach them in more languages (PRD 99, part C2) · New
- **Admin → Courses → Import** brings a course, or its students, over from Kajabi or Teachable.
  Choose the export file (or paste the lessons' video links, one per line) and press **Check**
  first: it says what importing would add, shows the first rows, and lists every row it can't
  use, by line and why. Nothing is written until you press **Import**.
- A course arrives as a draft with its modules, lessons, videos, text, lengths and free
  previews, ready to look over and publish. YouTube, Vimeo and Loom videos play in the lesson;
  other video links are kept in the lesson's text.
- Students arrive with an account, their place in the course and the lessons they'd finished.
  They get in by signing in with the same email address, and the course opens once that
  address is confirmed.
- Running the same file again adds only what's missing, so it's safe to import again after
  fixing a row.
- Nobody you import hears from you unless you tick **Invite them by email**. Then each gets one
  email saying their place moved, with a sign-in link. Unsubscribed and bounced addresses get
  nothing.
- A large student file carries on in the background while the report fills in, and earlier
  imports are listed on the page.
- A course's new **Translations** tab translates its page into your site's other languages:
  the title, summary, introduction, outcomes, questions and every module's and lesson's title,
  each beside the original. Save a draft, then publish it, and the course shows at
  `/fr/courses/<course>`. A field whose original changed since is marked.
- The player's buttons and labels (Mark complete, Next lesson, "3 of 9 lessons") and the course
  pages' come in the visitor's language too, set once for all your courses. A word you leave
  empty stays in English.
- Agents can read a course's text and save a translation draft for you to publish, and check an
  import file before you run it. Importing stays your step.
- The read-only demo account can look around both pages but can't import or save.
- Try it: Admin → Courses → Import, choose Teachable and A course, paste two YouTube links, add a
  title, then press Check.

### See your app's own components live in Design, not just the UI kit (PRD 108, part C1) · New
- **Admin → Design → Components** now shows 25 of the app's own building blocks next to the UI
  kit: the admin lists' toolbar, rows, pager, inspector and tiles; the media picker; the agent
  hand-off pieces; the answers hero and markdown; the store's tabs and money field; the email
  form; the cart link; and more. Each card draws the component live. Pick **Feature components**
  in the Kind menu to see only them.
- Click one to open it on its own, at 390, 768 and 1280 px, in every state it can be in (empty,
  searched, loading, selected, hover and so on), light or dark. Edit its text, numbers and
  switches in the Props panel and watch every frame change.
- An app screen's map now shows the feature components it uses as live cards too, beside its UI
  kit components.
- Everything draws from sample data, so opening a component never loads or changes anything real:
  the media picker shows a sample library and uploads nothing, and the email form never sends.
- Agents see them too: `get_design_map` lists them with how many files use each.
- Try it: open Admin → Design, set Kind to Feature components, and click **ListToolbar**. Pick
  the `searched` state, then type a new title in Props.

### Compare a page's draft with what's live, side by side, as a slider or as an overlay (PRD 110, part A) · New
- A new **Compare** button in the page editor's top bar shows your draft beside the page visitors
  see now. Both are the real page, drawn live at the same width, so you can scroll, hover and
  watch animations. Side by side, they scroll together.
- **Slider** lays the draft over the live page with a handle you drag, or move with the arrow
  keys, to wipe between them. **Overlay** puts one over the other at the opacity you pick.
  **Difference** turns everything that didn't change black, so only your changes show.
- Pick 390, 768 or 1280 px, or type any width. Switch to dark when your site has a dark mode.
  Either side can be the draft, the live page or any saved version, and one button swaps them.
- In a page's **History**, Compare opens the version you picked against the draft, the live page
  or another version.
- Keys: `1`, `2` and `3` switch modes, `[` and `]` change the width, and `D` turns Difference on
  and off.
- What you're looking at stays in the address, so a reload or a shared link opens the same
  pair, mode, width and slider position, for anyone else who can edit pages. The read-only demo
  account can look too.
- On a phone it opens on the slider at 390 px, with the handle near the bottom of the screen in
  reach of your thumb.
- Try it: open a published page in the editor, change a heading, press Compare, then press `3`
  and `D`. Only the heading you changed stays lit.

### See every page live, with its components attached (PRD 107, part B) · New
- **Admin → Design → Pages** is now your pages table, with its folders, search and states, and a
  small live preview of every page's draft on each row, so unpublished changes show. Switch to
  **Grid** to see every page as a large live preview, grouped by folder. Your app's own screens
  follow as App screens, drawn as you see them when signed in.
- Admin → Pages has the same List and Grid switch, with live previews in Grid. The layout and the
  folder you're looking at are part of the address.
- Click a page to see its map: the live page on the left, and every block it places as a live
  card on the right, drawn with the content this page gives it and joined to the page by a line.
  A block inside another branches off it. The Explorer beside the map lists the same tree and
  stays in step with what you select: pick a block there, or share a link to it, and the map
  moves until its card is in view.
- Select a card to edit that block in the page editor (it opens with the block selected), open
  the component on its own, see all its states, or find every page and screen that uses it.
  Double-click a card to open the component.
- Drag cards where you want them. The map remembers, in this browser, until you reset it.
- The cards in Components now draw live at the zoom Components opens at. Every preview and card
  you can see draws, however large your screen; they load a few at a time, so a long list stays
  quick. One that takes too long to draw says so instead of loading forever.
- On a phone, the map pans and pinches inside the screen, the Explorer opens as a sheet and a
  card's actions sit along the bottom. Grid draws the previews full width.
- Admins and the read-only demo account can open it. Members are refused.
- Try it: Admin → Design → Pages, click Pricing, then select a card and choose Edit in page
  editor.

### Tweak any component's props and the site's colours live, beside it (PRD 108, part B) · New
- A component's page in **Admin → Design** now has an inspector beside it. **Props** changes the
  state you're looking at, and every width shows the change at once. A site block gets the same
  fields as in the page editor. A UI kit component gets a form: text, numbers, switches, a menu
  for its fixed choices, and JSON for the rest.
- **Tokens** lists every design token in the app's styles, grouped, with a colour picker for
  colours and a number for sizes. Change one and every frame updates at once.
- For a site block, Tokens also shows your site's colours. **Save** puts them in the site's draft
  styles, ready to publish from the page editor's Styles tab. The read-only demo account can try
  colours but can't save them.
- The app's own tokens live in code, so instead of Save there's **Copy as CSS**. It copies only
  the lines you changed, ready to paste.
- Your edits stay in the address until you press Reset, so a reload or a shared link shows them.
  Nothing else is saved, and no page changes.
- On a phone, the inspector opens as a sheet from the Props and Tokens buttons.
- When you run the starter on your own computer, **Source** shows the component's code,
  read-only, at the line where it starts. It's never there on a live site.
- Try it: Admin → Design → Components, click Button, open Tokens, search "tint" and pick a new
  colour. Every Button changes with it.

### Format words on the page itself, write articles in place, and play library videos in answers (PRD 97, part B) · New
- Select words in a Text block on the canvas and make them bold, italic, code or a link from the
  small bar over them, or with ⌘B, ⌘I, ⌘E and ⌘K. The block stays exactly where it is while you
  type, and the published page shows the same formatting in its first HTML. Text you wrote before
  shows as typed, asterisks and all, until you format it.
- Double-click an Article's body on the canvas to write in it in place, in the page's own type.
  Each pause is one undo step, and typing stays instant even in a 58,000-character article.
- An author's bio, a topic's description, a form's Paragraph and step intro, and a form's
  auto-reply now take bold, italic, links and lists, from the field's own toolbar (Alt+F10 gets
  there from the keyboard). Their limits count the words you see, not the formatting. The
  auto-reply is sent as a formatted email as well as plain text, with your visitor's answers
  filled in as words, and in link addresses too.
- Play a video from your media library in an answer or an article: type `/video` and pick it.
  It plays as your docs' videos do, and the media library counts it as used.
- Writing checks under an answer and an article count the words and minutes, and point out a
  heading that skips a level, an image without alt text, a link to a page that isn't published
  and a paragraph that runs long. Click one to go to it.
- A link to a `javascript:` address is now refused wherever a page is saved or copied, by you or
  by an agent: pages, templates, translations, overlays, tests and forms' screens. Closing a store
  category with unsaved changes asks first.
- ⌘S saves the page while you're typing in it, instead of opening the browser's Save dialog.
- Try it: open a page in the editor, double-click a Text block, select a word and press ⌘B.

### The community's search and post fields look right again · Fixed
- The search icon no longer sits on top of what you type in the community's search, and the
  title, link and space fields in a new post have their borders back.
- Try it: open `/community` and search.

### The community starts with sample spaces and a welcome post (PRD 102, part A1 follow-up) · Improved
- A community with no spaces now gets three to start with: Announcements, where only you and
  your moderators post and members reply, Introductions and Questions. Everyone signed in can
  read them.
- Announcements opens with a pinned welcome post that explains the spaces, and Introductions and
  Questions each have a starter thread. They're posted by your site's first admin, who can edit
  them like any of their own posts. No replies, reactions or members are made up.
- They come once, with the next site update. If your community already has spaces, or you've
  added or deleted any in Admin → Community, it's left as it is, and spaces you remove don't
  come back.
- Rename them, change who reads them or put them in groups in Admin → Community, as with any
  space. A space with a post in it can't be deleted, so move the post to another space first,
  or lock the space to admins.
- Try it: open `/community` and read the welcome post in Announcements.

### Sell a course in the store (PRD 99, part C1) · New
- On a course's Access tab in Admin → Courses, turn on **Sold in the store** and give it a price.
  The course gets a store product of kind Course, with a link each way between Admin → Courses
  and Admin → Store. The price lives on that product only, so changing it in either place
  changes it everywhere.
- The course page shows **Buy** next to the plans that include it, and the product page shows
  Add to cart. Someone who already has the course, through a plan, a bundle, an earlier order
  or an admin adding them, sees "You're enrolled" and **Continue** instead.
- A course goes on an account, so buyers sign in before checking out, as with bundles. It goes
  in the cart once, and only while the course is published. Checkout won't charge someone for a
  course they already have from an earlier order or an enrolment, or for one that's in the cart
  both on its own and in a bundle. A plan doesn't count as having it, since a plan can end.
- A course can't be sold for £0: to give it away, tick Free with an account on its Access tab.
- Paying opens the course straight away, once, however often Stripe sends the payment. The
  order shows in Account → Orders with a link to the course.
- A full refund closes the course again, but only what that order opened: a plan, a bundle or
  another order still opens it, and progress is kept. A partial refund keeps it open unless you
  tick the course in the refund dialog.
- Bundles can include the course, and their "bought separately" price counts it.
- Affiliates earn on a course bought alone, at their usual rate: from the buyer they referred at
  sign-up, or else from the link the buyer came through, which also earns when the sign-up's
  affiliate is suspended or past its commission months. Only the course's share of the order
  earns, less tax, and bundles earn nothing. Refunding something else in the order, or the
  shipping, leaves the commission alone; taking the course back reverses all of it. Admin →
  Affiliates → Commissions shows the order and links to the payment in Stripe.
- A course sale is checked for self-referral like a referral is, and flagged on its order.
  Reversing a flag reverses that buyer's unpaid course commissions with the affiliate, and their
  later course sales earn it nothing.
- Fixed: a store refund arriving at the same moment as Stripe's payment could be missed, leaving
  the order paid and its course open.
- The sample store now sells the sample course at 29.00. Sites that installed both before get it
  from the next site update, or as a draft if you've edited the course.
- Try it: in Admin → Courses open a course, go to Access, turn on Sold in the store, give it a
  price and press Put it on sale, then open the course's page as someone without access and
  press Buy.

### See any component on its own, at three widths, in all its states (PRD 108, part A) · New
- Click a card in **Admin → Design → Components** to open that component on its own page. It's
  drawn with the app's real styles at a phone's, a tablet's and a desktop's width side by side,
  or at one width. Drag the handle beside it, or type a number, for any width in between.
  Dialogs, menus and other pop-ups open at one width, each state drawn on its own. Pick All for
  three.
- Every state it can be in is drawn under its name: default, hover, focus, disabled, loading,
  empty and the rest, with hover and focus shown as if you were pointing at it. Click a state to
  see it alone.
- UI kit components switch between light and dark. Site blocks are drawn with your site's
  styles, from the block library's example and with no content at all, on the page background
  you pick, and in dark too if your site has dark mode turned on.
- The state, width, theme and background are part of the address, so a reload or a shared link
  opens the same view.
- Zoom Components in to 75% or more and the cards draw their components live as they come into
  view.
- Every UI kit component comes with its states, and the test suite fails and names the
  component when a new one doesn't have them. Site blocks need nothing extra.
- Admins and the read-only demo account can open it. Members are refused.
- Try it: Admin → Design → Components, click Button, then click "hover" and switch to Dark.

### A community for your members: spaces, posts, threads and moderators (PRD 102, part A1) · New
- Your members get a community at `/community`, in your site's design. It opens on a feed of
  recent posts from every space they can read, with the spaces beside it (in a drawer on a
  phone). You can move it to another address in Admin → Site settings → Community; pages can't
  then be made at that address or under it. Members' home links to it once a member can read a
  space.
- In Admin → Community, make spaces, group them and put them in order. A space is for
  discussion, for announcements (only you and your moderators post; members reply), or for the
  students of one of your courses. Choose who can read each one: everyone signed in, any paid
  plan, some plans or a feature, with the same rules as members-only pages. A space someone
  can't read still shows in their list, locked, and says what opens it. Its posts never reach
  them.
- Members post with the formatted text editor, with images and an optional link preview. They
  reply to a post and quote a reply, @mention people who can read the space, and react with
  👍 ❤️ 🎉 💡 😂. Anyone can see who reacted. Ask a question, and its author or a moderator marks
  one reply as the answer.
- Unread posts are marked, each space shows how many, and the feed says how many are new since
  your last visit. Search finds posts and replies in the spaces you can read.
- Edits are free for 15 minutes, then the post says "edited". Earlier versions are kept, for
  the author and moderators to read. A deleted post can be restored by a moderator for 30 days.
- A bell in your site's header tells members about replies to them, mentions, and reactions to
  their posts, grouped as "Ana and 4 others reacted to your post". It checks every minute and
  whenever they come back to the tab. To keep it calm, one member's mentions reach at most 40
  people in 10 minutes, and nobody hears about the same person more than once a minute.
- Name moderators in Admin → Community, for one space or for all of them (admins moderate
  every space already). They can hide, delete, restore, pin, close and move posts in their
  spaces, and nowhere else. Every action and every refusal is in the audit log.
- Every count is real, and nothing is invented: a new community's feed says there are no posts
  yet. The demo account can read the community but not post, reply or react.
- The site patch adds the Community page to your site. Design its heading and intro in the
  editor.
- Try it: in Admin → Community, add a space for everyone signed in, then open `/community` and
  start the first post.

### Members' home: each member's own page on your site (PRD 101, part A1) · New
- Members who sign in from your site now land on their own page at /home, in your site's look:
  where to pick up their course (the lesson and the minute in its video), their courses with
  progress and the ones their plan includes, their downloads with fresh links, their
  membership, their orders with receipts and tracking, and their newsletter choices. Each
  section shows only when it has something in it.
- Manage billing opens Stripe's portal and comes back to members' home. Cancel membership asks
  first, then opens Stripe's own cancel step. Members who haven't subscribed see the plans they
  can buy.
- Someone with nothing yet sees where to start: your free courses, the newsletter and your
  products. Someone signed out is asked to sign in and comes back to it.
- On a phone it reads like an app, with the big Continue card first.
- Design it once in Admin → Pages → Members' home with its own blocks. In Admin → Site settings
  → Members' home, change its address and choose where sign-ins from the site land: members'
  home, the app, or back on the page they came from. A sign-in from a locked lesson, a paywall
  or the cart still goes back there. Your admins and the demo account always open the app, and
  signing in from the app opens the app, as before.
- Sites made before today add the page with Install site template in Admin → Pages (or the
  site patch). Until it's published, sign-ins open the app and /home still shows your home page.
- Try it: sign in from your site's footer.

### An approved agent tool runs in the workspace it was asked from (PRD 105, part C1) · Fixed
- When one of your own agent tools waited for approval, an approved call ran in the first
  organisation the person who asked had joined, not the one they were working in when they
  asked. It now runs in the one they asked from, and if they've left it by the time an admin
  approves, it doesn't run: the proposal shows why, and the audit log records it.
- The audit log entry for an approved call now shows that organisation, and the address and
  browser the call was asked from.
- Try it: in Admin → Agents set one of your tools to Approval, have a member of two
  organisations call it from the second, approve it, and check its entry in the audit log.

### A page, a menu entry and a demo for every feature (PRD 104, part A) · New
- Every live feature has its own page at `/features/<name>`: what it promises, its demo clip,
  what it does, how it works with a Try it button, three features that go with it and the docs.
  That's 43 pages, the store, members-only content, courses, the newsletter, hooks and product
  feeds among them. Each is an ordinary page you can edit in place.
- The header's Product menu is now Features, and lists every feature by group: Build, Grow,
  Sell, Teach and community, and Run, with links to all features and to the demos. On a phone,
  each group folds open in the menu. A feature that ships joins the menu by itself.
- The home page has a band for each of the five groups, and every feature in it links to its
  page. `/features` covers the same five groups.
- `/demos` shows every feature's clip by group, with a filter you can link to
  (`/demos?group=sell`) and a full-screen player with sound. Each clip links to its feature's
  page. Until the clips are published it says they're on their way.
- New docs for courses, the store's docs now walk through the sample products, adding a product,
  options, categories and settings, and the formatted text docs play their clip.
- A feature's page and `/demos` describe their clips to search engines, and every feature page
  is in the sitemap and llms files.
- Fixed: in Admin → Overlays → New overlay, hovering a starter's card made its Use this button
  white on light grey. It now turns blue.
- Try it: open the Features menu at the top of the site and pick Store, then press Try it.

### See every page and component in Admin → Design (PRD 107, part A) · New
- **Admin → Design → Components** lays out every app route, site block and UI kit component on
  one canvas, in a column per kind. Each card shows its name, its kind and how often it's used,
  and hovering shows the file and line it's declared at.
- Filter by kind, or start typing to search names, code names and files. Cards that don't match
  hide as you type, and ⌘K jumps to the search.
- **Pages** draws one page with everything on it. Pick a site page, the header or footer, or an
  app route. A site page shows its state (published or draft, unpublished changes, scheduled,
  members only, password, in an experiment) and every block on it, nested like the editor's
  layers, with a button to edit it. A block used twice is drawn twice. An app route shows the
  routes it sits inside and the UI kit components it uses.
- The canvas zooms and pans like the page editor's: the zoom menu, ⌘+ and ⌘-, pinch, or drag
  the background. On a phone it pans inside the screen, and the page never scrolls sideways.
- The map is built from the code each time the app is built, so it's always current and needs no
  setup. It holds names, files and line numbers only, never the code itself.
- Admins can open it, and so can the read-only demo account. Members are refused.
- Agents can read the same map with `get_design_map`, to find a component by name, see where it's
  used and know which file to open before changing anything.
- Try it: open Admin → Design, type "pricing", then switch to Pages and pick Pricing.

### Bundles: sell products, downloads and courses together at one price (PRD 93, part D1) · New
- In Admin → Store, set a product's **Kind** to **Bundle** and choose what's included: whole
  products (the buyer picks the size or colour), one particular variant, digital downloads and
  courses, each with a quantity. Search as you type, fix a variant or leave it to the buyer, and
  the editor shows what the items would cost on their own and what buyers save. A bundle can't
  hold another bundle.
- A bundle has its own title, images, description, price and page. Its page lists what's
  included, with a picker for each item whose option the buyer chooses, and **If bought
  separately**, worked out from today's prices and shown only when it's more than the bundle's.
  It's in stock only while every physical item is, with as many left as the scarcest allows.
  Every other product's page offers **Get it in a bundle**, and a signed-in buyer sees which
  items they already have.
- The cart lets buyers pick or change a bundle's options and won't check out until they have.
  Stripe's form shows the bundle as one line with what's in it.
- Nothing is granted until Stripe confirms the payment. Then stock comes off each physical item,
  downloads appear in the order, and courses open on the buyer's account for good, so a bundle
  with a course asks them to sign in first. Account → Orders shows what each bundle granted.
- A refund in full or a cancel takes it all back: the course closes and download links stop.
  As with any order, stock goes back when you cancel. On a partial refund, pick what to take
  back in the refund dialog. A course
  the buyer has another way, such as through their plan, stays open, and taking something back
  twice changes nothing. Each is on the order's timeline and in the audit log.
- Analytics → Store shows how many paid orders had a bundle, their share and what bundles sold
  for. Agents can draft a bundle (off until you turn the tool on) and read how bundles sell; none
  can publish one, refund or grant anything.
- The sample store gains a bundle of the Fit for Business guide, The Pricing Playbook and the
  sample course. Sites that already have the samples get it from the next site patch, on sale
  if those samples are untouched and as a draft if you've changed any of them. Product feeds
  leave bundles out for now, and Meta's checkout and purchase events name the items in a
  bundle, as the feed lists them.

### Your own agent tools, in your code beside your hooks (PRD 105, part C1) · New
- Give the AI agents you connect tools of your own. Write one with `defineTool` in
  `apps/server/src/app/index.ts` and list it under `tools`: Claude or Cursor connected over MCP
  with a personal access token, and the browser's own agent with WebMCP, see it beside the
  app's tools and call it the same way.
- It gets exactly the app's tools' checks: only the audience it names (anyone, anyone signed
  in, or admins) sees and calls it, its input is checked against your zod schema before your
  code runs, calls count against the same limits and are in the call log, and each write that
  goes through is in the audit log. A tool that writes is off until an admin turns it on in
  Admin → Agents, where it can also wait for approval; an approved call runs as the person who
  asked, checked again first, and the audit log names who approved it. A tool that writes
  can't be open to signed-out callers.
- A tool acts in an organisation the caller still belongs to: their active one while they're a
  member, otherwise the first they joined, which is what an agent with a personal access token
  gets.
- Name yours `app_` and then snake_case. They can never take the name of one of the app's
  tools, and the server won't start if two clash. An error your code throws reaches the agent
  as "The tool could not complete", with the real error in your server's log; throw
  `ToolError` to tell the agent something. A tool that writes and runs past its time limit
  tells the agent its outcome is unknown, so it checks before trying again; Admin → Agents
  shows such a proposal as "Outcome unknown".
- Admin → Developers lists your tools, with who may call each, whether it reads or writes and
  whether it's on. The example file has one for admins, "who signed up this week", switched
  off.
- In your tests, `callAppTool` calls a tool as a pretend user with the same checks.

### A feed shows the settings you just saved (PRD 103) · Fixed
- Saving a feed's rules while it was rebuilding in the background could leave its preview, product
  report and files on the old rules until the next hourly build. The newer build now always wins,
  and changes sent to Meta's catalogue come from the settings you saved.
- Try it: Admin → Store → Feeds, change a feed's rules and save.

### Free reads, free with your email and early access for members-only content, and locked answers (PRD 94, part B) · New
- Let visitors read some locked pages before they subscribe. Tick Free reads on a lock and
  choose how many a visitor gets a month in Admin → Paywalls (3 to start with). A page read on a
  free read shows all of it, with a note such as "2 of 3 free reads left this month" and your
  plans. Reading the same page again that month is free; past the last, the page stays locked.
- Reads are counted on your server. A signed-in reader's count belongs to their account, so
  signing out doesn't reset it. A signed-out visitor is counted by browser, so clearing cookies
  or a private window starts again, as on any metered site. To keep that from going far, new
  browsers from one network share a day's allowance of 20 times your monthly reads, and then see
  "Too many free reads from your network today. Leave your email or sign in to keep reading."
  Regular readers on a busy office or phone network aren't counted against it. Search engines
  and other bots never use free reads, and see the locked page like anyone without access.
  Hovering a link doesn't use one either: only opening the page does.
- Free with your email: a lock that opens for an email address. The visitor joins your email
  list with its usual consent line and confirmation, and the page opens at once, and for good
  in that browser once they confirm from the email. Someone already on your list gets a link
  that opens the new browser for them, at most three a day, in its own email that says to
  ignore it if it wasn't them. Set its Loops template, `LOOPS_PAYWALL_LINK_TEMPLATE_ID`, to send
  it: Admin → Audience reminds you. The page only promises an email when one went. Signed in,
  it's their account's address, once it's verified. Overlays has a "Free with your email"
  paywall to start from.
- Early access: members first, everyone from a date and time you choose, in your site's time
  zone. The page opens on time without publishing anything, even in a tab left open, and the
  paywall says when.
- Lock an answer's full explanation from its editor. The question and short answer stay public,
  so it's still found in search, with the same rules, free reads and early access as a page.
- Admin → Paywalls shows everything that's locked with its lead-ins, the free reads and this
  month's use, and what your paywalls earned in the last 30 days, by paywall and by page, with
  the addresses each one collected. Every number is a real count, an empty table says nothing
  has happened yet, and it all fits a phone.
- Agents can read the overview, lock an answer and set the free reads, once an admin turns those
  tools on. Every change is in the audit log.
- Try it: in Admin → Paywalls set 2 free reads, tick Free reads on three members-only pages,
  then open them signed out in a private window: the third stays locked

### Try the basket and checkout before Stripe is connected (PRD 104, part B) · Improved
- Until Stripe is connected, your shop still works up to the payment. Add to cart, Buy now, the
  cart drawer and /cart use real prices, stock, quantities and options, each marked "Preview:
  payments aren't connected yet".
- Checkout opens in its real layout: the order beside contact, delivery and card fields. The
  fields are switched off, Pay reads "Preview only", and a line says nothing can be paid and no
  order is made. No order, payment or stock hold is ever made from the preview.
- Admins also see Connect Stripe on checkout, listing the settings still to set, even with an
  empty cart. Visitors, members and the read-only demo account never see those settings' names,
  on checkout or in Admin → Setup.
- It's on for a new store. Switch it off in Admin → Store → Settings → Checkout to hide buying
  until Stripe is connected, as before. Once Stripe is connected, checkout is Stripe's own form
  and the switch is greyed out.
- On a phone, the product's quantity buttons, the cart drawer's buttons and the checkout page's
  controls are all at least 44px, big enough to tap.
- Try it: open the shop, add Fit for Business to your cart, then press Checkout.

### Put your store on Google, Pinterest and TikTok with the same feeds (PRD 103, part C1) · New
- **New feed** now asks where the feed goes: Meta, Google Merchant Center, Pinterest or TikTok.
  Each gets the files its platform reads (XML and TSV for Google, CSV for Pinterest and TikTok)
  at a private address, with that platform's column names and words, and the feed's page shows
  the platform's own steps for pasting the address in. There are no keys to add and nothing to
  connect: the platform fetches the address on its schedule.
- Each platform's rules are checked before a row goes out. Google holds back a missing brand, a
  brand it refuses such as "Generic", and clothing without a gender, an age group and a colour,
  and warns about a barcode with a wrong check digit. Pinterest takes a row without a brand. TikTok warns
  when an image isn't a JPG or PNG. Titles are cut to each platform's limit.
- Digital products never go to Google, whose Shopping ads don't allow them. Pinterest and TikTok
  take the ones you opt in, with a warning to check the platform's diagnostics, since neither
  says whether its catalogue accepts them.
- A product you archive, or a variant you switch off, drops out of Google's and Pinterest's
  feeds, with the variants left out named on the product, and goes to TikTok as discontinued.
- The preview shows the first rows as that platform reads them, and the feeds list says where
  each feed goes. Making a new address still stops the old one at once.
- Agents can make a feed for any of the four platforms with `create_feed`, move one with
  `update_feed_rules`, and see feeds, rows and held-back products for each platform in
  `feed_health`. Sending changes straight to a catalogue stays with Meta feeds, and a feed that
  sends changes keeps its platform until sending is switched off.
- Every change, including the platform, is in the audit log.

### One delivery log for hooks, webhooks and automations, and replays to the webhooks that got an event (PRD 105, part B2) · Improved
- Admin → Developers' **Events** card is now the **Delivery log**. Each event shows everything
  that read it: your hooks' runs, the deliveries to your webhooks in Admin → Integrations and the
  automations that reacted to it, such as the publish notification. Open an event to see each of
  them with every attempt, and follow a link to the run, the webhook's own deliveries or the
  automation. Viewers see it all without payloads, errors or answers.
- **Replay** now sends the event again to the webhooks that got it the first time, as well as
  your hooks. A webhook added since doesn't get it. Before it sends, it names each hook and each
  webhook that will get it, and it sends only to those; the audit log records who got it. A
  webhook gets the same event with the same id and payload, marked **Replay** under its
  deliveries, so a receiver that drops events it has already handled drops it too. Automations
  don't run again. One replay of an event at a time, and up to 20 per hook or webhook.
- Nothing changes for the receivers of your webhooks: the same events, payloads, headers,
  signatures and retries for about a day. Deliveries waiting when you update are sent once, with
  their earlier attempts kept.
- Hooks get a new event, `site.status_changed`, when the whole site goes live or into coming
  soon or maintenance (not when a save changes nothing), and `page.published` now also comes for
  the pages the site patch (`pnpm --filter @repo/server site:patch`) publishes.
- The Hooks feature and its page now count all 23 events.

### Courses prove themselves: certificates, the completion funnel, revenue per course and A/B tests (PRD 99, part B2) · New
- Turn on "Give a certificate of completion" in a course's Details. Students who have
  completed every lesson get one from the completion screen: they choose the name to put on it
  (their account's to start with, shown in full however long it is), then view it or download
  it as a PDF. A lesson you add later has to be done too before a new certificate is given.
  The course page's What's included says a certificate comes with it.
- Each certificate has its own page at a link that can't be guessed, so anyone a student shares
  it with can check it's real: the name, the course, its length and teachers, the date they
  finished and your site. It never shows their email or anything else about them, it stays out
  of search engines, and it has Copy the link and Add it to LinkedIn buttons. Removing a student
  takes their certificate down, and the Students tab says so before you do; turning
  certificates off stops new ones and keeps the old.
- A course's new Analytics tab follows the people who enrolled, over all time or the last 7, 30
  or 90 days: how many enrolled, opened a lesson, completed each lesson and finished (completed
  every lesson there is now), with the lesson where most people stop highlighted. Your team
  isn't counted.
- Beside it is what the course brought in, from what your site records: the subscriptions its
  own offer started, their trials and new monthly revenue, and how students got in (a plan,
  free, your email list or added by you). A plan that includes several courses isn't split
  between them, store orders aren't counted until a course can be sold on its own, and refunds
  and cancellations stay in Admin → Subscriptions.
- Test your course page: in New experiment, pick the Course page, marked "every course", and the
  test runs on every course's page, with View page and the previews opening at one of your
  courses. Use "Enrolled in a course" as the goal to see which version gets more people started.
- Agents can read a course's funnel and revenue with the new `course_funnel` tool. It only
  reads.
- On new sites, each sample course lesson opens with a slot for its own short clip, showing its
  poster until the clip is recorded, with a recording script and captions for every lesson. The
  clips have no voice yet.
- Try it: open Admin → Courses, pick a course, turn on certificates in Details and save, then
  open its Analytics tab.

### Run the store's orders: send, cancel and refund, with emails, downloads and Account → Orders (PRD 93, part C) · New
- Admin → Store → Orders lists every paid order, newest first, with search by number, name or
  email and filters for To fulfil, Fulfilled, Refunded and Cancelled. An order's page shows its
  items and totals, the customer and their address, the payment with a link to it in Stripe, and
  a timeline of what happened to it, where your team can leave notes the buyer never sees.
- Mark an order fulfilled, with a tracking number and link if you have them, and the buyer gets
  an email saying it's on its way. An order of downloads only is fulfilled as soon as it's paid.
- Refund all or part of an order. You see the amount and who it goes to before anything is
  sent; Stripe sends the money back, the order shows it once Stripe confirms, and the buyer gets
  an email. Until Stripe confirms, the order shows the refund as pending and won't refund that
  money again, and clicking twice makes one refund. If Stripe doesn't answer, the order says it
  isn't known yet whether it refunded, and trying again is safe.
- Cancel an order that hasn't been sent, refunding what's left and putting its items back in
  stock if you choose. Only the stock the order actually took goes back, and a cancel and a
  fulfil at the same moment can't both happen.
- Only admins can change an order, and every change is in the audit log. Viewers can read them.
- A digital product can carry a file from the media library. Buyers get a download link with
  their confirmation, and fresh ones in their account, each working for 7 days. Someone who
  checked out without an account is told to reply for fresh links, and **Send download links**
  on their order emails them new ones. Links stop once an order is cancelled or refunded in
  full. Set the files to private in Media.
- Account → Orders shows a signed-in buyer their own orders: where each is, its tracking, its
  items and totals, and its downloads.
- Analytics → Store shows how many visitors viewed a product, added to their cart, started
  checkout and paid, with the orders, takings less refunds, the average order and the most
  viewed products.
- Hooks and webhooks get `order.fulfilled` and `order.cancelled`.
- Agents can list and read products, start a draft product, suggest a new description that
  waits in the product's editor for a person to use or dismiss, and read a summary of the orders.
  No agent can publish, refund, cancel or fulfil.
- The demo sample data adds eight orders of the sample products, and removes them with
  `--remove`.
- The emails use the order template you already set for confirmations,
  `LOOPS_ORDER_TEMPLATE_ID`, so there's nothing new to set up.

### Run your own jobs and API routes, and replay events (PRD 105, part B1) · New
- Jobs run your code on a schedule: add one under `jobs` in `apps/server/src/app/index.ts` with
  a cron line (`0 3 * * *`) and, if you like, a time zone. With more than one server, each due
  time runs on one of them only. A job that throws or runs past its time limit is logged with its
  error and runs again at its next due time, not sooner. If every server was down when a job fell
  due, it runs once when the first one starts, however many times it was missed. A job still
  going past its time limit, or at its next due time, is never started a second time beside
  itself.
- Admin → Developers → Jobs shows each schedule in plain words ("At 03:00 (UTC)"), when it runs
  next, its last run and how many failed in the last 7 days, and lists the runs with how long each
  took and, for admins, the error and stack. **Run now** runs a job straight away, marked
  **Manual**, without moving its schedule. `pnpm jobs:run <job>` does the same in your terminal.
- Routes add your own API under `/api/app`, listed in the API reference under **App**, with their
  input checked before your code runs. `requireUser`, `requireAdmin` and
  `requireEntitlement("apiAccess")` decide who may call one, on the server, from the signed-in
  person's session: someone on a plan without the feature gets `UPGRADE_REQUIRED`, and an admin's
  change needs a recent passkey sign-in and goes in the audit log, as in the admin panel.
  `rateLimit` caps how often one address may call a route anyone can call.
- **Events** in Admin → Developers lists the latest events whether a hook ran on them or not.
  **Replay** sends one again to the hooks registered for it now, as new runs marked **Replay**:
  the first runs stay as they were, webhooks aren't sent again, and each replay is in the audit
  log. It asks first, naming the hooks and saying their emails go out again. Only admins can
  replay or run a job now.
- The example file gains two more examples, switched off: a Monday job that posts last week's
  sign-ups to Slack, and a small API route for plans with API access. Agents can read jobs and
  their runs too.
- Try it: switch on the weekly sign-ups example, run `pnpm jobs:run weeklySignUps`, then open
  Admin → Developers and press **Run now**.

### Courses that run themselves: timed lessons, cohorts, quizzes, a Students tab and emails (PRD 99, part B1) · New
- Open a module or a lesson some days after each student enrols, on a date, or some days after
  their cohort starts. Until then the syllabus, the course page and the lesson itself say
  "Opens on 4 Dec 2026", and none of the lesson reaches their browser.
- Run a course as a class: add cohorts with their own start dates on the course's new Students
  tab, and choose the one new students join. Lessons timed to the cohort count from its start
  date; for students in no cohort they count from when they enrolled, and the tab offers to move
  them all into a cohort at once.
- Turn any form into a quiz from its Settings: set the right answers, an explanation for each
  question, a pass mark and how many tries people get. Answers are marked on the server and
  never reach the page before someone sends. People see their score, why each answer was right
  or wrong, and a retake while they have tries left. A question hidden by a rule counts as
  wrong, so steering the rules can't raise a score.
- Set a lesson to complete when its quiz is passed. The quiz shows under the lesson in place of
  Mark complete, and passing it ticks the lesson off.
- The Students tab lists everyone enrolled, with their cohort, when they enrolled, lessons done,
  when they were last active and their quiz scores. Search by name or email, filter by cohort,
  move someone to another cohort, enrol someone by their account's email or remove them.
- Courses email their students: a welcome, a note when a lesson opens, a nudge after a week
  away, and a well done when they finish. Each is sent once, even with more than one server
  running, and a send Loops was too busy for is tried again. Lesson openings and the nudge carry
  a one-click link to turn that course's reminders off, and nobody who bounced or unsubscribed
  from your list gets any of them. Add a Loops template as `LOOPS_COURSE_TEMPLATE_ID` to turn
  them on; without it, nothing is sent.
- Agents can set when lessons open and make a lesson complete on a quiz as they draft a course.
- Try it: open Admin → Courses, pick a course, open a lesson's menu and choose "When it opens…",
  then set it to 3 days after enrolment.

### Put your store in Meta's catalogue, with the pixel and server events that match it (PRD 103, part A) · New
- Admin → Store → Feeds makes product feeds for Meta's catalogue, for Facebook and Instagram
  ads: one row per size and colour, grouped by product, as XML or CSV at a private address you
  paste into Commerce Manager. Make a new address at any time and the old one stops at once.
  Only admins see the address.
- A product Meta would refuse (no image, an image address that isn't a web address, no price,
  no description, a repeated SKU) is held back with the reason, and the feed still serves every other row. Each product's
  place in the feed (in, held back or left out) is listed with a link to fix it, beside a
  preview of the first rows exactly as Meta reads them and a log of each fetch.
- Rules choose what goes in by category, tag, price and stock. Title and description templates
  such as "{product}, {colour}, {size}" write each row, and five custom labels group products
  for ad sets: fixed text, the category, a tag, a price band, or "bestseller" from real sales.
- Feed details on a product set its brand, condition, gender, age group, Google product
  category, its own title and description, and each variant's barcode (GTIN) and part number.
  Categories take a Google product category that their products inherit.
- Digital products stay out of feeds unless you opt each one in.
- With Meta connected, the pixel and the server send ViewContent, AddToCart, InitiateCheckout
  and Purchase with the feed's product ids and one shared event id, so Meta matches them to the
  catalogue and counts each once. Purchase goes only when Stripe confirms the payment, once per
  order. Events Meta can't take straight away are retried, and the Events page shows the last
  50, a test event code and Limited Data Use, which is on by default.
- Meta needs a visitor's yes: nothing loads or is sent until they accept the cookie banner set
  to Ask first, and never for your own staff. With the banner off or a notice, Meta stays off,
  and the Events page says so with a link to the banner's settings. Taking the yes back deletes
  Meta's cookies.
- A feed set to send changes updates Meta's catalogue within minutes of a price or stock
  change, and shows what Meta took and refused. Products that leave the feed are archived in
  the catalogue, not deleted. Sending waits for you when Meta refuses the changes, or when a
  send would archive a large part of the catalogue at once; a busy Meta is tried again later.
  A new feed never sends until you switch it on.
- If Meta refuses the access token, sending events pauses and every event is kept until a new
  token is set or you press Try again now.
- Feeds work with nothing to connect. The pixel, server events and sending changes need Meta's
  dataset id, Conversions API token and catalogue id set on the server; until then nothing is
  sent and the Feeds page says what's missing.
- Agents can make a feed, change its rules and read its health and the events' status;
  sending changes to Meta stays with an admin. Every change to a feed, a product's feed details
  or the event settings is in the audit log.
- Try it: open Admin → Store → Feeds, press New feed, then look at Products: any product
  without an image is held back with "No image". Type "{product}, {colour}, {size}" as the
  title and press Save and build to see the preview change.

## 2026-12-01

### Run your own code when things happen: hooks and guards (PRD 105, part A) · New
- Write a typed function, register it for an event in `apps/server/src/app/index.ts`, and it runs
  every time that thing happens: a sign-up, a verified email, a new organisation or member, a
  subscription starting, changing or ending, a first payment, a paid or failed invoice, a store
  order paid or refunded, a form answer, an enquiry, an approved affiliate, a finished test, a published page, or a course
  started, a lesson finished or a course completed. 20 events, each with a typed payload.
- Hooks run after the change is saved, in the background, so a slow or failing hook never holds
  up a sign-up or a checkout, and a change that rolls back runs nothing. A hook that throws is
  retried for about a day on the same schedule as webhooks. With more than one server, each hook
  runs once per event at a time.
- Guards can say no before something happens: `beforeSignUp` gets the email, name, IP and country
  and can refuse with your own message; `beforeOrganizationCreate` does the same for a new
  organisation. A guard that throws or takes longer than 5 seconds refuses with a plain message,
  because a broken gate stays shut.
- Admin → Developers lists every hook by event with its time limit, last run and failures, every
  run with each attempt's error and the payload, **Retry now** for a failed run and **Send a test
  event** for each event. Guards show their refusals. Viewers can look but see no payloads or
  errors.
- The folder is yours: starter updates only ever change its example file, which ships four
  examples switched off (a welcome email, a Slack message on the first payment, tagging a form's
  sender, and sign-ups from listed domains only).
- `pnpm hooks:fire <event>` runs an event's hooks against your local database, `fireAppEvent`
  runs them in your own tests, and agents can read the events, hooks and runs.
- Webhooks are unchanged: they send the same six events in the same format.
- Try it: switch on the welcome email example, run `pnpm hooks:fire user.signed_up`, then open
  Admin → Developers.

### A newsletter on your own domain: write, publish and send (PRD 100, part A) · New
- Admin → Newsletter writes posts in the formatted text editor, with a cover, authors, topics,
  the email's subject and preview line, and how the post looks in search. Publish now or
  schedule it, to the web and email, the web only or email only.
- Each post is a page at `/newsletter/<slug>`, server-rendered in your site's design, with an
  archive at `/newsletter` (topic filters, search and the signup), an RSS feed, and entries in
  the sitemap, site search and llms files.
- A Newsletter signup block puts the same signup on any page you build: Insert → Newsletter.
  Signups join your audience tagged `newsletter` and confirm by email.
- Put a paywall break in a post and choose who reads below it, using the same rules as
  members-only pages. Everyone else's web page and email stop at the break with an upgrade
  button, and the paid part never reaches their browser, the feed or search. Selling a paid
  newsletter is a plan: the billing docs show adding a "Supporter" plan.
- Emails go to confirmed subscribers only, to everyone or just free, paid or a topic's readers,
  and the exact count shows before you send. Sends go out in batches through Resend, or Amazon
  SES, from a `news.` subdomain of your own, and each subscriber gets one copy even if a batch
  is retried. A new domain warms up with daily caps that grow over two weeks.
- Sending stays blocked until your domain's SPF, DKIM and DMARC records pass. Sending lists each
  record with the exact value to add and a live check. A test send to yourself works before
  then.
- Every email has a plain-text part, one-click unsubscribe from the mail client's own button,
  and a "Manage what you get" link to choose topics, with no sign-in. Bounces and spam
  complaints suppress the address for good, and sending pauses if complaints reach 0.3%.
- The pre-send check warns about images without alt text, broken links, an email Gmail would
  clip, too many images for the words and phrasing spam filters dislike.
- Each post's results show deliveries, bounces, complaints, unsubscribes and clicks per link,
  counted through links on your own domain and tagged to the post in Analytics. Opens are
  labelled as including Apple Mail privacy opens, with automatic ones counted apart.
- Agents can draft and edit posts, ask for a send time and read results and sending health.
  They never send: an admin confirms every schedule.
- Try it: open Admin → Newsletter, write a post, then send a test to yourself.

### Set your site's colours, type and fonts once, with Google fonts served from your own site (PRD 77, part B) · New
- The page editor has a Styles tab. Change a colour, such as Primary, and every button, heading
  and section that uses it changes on the canvas at once. Visitors see nothing until you press
  Publish styles, then every page changes together; Discard goes back to what's live.
- Text styles set the font, the size on desktops, tablets and phones, weight, line height,
  letter spacing and case. Add your own colours and text styles and they appear by name in
  every colour picker and every Text and Heading layer's Preset list. Link styles set how links
  in your text look and hover.
- Add any Google font for headings or body text. It's copied into Media → Fonts, so your pages
  load it from your own site and never from Google. You can also upload a WOFF2, WOFF, TTF or
  OTF font, and a font your styles use can't be deleted by mistake.
- Turn on dark mode and give each colour a dark value: your site follows each visitor's own
  setting, and the canvas switches between light and dark to check it.
- Your site starts with the template's own colours and type as its styles, so nothing changes
  until you edit one.
- Sections can now differ by screen size: hide one on phones, or give it less padding on
  tablets, from "Layout on Phone" in its Style panel.
- Try it: open any page in the editor, pick Styles, open Primary and choose a new colour: the
  canvas changes at once. Press Publish styles and open the live page to see it there.

### Sell from your store: a cart, and Stripe's checkout on your own site (PRD 93, part B) · New
- Product pages get Add to cart and Buy now. Add to cart opens a cart drawer on the item, and
  the header's cart button counts what's in it. Buy now goes straight to checkout.
- The cart, in the drawer or at /cart, changes quantities up to what's left in stock, takes a
  note for you, and shows the subtotal. If something sells out or goes off sale, it says so and
  holds checkout back until the shopper updates the cart. A price that changed since they added
  it says so too.
- Checkout happens on /checkout with Stripe's own form, inline: no redirect. When you ship to
  set places it asks the country first, and picks the shopper's own when it can. The stock is
  held for them for half an hour while they pay.
- An order is only paid when Stripe says so. Then the stock comes off, the cart empties, the
  shopper sees their order number and totals and gets a confirmation email. Expired checkouts
  hand their stock back, and refunds are recorded against the order.
- In Admin → Store → Settings → Checkout, set shipping zones with flat rates and free shipping
  over an amount, switch on Stripe Tax, discount codes and asking for a phone number. Admin →
  Store → Discounts makes codes: a percentage or an amount off, with a smallest order, a number
  of uses and a last day. Shoppers type a code in the cart, which says straight away if it's
  unknown, expired, used up or needs a bigger order. Store codes only work in the store, and
  plan and affiliate codes don't work there.
- Adding to cart, starting checkout and buying are tracked as goals, and a paid order counts as
  revenue in your experiments.
- Checkout needs your Stripe keys, including the publishable key. Until they're set, product
  pages show no buttons and Admin → Setup says what's missing. Start with test-mode keys.
- Try it: with Stripe's test keys set, open a product, add it to the cart, check out with the
  card 4242 4242 4242 4242 and watch the order page thank you.

### Over 40 ready-made overlays, from NPS to a content upgrade, with the score that matters (PRD 95, part A) · New
- New overlay now opens a library of 49 starting points, grouped by what they're for: grow your
  list, ask your visitors, convert, announce and engage, plus a blank of each kind. Search them,
  or filter by kind and by where they fit (any page, pricing, articles and docs, after sign-up).
  Each card is drawn in your site's look and says what opens it.
- New starters include NPS, How did you hear about us? (with Other and a box), CSAT, Was this
  page helpful?, What stopped you today?, product–market fit, a content upgrade after your
  articles, a waitlist, a two-step opt-in, a limited-time offer and an event countdown bar,
  scheduled maintenance, holiday hours, we're hiring, refer a friend and more.
- Each one is ready to publish: its form and thank-you are built, and it opens at a sensible
  moment, on the right pages, for the right visitors, as often as suits it. NPS asks signed-in
  or returning visitors at most every 90 days, and asks "What would make it a 10?" or "What do
  you love most?" depending on the score.
- Starters never make up facts. Where one needs something only you know, it says `{code}` or
  `{date}` for you to fill in; the gallery shows a sample in its place, and Publish reminds you
  of any left. Buttons that need your own address (your X profile, your contact email, your
  event's page) start with no link, and countdowns with no date: Publish names each one still to
  set.
- A thank-you only promises what happens. The newsletter starters add people who tick the
  consent box to the newsletter, which emails them to confirm; the free guide, the content
  upgrade and the two-step opt-in email the link to a download you choose, and can't go live
  until you do. Any form can now **Email a download** from its Connect tab.
- Ratings can be numbers, stars, faces or thumbs, with words at each end, and every point is at
  least 44px tall on a phone, so ratings on your existing forms get easier to tap too. Single and
  multiple choice questions can end with Other and a box to say what.
- A form's results, and an overlay's, now show the number the question is for: NPS with
  promoters, passives, detractors and a line by week, CSAT, product–market fit against the 40%
  line, thumbs up by page, or each choice's share, with the follow-up answers grouped by score.
  Scores read the newest 5,000 answers and say so when there are more, and leave out answers
  sent before a question's scale changed, saying how many.
- A Countdown block counts to a date on your site's clock. When it's over it says so, hides, or
  stops its overlay showing, so an ended offer goes away by itself.
- In place overlays sit inside the page, after the article or at the end, part of the page
  rather than over it, so nothing jumps. One whose countdown stops it leaves the page when the
  time comes.
- Text typed on the editor's canvas is no longer lost when you finish by clicking another layer
  or the space around the page.
- Try it: Admin → Overlays → New overlay, search "NPS", choose Use this and publish both. Signed
  in, open any page: it asks after 20 seconds. Answer it, then open its Results for the score.


### Teach courses on your site: lessons made in the editor, free previews and plan access (PRD 99, part A) · New
- Admin → Courses holds your courses. Each has an outline of modules and lessons: rename them in
  place, drag lessons into order, mark free previews and set each lesson's length. Add a lesson
  and its page opens in the editor, with every block, so a lesson looks like the rest of your
  site.
- Choose who can take a course: anyone with an account, people who join your email list, or
  members of the plans you pick. Joining the list needs a verified account address first, so
  nobody gets in with someone else's. Details holds the summary, cover, teacher, outcomes, FAQ, what
  to offer after the last lesson and how it looks in search.
- `/courses` lists your courses, and each course has a page with its full syllabus, lengths,
  free previews, teacher, what's included and FAQ. Every number comes from the course itself:
  no invented ratings or student counts.
- Lessons a visitor can't open never leave the server, not in the page, search or the llms
  files. In their place the visitor sees the course's offer: enrol free, join the list, or the
  plans that include it, and they come back to the same lesson after.
- The player shows the syllabus beside the lesson on a computer, with ticks, progress and
  previous and next (← and →, M to mark complete). On a phone a bottom bar holds previous, Mark
  complete or Next, and the syllabus opens as a sheet. A video picks up where it was left, and
  the course page says "Continue" with the lesson to go back to.
- In the editor, a lesson's settings link back to its course and set the free preview and
  length. Agents can read a course, draft one from an outline and add lessons as drafts.
- New sites, and existing sites with no courses, get a sample course, "Zero to One Growth for
  Challenger Brands": its first module is free and the rest is included with Pro. Delete it
  from its page in Admin → Courses when you're ready.
- Try it: open /courses, start the sample course, then open a lesson in module 2 signed out.

### Write answers, articles, store descriptions and glossary terms as they'll look, kept as Markdown (PRD 97) · New
- An answer's full answer and its translations, an Article block's body, a product's or
  category's description and a glossary term's explanation now show headings, lists, links,
  tables and images formatted as you write, in your site's own type. Underneath it's still Markdown, so agents, translations,
  search and your llms files read it as before, and nothing needed migrating.
- Format with the toolbar, the small bar over a selection, the `/` menu on an empty line, or
  Markdown as you type: `##` and a space for a heading, `-` for a list, `**bold**`. ⌘B, ⌘I, ⌘K
  and the rest work as in a document, with Ctrl and Alt on Windows and Linux.
- Paste from Google Docs, Notion, Word, Pages or a web page and the headings, bold, links,
  lists, quotes and tables come with it; fonts, colours and styling don't. ⇧⌘V pastes plain
  text.
- ⌘K links to a page found by name: your pages, glossary terms (other names match too),
  answers, guides, tools, products, categories and the headings in the text. Only site pages,
  headings, https, email and phone links are saved; a `javascript:` link is refused with a
  message, and a link to an unpublished page is marked.
- Images come from the media library with their alt text, or upload in place when you paste or
  drop a file, then ask for alt text.
- Choose Markdown to edit the Markdown itself, and back. A field with something the editor
  can't show exactly, like raw HTML or a footnote, opens as Markdown and says why, and saving
  leaves it as it was. Opening a field never counts as a change.
- In a narrow field, like the page editor's Style panel or a phone, the less-used tools fold
  into a More menu so the toolbar fits, and headings shrink to the field. On a phone every
  button is big enough to tap. Public pages never load the editor.
- Try it: open an answer in Admin → Answers, select a word in the full answer, press ⌘K and type
  "mrr"

### A stocked demo store, led by the Fit for Business guide (PRD 98, part A) · New
- The site template now comes with a shop to explore: twelve products in five categories
  (Guides, Templates and tools, and Merch with Apparel and Desk), each with its own cover art.
  The guides and templates are digital; a hardback, a tee, a notebook and a mug are physical.
- Fit for Business leads it: its cover, the ten chapters, and three editions with their prices
  side by side, the guide with its workbook at a "was" price. The tee's Bone in XXL is sold out,
  so is the mug, the notebook is running low and The Hiring Handbook is a draft, so every state
  a shop shows has an example.
- Admin → Store marks each one Sample, with a note at the top. Remove sample products deletes the
  ones you haven't changed, after asking, and the audit log records how many went. Edit a sample
  and it's yours: it loses the badge and removing the samples keeps it.
- New sites get the samples with the template, and existing sites with an empty store get them
  once. A store that already has products or categories never does, and once removed they
  don't come back. The image picker offers the samples' art for your own products.
- Digital products no longer show a quantity or an in-stock note, and when editions are priced
  differently each choice shows its price.
- The shop's sort menu and In stock toggle keep their rounded shape, cards fill their column,
  and a long row of category chips scrolls sideways on a phone instead of widening the page.
- Try it: open /shop and pick Fit for Business, then go to Admin → Store and remove the samples.

### Define your terms, and every mention links to the definition (PRD 96) · New
- `/glossary` lists your terms A to Z with a letter bar, search as you type (other names match,
  so "MRR" finds Monthly recurring revenue) and topic chips. Each term has its own page with a
  short definition first, the full explanation, related terms and answers, sources, the author
  and the next and previous terms. Both are rendered on the server with structured data, and
  terms are in the sitemap, the llms files and site search.
- The first mention of each term in your answers, docs, other terms and site pages' text links
  to its page, plurals included ("conversion rates"), at most ten a page, never in headings,
  buttons, links or code. Hover, tap or tab to a link to see the definition in a card. Pages
  load only the terms they mention, so a long glossary doesn't slow them down. Pages in your
  other languages don't link terms yet.
- Turn links off for a term, an answer or a page, or choose "Don't link this term here" on one
  link in the editor. "Link to glossary term" links any words by hand, and the Glossary block
  shows a few terms, or all of them, on a page.
- Admin → Glossary, in a new SEO group in the sidebar with Answers, has the two-pane editor
  answers have, with a word count for the short definition, and refuses a name or other name
  another term already has, saying which. Each term shows its views, link clicks and the pages
  that link to it. "Missing" lists what at least three visitors searched for and didn't find
  (never emails or phone numbers), and agents can draft terms and find phrases your site uses
  that have none.
- The site template comes with 20 terms; existing sites get them without changes to their own.
  The glossary now answers at /glossary and every address under it: if you had a page there,
  Admin → Pages marks it so you can rename or delete it.
- Try it: open /glossary, search for "mrr", then hover a dotted link on an answer.

### Members-only pages, folders and sections, with a paywall that sells your plans (PRD 94, part A) · New
- Make any page or folder members-only from its menu in Admin → Pages: everyone signed in, any
  paid plan, the plans you pick, or a plan feature. It applies at once, no publish needed. Choose
  how many of a page's first sections everyone still sees above the paywall.
- Put part of a page behind a Locked block in the editor. Readers without access see the
  paywall in its place, or nothing if you'd rather hide it.
- Paywalls are a new kind of overlay, with four starters to choose from. They show in place
  (the text fading into it) or over the page (a card on a computer, a sheet on a phone), with
  your plans, a Sign in link and a short "why". Pick one as the site's default.
- A reader who picks a plan signs up if they need to, pays in Stripe Checkout and comes back to
  the same page, opened, at the place they left, with "You're in." No reload. With more than one
  workspace they see which one is billed, and a workspace that already pays is pointed at its
  billing page instead of a second subscription. The free trial is once per buyer.
- A page shows one paywall over it at most; other locked parts show their place, and the dialog
  has a way back to your home page.
- Locked words never leave the server for people without access: not in the page, search, the
  llms files or translations. Search engines are told which part is for members, so it isn't
  mistaken for hiding content.
- Viewing as in the editor's toolbar shows a page as Everyone, Signed in, Pro or Team see it.
- Each paywall has results: shows, clicks, subscriptions and new monthly revenue by day, page,
  plan, device and source, matching Admin → Analytics.
- Developers can wrap coded pages in `<Locked>`. Agents can list paywalls and locked pages, and
  set who can see a page once an admin switches that tool on. Every access change is in the
  audit log, with the setting before and after.
- Only admins see past the locks on the live site. A read-only Viewer (the demo login) sees what
  visitors see there, but can still read drafts in the admin, members' parts included.
- Try it: Admin → Pages, a page's menu, Make it members-only. Then open the page signed out

### Drive the page editor from the keyboard: copy between pages, select several, group, zoom and ⌘K (PRD 77, part A) · New
- Copy, cut and paste layers with ⌘C, ⌘X and ⌘V, on the same page or another one, even after a
  reload or in another tab. Paste goes after what's selected, or inside it when it's a container
  that takes it. Text copied from anywhere else pastes as a new Text layer, line breaks kept.
  ⌘D duplicates in place, and pasting twice puts the copies side by side. Layers copied in
  another site's editor keep their public images. When a page can't take what you paste, such
  as the site header or a split test that belongs to an experiment, a message says why.
- Select several layers: Shift-click them on the canvas, ⌘-click or Shift-click in Layers, or
  drag across the empty canvas around the page (it scrolls when you reach the edge). Delete,
  duplicate, copy, cut, group and lock work on all of them, and the right panel shows how many
  you've picked with those actions.
- ⌥⌘G groups the selection into a stack and ⌥⇧⌘G ungroups it. The arrow keys move between
  layers (Enter goes inside, Escape to the parent), and ⌥↑ and ⌥↓ move layers up and down.
- In Layers, double-click a layer (or press F2) to rename it, and lock one with ⇧⌘L so it can't
  be clicked, dragged or deleted on the canvas, and nothing gets pasted, added or dropped inside
  it, while you work around it. Locking and renaming don't count as changes to publish.
- Drag one of several selected rows in Layers and they all move together, in order; one undo
  puts them back.
- On a phone, tap a layer and use the ⋯ button in the toolbar to copy, duplicate, group, lock,
  delete or rename it.
- Zoom with ⌘+ and ⌘-, ⌘0 to fit and ⌘1 for 100%, or hold ⌘ and scroll (or pinch) to zoom where
  the pointer is. Hold Space and drag, or drag with the middle button, to move around. The
  browser's own zoom stays off the canvas, and the editor keeps your zoom from page to page.
- ⌘K opens quick actions: add a block, jump to a page, publish, preview, switch width, zoom or
  pick a layer by name, each with its shortcut. Press ? for every shortcut.
- Right-click a layer on the canvas or in Layers for Copy, Cut, Paste, Duplicate, Group,
  Ungroup, Rename, Lock and Delete.
- On Windows and Linux every label says Ctrl and Alt (zoom reads Ctrl + and Ctrl −). None of
  the shortcuts act while you're typing.
- Try it: open a page in the editor and press ⌘K, or ? for the shortcuts

### Sell from your own site: products, categories and a page for each (PRD 93) · New
- Add products in Admin → Store with images, a price and a "was" price, a description, tags and
  how they look in search and when shared.
- Give a product options like Size and Colour, and every combination gets its own price, SKU,
  stock and image. Set a price or stock on several combinations at once. Click a value to
  rename it, and its combinations keep their SKUs, prices and stock.
- Type prices the way you write them: 12,50, 1.250,50 and 1 250 work, and an amount that could
  mean two things, like 1,250, asks you to check it. Prices show the symbol your customers know:
  $12.50, ¥1,250, 12.50 kr.
- When someone else saves or deletes a product or category you have open, your save stops
  instead of overwriting theirs, and Reload brings in their changes.
- A product can't go on sale until it has a price and a cover image, and the editor tells you
  which one is missing.
- Group products into categories, one level deep, in the order you want, with their products in
  order too.
- Every product gets its own page at /products/… and every category at /shop/…, with /shop
  showing everything. You design both pages once in the page editor, and every product and
  category uses them.
- Shoppers pick options from buttons that show each combination's price, image and stock, and
  combinations that are sold out or not offered are greyed out. The gallery works by keyboard
  and swipe, and opens full screen.
- Category pages filter by option, price and stock and sort by price, newest or name. A
  filtered list keeps its address, so you can share it.
- New blocks put a product card, a product grid, the product details or a list of categories
  on any page.
- Product and category pages appear in your sitemap and site search, and search engines get
  each product's price and stock. Drafts stay hidden from visitors; you can still open one at
  its address to check it.
- A page you made at /shop or /products/… before the store keeps its address, and Admin → Store
  lists those pages so you can move them (rename the /shop folder and the store takes over). An image a product or category shows can't be deleted
  from the media library, which says where it's used.
- Choose the currency (pounds by default) and whether prices include tax. There's nothing to
  buy yet: the cart and checkout come next.
- Try it: Admin → Store, then open /shop

### Messages no longer cover the selection bar on phones · Fixed
- Ticking pages and publishing, moving or deleting them shows its confirmation above the
  "Selected pages" bar instead of on top of its buttons, so the next action is still one tap away.
  The same goes for the editor's toolbar.
- Try it: Admin → Pages on a phone, tick a few pages and publish them.

### See what each overlay does, pause it in a click, and leave a teaser (PRD 88, part C) · New
- Admin → Overlays is now cards: a picture of each overlay, whether it's Live, a Draft,
  Scheduled or Paused, what opens it and who sees it in plain words, and its shows and how many
  acted on it in the last 7 days. Filter by status, kind and goal, search, and sort by priority,
  last edited, most shown, best rate or name. The filters stay in the address.
- Pause stops a live overlay opening by itself straight away, with no publish. Choose whether
  links still open it while it's paused. Resume brings it back as it was. Both are in the audit
  log.
- Duplicate makes a draft copy. Change link name changes its `#overlay-` link, updates the drafts
  of every page that links to it, and tells you which of those to publish. Page tests and
  audience content that link to it change at once, as they have no publish step.
- Each overlay has a results page: shows, closes, conversions and rate by day, by what opened it,
  by page, by device and by where visitors came from, how it was closed, a link to its form's
  answers, and a CSV export. The numbers match Admin → Analytics.
- Test it turns an overlay into an A/B test of two versions with the goal "Acted on this
  overlay". Change the copy, publish and start it.
- A teaser is a small tab that stays in a corner after a visitor closes the overlay without
  acting, for the rest of the visit, and opens it again. Design it on the editor's Teaser
  screen. It never takes the keyboard by itself, fades in for visitors who prefer less motion,
  and visitors can hide it.
- Overlays translate like pages, and a French page carries the French overlay.
- Agents can list overlays, start one from a starter and change a draft's settings
  (`list_overlays`, `create_overlay`, `update_overlay_settings`). An agent's new overlay says
  it was drafted by an agent until a person edits or publishes it. Pausing stays with a person.
- Try it: Admin → Overlays, then Results on a card, or Overlay → Teaser in the editor

### The home page leads with "The hard parts, already built" again · Improved
- The home page headline is back to "The hard parts already built, ship your SaaS", as it was
  before the feature pages went up. The line under it, the feature chips and the numbers stay.
- Try it: the home page.

### Put your site behind a coming soon or maintenance page, and keep seeing it yourself (PRD 92) · New
- One switch in Site settings puts the whole site on Live, Coming soon or Maintenance, and it
  shows on the next page anyone loads. Taking a live site off asks you to confirm first.
- Visitors see a coming soon page with a waitlist, or a maintenance page saying when you'll be
  back, at whatever address they typed. You design both in the page editor like any other page.
- Set a launch time and the site goes live by itself, with a countdown on the page until then.
  Visitors with the page open are moved onto the site within a minute.
- Search engines are told the truth: maintenance asks them to come back at your back-by time,
  so the site keeps its place in search, and coming soon lets them list only your home page.
- You and other admins still see the real site, with a bar across the admin panel to remind you.
  Add ?view=visitor to any address to see what visitors see. View-only team members and the
  public demo see what visitors see.
- Shared links, share images and feeds show nothing of the site until it's live, and your own
  pages at /coming-soon or /maintenance stay as they are.
- Send a client a preview link that shows them the real site for 7 days, and revoke it at any
  time.
- Your app, sign-in, payments, legal pages and any page you mark Keep open carry on as normal.
- Waitlist sign-ups land in Audience tagged "waitlist", with their consent kept, and confirm by
  email like any other sign-up.
- Times follow your site's time zone. Agents can read the status and, when you ask, switch it.
- Try it: Admin → Site settings → Site status

### The site patch keeps pages you made the template's again up to date · Fixed
- A page you'd once published yourself was left alone by every later site patch, even after
  `--replace` made it the template's own copy again. The patch now looks at who published the
  copy that's live: if it was the patch, the page follows the template, and a copy you restored
  and published yourself still stays.
- Try it: Admin → Docs → Deployment, "Bring the site's pages up to the template".

### The site patch sets up a brand-new site, and catches up one that skipped releases · Fixed
- On a new site with an empty database, the site patch added no pages: it took every page as
  one you'd deleted, because an earlier release had it. It now sees that the template was never
  installed there and adds every page, published, with the answers library, as Admin → Pages →
  Install site template does. Its report says so.
- Pages you deleted or renamed on a site where the template was installed stay deleted or
  renamed, even if you deleted every one: the patch reads the install from the audit log and
  the pages' history, not from which pages are there now.
- A page you made yourself at one of the template's addresses is still yours: the patch never
  replaces it.
- On a site that skipped releases, the patch now adds the pages those releases added, instead of
  taking them for pages you'd deleted. It works out which template the site has from the install
  and patch records (which now note it) and from its pages, and says in its report which pages
  are new since then. Pages you deleted stay deleted.

## 2026-11-30

### Show each overlay to the right visitors, at the right moment (PRD 88, part B) · New
- Overlays can open as the page opens, after a delay or a scroll, when a section comes into
  view, when a visitor stops for a while, on their third page, after a minute on your site, or
  once they send a form. "Heading to leave" now works on phones and tablets too: a quick scroll
  back up, or coming back to the tab after more than ten seconds away.
- Choose who sees it with a rule that reads like a sentence: the page, device, country, where
  they came from, a UTM tag, new or returning, signed in, their plan, a form they've sent, an
  A/B test version, dates, days or hours in your time zone, or a share of visitors. Join
  conditions with all or any, group them, and turn any round with "is not".
- "Where they came from" matches when the other site's address contains what you type, so
  "google" matches google.com and google.co.uk.
- Country needs your site to read a country header (Site settings → Countries). Without one no
  visitor's country is known, so a country condition never matches: the editor, "Would it
  show?" and publishing all say so.
- "Would it show?" tells you whether a visitor you describe would see it, with a reason for
  each condition. It leaves out how often it comes back and quiet time; Preview on page counts
  those too, for you, on that page.
- Set how often it comes back: wait a few days after a close, stop after a number of closes,
  and stop for good once they send its form or act on it. Closing it after sending its form
  counts as sent, never as a close.
- Drag overlays into priority order, and set a quiet time so visitors get one overlay per visit,
  or one every few minutes. A visit is shared by every tab, and ends after 30 minutes without a
  page view.
- A top banner that makes room keeps its space from the first paint only when opening with the
  page is all that opens it. It waits its turn by priority like the rest, and gives the space
  back if another opens first.
- Open any overlay from an email or an ad with ?overlay= in the address, from any button on any
  page, from your own code, or by clicking or pressing Enter on a section given its anchor.
- Analytics now record what opened each overlay and on which page.
- Overlays you've already published keep working as before, for everyone.
- Try it: Admin → Overlays → open an overlay → Who sees it

### Put an edited page back to the template's latest copy · Improved
- The site patch can now replace a page you've edited with the template's newest copy, when
  you'd rather have that than keep your changes. Name it with `--replace`, as often as you like.
- Your old copy stays in the page's history, so you can restore it. A page with a test or a
  schedule on it is still left alone.
- Try it: the site patch in the deployment guide.

### See every feature on the site, with a place for its clip on every page about it (PRD 91, part A) · Improved
- The home page says what the product is in one line: everything around your SaaS, in one repo
  you own, a site builder and growth tools on top of accounts, billing and admin. Its badges name
  the newest features, organisation settings and overlays among them, each with its own icon.
- Under the hero, three bands, Build, Grow and Run, name all 34 features, each with a line on what
  it lets you do and links to its page and its docs.
- /features is the full list: a card per feature with three or four points, its docs, and its own
  address to link to from anywhere, like /features#forms.
- Every page about a feature has a place for its demo clip: the home page, /features, the use-case,
  integration, guide and comparison pages, and the docs. Until a clip is published, visitors see
  nothing there and nothing on the page moves. Lines on the pricing cards that name a feature
  link to its card on /features.
- In the editor, an empty clip slot names the clip that goes there and the command that records
  it. The Video block can show a feature's clip too: choose it under Demo clip, and it plays once
  the clip is published.
- New docs pages for single sign-on and the audit log, the media library, languages and
  translations, and webhooks and alerts.
- The changelog's entries are in the page as the server first sends it, so search engines and
  assistants that don't run scripts read them too.
- For a site that's already running, the site patch command brings its pages up to the new
  template (see the deployment guide). It adds missing pages and replaces those nobody has changed,
  keeping the old copy in their history. A page you've edited gets the new sections in its draft
  for you to publish, each in its place, and never the same section twice. A page you've deleted,
  renamed or restored to an older copy, or one with a test, unpublished changes or a scheduled
  publish, is left alone. It only shows what it would do until you run it with --apply, and the
  audit log and publish notifications show each page it changed.
- Try it: open the home page and choose any feature, or go to /features#forms.

### Pages open after an update, even in a tab left open · Fixed
- A tab opened before an update could show "Something went wrong" and a block of technical text
  when it reached a page using something new, such as a corner overlay. It now reloads onto the
  new version by itself, and asks you to reload if it can't.
- An overlay the open tab can't show yet is left out, so the page itself always shows.
- Error messages are plain words, never a validator's raw output.

### Run your organisation from one settings page, and invite your whole team at once (PRD 90) · Improved
- Organisation settings are about the organisation you're in: its logo, name, plan and team size
  at the top, then General, Members, Billing, Single sign-on and Audit log as tabs, each with its
  own address. People see only the tabs their role can use.
- Paste a list of email addresses, pick a role and send. Addresses that aren't valid, appear twice,
  or belong to people already in or already invited are named before anything is sent, and any
  invitation that can't go out says why, address by address, and stays in the field.
- Members shows the seats you have left before you send, with Add seats when the list won't fit.
  Pending invitations show who sent them and when they expire, with Resend, Copy link and Revoke.
- Change roles and remove people from the member list, search it once it passes ten, and transfer
  ownership to an admin from General.
- Upload a logo for your organisation. It shows in the switcher and at the top of settings.
- Switching and creating organisations happen in the sidebar switcher. Invitations to you show
  there and on the dashboard, with Join and Decline. A new organisation opens on Members, ready
  to invite.
- Old links to the organisations page, its billing, single sign-on and audit log still work, and
  switch to the right organisation first.
- Try it: open the organisation switcher → Organisation settings → Members

### Design overlays over your own pages, starting from a gallery (PRD 88, part A) · New
- New overlays start from a gallery of 16 starting points in your site's own styles: a
  newsletter signup, a free guide, a discount for an email, a launch announcement, top and bottom
  bars, an exit offer, a demo booking, a pricing nudge, two quick questions, and a blank one of
  each kind. Filter by what it's for and how it shows, and point at a card to see it arrive.
- The editor shows the overlay over a page of your site, dimmed by its backdrop, as visitors will
  see it. Pick the page behind it, play its entrance again, and switch to a phone to see what it
  becomes there.
- Choose the kind (modal, slide-in, banner, full screen or corner), where it sits, its width, its
  backdrop and its entrance, and whether phones get the same, a bottom sheet, the whole screen or
  nothing.
- A form in an overlay is set up in place: choose one, make a new draft, or edit its questions
  on its own canvas without leaving the overlay, then check its Thank you, Error and Closed
  screens where visitors will see them.
- Publish checks the overlay first. It tells you when nothing can open it, a page it's set for
  has gone, a banner takes too much of a phone screen, or its form is still a draft. A draft form
  can go live with it in one step, so neither goes live without the other. Scheduled publishes run
  the same checks.
- Try it: Admin → Overlays → New overlay.

### Build your forms like pages, with images, columns and text between the questions (PRD 87, part B) · New
- A form's Form screen now opens in the page editor. Each step is a box on the canvas and each
  question a block you can select, drag, duplicate or delete, with its settings on the right.
- Put any block between your questions: an image, a row of columns, a heading, text, a button.
  Visitors see them in their places on the live form, at every width, styles and all.
- Add questions from Insert by clicking or dragging them where you want. Drag a question into
  another step, or press ⌥↑ and ⌥↓ to move it; ⌘D duplicates, ⌫ deletes and ⌘Z undoes.
- Layers lists your steps and questions by name, marks the required ones, those shown by a
  rule and any that need attention, and "Fix problems" in the header takes you straight to
  the question that needs it.
- A question dropped into columns or a row stays where it was, and a note says why: questions
  sit directly in a step, and two set to Half width share a row.
- Rules, checks, file uploads and steps work as before, and answers are still checked against
  your questions on the server. Try it runs the form as laid out.
- On a narrow screen, Layers, Insert and the settings open over the canvas from the toolbar.
- Existing forms look exactly as they did until you change their layout, and changes go live
  when you publish. Questions an agent adds appear after the question before them, and when an
  agent rewrites a form's steps, the images and text in them move to the step in their place
  rather than disappearing.
- If someone else (or an agent) changes the form while you have it open, saving stops and the
  header offers Reload, so your copy never overwrites theirs.
- Try it: Admin → Forms → a form → Build → Form, select a question, then Insert → Image

### Play your own videos on your site, with captions (PRD 89, part A) · New
- A Video block can now play a video from your media library, as well as YouTube, Vimeo and Loom
  links. Visitors see its poster first, and nothing loads until it's near the screen; then it
  plays from your own storage with captions and the browser's controls. No third parties.
- Choose Plays → As a clip for a muted loop that plays while it's on screen and pauses when it
  isn't, with a pause button. Visitors who prefer reduced motion see the poster until they press
  play.
- In the media library, a video gets a poster (a frame you pick from the video, or any image) and
  WebVTT captions, and Used on shows the pages and docs that play it.
- Search engines and assistants get each video's title, poster and file.
- Try it: Admin → Pages → edit a page → Insert → Video, then Source → Library.

### Design your forms' Thank you, Error and Closed screens (PRD 87, part A) · New
- A form's Build tab has a Screens switcher: Form, Thank you, Error and Closed. Each screen opens
  in the page editor, so you can reword it in place, add images, buttons, columns or any block,
  and style it for desktop, tablet and phone.
- Visitors see your Thank you screen after sending, your Error screen if sending fails, and your
  Closed screen when the form is closed or has had its most answers for the day. Screens are in
  the page's HTML, styles and all, and go live when you publish the form.
- When sending fails, nothing the visitor typed is lost: Try again sends the same answers (filed
  once, even if the first send did arrive), and Back to your answers returns to the form. With
  Turnstile on, Try again runs a fresh check on the Error screen first. A button on Error can do
  either, and one on Thank you can start the form over, with Link to → Act on the form.
- Insert offers the blocks that suit a form's column, colours show by name with a swatch ("Form
  text", "Form accent"), images use the library's sizes, and each screen keeps its undo when you
  switch between them.
- Try it on the Form screen shows each screen at the preview's width: choose Sends, Send fails
  or Closed.
- Publish waits while a change couldn't be saved, so it never publishes an older version.
- Results count visitors who found the form closed.
- Existing forms show their old thank-you and closed wording until you change a screen.
- Try it: Admin → Forms → a form → Build → Screens

### Enter finishes a heading · Improved
- In the page editor, Enter now finishes editing a heading or a button's label, like Escape or
  clicking away. Shift+Enter starts a new line in a heading; body text still takes Enter as a new
  line.
- Colour fields in the Style panel name theme colours ("Black", "Orange") and show a swatch,
  instead of showing `var(--ink)`.
- Try it: Admin → Pages → edit a page, double-click a heading, type and press Enter.

### Find broken links, missing alt text and pages to refresh with a weekly site audit (PRD 82, part B) · New
- Press Run now and watch it check every published page, translation, answer, header, footer and
  overlay, in every language you offer, for links that go nowhere (on your site and on others),
  anchors that land on nothing, images without alt text, missing or overlong descriptions and
  pages real visitors find slow.
- What it finds is grouped by page in plain words, with how to fix it. Open in editor lands on the
  very block, at the width where it shows. The counts at the top filter the list, and a clean site
  gets an All clear.
- Links to other sites are checked safely, four at a time: gone pages count as broken, and sites
  that don't answer are listed apart under Couldn't reach.
- Pages to refresh lists published pages nobody has changed in 6 months, or the span you pick.
- Turn it on and it runs weekly, sending the counts and the worst pages by email, Slack or
  webhook. Connected agents can read it and propose fixes, typos included.
- Try it: Admin → Automations, open Site audit and press Run now. Guide: /docs/automations

### Comment pins stay in reach, and Back and Forward follow your threads (PRD 83, part A) · Improved
- A pin under the editor's toolbar, a panel or the edge of the canvas now moves to the nearest
  clear spot, with a rounded corner to show it's off its point, so every pin can be seen and
  clicked. An open comment card never sits under the toolbar or a panel either.
- Back and Forward step through the threads you've opened, and land on each one the way its link
  does: at its width, scrolled to its pin. Closing a thread doesn't leave a duplicate step behind.
- Try it: open a page in the editor, press C, comment on the very top block, then use Back.

### Comment on any block, mention a teammate and see who else is editing (PRD 83, part A) · New
- Press C in the page editor, or click the new Comment button beside Select, and click any block
  to pin a comment to it. Pins stay on their block at the width you made them and follow it as
  the layout changes.
- Reply in threads, edit or delete your own comments, and resolve a thread when it's done.
  Resolved threads are tucked away until you turn on Show resolved; a dot marks threads with
  something new.
- Type @ to mention another admin. They get an email with your comment and a link that opens
  the editor right at it.
- See who else has a page open: their avatars sit in the editor's top bar, marked editing or
  viewing, and on the page's row in Admin → Pages.
- Open a page someone else is editing and it opens for viewing under a calm banner, following
  their saves, with Edit anyway when you need it; Publish and Restore wait until you choose it.
  Viewers can read comments but not write them.
- Try it: open any page in the editor, press C and click a heading. Guide:
  /docs/comments-and-presence

### A proper commissions table, with filters, sorting, totals and actions (PRD 86) · New
- Every commission in one table, with totals for pending, approved (owed), paid and reversed
  across the top. Click a total to show only that status.
- Search by affiliate, customer or invoice, filter by affiliate, group, campaign and when it was
  earned, sort by any key column, and page through 25, 50 or 100 at a time. The address keeps it
  all, so a view can be shared.
- Each row's menu opens the affiliate, the customer or the invoice in Stripe, narrows to that
  affiliate, copies IDs, and goes straight to recording the payout or to the payout that paid it.
  Click a row for the full story: dates, money, who and which payout.
- Export what the filters show as CSV, or pick rows to total and export just those.
- Try it: Admin → Affiliates → Commissions.

### The site shows in Inter on every device · Fixed
- The site's text now loads its own Inter font, so it looks the same for every visitor instead
  of falling back to a wider system font on machines without Inter installed.
- Try it: open the home page on Windows, Linux or a phone.

### "Unpublished changes" only shows when there's something to publish · Fixed
- A page, translation or overlay saved without a real change, or changed and changed back, now
  reads as published instead of saying it has unpublished changes.
- Try it: Admin → Pages; open a page, save without editing, and its status stays Published.

### Share a draft with a link and schedule when a page goes live (PRD 81, part B) · New
- Share preview link, in the menu by the editor's Publish button or a page's details in Admin →
  Pages, makes a link that shows the page's draft to anyone, without signing in, for a day, a
  week or a month. It's copied for you, and the page's live links are listed with Revoke.
- Whoever opens it sees the draft as it is when they open it, marked "Preview — not live".
  Search engines never list it, and nobody who opens it is counted in analytics or tests, or
  sends a form.
- Schedule a publish or unpublish for a time you pick, in your own time zone. When it comes,
  the page goes live with its draft as it is then, in your name, even if nobody's signed in.
- "Publishes 3 Dec, 09:00" shows beside Publish, where a click changes or cancels it, and by the
  page in Admin → Pages until it runs. Publishing by hand first cancels it. If it can't run, it
  says why, with Try again.
- Try it: open a draft page in the editor and choose Share preview link… from the arrow next to
  Publish. Guide: /docs/preview-links-and-scheduling

### A weekly report and publish notices, by email, Slack or webhook (PRD 82, part A) · New
- Turn on the weekly report and every Monday morning (or the day and hour you pick) you get
  visitors, your top pages, form answers, sign-ups and revenue for the last 7 days, each against
  the week before. The page previews this week's numbers before anything is sent.
- Turn on the publish notification to hear who published which page, the header or the footer,
  with a link. Publishes in the same minute arrive as one message.
- Send each to admins you tick by email, to the Slack channel from Alerts, or to a webhook from
  Integrations, signed like every other webhook. Each channel switches on and off on its own.
- Send a test now shows what each channel did, and the run log keeps every run with the reason
  any channel failed or was skipped.
- Try it: Admin → Automations, turn on Weekly report, pick a channel and Send a test now.
  Guide: /docs/automations

### Deploy on Railway from the site's own Railway pages · Improved
- The Railway integration page's first button and the Deploy to Railway guide now launch the
  one-click Railway template directly, instead of pointing you at the README.
- Guide sections can carry a button under their paragraphs; set it in the Style panel.
- Try it: /integrations/railway and /guides/deploy-to-railway.

### Deploy in one click from the deploy guide · Improved
- The Deploy to Railway guide now opens with Railway's one-click Deploy button, so you can
  launch the whole production setup straight from the docs instead of hunting for it in the
  README.
- Try it: /docs/deploy-to-railway

### Step through a page's tests on the live site (PRD 84) · New
- Signed in as an admin, a page with an A/B test on it shows a bar at the bottom: the test's
  name and its variants. Choose one and the page swaps to it in place, with an address you can
  reload or share with another admin.
- The blocks a variant changes are outlined for a moment and the first scrolls into view; the
  Change button steps through the rest. On Control it shows where the test makes its changes.
- Drafts and paused tests show too, labelled, and the arrows move between tests when a page
  has more than one, including section tests in the site header and footer.
- The arrow keys switch variants and Escape goes back to what visitors see. Visitors never get
  the bar, and previewing never counts anyone.
- Try it: open any page with a test on it while signed in. Guide: /docs/ab-and-bandit-tests

### Pop up signups, offers and notices as modals, drawers and banners (PRD 79, part C) · New
- Build an overlay in the page editor like any page: a modal in the middle of the screen, a
  drawer from the side or bottom, or a banner across the top or bottom. Start from a newsletter
  signup, a promotion or a blank one, and the canvas shows it at its real size.
- Open it from any button by choosing Open an overlay as its link, or let it show itself when a
  visitor heads to leave on a computer, after a few seconds, after scrolling part of the page,
  or only in the countries you pick, on all pages or the ones you choose.
- Choose how often each visitor sees it: every time, once a visit, every few days or once ever.
  It's counted in their own browser without cookies, and nobody who sent its form is asked again.
- Answers sent from a form inside one are marked with the overlay in your inbox, exports and
  notifications, and your analytics count when it shows, closes and gets acted on, so you can
  use it as an A/B test goal.
- Visitors can always close it, with its close button or with Escape and a click outside, the
  keyboard stays inside until they do and returns to the button they used, and banners leave the
  page usable.
- Try it: Admin → Overlays → New overlay, then Preview on page. Guide: /docs/overlays

### The demo account has a team and a working affiliate account (PRD 85) · New
- Signing in with the demo account now opens Northwind Studio, a team of four, instead of
  asking you to create an organisation.
- Refer and earn shows an approved affiliate with five months of visits, 18 referred sign-ups,
  commissions waiting, approved, paid and reversed, and two past payouts, so you can see what
  affiliates see before you invite any.
- It's all labelled sample data, nobody is billed or paid, and visits through its link aren't
  counted.
- Try it: sign in with the demo account, then open Team and Refer and earn.

### Look back through every publish and restore any version (PRD 81, part A) · New
- Every time you publish a page, it's kept as a version with who published it, when, and what
  changed, such as "Changed 3 blocks, title". The header, footer and not-found page too.
- Open History from the editor's top bar or a page's details in Admin → Pages. Pick a version
  to see it next to your draft or the live page, at desktop, tablet or phone width, with every
  added, removed, changed or moved block outlined and each changed setting shown before and
  after.
- **Restore to draft** brings a version back into the draft, never straight to visitors, and
  keeps the page's address. Publish when you're happy, or press Undo to put your draft back.
- The last 100 versions of each page are kept, and older ones are cleared out weekly.
- Try it: open a published page in the editor and click History. Guide: /docs/page-history

### Screen readers hear one current page in the admin sidebar · Fixed
- On a page inside site settings, the sidebar also told screen readers that Overview, Site
  settings and General were the current page. Now only the page you're on is.
- Try it: Admin → Settings → Site settings → Redirects, with a screen reader.

### The home page shows every feature as a badge you can click · Improved
- The search box under the home page's headline is now a badge for each feature: sign-in,
  organisations, billing, affiliates, the admin panel, the page editor, forms and webhooks, tests,
  analytics, SEO and more.
- Each badge opens that feature's page or its doc. On a phone they sit in three rows you can swipe
  sideways.
- Edit them like any other part of the page: the hero's Badges list sets each one's label, link
  and icon.
- Try it: the home page.

### The admin sidebar is grouped, and site settings has a page for each part · Improved
- The admin sidebar puts its screens under Site, Growth, Customers and Settings. Click a heading
  to fold that group away. Your browser remembers what you folded, and a folded group still shows
  the screen you're on and any agent proposals waiting.
- Site settings now opens into its own pages instead of one long scroll: General, Custom code,
  Cookie banner, Languages, Countries, Redirects, Response headers and Files. Old links to a part
  of the long page still take you to the right one.
- Try it: Admin → Settings → Site settings.

### Rows in account lists no longer touch the edges · Fixed
- Signed-in devices, accounts on this browser, passkeys, connected accounts, API tokens and
  workspace invitations had no space at the sides of each row, so icons and buttons sat on the
  border. They're inset now.
- Try it: Account → Sessions.

### Password-protect a folder and start pages from templates (PRD 80, part H) · New
- Put one password on a whole folder from its menu in Admin → Pages. Every page in it asks for
  that password, and visitors enter it once to open them all. It never opens pages outside the
  folder, and a page with its own password still asks for that.
- Pages in a protected folder stay out of search engines, your sitemap and site search, and the
  folder shows a lock. Renaming the folder keeps its password, and moving a page out tells you it
  will stop asking.
- **Save as template** keeps a page's sections and settings, never its address or password.
  **New page** then lets you start from Blank or any of your templates, with a preview of their
  sections, and you can rename or delete templates there.
- Try it: Admin → Pages, then a folder's menu → Ask for a password, or a page's details → Save
  as template.

### Give layers hover and press effects, and make them move as visitors scroll (PRD 79, part B) · New
- Switch the Style panel to Hover or Pressed to change a layer's colours, border, corners,
  shadow, opacity, scale, rotation or position for that moment. The canvas shows the state as
  you edit, and empty fields show what the state inherits.
- Choose how it moves between states: duration, delay and easing, including a spring that
  overshoots and settles. Hover shows for a mouse and for keyboard focus, never stuck on after
  a tap.
- Make any layer move, scale, turn or fade as it scrolls into view, out of view or across the
  screen, or drift slower or faster than the page in parallax. The editor plays each change
  once so you can see it, and tells you if a layer around it would stop the effect.
- Visitors who ask their device for less motion keep the colour changes but nothing moves.
- Try it: open a page in the editor, select a button and switch the Style panel to Hover, or
  pick Move under While scrolling. Guide: /docs/hover-press-and-scroll-effects

### Add videos, maps, tabs, FAQs and slideshows to any page (PRD 79, part A) · New
- Paste a YouTube, Vimeo or Loom link and the page shows a poster with a play button. The
  player only loads when a visitor presses play, so pages stay fast and private.
- Show a map from an address, or paste your own embed code (a booking widget, a podcast player)
  to run in a sealed frame that can't touch the rest of your site. When your cookie banner asks
  first, maps and embeds wait for consent or a click on "Show map" or "Load content".
- Organise content into tabs, an FAQ accordion or a slideshow with arrows, dots and swipe. Each
  tab, answer and slide holds any blocks, and all of them work by keyboard and on phones.
- Let visitors open an image full screen and move through the section's images with the arrows.
- Try it: open a page in the editor, then Insert → Interactive or Embeds. Guide:
  /docs/embeds-tabs-and-slideshows

### The header, footer and not-found page keep their addresses · Fixed
- Their settings no longer show an Address field, and the site refuses to rename them or give
  their addresses to another page, so the header and footer can't disappear from the site by
  accident.

### Organise pages in folders and change many at once (PRD 80, part G) · New
- Admin → Pages groups pages into folders by their address, so /blog/launch sits in a blog
  folder. Close a folder to tidy the list, or use its menu to start a new page inside it.
- Tick pages (shift-click ticks a run of them, a folder's box ticks everything in it) to publish,
  unpublish, move or delete them together. If one can't be changed, the rest still are and you're
  told why.
- Move pages into another folder or a new one, or rename a folder to move everything in it.
  Published pages keep working at their old addresses: visitors are redirected.
- **Duplicate** copies a page as a new draft, with its settings and password.
- Try it: Admin → Pages.

### Search puts the page before lists about it · Fixed
- Searching a page's name now shows that page first, ahead of a topic or index page with the same
  name, or a longer page that mentions it more often.

### Buttons inside admin lists work from the keyboard · Fixed
- Pressing Enter on a form's "new" count in Admin → Forms now opens its submissions, as clicking
  it does, instead of the form.

### Search your site (PRD 80, part F) · New
- Visitors can search your pages, answers, guides and tools as they type, with the words they
  searched for highlighted and the best match first. Accents and capitals don't matter.
- Turn on **Search** in the navigation's settings for a search button in the header, or add the
  **Search** section to a page, such as a help centre or the not-found page. Either way ⌘K
  (Ctrl+K) and / open it, and the arrow keys and Enter pick a result.
- Each visitor searches in the language of the page they're on. Password-protected pages are
  never found, and **Show in site search** in a page's settings leaves any page out.
- Try it: in the editor, select the navigation and turn on Search, or Insert → Search.

### Response headers and files at fixed addresses (PRD 80, part E) · New
- Add headers to your live pages: a security policy, a search instruction for one section, or a
  referrer policy so partners see you sent them visitors. Rules cover every page, a section or
  one address, and the most specific wins.
- Check any address to see exactly what it sends, your headers and the secure defaults together.
  The card warns you about a policy that would stop pages working, and never touches the app or
  the admin.
- Put files where services look for them: ads.txt, security.txt, app links for your iPhone and
  Android apps, or a verification file. Paste the text or choose the file, and it's live at once.
- Try it: Admin → Site settings → Response headers and Files. Guide: /docs/headers-and-files

### A cookie banner that asks before tracking (PRD 80, part D) · New
- Choose a notice that tells visitors you use cookies, or Ask first: nothing is tracked, no A/B
  test counts them and none of your custom code runs until they accept. Declining is one click,
  just like accepting.
- Show it only where the law expects it (the EU, the EEA, the UK and Switzerland), using your
  host's country header. Visitors whose country isn't known are asked.
- Write your own wording, link your cookie policy and see a live preview as you type. A
  "Cookie settings" link anywhere on your site lets visitors change their answer; declining
  after accepting stops analytics and your custom code straight away.
- The banner uses your site's own type and buttons, sits in the corner and never covers the page.
- Try it: Admin → Site settings → Cookie banner. Guide: /docs/cookie-banner

### Put a page behind a password (PRD 80) · New
- Share a page with only the people you give the password to: a board pack, a client proposal,
  a launch page before the launch. Turn it on in the page's settings, under Password.
- It works at once, without publishing. Visitors see your site's header and footer around one
  question, and the page opens in place when they get it right. They stay in for 7 days on that
  device.
- Changing the password signs everyone out. Nothing of the page is sent until the password is
  right, and it stays out of search engines while it asks.
- Try it: open a page in the editor, select the page, then Password → Ask for a password.

### Forms take files: CVs, briefs, screenshots (PRD 75) · New
- Add a File upload question and choose what it takes (images, PDFs, Office documents), how big
  (up to 25 MB) and how many (up to 10). Visitors see the limits under the question.
- Files upload the moment they're picked or dropped, each with a progress bar, so sending the
  form is instant. A wrong type or an oversized file is refused straight away with what the
  question takes, and the server checks the file itself, not just its name.
- Files stay private: admins open them from the inbox, with a preview for pictures. Viewers see
  the names only. The CSV links to each file, and webhooks get a link that works for 7 days.
- Deleting an answer or a form deletes its files too.
- Try it: Admin → Forms, open a form and add File upload from the palette. Guide: /docs/forms

### Each page's share image and search listing, and your site's icons (PRD 80) · New
- Give any page its own share image, chosen from the media library or pasted in, so a link to
  your launch post shows the launch artwork instead of the site's.
- Keep a thank-you page or a campaign page out of search: turn off "Show in search engines" and
  it's left out of the sitemap and llms.txt and asks search engines not to list it. It still
  works for anyone with the link.
- Set a favicon for browser tabs and an app icon for phones' home screens. Both show on your
  site and in the app.
- Try it: select nothing in the editor and open Search and sharing; icons are in Admin → Site
  settings → Icons.

### Redirects you manage, and your own code on every page (PRD 80) · New
- Send any old address to a page here or to another site, as a permanent (301) or temporary
  (302) redirect. The query string comes along, so campaign links keep their tracking.
- Cover a whole section with a wildcard: `/blog/*` to `/articles/*` sends every old post to its
  new address. The form shows what a wildcard covers before you add it.
- Moving from another site? Import your redirects as a CSV. Lines that can't be used are listed
  with the reason before anything is saved, and Export gives you the list back.
- Each redirect counts its visits, so you can see which old links still bring people in. Edit
  in place, undo a delete, or select several and delete them together.
- Add analytics, a chat widget or a verification tag to every public page from one box, and
  head code to a single page from its settings in the editor. It never runs in the admin or
  the editor, so a broken tag can't stop you fixing it.
- Try it: Admin → Site settings → Redirects and Custom code. Guide: /docs/redirects-and-custom-code

### Send form answers to email, Slack, the newsletter or any app (PRD 74) · New
- Each form has a Connect tab. Email each answer to the team, post a summary to Slack, send the
  person an automatic reply, or add people who tick your consent box to the newsletter.
- Subjects and replies can use the person's answers, like "Hi {{name}},". Every step has a test
  button, so you see the email or Slack message before a real answer arrives.
- Send answers to Zapier, Make, Google Sheets, HubSpot or your own server with a signed webhook,
  scoped to one form or to every form. Send a sample so Zapier can learn the fields straight
  away.
- Open any answer to see where it went (sent, retrying, failed or skipped, and why) and resend a
  failure with one click. Failures are retried for you.
- Spam and answers you add yourself are never sent anywhere. Restore a real answer from Spam and
  it goes out once.
- Admin → Integrations webhooks can now pick which forms they hear.
- Try it: Admin → Forms → open a form → Connect. Recipes: /docs/connect-forms

### Upload your own images, PDFs and videos (PRD 75) · New
- Admin → Media holds your files. Drop them on the page or press Upload; each one shows its
  progress, and a file that can't be used says why.
- Images, PDFs and MP4 or WebM videos are checked by what they really are, not their names.
  Images can be up to 20 MB, PDFs 25 MB and video 100 MB.
- Every image gets smaller copies made for phones and laptops, so pages load the right size for
  each screen and keep their space while it loads, with a soft blurred preview.
- Add alt text once in the library and every page showing the image uses it. Click the image to
  mark its subject, and crops keep it in view. A filter lists the images still missing alt text.
- In the page editor, every image has Upload and Library buttons, and you can drop an image file
  straight onto the page to place it where you let go.
- Replace a file and every page shows the new one. A file in use says where it shows (pages,
  answers, downloads, forms, authors, even an agent's suggestion waiting for you), and can't be
  deleted until it's taken off them.
- On your live site, uploads need somewhere lasting to keep them: a bucket or a storage volume.
  Until one is set, the Media page and Admin → Setup say what to set, and the rest of the site
  runs as usual.
- Connected agents can list your images and write missing alt text, once you turn that on in
  Admin → Agents.
- Try it: Admin → Media

## 2026-11-29

### A new look for the whole public site · Improved
- Every public page has a new design: near-black bands, an orange accent, tall Tanker
  capitals for headings and Inter for text, pastel cards, and motion that slides, grows and
  wipes in as you scroll.
- The home page is rebuilt around seven bands: the hero, from clone to live product, the
  modules inside, why build on it, the open-source stack, notes from building it, and answers
  to the questions people ask before they build.
- The header is a floating dark bar that keeps the mega menu; the footer is a set of dark cards
  over the site's name.
- Inner pages open with the same dark band, and the pricing, about, contact, blog, guides,
  changelog, docs, answers, tools and comparison pages follow the new style.
- Share cards for links on social media use the new look too.
- In the page editor, every section keeps its fields, colours and motion, the Insert tab adds
  the new blocks with their starting content, and the image picker has the new pictures.
- Titles typed over two lines now break the same way on the published page as in the editor.

### Build your own forms, put them on any page and work the answers (PRD 73) · New
- Admin → Forms builds any form: contact, lead capture, demo requests, job applications,
  feedback with NPS, RSVPs. Start from one of seven templates or a blank form.
- Click a question in the live preview to edit it. Split long forms into steps with a progress
  bar, and add rules that show a question or a whole step only when an earlier answer matches.
- Edits save as you go. Visitors see them only when you publish.
- Add a Form block to any page and choose the form. It loads with the page, checks answers as
  visitors type, and shows your thank-you message or sends them to a page you choose.
- Every answer arrives with the page, campaign, ad click, first visit, tests, device and
  country it came from. Spam protection is always on, and suspect answers are kept under Spam
  rather than lost.
- Each form has an inbox (filters, search, star, archive, bulk actions, keyboard shortcuts and
  CSV export) and a Results tab: views, starts, sends, conversion, where people stop between
  steps, and sources.
- Add a lead from a call or an email to the inbox yourself, and fix any answer after it
  arrives. Answers you add are marked as yours and left out of Results.
- Tick several forms to close, reopen, duplicate or delete them at once, and rename any form
  from its menu.
- A/B tests can use "Submitted a form" as their goal.
- Try it: Admin → Forms → New form

### See how fast your site is for real visitors (PRD 69) · New
- Admin → Analytics has a Speed view: how quickly your pages load for the people visiting them,
  measured in their browsers, not in a lab.
- Each of Google's four Core Web Vitals (load time, layout shift, response to taps and clicks,
  and server time) shows for the whole site and for each page, marked Good, Needs work or Poor
  by Google's own lines. Choose 7 or 28 days, and all devices, mobile or desktop.
- Every test variant gets its load time too, and a test's results say when a variant loads
  meaningfully slower than the control, or that there aren't enough visits yet to tell.
- With Admin → Alerts set up, you get a message when a page's load time or layout shift turns
  Poor for a day.
- One visit in four is measured. Bots and admins aren't, and no cookie is added.
- Builds now fail if a page would show before its styles, so a flash like today's can't ship
  again.
- Try it: Admin → Analytics → Speed
### Teams get their own audit log (PRD 68) · New
- Owners and admins on the Team plan now see who changed what in their organisation, when,
  and from which address: invitations, people joining, leaving or being removed, role
  changes, single sign-on settings, plan and seat changes, and renaming or deleting the
  organisation.
- Filter by person or action, and export the list as a CSV for a security review. The log
  covers the last year.
- On other plans the page shows what it would record and a button to upgrade. Members don't
  see it.
- Try it: organisation menu → Organisation settings → Audit log.
### Tabs left open through an update keep working · Fixed
- A tab opened before we shipped an update used to show an empty page on its next click. It
  now reloads onto the new version by itself.

### Send sign-ups, payments and more to Zapier, Make or your server (PRD 67) · New
- Add a webhook address and pick what to send: new sign-ups, a customer's first payment,
  finished tests, contact-form enquiries and approved affiliates. Each one is posted as it
  happens.
- Works with a Zapier "Catch Hook" or a Make "Custom webhook": paste the address it gives you.
- Every delivery is signed with a secret you see once, when you add the webhook. Your own server
  can check it; the docs have a short Node example.
- If an endpoint is down, we keep trying for about a day. The log shows every attempt with its
  status and answer, and Redeliver sends one again. An endpoint that keeps failing turns itself
  off and says why.
- Send a test checks the connection in one click.
- Try it: Admin → Integrations.

### Site pages open styled, without a flash · Fixed
- Every site page (home, pricing, answers, tools, docs, contact) first showed unstyled for a moment, then snapped to its look and replayed its entrance. Pages now arrive with their styles and play their entrance once.
- Try it: open the home page in a new tab.

### The pricing page always shows today's prices · Fixed
- The pricing page showed Team at $49 a month with 25 seats after Team moved to $10 a seat a
  month for up to 100 seats. Its plan cards now take their price, seats, projects and trial
  straight from your plans every time the page loads, so a price change shows everywhere
  without editing a page.
- The home page's question "Which plans does billing come with?" now names the current
  prices too, and so does what search engines read about your plans. Answers you wrote
  yourself are kept as they are.
- In the page editor, a plan card's price and limits are marked as coming from billing and
  can't be typed over; its name, description and button still edit as before. Choose "Not
  linked" under Billing plan to write a card by hand.
- Try it: open /pricing and check the Team card says $10 /seat/month.

### Pages open without flashing · Fixed
- Signed-in admins saw the site redraw itself several times as it opened, replaying every entrance. It now draws once, and the Edit page toolbar appears beside it.
- Opening the site no longer fades the whole page out and back in. Moving between pages keeps its cross-fade.

### Bring your existing site over with an agent (PRD 66) · New
- Moving from Framer, Webflow or WordPress? Your agent, like Claude Code, reads your current
  site and rebuilds each page here from the site's blocks. No AI model runs on our side.
- Admin → Pages has Import with an agent: enter your current site to get a prompt to copy and
  the command that connects Claude Code.
- Every page arrives as an unpublished draft marked Imported, with its words, links and images
  as they were. An address already in use, by a page or a redirect, is refused, so nothing
  already on your site changes.
- The editor lists images that still load from your old site or its image host (Webflow,
  Framer or WordPress), so you can replace them before you publish.
- Once a page is reviewed, Redirect the old address in its details sends visitors from the old
  path, like /company/about-us, to the new page as soon as it's published.
- The import follows the import_page tool's Off, Approval or On setting in Admin → Agents.
- Try it: Admin → Pages → Import with an agent.

### Per-seat pricing that follows your team (PRD 63) · New
- A plan can now be priced per seat. The example Team plan is $10 a seat a month: Checkout
  charges for everyone already in the organisation, and each person who joins or leaves
  changes the bill, prorated.
- Billing shows owners and admins their seats: how many are used, how many are paid for, open
  invitations that hold a seat, when a change is still on its way to Stripe, and plainly when
  Stripe kept refusing one.
- New invitations past a plan's seats are refused with a clear next step, like "Upgrade to Pro
  in Billing to invite more people", and a link to Billing beside the invite form. Invitations
  you already sent can still be accepted. Moving to a plan with fewer seats cancels the newest
  open invitations it has no room for.
- Subscribers on an older flat price keep it; only the current per-seat price follows the team.
- Without Stripe keys nothing is limited, and seat changes are kept so they can reach Stripe
  once billing is switched on.
- Try it: on a Free organisation with billing on, invite a teammate, then open Billing to see
  the seats.

### Single sign-on for teams (PRD 64) · New
- Organisation owners can connect their identity provider (Okta, Google Workspace, Microsoft
  Entra or any OpenID Connect provider), so people with the organisation's email domain sign
  in through it.
- The settings show the redirect URI to paste into the provider, with a copy button. The
  client secret stays on the server: it's never shown again, and saving without it keeps it.
- Prove you own the domain with a DNS TXT record before anyone is sent to your provider.
- The sign-in page has "Sign in with SSO": enter a work email and go straight to your
  organisation's sign-in page. Newcomers join the organisation as members on their first
  sign-in.
- Turn on Require SSO and people with your domain can only sign in or sign up through your
  provider: no password, email link, passkey, Google or GitHub, and anyone already signed in is
  signed out. Owners keep every way in, so a problem with the provider can't lock you out.
- Your provider can only sign people in at your verified domain, and signing in through it
  marks their email verified. An account someone registered with your domain's address but
  never verified loses its password when the real owner signs in with SSO.
- Every change is in the audit log.
- Try it: Organisation settings → Single sign-on.

### Promote any variant of a finished test · Improved
- A finished test gets a Promote button that makes one version the page itself, so every
  visitor sees it. The winner is offered first, and you can promote any variant, even when the
  test ended without a clear winner.
- When the result is weak it says so first, like "New headline has a 69% chance to be the best,
  below the 95% we suggest a winner at."
- Promote and publish makes it live in one step. If the page has other unpublished changes, the
  variant goes into the draft so you can review them together.
- Try it: Admin → Experiments → a completed test → Promote….

### Agents suggest the next test (PRD 65) · New
- Admin → Experiments now lists Opportunities: what to test next and why, ranked from your own
  traffic, sign-ups and finished tests. No AI model runs on our side.
- It flags pages with traffic that have never been tested, pages converting well below your
  site's median, winners that never made it onto the page, tests worth running again with a
  bolder change, and audiences, like phones or search visitors, where a variant did better.
- Each row shows the page, its visitors, sign-ups and conversion rate over the last 30 days, a
  plain reason and a next step, with Copy prompt for your agent, like Claude Code.
- Your agent can read the same list with get_growth_opportunities and draft the test for you to
  review. It follows each tool's Off, Approval or On setting, and nothing starts until you start
  it.
- Try it: Admin → Experiments.

### Translated answers and docs (PRD 60) · New
- Answers now translate into your site's other languages. Open an answer and select Translate
  under Languages: write the translation beside the original with a live preview, then publish
  it. Visitors read it at its language's address, such as `/fr/answers/…`.
- Or hand it to your agent, like Claude Code: copy the prompt from the translation's editor. It
  saves a draft for you to review, keeps every link exactly as the original has it, and never
  publishes.
- When you edit an answer after translating it, its languages say "Original changed" until you
  update the translation and mark it up to date.
- Public docs can be translated too, as files beside the originals, served at `/fr/docs/…`.
- Translated answers and docs tell search engines about each other, appear in the sitemap and
  offer the language switcher in the footer. A language without a translation shows "not found"
  rather than the original.
- Comparison and alternatives pages already translate like any other page.

### Refunds take revenue back out of tests (PRD 62) · Improved
- When a customer's first payment is refunded or lost to a chargeback, the revenue it brought
  a test comes back out, so a bandit that rewards revenue can't be steered by payments that
  didn't stick.
- Partial refunds take back their share, a full refund takes it all, and revenue never goes
  below zero. A customer whose payment was fully refunded no longer counts as having paid.
- The test's results say how much refunds and chargebacks took back out, like "Refunds and
  chargebacks took $49.00 (after tax) back out of 2 payments." The figures above it are already
  net of them.
- Try it: refund a first payment from a customer in a revenue test in your Stripe dashboard,
  then open the test's results.

### Country targeting for tests and bandits (PRD 61) · New
- Name your host's country header in Admin → Site settings → Countries, with one click for
  Cloudflare, Vercel or Amazon CloudFront. The card checks your own request and says whether
  the header is arriving.
- A test's results now break down by country: flag, visitors, conversion rate and the leader
  for each, with small countries added up as Other countries so the table stays short.
- Once a page test is finished, show a variant to any country without a new test. Search the
  picker by name or code, and stop it from the same list.
- A bandit can learn per country, steering each one to its own best variant once it has
  enough visitors.
- Nothing changes without the header, and there's no IP lookup or third-party call. On
  Railway, whose edge sends no country header, put Cloudflare's proxy in front first. Admin →
  Setup lists it with the steps for each host.
- Try it: open Admin → Site settings, pick your host under Countries and save, then open a
  test's By audience and choose Country.

### Agents draft answers and articles (PRD 59) · New
- Ask your agent, like Claude Code, to research and write answers for your answers library, or a
  long guide or blog post. It saves a draft for you to review; nothing is published until you
  publish it.
- When an agent rewrites an answer that's already live, visitors keep reading the live one. The
  editor shows the new version in a bar at the top: preview it, publish it or discard it.
- Answers can now list their sources, shown under the answer. An agent's links can only point
  at your own pages or at the sources it lists.
- Agents' work says "Drafted by an agent" in Admin → Answers and Admin → Pages until someone
  edits or publishes it. The new Agent drafts filter lists it.
- The Stale filter lists answers due a refresh: not edited for six months, or losing visitors.
  Each has a ready prompt to copy into your agent.
- If an answer changes while you have it open, the editor asks you to reload instead of saving
  over the newer version.
- Try it: turn on draft_answer in Admin → Agents, then use Draft with an agent in Admin →
  Answers, or copy the prompt from a stale answer.

### A guided tour of the demo (PRD 56) · New
- Open the demo from the sign-in page and a short tour offers to show you round: edit the home
  page in the editor, start a test from a template, read a finished test's results and see an
  agent's proposal waiting for your approval.
- Each step points at the real control on the real screen. Esc skips it, the arrow keys move
  through it, and on a phone it sits at the bottom of the screen.
- Your place is kept in the address, so a refresh or a shared link picks it up, and "Resume the
  tour" in the demo's banner takes you back to where you left it.
- The demo's test and proposal are labelled sample data, with made-up numbers and no revenue.
  A script adds them to a demo site and can take them away again. Once added, the proposal
  stays waiting on its own, so there's nothing to re-run.
- Try it: open /sign-in and click Open the demo.

### Agents suggest edits to your page copy (PRD 58) · New
- Ask your agent, like Claude Code, to rewrite a page's copy. It sends its suggestions with a
  short note, and nothing on the page changes until you say so.
- The editor shows each suggestion over the page as a diff: the old text above the new, with
  what changed highlighted and the blocks it touches outlined. Accept everything, accept one
  field at a time, or decline.
- Accepted text goes into the draft, so you publish when you're ready. If the page changed since
  the agent read it, the editor tells you and never saves over the newer text.
- Waiting suggestions are listed at Admin → Agents beside the other proposals.
- Try it: turn on propose_page_edit in Admin → Agents, open a page in the editor and use Edit
  copy with an agent.

### Use-case and integration pages (PRD 55) · New
- The site template now has pages for what people run on the starter: pricing page tests, an
  affiliate launch, agent-run growth and self-serve onboarding. There are also pages for the
  services it connects to: Stripe, Slack, Claude Code and other MCP clients, and Railway.
- Each page sets out what you get, links to the matching docs, answers the common questions, and
  walks you through trying it in the read-only demo.
- A new Solutions menu in the header lists all eight, and the footer links to both index pages.
  Search engines get the steps and related pages as structured data, and every page is in the
  sitemap. Free tools now sit in the Resources menu.
- Try it: open /use-cases/pricing-page-tests, click Try it in the demo, then Open the demo.

### Addresses ending in a slash go to the real page · Fixed
- Opening a site address with a slash at the end, like /pricing/, now takes you to /pricing
  instead of showing an empty page. Search engines see one address per page, and a missing page
  with a slash gets a proper "not found".
- The query is kept, and it works for other languages too: /fr/ opens /fr.

### Agents write your test variants (PRD 57) · Improved
- Test variants now come from the agent you already use, like Claude Code, instead of a model key
  on your server. Select a section in the editor, say what to try ("lead with the price") and
  copy the prompt into your agent.
- The agent rewrites the section's text and saves a draft split test, with the original as the
  control. Links, images and layout stay as they are, and nothing runs until you start it.
- The draft shows up in the editor while you wait, with "Review and start".
- If the page changes while you have it open in the editor, for example because an agent added
  a test, the editor stops saving and offers to reload instead of saving over it. Your edits stay
  until you choose.
- Setup now asks you to connect an agent instead of adding a model key.
- Try it: Admin → Pages, open a page, select its hero, then Test with an agent.

### Serve your site in more languages (PRD 54) · New
- Add languages in Site settings, then translate any page by hand in the editor, or hand it to
  an agent like Claude Code: it reads the page and saves a draft for you to check and publish.
  Each language gets its own address, like /fr/pricing.
- Translated pages are drawn by the server in their language, with hreflang tags so search
  engines show each visitor the right one, and they join the sitemap.
- Visitors get a language switcher in the footer once a page is in more than one language, and
  Stripe Checkout opens in the language they were reading.
- Try it: Admin → Site settings → Languages, add French, then open a page in Admin → Pages and
  click Translate.

### Bandits that chase revenue, and learn what works for each audience (PRD 53) · New
- A multi-armed bandit can now reward revenue instead of conversions: it sends more visitors to
  the variant that brings in the most money per visitor, counted from each new customer's first
  payment after tax. Other testing tools only see events; this reads your own billing.
- It can also learn per device or per source: phones can get one variant and visitors from search
  another. Each audience splits its own traffic until every variant has enough visitors in it.
- Results show revenue and revenue per visitor for each variant, and say which variant is best for
  each audience ("Best for phones: Variant B").
- Try it: Admin → Experiments → New experiment, choose Multi-armed bandit, then Reward: Revenue and
  Learn per: Device.

### Write test variants with AI, right in the editor (PRD 52) · New
- Select a section, say what to try ("shorter", "lead with the price") and get up to four
  rewrites of its text, each with a name and why it might win.
- Tick the ones worth testing and one click turns the section into a split test, with the
  original as the control. Links, images and layout stay exactly as they were.
- Your API key stays on the server. Without one, the panel says how to switch it on.
- Try it: open a page in the full editor, select a section, and use Test with AI in the Style
  panel.

### Let agents run your tests, with you approving each change (PRD 51) · New
- Any tool that changes something can now be set to Approval: an agent (Claude, Cursor or any MCP
  client) asks, you see exactly what it wants to do, and nothing happens until you approve.
- Agents can draft a test from one change (a new headline, button label or pricing highlight),
  start it, read the results and keep showing the winner to the audience it won.
- You get an alert when something is waiting, the sidebar shows how many, and every decision is
  in the audit log. Approved changes run as you.
- Try it: Admin → Agents, set "Create experiment" to Approval, then ask your agent to test a new
  headline.

### Site pages are ready to use sooner (PRD 50) · Improved
- Pages arrive drawn by the server, and the browser now picks them up as they are instead of
  drawing them a second time, so buttons and menus respond sooner, most of all on slower phones.
- Try it: open any page of the site on a phone.

### Keep showing a variant to the audience it won (PRD 49) · New
- When a finished test shows a variant won for phones, or for visitors from search, one click
  keeps showing it to just them. Everyone else gets the page as published.
- They get it on first load, with no flicker, and search engines still see the published page.
- The page lists who sees what, and you can stop any of it there.
- Try it: open a finished page test, go to By audience, and click "Show … to …" under a group.

### Get a Slack message when something needs you (PRD 48) · New
- Paste a Slack webhook (or any https:// webhook) and hear about the moments that matter: a test
  with a winner ready to call, a test that reached its end date, a new affiliate application, and
  a customer's failed payment.
- Each alert links straight to the right admin screen and goes out once. Switch off any you don't
  want.
- Failed sends are retried for a few hours; anything that still didn't arrive shows why, with a
  button to try again.
- Try it: Admin → Alerts.

### See what's left to set up before you can sell (PRD 47) · New
- A checklist of everything the product needs switched on: payments, emails, sign-in, the
  marketing site, search and agents. Each says whether it's done, needed or optional, what it
  unlocks and what to do next, with a link to the guide.
- Keys and secrets only show as set or not, and Stripe says whether it's in test or live mode.
- The overview points you to it while anything needed is left.
- Try it: Admin → Setup.

### Connect Claude Code or Cursor with an access token (PRD 46) · New
- Make a token in your account and agents outside the browser can use the app's tools as you, no
  copying cookies out of developer tools.
- The token is shown once, with a ready-to-paste Claude Code command and a config block for
  Cursor and VS Code.
- Each token has a name, an optional expiry and a last-used time. Revoke one and anything using
  it stops on its next call. Tokens only work for agents, never to sign in.
- Try it: Account → Tokens.

### Creators can share a coupon code where links don't work (PRD 45) · New
- Podcasters and video creators can make a code like ADA20. Listeners type it at checkout, get
  the group's discount, and the sale is credited to the creator, no link or cookie needed.
- The first code is suggested from your name; each code shows how many customers used it and
  can be turned off with a switch.
- Admins choose each group's discount and see every affiliate's codes. Codes stop working by
  themselves when an affiliate is suspended or leaves.
- Try it: Affiliates → Coupon codes. Admins: Admin → Affiliates → Groups → a group's settings.

### See a test's results by device and by where visitors came from (PRD 44) · New
- A test that wins on desktop and loses on phones looks flat overall. Results now split by
  device and by source (search, social, other sites, direct), with the same numbers as the whole
  test.
- When groups disagree, it says so in one line before you ship a variant to everyone.
- A group with too few visitors says it can't be called yet instead of showing a confident chance.
- Try it: open a running test in Admin → Experiments and scroll to By audience.

### Schedule a test to start and stop by itself (PRD 43) · New
- Set a test to start on launch morning and stop after 7, 14 or 28 days, or after as long as the
  sample-size estimate says it needs. It runs the planned length with nobody watching the clock.
- At the stop it pauses and asks you to pick a winner; it never picks one for you.
- If the page isn't ready at the start time, the test starts as soon as it is, and Needs a
  decision tells you it's late.
- Try it: Admin → Experiments → New experiment → Schedule, or a draft's Setup panel.

### Email a tool's result to yourself (PRD 42) · New
- Every free tool has "Email me this" beside Copy link: type your address and the link to your
  exact result is in your inbox, ready to pick up later.
- Tick the box to also get new tools and guides; the same email confirms that first.
- New subscribers can now start a welcome sequence in Loops, which knows where they signed up.
- Try it: any calculator under Free tools.

### A daily email when a test needs a decision (PRD 26) · New
- Admins get one email a morning listing the tests that are ready to call, have a traffic split
  that's off, have run long with no clear winner, or are drafts left idle.
- No flags, no email; each test links back to Admin → Experiments.
- Try it: set up email, then run a test until it's flagged on the experiments dashboard.

### Split test arms show in Layers (PRD 22) · Improved
- In the page editor, Layers now lists each arm of a split test by its variant's name, with the
  blocks inside it.
- Picking an arm, or anything inside one, in Layers switches the canvas to that arm.
- Try it: Admin → Pages → open a page with a split test → Layers.

### Search and calculator links open with their results (PRD 40) · Fixed
- Opening a link to an answers or docs search now shows its results straight away, instead of the
  full list.
- A shared calculator link opens with the numbers it was shared with.
- Try it: /docs?q=webhook or /answers?q=stripe.

### Read the docs without signing in (PRD 40) · New
- Public docs explain every part of the product, from running it locally to billing, the page
  editor, tests, affiliates and the admin panel, grouped by section.
- Search the docs and see each matching page with the line that matched; a result opens at the
  section it's in. Press `/` on any doc to search.
- Each doc has every other doc beside it, "On this page" on wide screens and links to the docs
  before and after it. On phones both lists fold above the text.
- The API reference moved to `/docs/api`.
- Try it: `/docs`, or Docs in the site's Resources menu and footer.

### Write long posts in the page editor (PRD 39) · New
- A new Article section takes Markdown: headings, lists, tables, quotes, links, images and code.
  The page shows it formatted as you type, and the panel counts the words and minutes to read.
- Articles with two or more sections get an "On this page" list beside the text, folded above it
  on phones, with the section being read marked.
- Two new guides use it: writing a long post, and getting found by search engines and assistants.
- Try it: Admin → Pages, open a page, Insert → Article. Or read `/guides/write-an-article`.

### Old answer links keep working, and a changelog feed (PRD 41) · Improved
- Renaming a published answer, a topic or an author sends anyone with the old link to the new
  address.
- The changelog has an RSS feed, so readers can follow every release in their feed reader.
- Admin → Analytics → Content flags pages whose new visitors have halved since the window before,
  next to pages nobody has changed in six months. Sort by "Needs a look" to see both first.
- Try it: `/changelog/rss.xml`, or Admin → Analytics → Content.

### See which pages bring in customers (PRD 38) · New
- Every visitor's first page, the site that sent them and their campaign tags are kept, then
  credited to their account when they sign up and to their organisation when it first pays.
- Admin → Analytics → Content lists each page with its new visitors, how many went on or left,
  and the sign-ups and paying customers whose first page it was. Pages nobody has changed in
  six months are flagged as stale.
- A funnel follows first visits through trying a tool or a download to signing up and paying.
  Choose a page to see the funnel for visitors who landed there.
- The user and organisation panels in the admin show where each one first came from.
- Try it: Admin → Analytics → Content.

### Comparison summary reads properly with one even row · Fixed
- With one row the same on both sides, a narrowed comparison now says "The other one is the
  same on both".

### Comparison pages and case studies (PRD 37) · New
- Three new site blocks: a comparison matrix with an honest verdict for each side on every row,
  an alternatives list with what each option is best for, and a case study with the result in
  big figures, the story in chapters and the client's own words.
- Visitors can narrow a comparison to the rows where the two sides differ, and the matrix
  stacks neatly on a phone.
- A case study can't be published until **Client approved** is on, so nothing goes public
  before the client agrees.
- The template adds three pages: the starter vs building it yourself, alternatives to building
  from scratch, and a case study of this site, linked from the footer.
- Try it: open /compare/starter-vs-building-it-yourself, or insert a Comparison block in the
  page editor.

## 2026-11-28

### Grow an audience: email signups, a contact form and gated downloads (PRD 35) · New
- Visitors sign up from the footer or an Email signup block. They confirm from an email before
  anything else is sent, and every email has a one-click unsubscribe that needs no sign-in.
- The contact form stores each enquiry and emails it to you; it checks fields as you go and
  keeps what was typed if sending fails.
- A Gated download block emails a link to a guide or file, with an optional box to subscribe too.
- Admin → Audience lists subscribers, enquiries and downloads with 30-day trends, filters, a side
  panel, mark-handled and CSV export.
- Signups, confirmations, enquiries and download requests can be experiment goals.
- Try it: sign up in the site footer, then open Admin → Audience.

### Answer the questions buyers ask, one page each (PRD 34) · New
- `/answers` is a library of buyer questions, each answered on its own page: the direct answer
  in the first lines, the full answer with an "On this page" outline, a named author, related
  answers and a next step at the end.
- It searches as you type and keeps the search in the address, so a search can be shared.
  Topic chips show how many answers each topic has. Each topic and author has a page, and a
  feed at `/answers/rss.xml` lists the newest answers.
- Every page tells search engines what it is: canonical address, social tags, and article, FAQ,
  breadcrumb, topic and author structured data.
- Admin → Answers lists answers by status with search. The editor shows the page as visitors
  will see it beside the fields, counts the short answer's words against the 40 to 60 that
  read best, and shows how it looks in search results. Drafts save themselves.
- The site template ships six answers, an Answer cards block on the pricing page, and links in
  the menu and footer.
- Try it: open /answers, or Admin → Answers → New answer.

### Free calculators and a Book a call section (PRD 36) · New
- `/tools` opens with two free calculators: how long an A/B test needs to find a lift, and what
  your MRR will be in a year from price, visitors, conversion and churn.
- Answers move as you type or drag, and the biggest number on the page explains itself in one
  sentence. Nothing is stored: the numbers live in the link, so Copy link shares the exact result.
- Each answer comes with a next step that fits it: run a long test as a bandit, test your price
  when price is your biggest lever, and so on.
- A new Book a call section opens your Cal.com calendar in the page, with the visitor's result and
  the page they came from already in the booking notes. Without a calendar link it falls back to
  email. Set the link on the contact page's section.
- "Used a free tool" and "Opened the booking calendar" can be experiment goals.
- Try it: open /tools.

### Site settings, and renamed pages keep their old links (PRD 33) · New
- Admin → Site settings sets your site's name and one-line summary, a share image for every
  link, your Google Search Console tag and extra robots.txt lines. A live preview shows how a
  link to your site will look in a chat as you type.
- Change a published page's address and its old address now sends visitors and search engines
  to the new one, so links people shared keep working. The editor tells you before you save.
- Every redirect is listed in Site settings, where you can stop one.
- Try it: Admin → Site settings.

### Every page shares with its own card (PRD 33) · New
- Paste a link to any page into Slack, LinkedIn, X or iMessage and it shows a card with the page's
  title and description in the site's own colours and type.
- Cards follow your edits: change a page's title or description and its card changes with it.
- Try it: open /og/pricing.png, or paste a page's link into a chat.

### Search engines and AI assistants can read every page (PRD 33) · New
- Every public page now arrives as finished HTML, so Google, ChatGPT, Claude and Perplexity read
  its words without running any JavaScript, and visitors see the page before the app loads.
- Each page carries its title, description, canonical address and share card tags, plus
  structured data: your organisation on the home page, breadcrumbs, FAQ answers and your plans
  with their prices.
- Addresses with no page now say so with a real "not found", and the app's own screens stay out
  of search results.
- New: `/sitemap.xml`, `/robots.txt`, and `/llms.txt` with `/llms-full.txt`, the files assistants
  read to learn a site. They list published pages only and update when you publish.
- Try it: open /llms.txt, or view the source of /pricing.

### Act as a user, ban accounts, and an audit log of every admin change · New
- Admins can act as a user to see what they see. They give a reason, a banner shows who they're
  acting as and the time left, and one click takes them back. Password, sign-in, billing and
  deletion stay off limits while they do.
- Ban an account for a day, a week, a month or until lifted, with a reason; it's signed out
  everywhere at once. End a single session or all of them.
- Every admin change needs a passkey sign-in from the last 15 minutes. The app asks for it, or
  helps add one, and carries on with the change.
- Admin → Audit lists every admin change: who, what, to which record, from where, and anything
  changed while acting as someone. Entries can't be edited or deleted.
- Try it: Admin → Users → pick someone → Impersonate, then open Admin → Audit.

### Sign in your way, a guided first run and a design system · New
- Sign in with a password, an emailed link, a passkey or Google and GitHub when configured. The
  page remembers how you signed in last. Two-factor codes and backup codes protect an account,
  and known-breached passwords are refused.
- New accounts get a short onboarding: about you, create or join a workspace, invite your team.
  The dashboard then keeps a checklist of what's left.
- The app has a sidebar shell with an organisation switcher, a user menu that switches between
  signed-in accounts, and a command palette (⌘K).
- Account settings cover profile, security (password, two-factor, passkeys, sessions), linked
  sign-ins and deleting the account.
- `/design-system` shows every component, token and pattern the app is built from.
- Try it: sign up at /sign-up, or open /design-system.

### Test against any event you measure, with the real conversion rate (PRD 32) · Improved
- An experiment's goal is now any event the product records: a page view, a click on a given
  link, a sign-up, a checkout, a payment. Combine up to five, counted when any or all of them
  happen.
- New experiment is a full page. It explains what changes, the goal, and fixed split versus
  multi-armed bandit, and starts the "How long it takes" estimate from the page's measured
  conversion rate and daily visitors over the last four weeks.
- Try it: Admin → Experiments → New experiment.

### See who visits, what they do and who bounces (PRD 31) · New
- Admin → Analytics shows visitors, sessions, page views and bounce rate for the last 7, 30 or
  90 days, a chart by day, your top pages with their bounce rates, and the sites that send you
  visitors.
- Every event the product sends is listed with what it means and how often it happened, so you
  can see what is measured at a glance.
- It's measured on your own database, so it works with no analytics account. PostHog still gets
  every event when you set a key.
- Try it: Admin → Analytics.

### Go from clone to live in one sitting · New
- A getting-started guide walks through every step: your own copy, the local database, your
  admin account, the marketing site, a deploy to Railway and your own domain.
- Each step says how long it takes and what you should see, and a table covers what to do when
  something goes wrong.
- Try it: the README's Quick start, or Admin → Docs → Getting started.

### Download a test's daily numbers · New
- Download CSV, beside a test's chart, saves every variant's visitors, conversions and
  conversion rate for each day, with running totals, ready for a spreadsheet.
- Try it: Admin → Experiments → open a test → Over time.

### Empty layouts say how to fill them · Improved
- In the page editor, an empty page, section, row or grid now says what to do: drag a block
  in, or select it and click a block in Insert. The hint never shows on the live site.
- Try it: Admin → Pages → open a page → add a Section from Insert.

### A mega menu in the site header · New
- Product, Resources and Company now open a full-width menu: a short intro, every page in that
  section with an icon and a line about it, and a featured card with an image.
- Menus open as you hover, glide from one to the next, and close when you move away or press
  Escape. They work from the keyboard too.
- On phones and tablets the menu is a full-screen drawer where each section folds open.
- Admins edit every label, description, icon and card in the page editor, like any other text.
- Try it: hover Product in the header at starter.withseismic.com.

### Start an A/B test in one step, and know how long it will take (PRD 25) · New
- Three ready-made tests: a new hero headline, a new label on the main button, or the pricing
  page's middle plan highlighted as "Most popular". Write the new wording and Variant B is
  built for you, ready to start.
- The button test counts clicks on that button, so there's no goal to set up.
- Before you start, see how many visitors the test needs to find the lift you care about, and
  how many days that takes at your traffic.
- Pricing plans can highlight one plan with a label in the editor, test or no test.
- Try it: Admin → Experiments → New experiment → Start from.

### Pages no longer show the header twice · Fixed
- The editor's Sections list offered the site header and footer, so either could be dropped into
  a page and appear twice. They're no longer offered, and a page that already holds one shows
  only the shared header and footer.

### See everything that's shipped, on its own page (PRD 24) · New
- The site has a changelog: every new feature, improvement and fix, newest first, each with
  where to try it.
- It's the same list the team writes with each change, so it can't fall behind.
- A "New" marker on the Changelog link, and on "What's new" in the app's sidebar, says when
  something has shipped since you last looked.
- Try it: starter.withseismic.com/changelog.

### Read-only accounts for demos and reviewers · New
- Give someone the Viewer role and they can open the whole admin panel, the reports and the page
  editor, but nothing they change saves, their own account included.
- Good for a public demo login, or a teammate who only needs the numbers.
- Try it: Admin → Users, pick a user, then Role → Viewer.
- A public demo can show that login on the sign-in page, with a button that signs straight in.
  Try it: the sign-in page at starter.withseismic.com.

### Give the API and the MCP endpoint hosts of their own · New
- Point `api.<your domain>` and `mcp.<your domain>` at the web service and set two variables:
  the API answers on its own host, and agents connect to `https://mcp.<your domain>`.
- Admin → Agents shows that address under "Connect an agent".
- Try it: the demo at starter.withseismic.com, api.starter.withseismic.com and
  mcp.starter.withseismic.com.

### Let AI agents use your app, safely (PRD 29) · New
- Browsers with WebMCP now see tools on every page: an agent can look up pricing, the affiliate
  terms and the site's pages for anyone, and a signed-in user's account, subscription and
  affiliate earnings for them, without scraping the screen.
- Admins get admin tools too: the overview, the experiments dashboard and results, the
  affiliate applications, and the handbook, so an agent can list, read and search how every
  part of the product works before helping you change it.
- Remote agents connect over MCP at `/api/mcp` and act as the signed-in session they send.
- An agent can only do what the person could already do in the app. Tools that change things
  (deciding an affiliate application, starting or stopping a test) are off until you turn
  them on.
- Admin → Agents shows each tool's use over 30 days and the latest calls, lets you switch tools
  on and off or reword what agents are told, and runs any tool as you. What agents send is never
  stored.
- Try it: Admin → Agents.

### Grow your affiliate program (PRD 27) · New
- Affiliates get a dashboard: visits, sign-ups, paying customers and earnings over the last 30
  days, each with a daily trend, conversion from visit to sign-up and from sign-up to paid,
  their pending, approved and paid balances, and the next payout date.
- A link builder: pick any published page, add a campaign tag such as `newsletter`, and copy
  the link. A table shows each tag's visits, sign-ups, paying customers and earnings, and each
  commission says which tag it came through.
- Affiliates choose which emails they get: when their application is decided, when they earn a
  commission and when they're paid. Admins are emailed when someone applies.
- Admin → Affiliates now opens on an overview: 30-day trends for visits, referred sign-ups,
  referred revenue and commissions, the top affiliates by referred revenue, applications
  waiting and open flags.
- Give one affiliate their own rate from their page. It applies to payments from then on, and
  the page shows who changed it and when.
- Self-referral flags: a customer with the affiliate's own mailbox or company domain, a customer
  who signed in from the affiliate's IP address, or an affiliate with an unusual share of
  refunds. Dismiss a flag, or reverse the referral's unpaid commission.
- A Partner program page for the marketing site, with the live rate, how long it lasts, the
  cookie and payouts, and a button to apply.
- Try it: Affiliates, Admin → Affiliates, and Admin → Pages → Install site template for
  `/partners`.

### Build pages from layers, like in a design tool (PRD 23) · New
- Pages are now made of small layers you can nest: sections, stacks, rows, grids, text,
  buttons, images, icons, dividers and spacers. Drag them in from the Insert tab, or click one
  to add it inside the selected layer.
- Most of the template's sections are now made of these layers too, so you can change any
  part of them, such as moving a heading into another column or adding a button to a card.
- Layers shows the whole tree with an icon and a preview of each layer's text. Drag a layer to
  reorder it or move it into another, and use the trail above the Style panel to jump to a
  parent.
- Style a layer per screen size: switch the canvas to Tablet or Phone and your changes apply
  at that size and smaller. A dot marks values that differ from the larger size, with a reset.
- A page can now hold up to 1,500 layers.
- Try it: Admin → Pages → open a page → Insert.

### A handbook for you and your agents (PRD 28) · New
- Admin → Docs explains every part of the product in one place: what it does for the business,
  how it works, where it lives in the code, how to change it, the rules not to break, and how
  to check it. It starts with a checklist for spinning up a new business from the starter.
- A reference page lists every API route, environment variable and page block, built from the
  code each time it's opened, so it never goes stale.
- Search across every page, jump to a section, and copy a page, or the whole handbook, as
  Markdown to hand to a coding agent. Agents working in the repo read the same pages in
  `docs/handbook`.
- Try it: Admin → Docs.

### See every test at a glance (PRD 26) · New
- Experiments now opens on a dashboard: how many tests are running, how many visitors entered a
  test and converted in the last 30 days, and how many finished tests shipped a variant that
  beat the control.
- "Needs a decision" lists the tests that need you: a variant that's ready to call, a traffic
  split that doesn't match its weights (usually redirects, caching or a broken variant), a test
  that has run four weeks without a clear winner, and drafts left untouched.
- Each live test gets a card with the variant in the lead, its uplift and chance to be best, how
  much of the minimum sample it has, and its daily visitors.
- The list filters by status and shows the leader, chance to be best and how long each test has
  run. Admin → Overview shows running tests and those ready to call.
- Try it: Admin → Experiments.

### A/B and multi-armed tests on your pages (PRD 22) · New
- Test what converts without a deploy or a third-party script. Create an experiment on any
  published page, then build each variant in the same editor: a whole copy of the page, or just
  one section by dropping in a Split test block and building each arm on the canvas.
- Pick the goal: a click on a link, a visit to a page, a new account or a paid subscription.
  Each visitor sees one variant, always the same one, and counts once.
- Run a fixed split, or a multi-armed bandit that moves traffic toward the variants that are
  winning after every arm has had its first 100 visitors.
- The experiment page shows visitors, conversions, conversion rate with its range, uplift
  against the control and each variant's chance to be best, with a day-by-day chart. It says
  when there's a winner, and applying it writes the winning version into the page's draft.
- Try it: Admin → Experiments → New experiment.

### A finished marketing site you can edit in place (PRD 21) · New
- The starter now comes with a full site: home, about, features, pricing, guides, blog, contact,
  legal pages and a not-found page, with scroll reveals, count-ups, tickers and smooth page
  transitions.
- Every heading, paragraph, button and image can be changed by double-clicking it in the
  editor. Lists such as plans, questions and cards can be added to and reordered in the Style
  panel.
- Admins can edit straight on the live site: open any page, choose Edit page, double-click
  text to change it, and publish without leaving the page.
- The header and footer are edited once and show on every page.
- Pages now live at their own address, such as `/pricing` or `/features/billing`. Old
  `/p/<address>` links still work.
- Try it: Admin → Pages → Install site template, then open any page.

## 2026-11-27

### Admins run everything from one panel (PRD 20) · New
- Users, organisations, subscriptions, affiliates and pages in one place, with search, paging
  and a details panel for whatever you select.
- Admins can make other people admins, or take the role away.
- Try it: sign in as an admin and open Admin in the sidebar.

### Build and publish pages without a deploy (PRD 20) · New
- A visual editor: drag in sections, stacks, headings, text, buttons, images, spacers and
  dividers, style them in the right panel, and double-click any text to type straight onto the
  page.
- Changes save themselves. Visitors see a page only once you publish it, and later edits stay
  private until you publish again.
- Preview at desktop, tablet and phone widths, with undo and redo.
- Try it: Admin → Pages → New page. Published pages live at `/p/<address>`.

### A new look (PRD 20) · Improved
- Every screen uses a new design system modelled on Framer's editor, in light and dark.
