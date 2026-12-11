---
title: Analytics and the audience
summary: First-party analytics stored in your own database, window.dataLayer for GTM and GA4 with Google Consent Mode v2, a first-party tracking reverse proxy (/api/t/*), PostHog client and server parity, real visitors' page speed, MRR and revenue by plan, and email sign-ups, enquiries and gated downloads.
section: Growth
covers-features: analytics, audience
covers-screens: /admin/analytics, /admin/live, /admin/audience
covers-tools: course_funnel, revenue_report
covers-api: Analytics, Audience, Audience admin, Tracking
covers-env: CONTACT_EMAIL, POSTHOG_PROJECT_KEY, POSTHOG_HOST
sources: apps/server/src/modules/analytics/**, apps/server/src/modules/audience/**, apps/server/src/modules/tracking-proxy/**, packages/contracts/src/analytics.ts, packages/contracts/src/tracking.ts, packages/contracts/src/audience.ts, packages/contracts/src/vitals.ts, packages/contracts/src/revenue.ts, apps/web/src/features/audience/**, apps/web/src/features/admin/analytics.tsx, apps/web/src/features/admin/revenue-report.tsx, apps/web/src/features/admin/events-report.tsx, apps/web/src/features/admin/live.tsx, apps/web/src/lib/analytics.ts, apps/web/src/lib/analytics-core.ts, apps/web/src/lib/analytics-datalayer.ts, apps/web/src/lib/analytics-tags.ts, apps/web/src/lib/presence.ts, packages/contracts/src/live.ts
---

The starter stores every analytics event in your own Postgres, from the browser and the server, so you can see traffic, bounces, sources and conversions with no third-party account. It also collects an audience without a form tool: email sign-ups with double opt-in, contact enquiries and gated downloads.

## What's measured

::video{demo="analytics" title="Analytics and speed"}

Admin → Analytics shows traffic, sessions, bounce rate, top pages, referrers and every registered event with its count, over 7, 30 or 90 days.

Videos on your pages are measured too: **Started a video**, **Watched part of a video** and **Finished a video** are events like any other, and Admin → Analytics → Videos shows each video's views, time watched, depth, completion, skips and most-replayed parts. See [Video analytics](/docs/video-analytics).

Admin → Analytics → **Events** shows your events' ticket sales over the same 7, 30 or 90 days: tickets sold each day, revenue less refunds, where buyers came from by UTM source and referring site, discount codes used, the check-in rate of the events that ended, and a row per event that opens its own report. See [Events](/docs/events#the-report).

- **Page views and engagement.** A page view on each new page, an engaged signal after 10 seconds visible, a "still on the page" beat each further minute it stays visible (never from a hidden tab), and every link followed.
- **Product events** from the browser and server across every module: sign-ups and sign-ins, onboarding, organisations, billing (subscriptions, renewals, upgrades, switching to yearly, and gift memberships), affiliates, store views/cart/checkout/orders, bookings (booked, cancelled, rescheduled, packages), events and tickets (views, registrations, paid tickets, door check-in), courses, newsletter (post views, polls, podcast plays, referrals), community (joins, posts, replies), site search, support chat (started, rated), forms, overlays, paywalls, tool use, email sign-ups, downloads and enquiries.
- **Sessions and bounces** follow GA4's rules. A session is engaged with two or more page views, an engaged signal or any other event; a bounce is a session that isn't engaged.

Every event is named once, in a registry in code. Unregistered names and unexpected properties are dropped. Bots, admins and viewers are never stored from the browser. Paths have ids, queries and fragments removed, and referrers are reduced to a host. Events are kept for 400 days.

> No personal data goes into events: no emails, names, tokens or full URLs. Analytics never slows or fails a request.

## Who's on the site now

Admin → Live opens with how many people are on the site now, the last half hour minute by minute (hover or tap a column to read it), which devices they're on, and their top pages, sources and countries. Under that it lists everyone with a page open in the last 5 minutes, the most recent first, and asks again every 10 seconds. Each row shows the page they're on, how many pages they've seen this visit, where they came from (a campaign's `utm_*` tags, else the referring site, else Direct), their country (when Site settings names your proxy's country header), their device and how long they've been on the site. A signed-in visitor shows their name, plan and workspace, linking to Admin → Users and Admin → Organisations.

- **The cookie banner still decides.** With an opt-in banner, a visitor who hasn't answered yet is never listed and never added to the count: their tab says it's open with a random number it keeps in memory, nothing else, and Live shows those tabs beside the count as pages open with no cookie answer yet (one person can have several open). Once someone says no, their tabs say nothing. No new cookie is set.
- **A long read doesn't keep a visit open forever.** A visible page says it's still open once a minute, but a visit with no click for 30 minutes ends as it always has, and the next click starts a new one.
- **Admins only.** Content editors can't open it, and the read-only demo sees initials instead of names.
- **Right now** at the top of Admin → Overview shows the same count, with its last half hour, beside today's sign-ups, orders and takings (counted exactly as Admin → Analytics counts them, for the UTC day). Each has a small chart of the day so far and how it compares with yesterday by the same time ("Up 2 on yesterday"). The community event on now and any open incident on your status page sit under them, each linking to its screen.

## Content report and funnel

Admin → Analytics → Content answers which pages bring in customers.

- Each visitor's **first touch** (landing page, referring site and `utm_*` tags) is kept, then credited to their account when they sign up and to their organisation when it first pays.
- The **page table** lists each page with its new visitors, sessions that went on or left, and the sign-ups and paying customers whose first page it was. Sort by "Needs a look" to see stale pages (unchanged for 180 days) and falling ones (new visitors halved against the window before).
- The **funnel** follows first visits through taking a step (a tool, a booking, a download or the newsletter) to signing up and paying. Choose a page to see the funnel for visitors who landed there.
- The view, window, sort and filters are kept in the page's address, so a link or a reload shows the same report. Changing them updates the report in place, without a page transition, so a quick second press isn't lost.

The user and organisation panels in Admin show where each one first came from. Experiments count their goals from the same stored events. See [A/B and bandit tests](/docs/ab-and-bandit-tests).

## A course's funnel and revenue

Each course in Admin → Courses has an **Analytics** tab. It follows the people who enrolled, over all time or the last 7, 30 or 90 days: how many enrolled, opened a lesson, completed each lesson in turn and finished (completed every lesson the course has now, so a lesson you add counts against everyone until they've done it). The lesson where most people stop is highlighted, so you know which one to look at first. Under each step it says how many people stopped there, and how many of them left: cancelled a subscription the course started, or had a course purchase refunded. Your own team, admins and viewers, isn't counted. It also shows how many certificates of completion were given.

Below that is what the course brought in, counted only from what your site records. Your team's own checkouts and orders, test ones included, are left out.

- **Subscriptions from the course**: the ones started at the course's own offer, on its page or a lesson's, in any language, with how many are trials. A subscription stays the course's when you change the course's address, and ones from before the change still count.
- **New monthly revenue** from those subscriptions, by currency. A trial adds none until it's paid.
- **Cancelled**: how many of those subscriptions were cancelled, and how many renewed at least once.
- **Store sales, less refunds**: the course sold on its own in the store, its share of each paid order (an order with other things in it counts the course's part), with refunds taken off, by currency. **Refunded** says how many of those sales were refunded, in full or in part.
- **How students got in**: with a plan that includes the course, free, from your email list, added by you, or bought.

**Download CSV** gives the same revenue row by row for the window: the date, whether it was a subscription, a trial, a cancellation, a sale or a refund, the plan or product, the amount and currency, and the lesson the buyer reached. It has no names or email addresses, so the read-only demo login can download it too.

A plan that includes several courses isn't split between them, and neither is a bundle. Refunds of a subscription's payments aren't tied to a course; they're taken off in Admin → Analytics → Revenue. Agents read the same numbers with the `course_funnel` tool.

## Revenue

Admin → Analytics → **Revenue** shows what your subscriptions are worth each month and how that's changing, over the last 6, 12 or 24 months. It reads what Stripe's webhook has already written to your database, so there's nothing to connect and nothing is sent to Stripe.

- **MRR** is monthly recurring revenue: each subscription's plan price a month, times its seats. A yearly price counts a twelfth a month, so a £150 yearly plan is £12.50 of MRR. **ARR** is MRR times twelve.
- **Paying customers** counts workspaces with a paid subscription, and says what your trials would add and how much is past due.
- **Churned** is the last whole month's churned MRR as a share of the MRR that month began with.

**By month** breaks each month's change in MRR into five movements:

| Movement | What it means |
| --- | --- |
| New | A customer's first paid subscription |
| Reactivated | A customer who had cancelled pays again |
| Expansion | A customer pays more: a bigger plan or more seats |
| Contraction | A customer pays less but stays: a smaller plan, fewer seats, or monthly to yearly |
| Churned | A customer stops paying |

**By plan** shows each plan's MRR now, its share and its own movements. Choose a plan above the tiles to narrow everything to it. For one plan, a customer who changes plan counts as churned on the one they left and new on the one they joined.

What counts, and what doesn't:

- Active subscriptions count, and past-due ones while Stripe is still retrying the payment.
- A free trial counts nothing until its first payment is due. Paused and unpaid subscriptions count nothing.
- MRR is at the plan's price, before discounts and tax. Metered usage isn't in it.
- One-off purchases, payment plans in the store and gift memberships aren't MRR. They're in **Paid, less refunds**.
- Several changes to one customer on the same day count once, as their net.
- If you sell in more than one currency, choose the currency above the tiles. Amounts are never converted or added across currencies.

**Paid, less refunds** puts the money that actually came in beside MRR, by the month it was paid: plan invoices, store orders, courses and gifts, each less refunds and lost chargebacks, with tax included. **From the newsletter** is the part of that total credited to a newsletter email: the buyer came from one in the 30 days before they first paid, or before the order.

**Why subscribers cancelled** counts the reasons people pick when they cancel in Stripe's Customer Portal, such as "It's too expensive". To ask for a reason, turn on the cancellation reason in your Stripe portal settings. What a subscriber types in the comment box isn't stored.

**Latest changes** lists the most recent movements with the workspace behind each one. The read-only demo login sees the same totals and charts, and no customer's changes at all: a day, a plan and an amount can point at a customer even without a name.

> Upgrades, downgrades and seat changes are recorded from the day this view shipped. Before that day, each subscription counts at the price it had then, all the way back to its start, so earlier plan changes don't show as expansion or contraction.

If you had subscribers before your site kept each subscription's price, the page tells you what it can't yet count:

- A subscription with no price on record counts as nothing until its next renewal or change. That event says what it pays, and the months before it are then counted at that price too, back to the month it started. Until then a warning says how many there are.
- A subscription that ended before any price was recorded can't be counted. The page names the date: months before it leave those subscriptions out.
- While either affects the last whole month, **Churned** shows a dash rather than a rate worked out from too small a start.
- **ARR** is the rounded MRR times twelve, so a £190 yearly plan shows as £189.96.

Agents read the same numbers with the `revenue_report` tool, which names no customer.

## Speed

Admin → Analytics → **Speed** shows how fast your site is for real visitors, measured in their own browsers: Google's Core Web Vitals for the whole site and for each page. Choose the last 7 or 28 days, and **All devices**, **Mobile** or **Desktop**. Tablets count as mobile.

Each metric has a tile with its 75th percentile: three in four visits were at least that good. It's banded the way Google bands it, with **Needs work** between Good and Poor:

| Metric | What it measures | Good | Poor |
| --- | --- | --- | --- |
| LCP, Largest Contentful Paint | How long until the page's main content is on screen | 2.5 s or less | Over 4 s |
| CLS, Cumulative Layout Shift | How much the page jumps around while it loads | 0.1 or less | Over 0.25 |
| INP, Interaction to Next Paint | How quickly the page answers a tap, click or key | 200 ms or less | Over 500 ms |
| TTFB, Time to First Byte | How long the server takes to start answering | 0.8 s or less | Over 1.8 s |

**Pages** lists the most sampled pages, up to 100, with each metric for each one, so the slow ones stand out. **Experiments** shows LCP and CLS for each variant of a test. A test's results page also says when a variant loads meaningfully slower than the control: its LCP at least 10% and 200 ms worse, once each side has 50 readings.

One visit in four to a site page reports, measured on the page it landed on. The app's own screens, bots and admins aren't counted. No cookie is set for it and nothing goes to PostHog, so it's collected even when the cookie banner asks first. Readings are kept for 90 days.

When a page's LCP or CLS is Poor for a day, from at least 50 readings, Admin → Alerts can tell you; see [Webhooks and alerts](/docs/webhooks-and-alerts). The weekly site audit in [Automations](/docs/automations) lists slow pages too.

## `window.dataLayer`, GTM and Consent Mode v2

Every allowed browser event automatically mirrors onto `window.dataLayer` in GA4/GTM format, so Google Tag Manager and Google Analytics 4 work out of the box without hand-wiring custom tag triggers:

- **Standard event names and shared `event_id`**: registered events map cleanly via `packages/contracts/src/tracking.ts` (`toDataLayerEvent`) to standard GA4/GTM names (`page_view`, `view_item`, `add_to_cart`, `begin_checkout`, `purchase`, `generate_lead`, `sign_up`, `search`, `schedule`, etc.), always carrying `starter_event` and a shared 32-character `event_id` so browser tags and server-side conversions deduplicate cleanly.
- **Ecommerce hygiene**: store milestones (`view_item`, `add_to_cart`, `begin_checkout`, `purchase`) automatically push `{ ecommerce: null }` first so previous item arrays never bleed into the next event.
- **Google Consent Mode v2**: on boot, `pushConsentMode("default", …)` emits `analytics_storage`, `ad_storage`, `ad_user_data`, and `ad_personalization` matching your cookie banner state, then emits `consent update` whenever a visitor accepts or revokes consent.
- **Zero noise**: `window.dataLayer` pushes are paused automatically in preview links, embedded editor/compare frames, and impersonated admin sessions.

## First-party tracking reverse proxy (`/api/t/*`)

Third-party analytics scripts and ad-conversion endpoints are routinely blocked by browser privacy extensions. The server mounts an allowlisted, SSRF-proof first-party proxy under `/api/t/*` on your own domain:

| Endpoint | Purpose |
| --- | --- |
| `POST /api/t/collect` | First-party conversion collector feeding Meta CAPI, Pinterest CAPI, TikTok Events API, GA4 Measurement Protocol, and Server-Side GTM under one shared `event_id`. |
| `ALL /api/t/ph/*` | Allowlisted PostHog reverse proxy (active when `POSTHOG_PROJECT_KEY` is set). Strips session cookies and `Authorization` headers before forwarding upstream, routes US/EU static assets to PostHog's asset CDN, and enforces cookie consent server-side. |
| `GET /api/t/gtm.js` | First-party Google Tag Manager script proxy (active when `GTM_CONTAINER_ID` is set; proxies from `SGTM_ENDPOINT`'s origin when configured, otherwise `www.googletagmanager.com`). |
| `GET /api/t/gtag.js` | First-party GA4 `gtag.js` script proxy (active when `GA4_MEASUREMENT_ID` is set). |
| `GET /api/t/config` | Lightweight public flags telling the browser whether GTM, GA4, or the PostHog proxy is active (never exposes secrets). |

When `GTM_CONTAINER_ID` or `GA4_MEASUREMENT_ID` is set on the server, the browser automatically loads `/api/t/gtm.js` (or `/api/t/gtag.js` with `send_page_view: false` since `window.dataLayer` already pushes every SPA `page_view`) once the visitor grants tracking consent. Staff accounts and preview frames never load tracking scripts.

## PostHog

PostHog is optional. With keys set, it receives every browser **and** server event as well, for funnels and retention. Your own Postgres store keeps working either way.

| Variable | Where |
| --- | --- |
| `POSTHOG_PROJECT_KEY`, `POSTHOG_HOST` | The server (forwards every stored server event via `eventStore.onRecorded` without duplicating client events, and activates `/api/t/ph/*`) |
| `VITE_POSTHOG_PROJECT_KEY`, `VITE_POSTHOG_HOST` | The web app; compiled into the build, so rebuild after changing them |
| `VITE_POSTHOG_PROXY` | Optional on the web app; defaults to `true` (routes `posthog-js` through `/api/t/ph`). Set to `false` to send directly to `VITE_POSTHOG_HOST`. |

Autocapture, session recording and automatic page views stay off in PostHog.

## Adding another analytics platform

The starter is built so you can plug in another analytics provider (Plausible, Mixpanel, Amplitude, Segment, ClickHouse, etc.) without touching any feature component:

- **Browser provider**: add a `ClientAnalyticsPlugin` (`{ name, track(event, properties, eventId), identify, reset }`) and register it with `analytics.use(...)` in `apps/web/src/lib/analytics.ts`. It automatically inherits cookie consent, preview/impersonation pausing, sensitive-key stripping, and shared `eventId`s.
- **Server provider**: attach a listener to `eventStore.onRecorded` in `apps/server/src/modules/analytics/analytics.ts` (filtering `source === "server"` if your browser plugin already captures client events).
- **Ad / conversion platform (CAPI)**: see [Product feeds and conversion tracking](/docs/product-feeds-and-meta#adding-another-conversion-platform) and the full code walkthrough in `docs/handbook/13-analytics.md` and `docs/handbook/43-product-feeds.md`.

## Your audience

::video{demo="audience" title="Audience"}

- **Email sign-ups.** The footer's sign-up form and the **Email signup** block take an address and a consent line. The visitor confirms from an email before anything else is sent. Every audience email carries a one-click unsubscribe link that needs no sign-in.
- **Enquiries.** The contact page and the home page's contact section post to the server. Each enquiry is stored and emailed to `CONTACT_EMAIL`, or to every admin when that's unset, with the visitor's address as the reply-to.
- **Gated downloads.** The **Gated download** block emails a link to a file. An optional opt-in box also signs the address up, and opening the link confirms it. The template's guides page offers a launch checklist; add the download itself from the Downloads tab.

The forms never reload the page and keep what was typed if sending fails. The links in the emails open pages under `/email/` that are never indexed. They post the token rather than acting on the click, so mail scanners that open links don't confirm or unsubscribe anyone. Each shows the same card, which Admin → Design draws live with its pieces.

Spam protection is built in: a hidden honeypot field, a minimum time to fill the form, and a shared limit of 20 posts per address every 10 minutes.

## Admin → Audience

Admin → Audience has three tabs, **Subscribers**, **Enquiries** and **Downloads**, each with counts, 30-day sparklines, status and source filters, a side panel per row and CSV export. Mark an enquiry handled and the panel moves to the next new one.

The audience's emails go out once email is set up (`RESEND_API_KEY` and `EMAIL_FROM`). Until then Admin → Audience says "Email isn't set up" and what isn't sent, and in development an unsent email is logged with its link so you can try the flow without a provider. Your list stays in your own database, and the newsletter sends to it. See [Email](/docs/email).

Sign-ups, confirmations, enquiries and download requests are goal events, so experiments and Admin → Analytics can count them.
