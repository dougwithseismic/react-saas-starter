---
title: Analytics
summary: The event registry, first-party capture into Postgres with sessions and bounces, Admin → Analytics, the conversion query experiments use, and PostHog as an optional extra.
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

PostHog is optional. With a key, it gets every event as well, for funnels and retention.

## How it works

### The registry

`analyticsEvents` in `packages/contracts/src/analytics.ts` lists every event. Each has:

| Field | Meaning |
| --- | --- |
| `label`, `description` | How Admin → Analytics and the goal picker name and explain it |
| `source` | `client` (sent by the browser) or `server` |
| `category` | `site`, `account`, `organization`, `billing` or `affiliate` |
| `goal` | Whether an experiment can count it as a conversion |
| `goalFilter` | What a goal step can narrow it by: `path` (page views) or `href` (link clicks) |
| `properties` | The properties kept with it; anything else is dropped |

The server's `AnalyticsEvent` type is the registry's server events (`ServerEventName`), and the
browser's `analytics.track` accepts its client events (`ClientEventName`). A name that isn't
registered is a type error, and the ingest endpoint drops it.

Browser events: `page_viewed`, `page_engaged` (10 seconds visible, once per page view),
`link_clicked` (`href`, `external`), `auth_flow_completed` (`action`, `method`), `signed_out`,
`magic_link_requested`, `onboarding_step_completed` (`step`, `role`, `choice`, `invited`),
`onboarding_completed`, `two_factor_enabled`, `account_deleted`, `account_action_completed`,
`organisation_created`, `organisation_switched`, `organisation_action_completed`,
`billing_plans_viewed`, `affiliate_referral_visit`, `affiliate_applied`, `tool_used` (`slug`, once per
tool visit), `booking_opened` (`slug` on a tool page). Server events: `account.*`, `session.*`,
`organization.*`, `billing.*`, `affiliate.*` (the table in Admin → Analytics lists each with
its meaning).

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

`apps/web/src/lib/analytics.ts` exports the `analytics` singleton with two plugins:

- **First-party** (`lib/analytics-first-party.ts`), always on. It queues events and posts them
  to `POST /api/events` every 5 seconds, at 20 events, and when the page is hidden (with
  `sendBeacon`). Each event carries its age in milliseconds; the server dates it from its own
  clock, so a wrong client clock can't move it. The session id lives in `sessionStorage` and
  rotates after 30 minutes without an event.
- **PostHog**, when `VITE_POSTHOG_PROJECT_KEY` is set. `page_viewed` is sent as `$pageview`
  with `$current_url`. Autocapture, recording and automatic page views stay off.

`Root` in `app/router.tsx` tracks `page_viewed` on each new pathname and starts
`watchEngagement` for it. `watchLinkClicks` (one capture-phase listener) tracks every followed
link. `track` drops sensitive keys and non-scalar values before any plugin sees them.

### Ingest (`POST /api/events`)

Public, rate limited to 120 requests a minute per address, always 204. It sets `exp_vid` when
missing, then stores nothing for bots (`isBot`) or signed-in admins and viewers. Otherwise each
event goes through `clientEvents`: only registered client events, properties filtered by the
registry (`eventProperties`), paths through `cleanPath` (ids replaced, query and hash dropped),
link addresses through `cleanHref` (a path on this site, else origin and path), referrers
reduced to a host other than our own.

### Server capture

`createAnalytics(env, logger, store)` fans each server event out to the store and, with
`POSTHOG_PROJECT_KEY`, to PostHog, behind `protectAnalytics`. Billing and affiliate events are
held until the webhook transaction commits. Webhook events without a known user (sent as
`organization:<id>`) are stored with no user id.

### Sessions, engagement and bounces

Following GA4: a session is *engaged* with two or more page views, a `page_engaged`, or any
event other than a page view. A *bounce* is a session that isn't engaged. Bounce rate is bounces
over sessions; a page's bounce rate counts the sessions that started on it.

### Metrics

`apps/server/src/modules/analytics/metrics.ts`, in SQL over UTC days:

- `overview(days)` (`GET /api/admin/analytics/overview?days=7|30|90`, default 30): totals,
  daily visitors, sessions, page views and bounces, top 25 pages, top 10 referrers, and every
  registered event with count, unique visitors and last seen.
- `conversion({ path, goal, days })` (`POST /api/admin/analytics/conversion`, read-only): the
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
  is dropped). Visitors already signed in aren't new arrivals and get no row. The row is kept past the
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

## Where it lives

- `packages/contracts/src/analytics.ts`: `analyticsEvents`, `analyticsLimits`, `eventProperties`, goal schemas, `stepMatches`, `describeGoal`, response schemas.
- `packages/db/src/schema/analytics.ts`, `packages/db/drizzle/0011_analytics-events.sql`,
  `0018_measuring-content.sql` (`first_touches`).
- `apps/server/src/modules/analytics/attribution.ts`: first touch capture, sign-up and payment
  copies, `forUser`, `forOrganization`; `plugin.ts`: the sign-up hook.
- `apps/server/src/modules/analytics/analytics.ts`: `AnalyticsSink`, `createAnalytics`, `protectAnalytics`.
- `apps/server/src/modules/analytics/store.ts`: `createEventStore`, `clientEvents`, cleaners.
- `apps/server/src/modules/analytics/metrics.ts`: `overview`, `conversion`, `content`
  (`contentReport`), `stepCondition`.
- `apps/server/src/modules/analytics/routes.ts`: ingest and admin routes.
- `apps/web/src/lib/analytics.ts`, `analytics-core.ts`, `analytics-first-party.ts`.
- `apps/web/src/features/admin/analytics.tsx`, `content-report.tsx`, `first-touch.tsx`,
  `features/analytics/queries.ts`.

## Change it

### Add an event

1. Add an entry to `analyticsEvents` with its label, description, source, category, `goal`
   and allowed `properties`. Use `area.past_tense` for server events and `snake_case` for
   browser events.
2. Server: call `analytics.capture("project.created", userId, { organizationId })` after the
   write succeeds (inside a billing listener, in `context.afterCommit`). New property names also
   need copying through in `protectAnalytics`.
3. Browser: call `analytics.track("project_created", { plan })` in the mutation's `onSuccess`.
4. It shows in Admin → Analytics at once and, if `goal` is true, in the experiment goal picker.

### Use another provider

Server: add a sink in `createAnalytics`. Browser: `analytics.use(...)` another plugin in
`lib/analytics.ts`. The first-party store keeps working either way.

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
- Metrics are computed on the server; the browser only lays them out.

## Check it

```sh
pnpm --filter @repo/server exec tsx --test tests/unit/analytics.test.ts tests/unit/providers.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/analytics.test.ts tests/integration/measuring-content.test.ts
pnpm --filter @repo/web exec vitest run tests/analytics-first-party.test.ts tests/analytics.test.ts tests/posthog.test.ts
```

- The integration test covers ingest filtering, bots, admins, server events, sessions and
  bounces by page, referrers, conversions with `any` and `all` across browser and server
  events, 401 and 403, and pruning. `measuring-content.test.ts` follows a visitor from a tagged
  landing to sign-up and payment and checks the report's rows, the funnel, stale flags and the
  first-touch endpoint. `tests/e2e/content-report.spec.ts` drives the Content view.
- By hand: open the site in a private window, click around for a minute, then check Admin →
  Analytics. The events table should show `page_viewed`, `page_engaged` and `link_clicked`.
