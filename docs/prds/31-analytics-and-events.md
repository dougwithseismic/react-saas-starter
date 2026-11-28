# PRD 31: Analytics and events, measured first-party

## Goal

Today the starter sends a handful of events to PostHog, if a key is set, and nothing is kept in
our own database. So an admin can't answer the first questions any test or launch needs: how many
people visit each page, how many bounce, and how many of them already do the thing we want. The
experiments dialog asks the admin to type in "converts now %" because nothing measured it.

Build one analytics library that every part of the product uses:

- one **event registry** in code that names every event, what it means, where it is sent from and
  which properties it may carry;
- **first-party capture** of every event into Postgres, from the browser and the server, with
  sessions, engagement and bounces derived from it;
- PostHog kept as an optional extra destination, fed from the same calls;
- an **Admin → Analytics** screen with traffic, pages, bounces, referrers and every registered
  event with its 30-day count;
- a **conversion query** (visitors who saw a page and then did an event, or several) that the
  experiments screens use as the measured baseline (PRD 32).

## Locked decisions

- **The registry is the source of truth** (`analyticsEvents` in
  `packages/contracts/src/analytics.ts`). Each entry has a label, a description, its source
  (`client` or `server`), a category, whether it can be an experiment goal, the property a goal
  can filter on (`path` or `href`), and its allowed properties. The server's `AnalyticsEvent`
  type and the browser's `track` names are derived from it, so an unregistered event is a type
  error, and the ingest endpoint drops unregistered names.
- **Existing event names are kept**, so PostHog dashboards don't break. The browser's page view
  is registered as `page_viewed`; the PostHog plugin sends it as `$pageview`.
- **New browser events**: `page_viewed` (path, referrer host), `page_engaged` (once per page view,
  after 10 seconds visible), `link_clicked` (the link's address with ids stripped, internal or
  external). Clicks are captured by one capture-phase listener, as experiment goals already are.
- **Sessions and bounces follow the GA4 definitions.** The browser keeps a session id in
  `sessionStorage` that rotates after 30 minutes without an event. A session is *engaged* when it
  has two or more page views, a `page_engaged`, or any event other than a page view. A bounce is a
  session that isn't engaged. Bounce rate = bounces / sessions.
- **Storage**: one append-only table, `analytics_events` (migration 0011), with name, source,
  visitor id, user id, session id, path, referrer host, properties (`jsonb`) and the server's
  receive time. Indexed by name and time, path and time, visitor, user and session.
- **The visitor is the existing first-party `exp_vid` cookie.** `POST /api/events` sets it when
  missing, as assign does. It holds a random id only.
- **Who is not counted**: bots (`isBot`, the same rule as experiments) and signed-in admins'
  browser events. Server events are always kept: they are facts about accounts and money.
- **Privacy**: properties are filtered to the registry's allowed keys, scalar values, strings cut
  to 300 characters; paths go through `analyticsPath` (ids replaced, query and hash dropped);
  referrers keep their host only. No emails, names, tokens or full URLs. Events are kept for
  `analyticsLimits.retentionDays` (400) and pruned daily.
- **Analytics never fails a request.** Ingest answers 204 for anything it can parse, writes in the
  background, and server capture is fire and forget.
- **Batching**: the browser queues events and flushes every 5 seconds, at 20 events, and on
  `pagehide` with `sendBeacon`.
- **Metrics are computed on the server in SQL**, over UTC days, for a window of 7, 30 or 90 days.

## Acceptance criteria

- WHEN a visitor opens a site page the system SHALL store a `page_viewed` with its path, the
  visitor id and a session id, and SHALL set `exp_vid` if it was missing.
- WHEN the visitor stays 10 seconds on the page with it visible the system SHALL store one
  `page_engaged` for that page view.
- WHEN the visitor follows a link the system SHALL store a `link_clicked` with the address,
  ids stripped.
- WHEN the browser sends an unregistered event name or an unregistered property the system SHALL
  drop it and still answer 204.
- WHEN the request comes from a bot or a signed-in admin the system SHALL store nothing.
- WHEN a server event is captured (sign-up, checkout, subscription…) the system SHALL store it
  with the user id, and SHALL still send it to PostHog when a key is set.
- WHEN an admin opens Admin → Analytics the system SHALL show visitors, sessions, page views,
  bounce rate and pages per session for the window, a daily chart, the top pages with views,
  visitors and bounce rate, the top referrers, and every registered event with its count and
  unique visitors (zero for events not seen).
- WHEN an admin asks for the conversion of a page to a goal (one or more events, any or all) the
  system SHALL return the visitors who viewed the page in the window, how many of them then did
  the goal, the rate and visitors a day.
- WHEN no PostHog key is set the system SHALL still capture first-party events.
- WHEN events are older than the retention window the system SHALL delete them.

## Tasks

1. Contracts: `analytics.ts` with `analyticsEvents`, derived name types, `analyticsLimits`,
   ingest, overview and conversion schemas. Goal-step schema shared with experiments.
2. DB: `analytics_events` schema and migration 0011.
3. Server: `modules/analytics` gains `store.ts` (first-party sink, ingest, prune), `metrics.ts`
   (overview and conversion SQL) and `routes.ts` (`POST /api/events`, admin
   `GET /api/admin/analytics/overview`, `GET /api/admin/analytics/conversion`). `createAnalytics`
   fans out to the first-party store and PostHog.
4. Web: `lib/analytics.ts` gains the first-party plugin (queue, session, beacon), page view,
   engagement and link tracking; `track` is typed by the registry.
5. Web: Admin → Analytics (`/admin/analytics`, nav entry), with `?days=` in the URL.
6. Handbook: rewrite `docs/handbook/13-analytics.md`. Tests: registry/property filtering, ingest
   (bots, admins, unknown names), sessions and bounce SQL, conversion SQL, admin 401/403.

## Implementation Notes

Shipped 2026-11-28 as 599ae72; migration 0011 ran as the server's pre-deploy.

- Built as planned: registry in `packages/contracts/src/analytics.ts`, `analytics_events`, `POST /api/events` (204, sets `exp_vid`, drops bots, admins and viewers), server events fanned out to the store and PostHog, Admin → Analytics (7/30/90 days), `POST /api/admin/analytics/conversion`.
- Events carry their age; the server dates them from its own clock, strictly increasing and never in the future.
- `account.deleted` is stored with no user id (the row is gone by then).
- Production check: `POST /api/events` answered 204 and set `exp_vid`; the row landed in `analytics_events`; the admin overview answers 401 signed out; `/api/changelog` leads with this entry.
- Open: PRD 32 puts experiments on these events.
