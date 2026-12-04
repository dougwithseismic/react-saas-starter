# PRD 105: Your code, wired in — hooks, guards, jobs and routes registered in code

## Goal

The user, 2026-12-01: "We're aiming for the all-in-one starter for anyone that wants to launch a
business of some type (but also remember its code first, too, so we should also include things like
hooks for our own code that gets registered and run like onSignUp".

The starter already raises events: sign-ups, first payments, form answers, enquiries, approved
affiliates and finished tests. Today they only reach outbound webhooks (PRD 67) and automations
(PRD 82), so a developer who wants their own code to run has to fork a module and wire into it by
hand. Every upstream update then conflicts.

This PRD gives the buyer's developers one place to plug in. They write typed functions in their
own folder and register them once. The starter then:
- runs them when things happen;
- retries them when they fail;
- shows every run in the admin.

It's the code-first answer to the no-code platforms' "integrations" pages, and none of them can
match it. It's also how a business that doesn't fit a template (a clinic, an agency, a SaaS, a shop
with a warehouse) bends the starter to its shape without editing the starter itself.

## Locked decisions

### One event catalogue

- `packages/contracts/src/app-events.ts` names every lifecycle event once, with a zod payload
  schema, a one-line "sent when" and a sample payload.
  - Outbound webhooks keep their wire format: `webhookEvents` becomes the subset of this catalogue
    that webhooks offer, with no change to what endpoints receive.
  - Part A's events cover what the app raises today, plus the account and money moments:
    - `user.signed_up`, `user.email_verified`;
    - `organization.created`, `member.joined`;
    - `subscription.started`, `subscription.changed`, `subscription.cancelled`;
    - `payment.first`, `invoice.paid`, `payment.failed`;
    - `form.submitted`, `enquiry.received`;
    - `affiliate.approved`;
    - `experiment.finished`;
    - `page.published`;
    - `course.enrolled`, `lesson.completed`, `course.completed`.
  - Store events (`order.paid`, `order.refunded`) join when PRD 93 part B is live.
  - Each later PRD adds its own events to the catalogue in its PR.
- Billing events are raised only from Stripe's webhook handling, never from a client call
  (AGENTS.md: the webhook is the only writer of subscription state).

### The buyer's code lives in its own folder

- `apps/server/src/app/` belongs to the buyer. The starter's modules never import from it except
  through one entry, `apps/server/src/app/index.ts`, which exports `defineApp({ hooks, guards })`
  (part A), and later `jobs` and `routes` (part B).
- Upstream starter updates never touch `apps/server/src/app/` beyond the example file, so a buyer
  can pull updates without conflicts there.
- The template ships `apps/server/src/app/index.ts` with real, small examples, each switched off
  by default with a comment that says how to switch it on:
  - a welcome email on sign-up;
  - a Slack message on the first payment;
  - tagging a subscriber when a form is sent;
  - a guard that allows sign-ups only from listed domains.
- Registration is explicit and typed: `hooks: { "user.signed_up": [welcome, crm] }`.
  - The event name autocompletes from the catalogue.
  - The payload type comes from its schema.
  - There's no folder scanning or magic file names.

### After hooks run durably, after the change is saved

- Raising an event writes one row to an `app_events` outbox. It does so in the same transaction
  as the change where the module has one, and straight after the commit otherwise. A hook never
  runs for a change that rolled back.
- A worker in the server process claims due rows with `FOR UPDATE SKIP LOCKED`, so a second
  server instance never runs the same hook twice at once. It runs each registered hook with:
  - a timeout, 30 s by default and settable per hook;
  - at-least-once delivery. The hook gets `event.id` as an idempotency key and `attempt` in its
    context, and the docs say to make hooks idempotent.
  - retries with backoff for about a day, the same schedule as outbound webhooks;
  - a `hook_runs` row per attempt: status, duration, error message, and a trimmed stack.
- A failing or slow hook never breaks sign-up, checkout or anything the visitor is doing. The
  event is saved, and the hook runs and retries on its own.
- Hooks get a small typed context:
  - `db` (Drizzle);
  - `logger` (child logger tagged with the hook and event);
  - `email.send(template, to, data)` through the existing Loops adapter;
  - `track(event, props)` into first-party analytics;
  - `entitlements(orgId)`;
  - `event` (`id`, `name`, `occurredAt`, `attempt`).
- An event with no hooks registered still lands in the outbox (cheap, and useful for part B's
  replay). The outbox keeps 30 days.

### Guards run inline and can say no

- Part A ships two guards:
  - `beforeSignUp({ email, name, ip, country })`;
  - `beforeOrganizationCreate({ name, userId })`.
- A guard returns `{ allow: true }` or `{ allow: false, message }`. The message is shown to the
  person as it is.
- `beforeSignUp` runs inside Better Auth's own `user.create.before` database hook (Better Auth
  owns authentication; this never reimplements sign-up).
- Guards have a 5 s timeout. A guard that throws or times out refuses, with a plain "Sign-up is
  paused, try again shortly". The real error goes to the log and to Admin → Developers. The docs
  say so: a guard is a gate, and a broken gate stays shut.

### Admins see it all

- **Admin → Developers → Hooks** lists every hook registered in code, grouped by event:
  - its name, timeout, and last run;
  - its failures in the last 7 days.
- A run opens to:
  - the payload;
  - each attempt with its duration and error;
  - a **Retry now** button for a failed run.
- **Send a test event** fires an event's sample payload at its hooks and marks the run as a test.
- Admin routes check the user's `role` on the server. Payloads are shown to admins only, with
  email addresses kept; no secrets are ever in a payload.

### Developers can run it locally

- `pnpm hooks:fire <event> [--payload file.json]` raises an event against the local database. It
  runs the hooks in the foreground and prints each result.
- A typed test helper, `fireAppEvent(name, payload)`, lets the buyer's own tests run their hooks
  without a server.
- Agent tools (read-only), so a coding agent can debug a hook:
  - `list_app_events`;
  - `list_hooks`;
  - `hook_runs`.

### Shipped like every new PRD (PRD 104)

Each PR ships:
- a feature catalogue entry;
- a `/features/<slug>` page;
- a docs page ("Hooks: run your code when things happen");
- a clip recipe.

## Acceptance criteria (part A)

- WHEN a developer adds `hooks: { "user.signed_up": [fn] }` to `apps/server/src/app/index.ts` and
  a person signs up, the system SHALL run `fn` once with the typed payload, after the account is
  saved, and log the run in Admin → Developers → Hooks.
- WHEN a hook throws, the system SHALL keep the sign-up, retry the hook with backoff for about a
  day, record each attempt with its error, and offer Retry now.
- WHEN two server instances run, the system SHALL run each hook for each event at most once at a
  time.
- WHEN `beforeSignUp` returns `{ allow: false, message }`, the system SHALL refuse the sign-up
  with that message and create no user.
- WHEN a guard throws or takes longer than 5 s, the system SHALL refuse the action with a plain
  message, and log the error.
- WHEN a change that raises an event rolls back, the system SHALL run no hook for it.
- WHEN an admin presses Send a test event, the system SHALL run that event's hooks with the sample
  payload and mark the run as a test.
- WHEN a non-admin calls a Developers route, the system SHALL answer 403.
- WHEN no hooks are registered, the system SHALL behave exactly as before: same responses, and
  webhooks unchanged.

## Parts

- **Part A: hooks and guards.**
  - The event catalogue, the outbox and the worker.
  - `defineApp` with hooks and guards, and the example file.
  - Admin → Developers → Hooks.
  - `hooks:fire`, the test helper and the read-only agent tools.
  - Docs, the feature page and the clip recipe.
- **Part B: jobs and routes.**
  - `jobs: { name: { cron, run } }` scheduled jobs. They run once across instances, with a lock
    and a run log, and have Run now in the admin.
  - `routes` adds the buyer's own API routes under `/api/app/*`, with:
    - `requireUser`, `requireAdmin` and `requireEntitlement` helpers;
    - zod-typed input;
    - a place in the OpenAPI document.
  - Outbound webhooks and automations read the same outbox, so there's one delivery log.
  - Replaying an event from the outbox.
- Part B ships in two PRs (2026-12-02):
  - **B1:** scheduled jobs with Run now and a run log, the buyer's routes under `/api/app/*`
    with the helpers and the OpenAPI document, and replaying an event from the outbox.
  - **B2:** outbound webhooks and automations reading the same outbox, so there's one delivery
    log. It changes how existing deliveries work, so it goes on its own.
- **Part C: blocks and tools in code.**
  - Page-editor blocks registered in code: a React component plus a zod props schema appears in
    the insert menu, with a generated props panel, and renders on the server like the built-in
    blocks.
  - Agent tools registered in code, served over MCP and WebMCP with the same auth as the
    built-in tools.
- Part C ships in two PRs (2026-12-02):
  - **C1:** agent tools registered in code (`defineTool` under `tools`), served over MCP and
    WebMCP with the built-ins' auth, listed in Admin → Developers, with a test helper.
  - **C2:** page-editor blocks registered in code (`defineAppBlock` in
    `packages/contracts/src/app/blocks.ts`, drawn by `apps/web/src/app/blocks.tsx`).

## Implementation Notes

### Part A (2026-12-01)

Where things live:

- **Contracts**: `packages/contracts/src/app-events.ts` (the catalogue of 20 events with schemas,
  "sent when" and samples, `hookLimits`, `guardInfo`, the Developers DTOs). `webhooks.ts` now
  builds `webhookEvents` from it (`webhookEventIds`), byte-identical to before; audit actions
  `hook.retried` and `hook.test_sent` in `audit.ts`; `customEventProperties` in `analytics.ts`.
- **Database**: migration `0074_hooks.sql` (`app_events`, `hook_runs`, `hook_attempts`,
  `guard_runs`) and the custom `0075_hooks-payment-first-backfill.sql`, which copies the
  `payment.first:<orgId>` markers from `webhook_events`. Keep the backfill straight after the hooks migration when regenerating.
- **Server**: `apps/server/src/app/index.ts` (the buyer's file, examples off);
  `modules/hooks/` (`define.ts`, `service.ts`, `run.ts`, `payloads.ts` shared with webhooks,
  `testing.ts`, `routes.ts`); `hooks-fire.ts` (`pnpm hooks:fire`); the agent tools in
  `modules/agent-tools/hook-tools.ts`. One-line hook-in points in `auth/auth.ts`,
  `organizations/plugin.ts`, `app.ts`, `index.ts`, `pages/service.ts` (`onPublished`),
  `courses/service.ts` (`onMoment`) and `store/orders.ts` (`onPaid`, `onRefunded`); billing events through `appEvents.hooks` in
  `combineHooks`.
- **Web**: `apps/web/src/features/admin/developers.tsx` (Admin → Developers), nav, route and
  queries.
- **Docs**: handbook page 41, with notes in 00, 11, 20, 22 and 32; public docs page `hooks`;
  the feature catalogue's `hooks` entry, `/features/hooks` and the clip recipe.

Decisions made while building:

- One `hook_runs` row per hook per event, and a `hook_attempts` row per attempt (the PRD said
  "a hook_runs row per attempt"). The run holds the status and schedule; Admin → Developers
  lists runs and opens each to its attempts.
- A refused sign-up answers **400** with the guard's message, not 403. With email verification
  required, Better Auth reports a 403 at sign-up as "user already exists", which would hide the
  message. It carries the code `SIGN_UP_REFUSED`; a Google, GitHub or SSO sign-up refused this
  way lands on the sign-in page with a fixed "That account can't sign up here", not the guard's
  message, which would have to travel in the address (where anyone could write their own).
  A refused organisation answers 403.
- Hooks must have a name (a named function or `{ name, run }`): the run is recorded and retried
  by it. `defineApp` refuses an unnamed or duplicate one, and the server bundle keeps function
  names (`keepNames`).
- `user.signed_up` is raised from Better Auth's `user.create.after`, which Better Auth queues
  until its transaction commits. Billing's and pages' events are written inside their
  transactions in a savepoint; the rest are raised straight after their change commits.
- "Non-admin → 403" means anyone without an admin-panel role. Viewers can read Admin →
  Developers and the agent tools, without payloads, errors, stacks or guard input, and can't
  retry or send tests.
- Retry now is a manual attempt that doesn't count toward the schedule; a success ends the run.
  It's capped at 20 per run, like webhook redeliveries. A test event is tried once. A run whose
  hook the claiming server doesn't have waits for the schedule like any failure, so an older
  server in a rolling deploy can't end a newer hook's run.
- `ctx.track` writes first-party analytics events with up to 20 scalar properties. They're
  stored, but the analytics dashboards don't list custom events yet.
- The form example tags the sender with a Loops `userGroup` (`form:<slug>`).
- `/admin/create-user` skips `beforeSignUp`: an admin adding someone isn't a sign-up.
- `ctx.email.send` sends with the hook's signal and a Loops `Idempotency-Key` built from the
  event, hook, template and address, so a retry after a timeout doesn't send twice.
- `pnpm hooks:fire` writes its runs already claimed, so a server on the same database doesn't
  take them.
- The worker runs up to 10 hooks at once, each independently, and shutdown waits up to 7
  seconds for them, alongside analytics' flush, within the existing 10-second limit.
- A time limit stops the waiting, not the hook: the docs and the example file say to honour
  `ctx.signal`, since a hook that doesn't can overlap its retry.
- `payment.first` isn't raised when webhooks already marked an earlier invoice as the first
  (an organisation that first paid on an older server after the backfill ran).
- `order.paid` and `order.refunded` are in part A: PRD 93 part B went live while this was being
  built. The store's order writer raises them inside Stripe's webhook transaction, `order.paid`
  once per order and `order.refunded` each time what came back changes. They aren't webhook
  events.
- The daily prune keeps only the `payment.first:` keyed events forever; keyed `form.submitted`
  events go with the rest after 30 days.

### Part A in production (2026-12-02)

- Merged as ffc04c6 (#123) and live on server and web at 00:34Z. Migrations 0074_hooks and
  0075_hooks-payment-first-backfill ran (76 migration rows). The backfill copied 0 markers,
  since production has no `payment.first` webhook events yet.
- Site patch applied:
  - added `/features/hooks`;
  - replaced `/`, `/features` and `/pricing`;
  - left `/store/product` alone, since it has unpublished changes.
- Checked:
  - `/features/hooks` and `/docs/hooks` ("Hooks: run your code when things happen") answer
    200 signed out;
  - `GET /api/admin/developers/hooks` answers 401 signed out, and 200 for the read-only viewer
    account, with the whole event catalogue and no hooks registered (the examples ship switched
    off);
  - `/api/admin/developers/runs` is empty;
  - `app_events` and `hook_runs` are empty;
  - the server log shows no hooks or worker errors since the deploy.
- Review before the merge (all fixed in 013d55e):
  - a run for a hook the claiming server doesn't have now waits on the usual schedule;
  - an event and its runs are saved in one transaction;
  - the shutdown drain is capped at 7 s, beside analytics' flush;
  - the guard's input is read inside its deadline;
  - `payment.first` is skipped when webhooks marked an earlier invoice.
- The docs pages were renumbered to `42-hooks.md` (handbook) and `57-hooks.md` (public) after
  the newsletter's, in 915bd5e.
- Not checked in production: a real sign-up running a hook, since no hook is registered there.
  The integration tests cover it (110/110), and so do the Developers e2e.

### Part B1 (2026-12-02)

Where things live:

- **Contracts**: `app-events.ts` gains `jobLimits`, the job and job-run DTOs (`appJobSchema`,
  `jobRunSchema`, `jobRunQuerySchema`), the outbox's (`outboxEventSchema`, `outboxQuerySchema`)
  and `replay` on a hook run. Audit actions `hook.replayed` and `job.run_now`, and the target
  type `app_job`, in `audit.ts`.
- **Database**: migration `0078_app-jobs.sql`: `app_jobs` (one row per job: the next due time and
  the lease), `app_job_runs` (the run log, unique per job and due time for scheduled runs, with
  a partial index on running runs for the sweep) and `hook_runs.replay`. The unique
  `(event_id, hook)` constraint became a unique index for runs that aren't replays, with a plain
  `hook_runs_event_idx` on `event_id` beside it.
- **Server**: `modules/hooks/jobs.ts` (claiming, running, the run log, Run now);
  `modules/hooks/app-routes.ts` (`appRoute`, `requireUser`, `requireAdmin`,
  `requireEntitlement`, mounting at `/api/app`); `define.ts` checks `jobs` and `routes`;
  `service.ts` adds the outbox, replay and the jobs; the Developers routes for events, replay,
  jobs, job runs and Run now in `routes.ts`; `jobs-run.ts` (`pnpm jobs:run`); `list_jobs` and
  `job_runs` in `agent-tools/hook-tools.ts`. Hook-in points: the job check in `index.ts` (at
  start and every 15 seconds, drained on shutdown), the routes in `app.ts`.
- **Web**: `apps/web/src/features/admin/developers-jobs.tsx` (Jobs and Job runs), and the
  Events card and Replay buttons in `developers.tsx`; the `job`, `jobStatus` and `outbox`
  search params.
- **Docs**: handbook page 42, with notes in 00, 22 and 32; public docs page `hooks`; the
  feature catalogue's `hooks` entry and `/features/hooks`.

Decisions made while building:

- A due time is claimed by one conditional update of the job's row: its schedule must match the
  server's, its next due time must have passed and its lease must be free. The update moves the
  next due time on from now and takes the lease (the time limit plus a minute, on the
  database's clock). The run is logged in the same transaction for the latest due time by now,
  so due times missed while every server was down make one run. A unique index on job and due
  time keeps two servers whose clocks disagree from running one due time twice.
- Scheduling uses the app's clock (injectable, so the tests move time on); leases use the
  database's, as the hooks' do.
- A job's row is only ever inserted when it's missing, at a server's first check or by
  `pnpm jobs:run`. A new job first falls due at its next time, not at once; a job removed and
  added back with the same cron keeps its old due time, so it runs at once if that has passed.
- A server whose schedule for a job differs from the row's doesn't claim it, logs a warning,
  and Admin → Developers shows the row's schedule (`scheduleMismatch`) instead of a next run
  worked out from code. It writes its own schedule back, starting from its next due time, when
  the row was written before it started or at least 5 minutes ago (`app_jobs.updated_at` is
  when the schedule was written; claims don't touch it). The trade-off: while an old and a new
  server overlap, they take turns every 5 minutes and the job runs only on the turns that match
  the row. In exchange no server, old or restarted mid-deploy, can stop a job for good, and the
  CLI never changes a schedule. The write matches what it read (cron, time zone and
  `updated_at` to the millisecond), so two servers don't trade writes in one check.
- A failed or timed-out run isn't retried: the job runs at its next due time. A run whose
  server stopped mid-run is marked failed ("The server stopped before it finished") once its
  lease runs out. A job still running at its next due time runs once more, late, after it ends.
- A time out stops the waiting, not the code: the run is written back as `timed_out` at once,
  but it and the job keep their leases until the job's own promise settles (`attemptTask`'s
  `ended`). Meanwhile the run shows "Still going" and Run now answers 409. The lease's expiry
  (the time limit plus a minute) is the backstop; code still going after that can overlap the
  next run, which the docs say. Whether a lease is held is read on the database's clock, like
  the lease itself.
- Run now takes the same lease without moving the schedule, so a job never runs twice at once
  (409 while it's running, or while the server is shutting down). Its run is marked manual and
  isn't bound by the per-due-time index. `pnpm jobs:run` is Run now in the foreground.
- Jobs get the hooks' context (`db`, `logger`, `email`, `track`, `entitlements`, `signal`) and
  `ctx.job`; an email's idempotency key is the run's. The time limits are the hooks'.
- Shutdown stops claiming jobs and waits for running ones within the hooks' 7 seconds. Then
  it aborts a running job's signal ("The server shut down before the job finished") and gives
  it a second to record that; its due time isn't run again.
- Schedules use croner's daylight-saving rules: a skipped daily time runs when the gap ends, a
  repeated one runs once, and hourly or minute steps keep real-time spacing. The public docs
  say so; UTC, the default, has none of it.
- Routes mount only when there are some, so with none `/api/app` answers 404 and the OpenAPI
  document is unchanged. Every route the buyer adds is tagged "App", whatever its own tags say.
  `appRoute` lists 401 and 403 and the session requirement when one of the helpers guards the
  route, and 429 with `rateLimit`. A test compares the document byte for byte with and without
  routes, `/api/app` paths aside.
- Routes take the session cookie only (`requestSession`); personal access tokens stay MCP's.
  The docs and the example route say so wherever `requireEntitlement("apiAccess")` appears.
- `rateLimit({ limit, windowMs })` is the starter's own limiter per client address, in each
  server's memory.
- `requireAdmin` is the admin panel's rule: admins, and viewers for reads. A change (any
  method but GET and HEAD) gets the admin routes' passkey step-up through the same
  `stepUpRefusal` (so `ADMIN_PASSKEY_STEP_UP` applies), and once the handler succeeds the audit
  middleware writes `admin.request` with the method, path and body summary. The middleware plans
  that entry for any admin change under `/api/app` but writes it only if `requireAdmin` marked
  the request (`adminRoute`). `requireEntitlement`
  reads the session's active organisation, checks membership, then the plan as billing reads
  it, and answers 403 with `UPGRADE_REQUIRED` when the plan lacks the feature.
- Replay adds a run marked `replay` for each hook registered for the event now, through the
  usual worker and retries; the event's first runs and its webhook rows aren't touched, and it
  never reaches webhook delivery. A replayed run's email idempotency key includes the run, so
  a replay sends again. An event with no hook registered answers 400. Only admins replay or run
  a job now (the Developers routes' viewer rule), and both are in the audit log.
- Replays are limited: 409 while a replay of the event is still pending, and 409 once a hook
  has 20 replays of it (`hookLimits.replaysPerEvent`), counted under a lock on the event row.
  Replay asks first in a dialog naming the hooks and saying emails and other side effects
  happen again; for a keyed event (`payment.first`, `order.paid`, `once` in the DTOs) it says
  plainly that the hooks may count on running once and a replay runs them anyway.
- A unit test checks that the migration journal's `when` values strictly increase, since
  Drizzle skips a migration older than the last one applied. The migration is regenerated
  after main's, never renamed.
- Job runs are kept 30 days with the hook runs, in the same daily prune.
- The example file gains `weeklySignUps` (a Monday job) and `hello` (a route needing
  `apiAccess`), both switched off.
- While building, a part A bug: an unregistered guard's card rendered a stray "0" from
  `refusals && …`. Fixed with explicit comparisons.

### Part B1 in production (2026-12-02)

- Merged as db6be44 (#126) at 04:53Z after CI passed (915 e2e passed, 3 flaky on retry);
  Railway deployed server and web by 04:54Z. Production has `app_jobs` and `app_job_runs`, and
  `hook_runs` has the plain `hook_runs_event_idx` plus the partial `hook_runs_event_hook_once`.
- The site patch refreshed /, /features and /features/hooks (the jobs, routes and replay copy);
  all three answer 200.
- Signed-in reads: Admin → Developers' jobs and job runs are empty (the template ships its example
  jobs switched off, so no rows), the events list answers, and `/api/app/*` is 404 with no routes
  registered, as designed.
- Open: part B2 (webhooks and automations on the outbox) and part C (blocks and tools in code).

### Part B2 (2026-12-02)

Where things live:

- **Contracts**: `app-events.ts` gains `site.status_changed` (23 events; the six webhook events
  already had entries), deliveries, automations and replays on an outbox row, and `deliveries`
  on a replay's result. `delivery-log.ts` holds an event's detail (`outboxEventDetailSchema`:
  hook runs and deliveries with their attempts, automation runs, and Replay's plan). A webhook
  delivery's DTO gains `replay`.
- **Database**: migration `0081_deliveries-on-outbox`. `webhook_deliveries.event_id` becomes
  nullable; `app_event_id` (a foreign key to `app_events`, cascading) and `replay` are added,
  with a check that exactly one of the two event columns is set
  (`webhook_deliveries_one_event`), a unique index on `(endpoint_id, app_event_id)` for
  deliveries that aren't replays and a plain index on `app_event_id`.
  `automation_runs.event_ids` lists the events a run reacted to, with a GIN index for the
  delivery log's lookups.
- **Server**: `modules/hooks/service.ts` gains outbox consumers (`OutboxConsumer`,
  `addConsumer`), handed each event in its own transaction, and a `replayPlan` shared by the
  detail and the replay. `modules/hooks/delivery-log.ts` reads the consumers' rows per event.
  `modules/webhooks/service.ts` swaps its listeners and event builders for `outbox` (enqueue,
  targets, replays, replay) and `outboxDelivery`, keeping `queueOne` for tests and samples.
  `modules/automations/publishes.ts` reads `page.published` and `site.status_changed` from
  `app_events`. `site-status/service.ts` gains `onStatusChanged`, and the site patch command
  raises `page.published` through `runSitePatch`'s `onPublished`. Wiring in `app.ts`:
  `appEvents.addConsumer(webhooks.outbox)` and `siteStatus.onStatusChanged`. Removed:
  `createAuth`'s `onSignUp`, `webhooks.hooks` in billing's `combineHooks`, and the webhooks'
  own listeners in `app.ts` and `forms/destinations.ts`. The route
  `GET /api/admin/developers/events/{eventId}` is new.
- **Web**: the Delivery log card and the event dialog in `developers.tsx` (`?log=<id>`), Replay
  naming the integrations, and the Replay badge in `integrations.tsx`.
- **Tests**: `webhook-wire.test.ts` with `fixtures/webhook-wire.json` (captured from the
  previous release before the move) and `outbox-deliveries.test.ts`; `webhooks.test.ts`,
  `automations.test.ts`, `hooks-jobs.test.ts` and `site-patch.test.ts` updated.
- **Docs**: handbook 35, 38 and 42; public docs `webhooks-and-alerts` and `hooks`.

Decisions made while building:

- Webhooks didn't move to the hooks' worker or tables. A delivery stays a `webhook_deliveries`
  row, sent by the webhooks' own worker, claim and lease, with the same retries, auto-disable,
  redelivery and per-attempt log. Only who queues it changed: the outbox, in the event's own
  transaction, so an event, its hook runs and its deliveries are saved together or not at all,
  inside the module's own transaction where the event is raised in one (billing's, the store's,
  pages').
- The body is built from the outbox row on each send: `id` is the outbox id with `aev_` swapped
  for `evt_`, `created` is its time in Unix seconds, `data` is its payload, in the key order the
  old stored events came out of jsonb with (`{ id, data, type, created }`). The webhook-wire
  test compares each event's body, headers and signature byte for byte with ones captured from
  the previous release.
- Only `isWebhookEvent` events are queued, and never a test event; tests and samples from
  Admin → Integrations and a form's Connect tab still write their own `webhook_events` row and
  are sent in the request, once.
- **In flight at the deploy**: nothing is copied. A delivery the previous release queued
  (`event_id` set) is drained in place by the same worker from its stored `webhook_events` body,
  keeping its attempts and count. The new release queues only `app_event_id` rows, so no
  delivery has two sources and none is queued twice.
- **The previous release on the new schema** (the minute or two both run): the SQL only adds
  nullable or defaulted columns, a check and indexes. What the old server queues the old way is
  sent once by whichever server claims it. When it claims a new row, its join finds no
  `webhook_events` row; it writes nothing and the delivery waits out that claim's 2-minute
  lease, then the new release sends it, once. Its Integrations lists skip new rows until it
  stops. Its publish notification reads the audit log as before, and the two share one cursor,
  so at the switchover an item whose audit entry and event fall either side of the cursor (a
  few milliseconds apart) can be sent twice or not at all, and a status change the old server
  saves in that window isn't in the outbox, so the new server's notification misses it. Tests
  replay the old server's insert and claim against the new schema.
- **First payments**: the outbox key `payment.first:<orgId>` makes it once. Webhooks also write
  their old marker, a keyed `webhook_events` row with no deliveries, so an old server's own
  check (an insert with the same key, on conflict nothing) finds the organisation already paid,
  and hooks' `paidBefore` keeps working. One case isn't covered: two different first invoices
  of one organisation paid at the same moment, one on each release, take the two markers in
  opposite orders; Postgres ends the deadlock by failing one savepoint, and if that's the old
  server's outbox insert, both releases send `payment.first`. It needs two first payments at
  once within the minute or two of overlap.
- **Replay** reaches integrations, but only those that got the event: one new delivery per
  endpoint with a finished original (not replay) delivery of that event that's still on and
  subscribed (for a form answer, listening to that form), marked `replay`, with the same id and
  body, freshly signed. An endpoint added since, or one whose first delivery is still pending,
  isn't a target; events from before the outbox and the `0075` markers have no targets. The
  limits are the hooks': refused while any replay of the event is pending (a run or a
  delivery), and at 20 per hook or endpoint, counted under the event row's lock. The POST sends
  back the hooks and endpoint ids the confirmation named, and the write refuses (409) if its
  own plan differs. Automations aren't replayed: they read on a cursor, and a second publish
  note for an old publish would confuse more than help.
- The automations' publish notification reads the outbox on its own cursor over `occurred_at`
  (the same five-second settling window and 500-event batches), so it reads `page.published`,
  which every publish already raised in its transaction, and the new `site.status_changed`,
  raised once a status change is saved. A run stores the events it read; the delivery log
  lists it under each. The audit log's "(changed)" fallback for long bulk publishes is gone:
  each published page is its own event.
- `site.status_changed` was added because the publish notification already reported status
  changes from the audit log; it's in the catalogue so hooks hear it too. It isn't a webhook
  event.
- The hooks' daily prune keeps an outbox event while a delivery still points at it; webhooks'
  own prune drops deliveries after 30 days as before, and the cascade then frees the event.
- Admin → Integrations keeps its log per endpoint, now with a Replay badge. Admin → Developers'
  Events card became the delivery log: per event, its hook runs and deliveries by status, its
  automation runs and its replays, opening to everything with attempts and links back to the
  run, the endpoint's deliveries and the automation. Integrations are named by description or
  host for everyone; viewers also get no payloads, errors or receivers' answers.
- **No rollback past `0081`.** B1's prune deletes events no hook run points at without checking
  deliveries (the cascade would take them), and B1's worker would claim new rows and never send
  them. Overlap for the deploy is fine; going back for good isn't. Fix forward.
- The outbox's savepoint is shared by the event, its runs and every consumer's rows, so a
  failure in any one drops the event for all of them (the change still commits). That's the
  price of saving them together.

Review fixes (2026-12-02, #130):

- **Replay resent old events under a new id, to integrations that never got them.** The plan
  took every endpoint subscribed now. For an event from before the outbox or a backfilled
  `payment.first` marker, that meant a first send to receivers, dressed as a replay; for any
  event, an endpoint created later got it too. Targets are now only endpoints with a finished
  original delivery of that `app_event_id`, still on and subscribed; pending originals are
  skipped.
- **The dialog's list could differ from what the server sent.** The plan was read once and
  cached, and the POST carried nothing. The dialog now reads the plan each time it opens and
  shows it only once that read is back; the POST sends `{ hooks, endpoints }`, and the server
  answers 409 if its plan differs. The page then says so and reads the event again.
- **The audit entry didn't say who got the data.** `hook.replayed` now records
  `{ hooks, endpoints: [{ id, host }], deliveries }` (host only, as `webhook.created`), set by
  the route, and its label says "hooks and integrations".
- **A flaky test**: the drain test's late delivery was due at the database's `now()`, but what's
  due is decided on the app's clock, which can be a little behind, so the next run could find
  it not yet due. It's now due at `now() - interval '1 second'`.
- **The event count**: the feature catalogue and `/features/hooks` said 20 events; both now
  count the catalogue (23). The site patch updates the page at deploy.
- Also: admins see integrations by description or host in the delivery log and the Replay
  dialog; a deleted form answer can't be replayed (409); a status save that changes nothing
  raises no `site.status_changed`; a GIN index on `automation_runs.event_ids`; the wire test
  fails when its fixture is missing unless `UPDATE_WEBHOOK_WIRE=1`; and the list and the event
  offer Replay by one rule (a hook registered, or an integration got it).

Open notes:

- **Publish notification edges.** The cursor reads events older than a 5-second settling
  window. A transaction that commits more than 5 seconds after its event's `occurred_at` (a long
  bulk publish) can land behind the cursor and be missed. And a batch is 500 events; if more
  than 500 share one `occurred_at` at a batch's edge, the ones past the 500th are skipped when
  the cursor moves past that time.
- **`site.status_changed`'s `from`** is read before the save, outside a transaction, so two
  saves at once can both report the same `from`.

### Part B2 in production (2026-12-02)

Merged as 424ac44 (#130) and deployed; production has 82 migrations, the last
`0081_deliveries-on-outbox` (`webhook_deliveries.app_event_id` and `replay`, the GIN index
`automation_runs_event_ids_idx`). There were no webhook deliveries in flight at the switch, so the
deploy-overlap edges didn't arise. The site patch refreshed `/features` and `/features/hooks`
("23 events, from sign-ups to finished courses") and, as designed, raised two `page.published`
events into the outbox. Read-only checks: Admin → Developers' delivery log lists them, and an
event's detail answers 200 with no payload for a viewer. Rolling back past 0081 isn't safe (see
handbook 35). Part C (blocks and tools in code) is next.

### Part C1 (2026-12-02)

What shipped:

- `defineTool({ name, title, description, audience, input, annotations, run })` in
  `modules/hooks/define.ts`, listed under `tools` in `defineApp`. It's the built-ins' shape and
  naming with `run(input, ctx)` in place of `handler`, plus the built-ins' optional `viewers`
  and `limit`, and `timeoutMs` (30 s by default, 1 s to 5 minutes, as hooks').
- `createAgentTools` adds them to the one registry after the built-ins (`app-tools.ts`), so
  listing, settings, rate limits, audience, viewers, input, approval, the call log and the audit
  entry are the built-ins' own code. The audience and input checks moved into `admit` in
  `registry.ts` so the test helper runs the same ones.
- Admin → Developers → Agent tools (`developers-tools.tsx`): each tool's title, name,
  description, audience, Reads or Writes, time limit and mode from Admin → Agents' list (a link
  opens the tool there). `list_hooks` and the generated Reference page list them too.
- The example file gains `recentSignUps` (`app_recent_sign_ups`, read-only, admins), switched
  off.
- `callAppTool(app, name, input, { user, organizationId, db, entitlements })` in
  `modules/hooks/testing.ts`.

Decisions where the PRD was silent:

- **Names start with `app_`.** `appToolNameSchema` (`app_` then up to 60 lowercase letters,
  digits or underscores) keeps a buyer's tool from ever shadowing a built-in, today or after an
  update. A unit test fails if a starter tool takes the prefix, and `createAgentTools` still
  throws at start-up on an exact clash, naming the tool.
- **"Token scopes" are the token's user's role.** PRD 46 tokens carry no scopes: a token acts
  as its user with their role. So the audience is the scope: 401 `UNAUTHORIZED` signed out (no
  token over MCP is an anonymous caller, as for the built-ins), 403 `FORBIDDEN` for a member
  calling an admin tool and for a viewer calling a writer. A bad token is 401 before any tool.
- **The context is a hook's, with the caller.** `ctx.user` (with `role`; null only for a
  public tool called signed out), `ctx.organizationId`, `ctx.db`, `ctx.logger` (tagged with the
  tool), `ctx.entitlements`, `ctx.requireEntitlement(feature)` (the routes' check, refusing with
  403 `FORBIDDEN` and the same messages) and `ctx.signal`. No email or analytics helpers: a
  tool answers an agent, and side effects of a write belong in the buyer's own code or a hook.
- **The organisation is one the caller still belongs to.** `ctx.organizationId` is the
  session's active organisation only while the caller is still a member of it, else the one
  they joined first (as `get_my_subscription` falls back), else null; `requireEntitlement`
  checks that one. A member removed from an organisation keeps it active on their other
  sessions (Better Auth clears only the remover's), and a personal access token's session has
  no active organisation, so taking it on trust leaked the first and left every token caller
  without one.
- **Errors.** `ToolError` (an `AgentToolFailure`) takes `INVALID_INPUT`, `FORBIDDEN`,
  `NOT_FOUND` or `CONFLICT` and reaches the agent as it is. Anything else, an `HTTPException`
  too, is the built-ins' `INTERNAL_ERROR` 500 "The tool could not complete", logged once (by
  `runTool`) with its message and stack. A result JSON can't hold (a BigInt, a circular object)
  fails the same way inside the call, rather than after it was logged as a success. In a test,
  `callAppTool` rejects with the real error instead, so the buyer sees it.
- **Past the time limit, a writer's outcome is unknown.** The code can't be stopped, so a tool
  that writes answers a new code, `OUTCOME_UNKNOWN` (504), telling the agent to check before
  calling again; one that only reads keeps `TOOL_ERROR` 503 "try again shortly". How it really
  ends is logged, and a write that lands late is audited then. A proposal that ran past the
  limit is stored with a new status, `unknown` ("Outcome unknown" in Admin → Agents), not
  `failed`.
- **An approved call runs as the person who asked.** With buyer tools a member's writer can wait
  for approval, and running it as the approving admin gave `ctx.user` and the organisation to
  the wrong person. So `approve` loads the person who asked, refuses (403, the proposal
  `failed`) if their account is gone or banned, runs `admit` again (a role they've lost fails it
  with its reason), and runs the tool as them; the audit entry has them as actor and the admin
  as `approvedBy`. The starter's own tools still run as the approving admin (PRD 51).
- **An approved call runs in the organisation it was asked from.** At first the rebuilt caller
  had no active organisation, so a member of several ran in the first they joined, not the one
  they asked from. A proposal of a buyer's tool now keeps the organisation it was asked from
  (as a direct call resolves it) and the asker's address and browser, in three columns on
  `agent_tool_proposals` (migration 0085: the table had no free JSON column, and `input` and
  `result` are shown to agents and admins). `approve` checks the asker is still a member of
  that organisation (403 `FORBIDDEN`, the proposal `failed`, if not; it never falls back to
  another) and runs the tool in it. The audit entry carries the organisation, and the address
  and browser kept, never the approving admin's; the approval's own entry records the outcome,
  so a refused run is logged too. Proposals made before 0085 have no organisation and run with
  none.
- **A tool that writes can't be public.** A write is audited as the person who made it, and a
  signed-out caller has none, so `defineApp` refuses one at start-up, naming the tool.
- **Mode lives in Admin → Agents.** Admin → Developers shows whether a tool is on but doesn't
  change it; turning one on stays where the built-ins' are.
- No migration for the tools themselves: settings, the call log and proposals already key on
  the tool's name. Migration 0085 adds where a proposal was asked from (above).

Open:

- A buyer's tool that's removed from code leaves its `agent_tool_settings` row (if an admin
  changed it), as a removed built-in would; it's harmless and comes back if the tool does.

### Part C1 in production (2026-12-02)

Merged as 97599bed (#134) and deployed, with no migration. The site patch dry run found nothing to
add or replace (51 pages up to date, `/store/product` left alone). Read-only checks as the demo
viewer: `/api/admin/agent-tools` answers 200 with 76 tools, `/api/admin/developers/hooks` answers
200 with `tools: []` (the starter registers none; `recentSignUps` stays commented out as the
example), and `/features/hooks` answers 200. CI first failed twice on a real race in feeds builds
(a build that read old settings could overwrite a newer one); that was fixed separately in #138
before this merged.

### Part C1 follow-up in production (2026-12-02)

Merged as 2e5c185c (#142) and deployed (server only; web skipped), with migration
`0085_proposal-asked-from`. It was regenerated at merge from the builder's 0084, which #137's
`0084_store-bundles` had taken. Read-only checks as the demo viewer: `/api/admin/agent-tools/proposals`
answers 200 and selects the three new columns, and `/api/admin/agent-tools` and
`/api/admin/developers/hooks` answer 200. The one existing proposal predates 0085, so it has no
saved organisation and would run with none if approved, as designed.

### Part C2 (2026-12-04)

What shipped:

- `defineAppBlock({ name, title, description, props, example })` in
  `packages/contracts/src/app-block-define.ts`, listed in `appBlocks` in the buyer's
  `packages/contracts/src/app/blocks.ts`, and a view under the same name in `appBlockViews` in
  `apps/web/src/app/blocks.tsx`, typed so a missing view or wrong props fail type-checking.
  The example file ships `app_quote` (a customer's words, name, role, photo and stars).
- Insert → **Your blocks** adds the block's example; its Style panel is made from the props'
  schema (text and its fields, numbers, toggles, choices, lists of items), with a section's
  layout panel below. Pages render it on the server and in the browser inside a section, like
  the built-in blocks.
- The server checks every write of a tree against the block's schema, naming the block and the
  prop. `list_blocks` lists the blocks (props as JSON Schema, the example), `import_page` takes
  them, and `list_hooks` and Admin → Developers → Page-editor blocks list them with the pages
  holding each.

Decisions where the PRD was silent:

- **One layer type for every block.** A page stores `AppBlock` with
  `{ block: "app_quote", props }`, not a resolver entry per block. Craft.js and the server
  render throw on an unknown type, so a block taken out of code would take its pages down; with
  one entry the layer stays, the editor says it's gone (a note, **Missing block** in Layers),
  visitors see nothing there, and it's back when the block is.
- **Names start with `app_`**, as tools' do, so a buyer's block never clashes with a starter
  block after an update; a unit test holds the starter to it.
- **The blocks live in contracts, the views in the web app.** The server needs the schemas to
  check saves and serve agents, the browser needs both, and contracts can't import React.
  `describeAppBlocks` checks every block when contracts load, so a bad one fails the build and
  every test, naming it.
- **Writes check props, reads don't.** A schema can change in code after a page saves the
  block. Checking on read made the whole public page fail (the web parses the page response
  with `pageContentSchema`), so the check is in `unsafeContentLink`, which every write of a
  tree runs: the page still renders (that block draws nothing) and opens in the editor, which
  says what to fix, and the next save asks for it. The docs tell buyers to give a prop they add
  later a default. Publishing copies the checked draft, as it does for links saved before
  PRD 97.
- **Addresses are checked by field.** The general link check knows props named `href`, `src`
  and `markdown`; a block's `href`, `image` and `markdown` props are checked whatever they're
  called, and `import_page` and the old-site images notice read its images the same way.
- **A view that throws on the server leaves its block empty.** Error boundaries don't run in
  `renderToString`, so the view sits in a Suspense boundary too: the page renders without it and
  the browser draws it again, into the error boundary.
- **No migration.** Pages already store any layer's props as JSON.

Open:

- Admin → Design has one entry for the buyer's blocks, AppBlock, drawing the first block in
  code; it doesn't list each one, and the design task tools don't describe their props.
  Agents get them from `list_blocks`.
- Admin → Developers counts the pages holding a block, not reusable components, translations
  or overlays.
- A number with an exclusive bound (`z.number().positive()`) gets the bound itself as its
  panel's minimum and a new list item's value, which the save then refuses.
- The Style panel's header says "Block"; the section below it has the block's title.

### Part C2 in production (2026-12-04)

Live in #203 (6aa511ed); server and web deployed. No migration, and no template point: the site
patch's dry run found 113 pages up to date. Production serves the editor and Developers chunks
with **Your blocks**, and `/admin/developers` loads. The starter ships no blocks of the buyer's
own, so Insert → Your blocks shows its empty state until a buyer registers one.
