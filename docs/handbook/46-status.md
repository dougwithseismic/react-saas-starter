---
title: Status page
summary: The public /status page. The server checks the API, the database, the website, email and payments every minute, marks a component degraded after two failures in a row, and keeps 90 days of uptime bars. Admins post incidents in Admin → Status, and agents can draft them for approval. Incidents also go out in an RSS feed, and the footer shows a dot beside its Status link while something is wrong.
area: Operate
order: 46
---

## What it does

`/status` tells visitors whether the product is working, with no sign-in needed. It shows:

- an overall line: "All systems operational" when everything is up and no incident is open,
  "One system is degraded" or "Some systems are degraded" while checks are failing, "We're
  looking into an issue" while a minor incident is open, and "Major outage" while a major one is
  open;
- each component, its state (Operational or Degraded), its uptime over 90 days, and a bar per
  day for the last 90 days;
- open incidents with every update, newest first, then incidents resolved in the last 90 days;
- a link to the RSS feed of incident updates at `/status/rss.xml`.

The components are the API, the database, the website (the web service over HTTP), email
(Resend or Amazon SES) and payments (Stripe). Email and payments are checked by their settings
only: email is never sent and Stripe is never called. A feature with no key set (none of
`EMAIL_FROM`, `RESEND_API_KEY` or `AWS_SES_ACCESS_KEY_ID`; no `STRIPE_SECRET_KEY`) is switched
off on purpose, so it's left off the page instead of shown as
failing. A feature with some of its settings set but not all fails its check, naming what's missing
("Not set: EMAIL_FROM").

Admin → Status (`/admin/status`) shows what visitors see, plus why each check last failed. It
is where admins open an incident, post updates to it and resolve it. Every write goes in the
audit log. An agent can draft an incident or an update through the `draft_incident_update`
tool, but it always waits for an admin to approve it in Admin → Agents.

The site footer's Resources column links to `/status`. While a component is degraded or an
incident is open, a dot shows beside that link (amber, or orange during a major outage), and its
title says why.

## How it works

**Checks.** `apps/server/src/index.ts` calls `status.tick()` every 15 seconds. The tick claims
the current minute in `job_runs` (`status-checks`) with an upsert that only wins while
`last_run_at` is before the start of that minute, so across replicas exactly one run checks
each minute. `statusChecksFor(db, env)` in `modules/status/service.ts` runs the checks at the
same time, each limited to 5 seconds. A throw or a timeout counts as a failure.

| Component | Check |
| --- | --- |
| `api` | `GET http://127.0.0.1:$PORT/health` answers 2xx |
| `database` | `select 1` |
| `web` | `GET $WEB_TEMPLATE_URL/index.html` (or `$APP_ORIGIN/index.html`) answers 2xx, redirects not followed |
| `email` | off with none of `EMAIL_FROM`, `RESEND_API_KEY` or `AWS_SES_ACCESS_KEY_ID`; up with every setting account mail needs (`missingEmailSettings`); failing otherwise |
| `billing` | off without `STRIPE_SECRET_KEY`; up with every Stripe setting (`missingBillingSettings`); failing otherwise |

**State.** `record()` writes the minute's `status_checks` rows, one per component (none for a
component that's off), and moves `status_components` with `nextState`, in one insert each. A pass makes a component
up and resets its failure count. A failure adds one, and at two in a row
(`statusLimits.failuresToDegrade`) the component is degraded. `since` changes only when the
state does. `detail` holds why the last check failed, for Admin → Status only. A change of
state clears the cached public read and the rendered pages (`status.onChange` in `app.ts`
calls `renderer.clear()`), so the footer's dot and `/status` update on the next request. Only
the replica that ran the checks hears it; the others' rendered pages expire within a minute.

**Uptime.** Every tick rolls today's and yesterday's minute rows up into `status_daily`
(`checks`, `failures` per component per UTC day) with one `insert … select … on conflict do
update`, so the run just after midnight finishes the day before. A day whose counts haven't
moved isn't rewritten. The run on the hour prunes
minute rows older than 7 days (`statusLimits.minuteRowDays`) and daily rows older than 366
days. A day's bar is green at 99.9% or more, amber at 95% or more, and orange below that. A day with
no checks is grey. A component's uptime is passed checks over all checks in the 90 days.
Uptime only counts minutes when the server ran its checks: if the whole server is down, no
minute is recorded. For uptime of the server itself, also use a monitor outside your hosting.

**Incidents.** `status_incidents` has a title, an impact (`minor` or `major`), a status
(`investigating`, `identified`, `monitoring`, `resolved`), affected components, and who opened
it. `status_incident_updates` holds each note with its status. Opening an incident writes the
first update in the same transaction. A resolved incident takes no more updates (409).

**The public read.** `GET /api/status` (`statusSchema`) carries the states, days, incidents and
their notes, and nothing about who wrote them or why a check failed. It's cached in the
process for 10 seconds (one read at a time, however many pages ask at once) and sent with
`Cache-Control: public, max-age=30`. A state change or an
admin's write clears the process cache. `GET /api/status/summary` is just the overall line,
for the footer's dot, so pages that only show the footer don't load every component's 90 days.

**The page.** `/status` is a template page (`packages/contracts/src/site-template/pages/status.ts`):
a `PageHero` and the `StatusBoard` block (`apps/web/src/features/site/blocks/pages/status.tsx`).
The server renders it with the status already loaded (`prefetchStatus` in `loadSite` reads
`statusOptions` when the page has a `StatusBoard` and gives the footer's dot its line from it;
on any other page it reads just the summary, when the footer links to `/status`), and the
browser refreshes it every minute. The states and incidents can't be edited in the editor, but
the labels around them can (the uptime label, the scale's ends, the headings, the empty text, the
feed link and the error). Times show in UTC so the server's render and the browser's match.

**The feed.** `GET /status/rss.xml` (`modules/status/rss.ts`) lists the newest 50 incident
updates. Each item's title is its status and the incident's title ("Identified: Sign-in emails
are slow"), and it links to `/status#incident-<id>`. It sits outside `/api` like the other
feeds, follows the site's status through `gate.feed` (503 in maintenance, 404 while coming
soon), is cached for 60 seconds and is advertised in the status page's head.

## Where it lives

- `packages/contracts/src/status.ts`: components (`statusComponentInfo`), `statusLimits`,
  incident statuses and labels, the schemas for the public read, Admin → Status and the inputs,
  and `overallStatus`.
- `packages/db/src/schema/status.ts`: `status_checks`, `status_components`, `status_daily`,
  `status_incidents`, `status_incident_updates`.
- `apps/server/src/modules/status/service.ts`: `statusChecksFor`, `nextState`, `createStatus`
  (tick, record, rollup, prune, reads and incident writes).
- `apps/server/src/modules/status/routes.ts`: `GET /api/status`, `GET /api/status/summary` and
  the admin routes.
- `apps/server/src/modules/status/rss.ts`: the feed.
- `apps/server/src/modules/agent-tools/status-tools.ts`: `get_status` and
  `draft_incident_update`.
- `apps/web/src/features/status/queries.ts`: the three queries.
- `apps/web/src/features/site/blocks/pages/status.tsx` and `status.css`: the `StatusBoard` block.
- `apps/web/src/features/site/blocks/global.tsx`: the footer's dot (`StatusDot`).
- `apps/web/src/features/admin/status.tsx`: Admin → Status.

| Route | Who | What |
| --- | --- | --- |
| `GET /api/status` | anyone | the public read |
| `GET /api/status/summary` | anyone | the overall line |
| `GET /api/admin/status` | admin, viewer | the public read, fresh, with each check's state, failures, detail and last check |
| `POST /api/admin/status/incidents` | admin | opens an incident with its first note (`status.incident_opened`) |
| `POST /api/admin/status/incidents/{id}/updates` | admin | posts an update that isn't `resolved` (`status.incident_updated`) |
| `POST /api/admin/status/incidents/{id}/resolve` | admin | resolves it with a closing note (`status.incident_resolved`) |
| `GET /status/rss.xml` | anyone | the incident feed |

## Change it

### Add a component

1. Add its id, name and description to `statusComponentInfo` in `packages/contracts/src/status.ts`.
2. Add its check to `statusChecksFor`. Keep it cheap and quick: it runs every minute, with 5
   seconds at most. Never call a paid or rate-limited third-party API: check settings instead.
3. Cover it in `apps/server/tests/integration/status.test.ts`.

### Change when a component is degraded

Change `statusLimits.failuresToDegrade`. The AC asks for degraded within two minutes, so one
check a minute allows at most two failures.

### Keep minute rows longer

Change `statusLimits.minuteRowDays`. The 90-day bars come from `status_daily`, so this only
changes how far back the raw minutes go.

## Rules

- Never call Stripe, Resend, SES or any third-party API from a check or a test. Email and payments
  are checked by their settings.
- The public read and the feed say nothing about who wrote an incident or why a check failed.
  `detail` and `createdBy` stay in Admin → Status and the database.
- Admin routes check `role` on the server (`requireAdmin`): viewers can read, and only admins
  can write. Every write is audited by `auditRules` in `modules/audit/actions.ts`.
- `draft_incident_update` has `needsApproval`. It can be off or set to approval, never on, so
  nothing an agent writes reaches visitors without an admin.
- One run checks each minute (the `job_runs` claim). Don't run checks outside the tick.

## Check it

- `TEST_DATABASE_URL=… pnpm --filter @repo/server exec tsx --test tests/integration/status.test.ts`:
  degraded after two failures and recovery after one pass, the once-a-minute claim, the daily
  rollup across midnight, pruning, a check that throws, opening, updating and resolving
  incidents with their audit entries, the role check (401, 403 for a member, a viewer reading
  but not writing), the public read keeping private fields out, the feed, and the agent's
  draft waiting for approval and posted as the admin who approved it.
- `pnpm --filter @repo/server exec tsx --test tests/unit/status.test.ts`: `nextState`,
  `overallStatus`, the public schema dropping private fields, the feed's escaping, and the site
  patch adding the footer's link once, into the right column, without overwriting a person's
  edits.
- `apps/web/tests/e2e/status.spec.ts`: `/status` all up and degraded with an open incident, the
  footer's dot, and Admin → Status posting, updating and resolving an incident.
- Locally: open `/status` and `/admin/status`. Stop the web service (or point
  `WEB_TEMPLATE_URL` at a closed port) and the Website component turns degraded within two
  minutes. Then `curl -s localhost:4301/status/rss.xml`.
