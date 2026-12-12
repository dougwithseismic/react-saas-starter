---
title: Hooks, guards, jobs, app routes, agent tools and page-editor blocks
summary: The buyer's own code in apps/server/src/app runs on 23 app events through an outbox (saved with the change, claimed with FOR UPDATE SKIP LOCKED, retried for about a day) that outbound webhooks and the publish notification read too, guards can refuse a sign-up or a new organisation, jobs run on a cron schedule once per due time across servers, routes add the buyer's own API under /api/app, tools give AI agents the buyer's own tools over MCP and WebMCP beside the starter's, page-editor blocks (a React component and a zod schema of its props) appear in Insert with a Style panel made from the schema and render on the server like the built-in blocks, any event can be replayed to its hooks and integrations, and Admin → Developers shows every run and one delivery log of what read each event.
area: Platform
order: 41
---

## What it does

`apps/server/src/app/index.ts` is the buyer's one place to plug code in (PRD 105, parts A, B1
and C1). It exports `defineApp({ hooks, guards, jobs, routes, tools, analytics })`:

- **Hooks** are typed functions registered under an event's name
  (`hooks: { "user.signed_up": [welcome, crm] }`). Each runs after the change is saved, in the
  background, retried for about a day.
- **Guards** run inline before a sign-up (`beforeSignUp`) or a new organisation
  (`beforeOrganizationCreate`) and return `{ allow: true }` or `{ allow: false, message }`.
- **Jobs** run on a five-field cron schedule
  (`jobs: { nightlyCleanup: { cron: "0 3 * * *", run } }`), in UTC unless `timeZone` names
  another, once per due time across every server.
- **Routes** are functions that add OpenAPI routes to a Hono app mounted at `/api/app`
  (`routes: [notes]`), guarded on the server with `requireUser`, `requireAdmin`,
  `requireEntitlement(feature)`, `meterUsage("apiCalls")`, `requireCredits(amount, reason)`, or
  `requireFlag(key)`. Routes accept signed-in session cookies or organisation API keys
  (`Authorization: Bearer org_live_…`). Hooks, jobs, tools, and routes can send in-app
  notifications via `ctx.notify(...)` / `notify(c, ...)` and inspect or deduct prepaid credits via
  `ctx.credits` (`balance`, `spend`, `grant`, `refund`) and `spendCredits(c, input)`.
- **Tools** are agent tools made with `defineTool` (`tools: [recentSignUps]`), named `app_` and
  then snake_case. They're listed and called over MCP (`POST /api/mcp`, with a personal access
  token) and WebMCP beside the starter's tools, through the same registry and checks (see
  [Agent tools](agent-tools)).
- **Analytics** (PRD 113) is `{ beforeSend(event) }`. It sees each MCP analytics event before
  it goes to PostHog, and returns it (changed or not) or `null` to drop it.

**Page-editor blocks** (part C2) live beside it, as they're drawn in the browser too: a block
is `defineAppBlock({ name, title, description, props, example })` in
`packages/contracts/src/app/blocks.ts`, listed in `appBlocks`, and a React component under the
same name in `appBlockViews` in `apps/web/src/app/blocks.tsx`. Names are `app_` and then
snake_case, as tools' are. Each appears in the page editor's Insert tab under **Your blocks**,
adds its `example` (with the schema's defaults filled in), gets a Style panel made from its
props (text, with `.meta({ field })` for `multiline`, `markdown`, `href`, `image` or `icon`;
numbers, with the schema's bounds, rounded for `.int()`; true or false; `z.enum` choices; lists
of items, `z.array(z.object(...))`, with `.max()`), a section's spacing and visibility below,
and renders on the server and in the browser like the built-in blocks. Agents get it from
`list_blocks` (its props as JSON Schema and the example) and can use it in `import_page`. The
example file ships one block, `app_quote` (a customer's words, their name, role, photo and a
star rating on a light or dark band), switched on, as a block does nothing until someone adds
it to a page.

Starter updates never change `apps/server/src/app/` beyond the example file, and the starter's
modules import from it only through `index.ts` (in `apps/server/src/index.ts`, `hooks-fire.ts`
and `jobs-run.ts`). The example file ships seven examples, all switched off: a welcome email (`welcomeEmail`, the
`notice` email with the subject "Welcome aboard"), a Slack message on the first payment, posting
whoever sent a form to your CRM as a lead (`tagFormSender`, to `CRM_WEBHOOK_URL`), a
listed-domains sign-up guard, a Monday job posting last week's sign-ups to Slack (`weeklySignUps`), a
`GET /api/app/hello` route for plans with API access (`hello`), and a read-only admin tool
listing who signed up in the last 7 days, or `days` (`recentSignUps`, `app_recent_sign_ups`).

Admins and viewers open Admin → Developers (`/admin/developers`, in the Settings group), organized into URL-driven tabs (`?tab=hooks|jobs|delivery|guards|extensions`, auto-selecting the right tab when deep-linked by `?job=`, `?jobStatus=`, `?outbox=` or `?log=`), with paginated `DataTable` logs showing 10 rows per page by default:

- **Hooks**: each event with hooks, its label, name and "sent when"; each hook's time limit, its
  last run and its failures in the last 7 days (a link to the failed runs). Admins get **Send a
  test event** per event. With no hooks, the card shows the example to copy,
  `pnpm hooks:fire`, and a link to `/docs/hooks`. "The 23 events you can hook" lists the whole
  catalogue, marking the ones webhooks offer too.
- **Runs**: the latest 50, filtered by event and status in the address
  (`?event=user.signed_up&status=failed`). A run (`?run=<id>`) opens in a dialog with every
  attempt newest first (outcome, duration, error, stack collapsed except the latest's), the
  payload, and **Retry now** for a run that isn't succeeded.
- **Guards**: each guard, whether one is registered, what it's given, its refusals and failures
  in the last 7 days and the latest refusals.
- **Jobs** (`developers-jobs.tsx`): each job's name, cron, the schedule in plain words ("At
  03:00 (UTC)", from cronstrue), when it next falls due, its time limit, its last run (manual or
  not) and its failures in the last 7 days (a link to them). While the database has another
  server's schedule (`scheduleMismatch`), a warning names it in place of the next run. Admins
  get **Run now**. With no jobs, the card shows an example and `pnpm jobs:run`.
- **Job runs**: the latest 50, filtered by job and status in the address
  (`?job=nightlyCleanup&jobStatus=failed`), each with its due time, duration and, for admins,
  its error and stack. A run past its time limit whose code hasn't ended yet shows "Still
  going" (`stillGoing`).
- **Agent tools** (part C1, `developers-tools.tsx`): each tool's title, name, description, who
  may call it (Anyone, Signed in, Admins), whether it reads or writes, its time limit and
  whether it's on, from Admin → Agents' list (a link opens the tool there, `?selected=`, where
  an admin turns it on or off). With no tools, the card shows an example to copy.
- **Page-editor blocks** (part C2, `developers-blocks.tsx`): each block's title, name,
  description, its props as the Style panel edits them, and the pages holding it, draft or
  published (up to 20, each a link to its editor, then "and N more"). A block pages still hold
  that's no longer in code is listed after them, marked **Not in code any more**. With no
  blocks, the card shows an example to copy.
- **Delivery log** (part B2): the outbox, the latest 50 events newest first, heard or not,
  filtered by event (`?outbox=user.signed_up`). Each row sums up what read the event: its hook
  runs and webhook deliveries by status, the automation runs that reacted to it and how many
  replays. An event (`?log=<id>`) opens in a dialog with everything it made: each hook's run
  (a link to the run), each delivery to an integration (its status, a Replay badge, the
  attempts with status code and time, and a link to that integration's log in Admin →
  Integrations), each automation run (a link to Admin → Automations) and, for admins, the
  payload. Integrations are named by their description or host, for admins too. A run's
  dialog links back to its event (**Everything that read it**). Admins get **Replay** on an
  event that has a hook registered for it or that an integration got, in the row, the event's
  dialog and a run's dialog (the row and the event's dialog use the same rule,
  `offersReplay`). It reads the plan again each time it opens and asks first in an alert
  dialog that names the hooks registered for the event and says emails and other side effects
  happen again, lists the integrations that get it again (only those that got it the first
  time) and says it's the same event with the same id, so a receiver that skips events it has
  seen skips it; for a keyed event (`once`: `payment.first`, `order.paid`) it says plainly
  that the hooks may count on running once and a replay runs them anyway. When the server
  won't replay (a limit, a replay still going, a deleted form answer), the dialog says why
  instead of offering the action. If what it named has changed by the time it's confirmed,
  the server refuses, the page says so and reads the event again. Replay runs and deliveries
  are marked "Replay".

Viewers see everything but payloads, errors, stacks and guard input (the API leaves them out),
and no buttons.

Developers also get `pnpm hooks:fire <event> [--payload file.json]` (`--list` shows the events
and their hooks; the runs are claimed as they're written, so a server on the same database
doesn't take them, and the context reads plans and records analytics as the server's does),
`pnpm jobs:run <job>` (`--list` shows the jobs; it runs the job in the foreground against your
database, marked manual, with the same context as the server's, and says so instead if a server
is running it), the `fireAppEvent` and `callAppTool` test helpers, and five read-only agent
tools (see [Agent tools](agent-tools)); `list_hooks` lists the tools and blocks in code too.

## How it works

**The catalogue.** `packages/contracts/src/app-events.ts` names each event once: label,
description, "sent when", a zod payload schema and a sample that parses. Webhooks' events are a
subset (`webhookEventIds`); `webhookEvents` in `webhooks.ts` is built from it with the same
labels, descriptions and order as before, and the webhook wire format didn't change. Payloads
are built in `modules/hooks/payloads.ts`, so a hook and a webhook get the same `data` for the
same event: since part B2 a webhook delivery is built from the outbox row itself (see
[Webhooks](webhooks)).

| Event | Raised by |
| --- | --- |
| `user.signed_up` | Better Auth's `user.create.after` (queued until its transaction commits) |
| `user.email_verified` | `emailVerification.afterEmailVerification` |
| `organization.created` | the organisation plugin's `afterCreateOrganization` |
| `member.joined` | `afterAcceptInvitation` |
| `subscription.started`, `.changed`, `.cancelled` | billing's `planChanged` listener: from Free to paid, paid to paid (plan or seats), paid to Free |
| `payment.first` | billing's `invoicePaid`, keyed `payment.first:<orgId>` so it's once per organisation, and not raised when webhooks marked an earlier invoice as the first |
| `invoice.paid`, `payment.failed` | billing's `invoicePaid` and `invoicePaymentFailed` |
| `order.paid` | the store's order writer (`storeOrderHooks`' `onPaid`), keyed `order.paid:<orderId>` |
| `order.refunded` | the order writer's `onRefunded`, each time a paid order's refund or lost dispute changes (a refund Stripe sent before the payment shows in `order.paid`'s status instead) |
| `order.fulfilled` | Admin → Store → Orders' fulfil (`createOrderAdmin`'s `onFulfilled`), or the order writer when paying fulfils an order of downloads only (`by: null`); keyed `order.fulfilled:<orderId>` |
| `order.cancelled` | Admin → Store → Orders' cancel (`onCancelled`), keyed `order.cancelled:<orderId>`; the refund it asks for arrives later as `order.refunded` |
| `form.submitted` | `forms.onSubmitted`, keyed `form.submitted:<submissionId>` |
| `enquiry.received`, `affiliate.approved`, `experiment.finished` | the modules' `onEnquiry`, `onApproved`, `onFinished` |
| `page.published` | `createPages`' `onPublished`, inside the publish transaction; the site patch command (`pnpm --filter @repo/server site:patch`) raises it for each page it adds or replaces, in its transaction |
| `site.status_changed` | `createSiteStatus`' `onStatusChanged`, once a change of the site's status is saved (an admin's, an agent's, or coming soon going live at its launch time); a save that changes neither the mode nor its times raises nothing |
| `course.enrolled`, `lesson.completed`, `course.completed` | `createCourses`' `onMoment`, once each |
| `license.activated`, `license.deactivated`, `license.revoked`, `license.reinstated` | `createLicenses`' `events.license` (and `events.licenses` for a plan's keys at once), in a savepoint of the activation's, the admin's or Stripe's webhook's transaction (see [License keys](licenses)) |

Each hook-in point is one line calling a listener on `appEvents`
(`modules/hooks/service.ts`); no module imports the hooks module.

**The outbox.** Raising an event writes one `app_events` row (payload checked against its
schema) and one `hook_runs` row per hook registered for it, `pending` and due now, then hands
the event to the outbox's other consumers (`addConsumer`, an `OutboxConsumer`) in the same
transaction, so each queues its own work with it: outbound webhooks queue a delivery per
endpoint that hears it (see [Webhooks](webhooks)). The event, its runs and its deliveries are
saved together or not at all, and each consumer's worker is nudged after the commit. That cuts
both ways: they share one savepoint, so a failure in any consumer's insert (or in the runs')
drops the event for every consumer, and no hook runs on it either; the change itself still
commits, and the failure is logged. An event
nothing hears is still saved, for replay. A keyed event is inserted with
`on conflict do nothing`, so it's raised once. `appEvents.licenses` raises many events of one
name in one savepoint (`insertMany`): events inserted 500 at a time, then runs, and each
consumer's `enqueueMany` if it has one (else its `enqueue`, event by event). The publish notification reads the outbox too,
on its own cursor (see [Automations](automations)). Two ways in:

- `raise` (straight after the change commits) never throws: a failure is logged. It writes the
  event and its runs in one transaction, so an event is never saved without them.
- `within(tx, …)` raises inside the caller's transaction in a savepoint, so the event is saved
  only if the change is, and a failed insert can't fail the change. Billing's listeners use it
  inside the Stripe webhook's transaction (and kick the worker with `afterCommit`), and so do the
  store's `order.*` events, from the order writer in the same transaction; pages'
  `page.published` uses it inside the publish (and kicks a second later).

Billing events come only from Stripe's webhook handling. The listeners read and insert into the
outbox; they never write subscription state.

**The worker.** Up to 10 runs go at once per process, each on its own (`kick`), so a slow hook
holds one place rather than the rest. New events nudge it, each run that ends makes room, and
the server nudges it every 30 seconds (`index.ts`) for retries and anything a restart
interrupted. A claim takes the free places' worth of due runs with
`UPDATE … WHERE id IN (SELECT … FOR UPDATE SKIP LOCKED)`, writing a random `claim_token` and a
`lease_until` on the database's clock (the slowest hook's time limit plus a minute). A second server instance skips locked rows and can
take a run only after its lease runs out. Each attempt is a `hook_attempts` row (unique per run
and attempt number); the result is written back only while the claim's token is still the
row's, in a transaction that locks it, so a worker that outlived its lease records nothing.
When a run falls due is the app's clock (`now`, injectable in tests); only the lease uses the
database's.

**Running a hook.** `run.ts`'s `attemptTask` gives the hook an `AbortSignal` (`ctx.signal`) and
rejects with "Took longer than N s, its time limit" at its deadline: 30 seconds by default,
`timeoutMs` between 1 second and 5 minutes. The deadline stops the waiting, not the hook: one
that ignores `ctx.signal` keeps going, and its retry can overlap it, so the docs and the example
file tell buyers to pass the signal on and stop when it fires. The context has `db`, a child `logger` tagged with
the hook and event, `email.send(template, to, data)` (one of the product's
emails, through `createTemplateEmail` in `auth/email.ts`: `template` is a kind's name from
`emailKinds`, such as `"notice"`, which TypeScript checks and the server refuses otherwise with
"\"x\" isn't an email template: use one of …"; `data` is the template's fields, all optional,
with `url` defaulting to the site's address; throws "Email isn't set up: add RESEND_API_KEY and
EMAIL_FROM", naming what's missing, so the run retries; stopped by the hook's deadline, with an
`Idempotency-Key` from the event, hook, template and address, so a retry doesn't send it twice), `track` (first-party
analytics, scalar properties, 20 at most), `entitlements(orgId)` and `event` (`id`, `name`,
`occurredAt`, `attempt`, `test`). A `form.submitted` payload's file links are stored unsigned
and signed as each run starts (`beforeRun`, `signHookFileLinks`), as webhooks sign them as each
is sent. On shutdown the server stops claiming and waits up to 7 seconds for running hooks
(`drain(7_000)`), alongside analytics' flush, inside its 10-second limit; one that doesn't
finish is claimed again once its lease runs out.

**Retries.** 8 attempts, waiting 1 minute, 5 minutes, 30 minutes, 2 hours, 5 hours, 8 hours and
10 hours (`hookLimits.retryDelaysMs`, the same as `webhookBackoff`; a unit test holds them
equal), then `failed`. Delivery is at least once: the docs tell buyers to use `event.id` as
their idempotency key. A test event is tried once. A run whose hook this server doesn't have (in a rolling
deploy, an older server can claim a newer hook's run) fails like any attempt and waits for the
schedule, so a server that has it runs it; a hook taken out for good ends failed after about a
day. **Retry now** claims the run like the worker does (409 while another run holds it or
after 20 manual retries, 404 for an unknown run), makes one attempt marked `manual` that doesn't
move the schedule, and a success ends the run.

**Names.** A hook is recorded and retried by its name: the function's `name`, or
`{ name, run, timeoutMs }`. `defineApp` refuses an unnamed hook, two hooks with the same name on
one event, an unknown event and a time limit out of range. The server bundle keeps function
names (`keepNames` in `tsdown.config.ts`), so the names survive minifying.

**Guards.** `beforeSignUp` runs inside Better Auth's own `databaseHooks.user.create.before`
(never a reimplementation of sign-up), for every sign-in method, and skips
`/admin/create-user`. It gets `{ email, name, ip, country }`: the IP the server resolved through its trusted proxies
(`CLIENT_IP_HEADER`), the country from the header named in Site settings.
`beforeOrganizationCreate` runs in the organisation plugin's `beforeCreateOrganization` with
`{ name, userId }`. A guard has 5 seconds, and reading its input (the country lookup) counts
towards them. A no refuses with its message (trimmed, 300
characters at most). A throw, a timeout or an answer that's neither shape refuses with a plain
message ("Sign-up is paused, try again shortly"), and the error goes to the log. Refusals and
failures are written to `guard_runs` on their own connection (a refused sign-up rolls back),
without the IP.

A refused sign-up answers **400** with the message and code `SIGN_UP_REFUSED`
(`signUpRefusedCode`), not 403: with email verification required, Better Auth answers a 403 at
sign-up as "user already exists", which would hide the message. Through Google, GitHub or SSO,
Better Auth redirects to `/sign-in?error=SIGN_UP_REFUSED`, which shows a fixed "That account
can't sign up here" (the guard's message isn't read from the address, so a link can't put words
on the page). A refused organisation answers 403.

**Retention.** Once a day (`prune`, claimed in `job_runs` as `hooks.prune`, so one replica does
it), finished runs older than 30 days go with their attempts, then events older than 30 days
that no run points at, then old guard records and job runs older than 30 days. (`job_runs` is
the starter's own table of daily chores; the buyer's jobs are `app_jobs` and `app_job_runs`.) The `payment.first:<orgId>` markers are never
deleted: they're how "first" stays first. Migration `0075_hooks-payment-first-backfill.sql`
copies the existing markers from `webhook_events`, so an organisation that already paid doesn't
send `payment.first` to hooks. An organisation that first pays on an older server after the
migration gets only webhooks' marker, so `invoicePaid` also skips `payment.first` when webhooks
marked another invoice (`paidBefore`); webhooks' marker for this invoice, written earlier in the
same transaction, doesn't count.

**Jobs** (`modules/hooks/jobs.ts`, part B1). `defineApp` checks each job when the server
starts: a name like a hook's, a function, a five-field cron that croner parses and that falls
due at all, a real IANA time zone (`timeZone`, default UTC) and `timeoutMs` within the hooks'
limits. Each job has one `app_jobs` row (name, cron, time zone, `next_due_at`, a `claim_token`
and a `lease_until`). Every server looks every 15 seconds (`jobLimits.checkEveryMs`, the
interval in `index.ts`) and once when it starts:

- Each look inserts the row of a job that has none, with its next due time after now, so a new
  job doesn't run at once. It never overwrites a row: a matching row keeps its `next_due_at`, so
  a job removed and later added back with the same cron runs at once if its old due time has
  passed.
- A row whose cron or time zone isn't this server's is another server's (an older or newer
  deploy). This server doesn't claim it, logs a warning once, and the admin overview returns
  `scheduleMismatch` with `nextRunAt: null`. It writes its own schedule back (`heal`, with
  `next_due_at` from now and a warning) when the row's `updated_at`, which is when the schedule
  was last written (claims don't touch it), is before this server started or at least
  `jobLimits.scheduleHealMs` (5 minutes) old. The update matches the cron, time zone and
  `updated_at` it read, so two servers don't trade writes in one look. A new server takes the
  schedule at once; an old one left running in a rolling deploy takes it back every 5 minutes
  until it stops, and a server restarted mid-deploy can't stop the job for good. `pnpm jobs:run`
  only inserts a missing row.
- Runs still `running` whose lease ran out (their server stopped) are marked failed, "The
  server stopped before it finished".
- A job is due when `next_due_at <= now` and its lease is free. Claiming it is one conditional
  `UPDATE` (name, cron and time zone match, still due, lease free) that moves `next_due_at` to
  the next time after now and takes the lease (`now()` plus the time limit and a minute, on the
  database's clock). Only one server's update matches; the others find nothing. The same
  transaction logs the run in `app_job_runs` for the latest due time at or before now, and a
  partial unique index on `(job, due_at) where not manual` makes it once per due time even if
  two servers' clocks disagree: a server whose run insert conflicts releases the lease it just
  took (by its token), so the job isn't held for nothing.

Because the next due time is worked out from now, due times missed while every server was down
make **one** run when the first server starts (for the latest of them), not one each, and the
schedule carries on from there. For the same reason a job still running when it falls due
again runs once more, late, after it ends (the look skips it while its lease is held). A job
that throws or times out is logged (`failed` or `timed_out`, the error and a trimmed stack) and
runs again at its next due time, never sooner: there's no retry.

A time out stops the waiting, not the code. The run is written back as `timed_out` at once, but
it keeps its `lease_until` and the job keeps its lease until the job's own promise settles
(`attemptTask`'s `ended`); then both are cleared. Meanwhile the run's `stillGoing` is true, the
looks skip the job and Run now answers 409. The lease's expiry (the time limit plus a minute) is
the backstop: code still going after that can overlap the next run. The 15-second sweep only
fails runs still `running` (a partial index on `(job, lease_until) where status = 'running'`
keeps it cheap), so a held `timed_out` run isn't touched. A run has the hooks' deadlines (`attemptTask`, 30 seconds by default) and its
context has `db`, `logger`, `email.send` (with an `Idempotency-Key` from the run, template and
address), `track`, `entitlements`, `signal` and `job` (`name`, `runId`, `dueAt`, `manual`). The
result is written back only while the run is still `running`, and the lease is released only
while it holds this run's token.

**Run now** (and `pnpm jobs:run`) takes the same lease without moving `next_due_at`, so a job
never runs twice at once (409 while it's running), and logs a run marked `manual` with
`due_at` = now. It's admin-only, audited (`job.run_now`, target `app_job`) and needs the passkey
step-up. On shutdown the server stops looking and refuses Run now, and `drain(7_000)` waits for
jobs as for hooks. When the 7 seconds end it aborts a running job's signal ("The server shut down
before the job finished") and waits up to a second more for it to record that. A job that ignores
the signal is marked failed by another server once its lease runs out. Either way its due time
isn't run again: it runs at its next one. With no jobs, the looks do nothing and write nothing.

Schedules run in croner. In a zone with daylight saving, a daily time the clocks skip runs when
the gap ends (`30 1 * * *` in Europe/London runs at 02:00 BST in March), a daily time repeated in
October runs once, at its first occurrence, and hourly or `*/N` minute schedules keep real-time
spacing (an hourly job runs at 01:00 local twice in October). UTC, the default, has none of
this.

**Routes** (`modules/hooks/app-routes.ts`). With `routes` in the definition, `app.ts` mounts an
`OpenAPIHono` at `/api/app` (with none, nothing is mounted and `/api/app/*` is a 404 as before).
Each entry is `(routes) => routes.openapi(appRoute({ ... }), handler)`. `appRoute` is
`createRoute` with the "App" tag; with a helper in `middleware` it also marks the route as
needing a session and lists 401 and 403, and with `rateLimit` it lists 429. Every route under
the mount is forced under "App" in
`/openapi.json`. Input is checked by the route's zod schemas before the handler runs (400 with
the usual `invalidRequest` body). Every handler can read `c.var.db` and `c.var.logger`. The
helpers, all checked on the server through Better Auth's session (`requestSession`), which
reads the session cookie only. Personal access tokens are for MCP: a request with one is signed
out here, `requireEntitlement("apiAccess")` included.

- `requireUser`: 401 signed out; sets `c.var.user` and `c.var.session`.
- `requireAdmin`: `opensAdmin(role)` as the admin panel checks it, viewers for GET and HEAD
  only; 403 otherwise. A change (any other method) gets the admin routes' passkey step-up
  through the same `stepUpRefusal` (`middleware/admin-security.ts`), so it answers 403
  `PASSKEY_REQUIRED` or `PASSKEY_SETUP_REQUIRED` unless `ADMIN_PASSKEY_STEP_UP` is off. It sets
  `adminRoute` on the context, and the audit middleware, which already planned an
  `admin.request` for an admin's change under `/api/app`, writes it (method, path, a summary of
  the body) once the handler answers below 400. A route without `requireAdmin` writes none.
- `requireEntitlement(feature)`: a feature from `featureIds` (an unknown one throws when the
  file loads). 403 with no active organisation, for someone who isn't a member of it, and with
  code `UPGRADE_REQUIRED` when the plan, as billing reads it now (`billing.entitlements`),
  lacks it. Sets `c.var.organizationId` and `c.var.entitlements` too.
- `rateLimit({ limit, windowMs })`: the starter's limiter per client address
  (`middleware/rate-limit.ts`), in this server's memory; 429 with `Retry-After` past it. Each
  call counts on its own, so call it once per route.

**Tools** (part C1; `defineTool` in `define.ts`, `modules/agent-tools/app-tools.ts`). A tool is
`{ name, title, description, audience, input, annotations, run }`, the starter's shape with
`run(input, ctx)` in place of `handler`, and optional `viewers`, `limit` and `timeoutMs` (30 s
by default, 1 s to 5 minutes, as hooks'). `defineApp` checks each when the file loads: the name
matches `appToolNameSchema` (`app_` then up to 60 lowercase letters, digits or underscores),
no two share one, `run` is a function, the audience is `public`, `user` or `admin`, the
annotations say whether it only reads, `input` is a zod object, and one that writes isn't
`public` (its error names the tool): a write is audited as the person who made it, and a
signed-out caller has none. No starter tool starts with
`app_` (a unit test holds the starter to it), and `createAgentTools` throws at start-up if one
of the buyer's still has a starter tool's name, so nothing shadows a built-in. `appTools`
turns each into a registry tool (`asAgentTool`) whose handler runs `run` inside
`attemptTask` with its time limit. So it's listed and called exactly as the starter's are:
listed by audience and setting, then the shared rate limits, enabled, audience, viewers
(`admit` in `registry.ts`, which `callAppTool` uses too), input, approval, the call log
without input, and a successful write audited as `agent_tool.called`. A tool that writes is
off until an admin turns it on in Admin → Agents, where Approval works for it too: an approved
call to one of the buyer's tools runs as the person who asked, not the approving admin, in
the organisation they asked from (`approve` in `service.ts` loads them, refuses with 403
`FORBIDDEN` if their account is gone or banned or they've left that organisation, and runs
`admit` again, so a role they've lost fails the proposal cleanly), and its audit entry has them
as the actor with `approvedBy` (the admin's id and email) in its details, the organisation, and
the address and browser they asked from. The starter's own tools still run as the approving admin. The context: `ctx.user`
(the token's or cookie's user, with `role`; null only when a `public` tool is called signed
out), `ctx.organizationId` (`callerOrganization` in `app-tools.ts`: the session's active
organisation only while the caller is still a member of it, else the one they joined first,
as `get_my_subscription` falls back, else null; a member removed from an organisation keeps it
active on their other sessions, and a personal access token's session has none, so it's never
taken on trust), `ctx.db`, `ctx.logger`, `ctx.entitlements(id)`,
`ctx.requireEntitlement(feature)` (the routes' check on that organisation: the caller belongs
to it and its plan has the feature, else 403 `FORBIDDEN` with the same messages) and
`ctx.signal`, which fires at the time limit. `ToolError(code, message)` refuses with
`INVALID_INPUT` (400), `FORBIDDEN` (403), `NOT_FOUND` (404) or `CONFLICT` (409), passed to the
agent as it is. Any other error, an `HTTPException` too, reaches the agent as
`INTERNAL_ERROR` 500 "The tool could not complete": `runTool` logs its message and stack once
and turns it into an `AgentToolFailure`, so the registry doesn't log it again. A result JSON
can't hold (a BigInt, a circular object) fails the same way inside `runTool`, before the call
is logged as a success. Past the time limit a tool that only reads answers `TOOL_ERROR` 503
"try again shortly"; one that writes answers `OUTCOME_UNKNOWN` 504 (it may still finish, so
the agent is told to check before calling again), and `attempt.ended` logs how it really ended:
a late success is logged and, through `UnsettledWrite.wrote`, audited then; a late failure is
logged. An approved proposal that ran past the limit is stored as `unknown`, not `failed`.
`overview()` lists the tools for Admin → Developers and `list_hooks` (`appToolSummarySchema`:
name, title, description, audience, `writes`, `timeoutMs`), and the generated Reference page
lists them with the starter's.

**Analytics** (PRD 113; `AppAnalytics` and `PostHogEvent` in `define.ts`, used by
`modules/mcp-analytics/posthog.ts`). `defineApp({ analytics: { beforeSend } })` gives the buyer
the last word on what MCP analytics sends to PostHog. `defineApp` refuses a `beforeSend` that
isn't a function, and an app without one sends events as they are.

```ts
export default defineApp({
  analytics: {
    async beforeSend(event) {
      if (event.properties.$mcp_tool_name === "app_open_tickets") return null;
      delete event.properties.$mcp_parameters;
      return event;
    },
  },
});
```

The event is `{ event, distinctId, properties }`:

- `event` is `$mcp_tool_call`, `$mcp_unknown_tool`, `$mcp_tools_list` or `$mcp_initialize`.
- `distinctId` is the user id, or the hashed caller key. It is never an email. Listing events
  (`$mcp_tools_list`, `$mcp_initialize`) are counts about no one: `mcp-server:<server name>`.
- `properties` are PostHog's `$mcp_*` ones, and `$session_id` (a UUID) on calls. Listing events
  carry `count` (how many in that write), `day`, `$mcp_method` and `harness` instead, and no
  `$session_id`.

`beforeSend` gets a copy, may be async, and returns the event (changed or not) or `null`. The
sender runs it off the call's path, in the bounded queue, after the call log is written.

- **It throws:** the event is dropped and a warning is logged once.
- **It takes longer than 50 ms:** the event is dropped and a warning is logged once. A
  synchronous one is timed as well, and dropped the same way, but while it runs nothing else on
  the server can: a slow loop or regex holds up every request for as long as it takes, and an
  endless one hangs the server. Keep synchronous work small and `await` anything slow.
- **It returns something other than an event or `null`:** the event is dropped and a warning is
  logged once.
- The original is never sent instead, so a broken scrubber can't leak what it was meant to
  remove.
- Nothing it does can fail the agent's call, and an async one can't delay it.

`beforeSend` only runs when PostHog would get the event, that is with `POSTHOG_PROJECT_KEY` set
and sending on in Agents → Analytics. See [Agent tools](agent-tools) and [Analytics](analytics).

**Blocks** (part C2; `defineAppBlock` and `describeAppBlocks` in
`packages/contracts/src/app-block-define.ts`, the checked list in `app-blocks.ts`). A page keeps
a block from code as one Craft.js layer type, `AppBlock`, whose props are
`{ block: "app_quote", props: { ... } }`. One resolver entry for every block means a block taken
out of code never breaks a page: the layer stays (Craft would throw on an unknown type, and so
would the server render), the editor draws a note saying it's gone and Layers names it
**Missing block** with a warning badge, visitors see nothing in its place, and its props come
back with the block. `describeAppBlocks` checks every block when contracts load, so a bad one
fails the build and every test, naming the block: the name, no two alike, a title of 1 to 60
characters, a description up to 500, a `z.object` of up to 30 props with plain keys and
supported types (no list inside a list), `field` only on text, and an example that parses (or
defaults for every prop when there's none). It makes each block's fields
(`appBlockFields`) and what Insert adds (`appBlockInitial`, a fresh copy each time) once.
`AppBlock` (`apps/web/src/features/app-blocks/block.tsx`) parses the props with the block's
schema (`checkAppBlockProps`, which the save check uses too) and passes the parsed data (defaults filled in) to its view inside a `Block` section;
props the schema refuses, a missing view or a view that throws draw a note in the editors
(`role="note"`) and nothing on the live site. The view sits in a Suspense boundary as well as an
error boundary: error boundaries don't run in `renderToString`, so a view that throws on the
server leaves the boundary empty instead of failing the page, and the browser draws it again.
The Style panel is `SchemaSettings` with the fields
mapped to the site kit's (`features/app-blocks/fields.ts`, keyed under `props.`), then the
section layout panel. A write of any tree (`unsafeContentLink`, so the page save, agent tools,
proposals, components, overlays, experiments, templates and translations) refuses props the
schema refuses, naming the block and the prop ("The Quote block's rating: Too big: …"), a
missing or malformed `block`, an `href` or `image` prop's address that isn't https://, /,
mailto: or #, and a `markdown` prop's unsafe links (`unsafeAppBlockText`; the general check only
knows props named `href`, `src` and `markdown`). `mapAppBlockText` walks a block's text props by
field, its lists' items too, for that check, for `import_page` and for `oldSiteImages` (which
reads a block from code's props by field only, not by key). Reading doesn't
check props: a schema can change in code after a page saves the block, and the page must still
render and open in the editor to be fixed. A block no longer in code saves as it is. Its layout
is a section's (`siteBlockNameSet`), forms refuse it (`form-layout.ts`), and the editor's
`pageLevel` holds both the layer type and each block's Insert name, so Insert, paste, group and
making a component put it on the page like a section. `import_page` takes
`{ block: "app_quote", props }` sections, parses the props with the block's schema (so the
stored layer has the defaults, `appBlockLayer` as Insert and Design make it), turns an image or Markdown image path on the old site into its
full address by field as it does a `src`, and turns each into an `AppBlock` layer. The editor's
old-site images notice lists a block's image props too. The developers overview
finds the pages holding each block with one query over drafts and published copies
(`jsonb_each` on `pages.content` and `published->'content'`, only for pages whose JSON names
`AppBlock`, as components' usage filters).

**Replay** (`replay` in `service.ts`). Any event in the outbox (30 days) can be replayed, not
only one with a failed run: a new `hook_runs` row per hook registered for its name now, and a
new delivery per integration that got it the first time and still hears it (each consumer's
`targets` and `replay`; for webhooks, an endpoint with a finished original delivery of that
event that's still on and subscribed), all marked `replay`, due now, run by their workers like
any other (retried on the schedule; a test event's replays are tried once, and a test event
reaches hooks only). An integration added since, or one whose first delivery is still waiting
or retrying, isn't a target. Nor are events from before the outbox (their deliveries were
webhooks' own) or the backfilled `payment.first` markers: they reach hooks only. A form answer
that's been deleted since isn't replayed at all (409). The event's first runs and
deliveries aren't touched; partial unique indexes (`(event_id, hook) where not replay` on runs,
`(endpoint_id, app_event_id) where not replay` on deliveries) keep the first ones once each and
let replays repeat. A replay's hooks get `ctx.event.replay = true`, and their email idempotency
key includes the run, so a replay sends again; an integration gets the same event id and body.
Automations and the rest of the app never see a replay. 404 for an event that's gone, 400 when
nothing would get it again. The event row is locked (`FOR UPDATE`) while its replays are
counted, and it answers 409 while a replay of it is still pending anywhere (a hook's run or a
delivery, running or retrying) or once a hook or an integration has
`hookLimits.replaysPerEvent` (20) replays of it. `replayPlan` works this out for the
confirmation (the event's `replay`: hooks, integrations, refusal) and again for the write. The
POST sends back what the confirmation named (`{ hooks, endpoints }`, `hookReplayRequestSchema`),
and the write refuses (409) if its own plan differs, so nothing goes anywhere the admin didn't
see. Run detail and outbox rows carry `once` (the event has a key), for the dialog's warning.
Admin-only, behind the step-up, and audited as `hook.replayed` (target `app_event`) with who got
it: `{ hooks, endpoints: [{ id, host }], deliveries }`, each integration by its host only.

**The delivery log** (`modules/hooks/delivery-log.ts`). Reads only: the outbox list adds each
event's deliveries by status and replays (`webhook_deliveries.app_event_id`) and the
automation runs that list it (`automation_runs.event_ids`); `events/{eventId}` returns one
event with each hook run and delivery and their attempts, the automation runs and Replay's
plan. Each integration is named by its description or host (`endpointName`), for admins as
for viewers; viewers also get no payload, attempt errors or receivers' answers. Admin →
Integrations keeps its own log per endpoint. A GIN index on `automation_runs.event_ids` finds
the runs that read an event.

**Admin access.** `/api/admin/developers/*` sits behind `requireAdmin`: 401 signed out, 403 for
anyone without an admin-panel role, and viewers can only read. Payloads, errors, stacks and guard
input are sent to `role = admin` only. Retry now, Send a test event, Replay and Run now are
audited (`hook.retried`, `hook.test_sent`, `hook.replayed`, `job.run_now`) and need a passkey
step-up like every admin write.

## Where it lives

- `packages/contracts/src/app-events.ts`: the catalogue, `hookLimits`, `jobLimits`, `guardInfo`
  and the Developers DTOs (outbox, jobs and job runs too); `delivery-log.ts`: an event's detail
  for the delivery log.
- `packages/db/src/schema/hooks.ts`: `app_events`, `hook_runs`, `hook_attempts`, `guard_runs`
  (migration `0074_hooks`), and `0075_hooks-payment-first-backfill.sql`, a custom migration.
  Keep it after the schema migration if that one is regenerated. Part B1 adds `app_jobs`,
  `app_job_runs`, `hook_runs.replay`, `hook_runs_event_idx` and the partial
  `app_job_runs_running_idx` (migration `0078_app-jobs.sql`). Part B2 points
  `webhook_deliveries` at `app_events` and adds `automation_runs.event_ids` with its GIN index
  (migration `0081_deliveries-on-outbox`). There's no going back to an earlier release past it:
  B1's prune deletes events no hook run points at, and the cascade would take their deliveries,
  and B1's worker would claim the new deliveries and never send them (see
  [Webhooks](webhooks)).
- `apps/server/src/app/index.ts`: the buyer's file, with the examples.
- `apps/server/src/modules/hooks/`: `define.ts` (`defineApp`, `defineTool`, `ToolError`, the
  `Hook`, `Guard`, `Job`, `AppRoutes`, `Tool`, `ToolContext`, `AppAnalytics` and `PostHogEvent`
  types, cron and tool checks), `service.ts` (outbox, worker, guards, listeners, replay, the
  admin methods), `jobs.ts` (the jobs' claim, runs and log), `app-routes.ts` (the `/api/app`
  mount, `appRoute` and the helpers), `run.ts` (deadlines and errors), `payloads.ts` (shared
  with webhooks), `testing.ts` (`fireAppEvent`, `callAppTool`), `routes.ts` (`/api/admin/developers`: `hooks`,
  `runs`, `runs/{runId}`, `runs/{runId}/retry`, `test`, `events`, `events/{eventId}`,
  `events/{eventId}/replay`, `jobs`, `jobs/runs`, `jobs/{job}/run`), `delivery-log.ts` (the
  other consumers' rows per event), `index.ts` (what the buyer's folder imports).
- `apps/server/src/hooks-fire.ts` and `jobs-run.ts`: `pnpm hooks:fire` and `pnpm jobs:run`.
- `apps/server/src/index.ts` and `app.ts`: wiring the listeners and the outbox's consumers
  (`appEvents.addConsumer(webhooks.outbox)`), the 30-second nudge, the 15-second job check, the
  `/api/app` mount and the hourly check for the daily prune.
- `apps/server/src/modules/agent-tools/hook-tools.ts`: `list_app_events`, `list_hooks`,
  `hook_runs`, `list_jobs`, `job_runs`; `app-tools.ts`: the buyer's tools as registry tools.
- `packages/contracts/src/app-events.ts` also has `appToolNameSchema` and
  `appToolSummarySchema`.
- `apps/web/src/features/admin/developers.tsx` (tabbed shell and dialogs), `developers-shared.tsx`
  (badges and replay controls), `developers-hooks.tsx` (hooks and paginated runs table),
  `developers-jobs.tsx` (jobs and paginated job runs table), `developers-delivery.tsx` (paginated
  delivery log and event detail), `developers-guards.tsx`, `developers-tools.tsx` and
  `developers-blocks.tsx`: the page.
- Blocks (part C2): `packages/contracts/src/app/blocks.ts` (the buyer's blocks, with the
  example), `app-block-define.ts` (`defineAppBlock`, the field types, `describeAppBlocks`),
  `app-blocks.ts` (the checked list, `appBlockOf`, `appBlockFields`, `appBlockInitial`,
  `appBlockAddresses`, `AppBlockPropsOf`), `appBlockIssue` in `pages.ts`, and
  `appBlockSummarySchema` in `app-events.ts`; `apps/web/src/app/blocks.tsx` (the buyer's views),
  `features/app-blocks/block.tsx` (`AppBlock`, `AppBlockViews`) and `fields.ts`,
  `features/editor/app-block-panel.tsx` (the Style panel and how Layers names it), and Insert's
  **Your blocks** group in `features/editor/blocks.tsx`.

## Change it

### Add an event

1. Add it to `appEvents` in `app-events.ts` with a label, description, "sent when", schema and
   sample. Add it to `webhookEventIds` only if webhooks should offer it.
2. Build its payload in `modules/hooks/payloads.ts`, and add a listener on `appEvents` in
   `service.ts` that calls `raise` (or `within` inside the module's transaction).
3. Call the listener with one line where the moment happens, through an `onX` option the module
   already has or a small new one, wired in `index.ts` and `createApp`.
4. Cover it in `apps/server/tests/integration/hooks.test.ts`, and add it to the table above and
   to `/docs/hooks`.

Payloads are a contract with the buyer's code: add fields, never rename or remove them.

### Add a route helper

Add it to `app-routes.ts` as `guard(createMiddleware<…>(…))` so `appRoute` documents it, check
everything on the server from the session (never from the request body), and export it from
`modules/hooks/index.ts`. Cover it in `tests/integration/hooks-jobs.test.ts`.

### Add a guard

Add it to `guardNames` and `guardInfo` in the contracts, its input type in `define.ts`, and a
method on `appEvents` that calls `guard()` from inside the auth or module hook that owns the
action. Never move the action out of its owner to run a guard.

## Rules

- Never run a hook on the request path: raise the event and let the worker run it.
- Raise inside the module's transaction (`within`) where it has one, so a rollback raises
  nothing; otherwise raise only after the commit.
- Never claim, run or write back a run without holding its claim; Retry now claims it too. Never
  give a hook a deadline that could outlast the lease.
- A job runs only after the one conditional update that moves its next due time and takes its
  lease; Run now takes the lease too. Never retry a failed job before its next due time.
- A replay writes only new rows (`hook_runs`, and deliveries through each consumer's
  `replay`). It never touches the first ones and never reaches automations, a test event's
  integrations or an integration that didn't get the event the first time. It sends only to
  what the admin confirmed.
- Another reader of the outbox queues its work in the event's transaction (`OutboxConsumer`);
  it never listens to a module directly.
- The prune keeps an event while a delivery still points at it.
- A job past its time limit keeps its lease until its code ends; never free it early.
- A server only inserts a missing `app_jobs` row; only `heal` rewrites one, and only under its
  rule. `pnpm jobs:run` never rewrites.
- The buyer's routes guard themselves with the helpers, which check the session, role, membership
  and plan on the server. `requireAdmin` reuses the admin routes' step-up and audit entry; never
  give it its own. Nothing outside `apps/server/src/app/` imports from it except through
  its `index.ts`.
- The buyer's tools go through the agent tools registry and `service.call` like the
  starter's. Never give them a registry, route or check of their own. Their names start with
  `app_`, and the starter's never do.
- A block from code is always one `AppBlock` layer; never add a resolver entry per block, or a
  block removed from code breaks its pages. Check its props where a tree is written
  (`unsafeContentLink`), never where it's read, so a schema change never takes a page down.
- `analytics.beforeSend` runs off the call's path with a 50 ms limit. If it fails, the event is
  dropped; the original is never sent instead, and the call is never failed. Synchronous work in
  it blocks the server and can't be cut off, so the example keeps it to a property or two.
- Billing events come only from Stripe's webhook, and the listeners stay read-only.
- Guards stay inside Better Auth's and the organisation plugin's own hooks. A broken guard
  refuses.
- Admin routes check the role on the server with `requireAdmin`; payloads and errors go to admins
  only, and every write has an audit rule.
- Keep `webhookEvents` and the webhook wire format exactly as they are;
  `webhook-wire.test.ts` pins them byte for byte.

## Check it

```sh
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/hooks.test.ts tests/integration/hooks-jobs.test.ts tests/integration/outbox-deliveries.test.ts tests/integration/app-tools.test.ts tests/integration/app-blocks.test.ts
pnpm --filter @repo/server exec tsx --test tests/unit/hooks.test.ts tests/unit/app-tools.test.ts tests/unit/app-blocks.test.ts
pnpm --filter @repo/web exec vitest run tests/ssr-app-blocks.test.tsx
pnpm --filter @repo/web test:e2e tests/e2e/developers.spec.ts tests/e2e/agents.spec.ts tests/e2e/app-blocks.spec.ts
```

- `tests/unit/hooks.test.ts`: every sample parses, the retry schedule equals webhooks', the
  webhook events are unchanged, the example file has every example off, `defineApp`'s checks
  (jobs' cron, time zone and time limit, and the next and latest due times), `fireAppEvent`,
  plan changes and custom event properties.
- `tests/integration/hooks.test.ts`, against a database: 401 and 403 on every route, a sign-up's
  hook run once after the account is saved, a throwing hook keeping the sign-up and retried
  through the whole schedule, Retry now and its audit entry, Send a test event, guards refusing
  with their message (and a throwing or slow one refusing plainly) with no user created, the
  organisation guard, the Stripe `invoice.paid` fixture giving `payment.first` once, a rollback
  running no hook, two workers on one database running each hook once, and the daily prune
  keeping the first-payment markers.
- `tests/integration/hooks-jobs.test.ts`, against a database: two servers on one clock running a
  due job once with one run logged, a new job not running at once, a throwing job logged and run
  again only at its next due time, a whole missed hour making one run, a dead server's run
  marked failed, two servers on different clocks (the second's run conflicts and it releases
  the lease), a run still going at its next due time running once, late, after it ends, a time
  limit holding the job (`stillGoing`, Run now 409) until the code ends, a mismatched schedule
  (not run, `scheduleMismatch`, healed after 5 minutes or at once by a newer server, never by
  Run now), who may read and run jobs (403 for members, viewers read only and without errors),
  Run now marked manual without moving the schedule, its audit entry and its 409 while running,
  `requireEntitlement` refusing without an organisation, for a stranger and on Free
  (`UPGRADE_REQUIRED`) and running with typed input on Pro, `requireUser`, `requireAdmin` (an
  admin without a recent passkey refused, then audited as `admin.request`), `rateLimit`'s 429,
  the "App" tag in `/openapi.json` and the document byte for byte the same without routes, a
  replay making new runs marked replay with the first untouched, no webhook and no request
  sent when no integration hears it, a confirmed list that's changed refused (409), its audit
  entry's `{ hooks, endpoints, deliveries }`, its 409 while pending and at 20, shutdown
  waiting for a running job and cutting one off; and with no jobs or routes, nothing written
  and nothing mounted.
- `tests/integration/outbox-deliveries.test.ts`, against a database and a receiver on this
  machine: one event's hook run, two deliveries and an automation run as one entry in the
  delivery log, its detail for admins (integrations by host) and viewers, Replay to a hook and
  two integrations (the same id and body, marked replay, the audit entry, a changed list
  refused, an endpoint created after the event, a turned-off one and one whose first delivery
  is retrying left out, an event from before the outbox and a backfilled `payment.first`
  reaching no integration, a deleted form answer refused, 409 while pending and at 20, 400 when
  nothing would get it, a test event never delivered), and deliveries queued before migration
  0081 sent once, with the previous release running alongside (see [Webhooks](webhooks)).
- `tests/unit/app-tools.test.ts`: the example tool refusing a signed-out caller, a member and
  bad input; `defineApp`'s tool checks (the `app_` prefix, duplicates, input, annotations,
  audience, a public writer, time limit, `run`); no starter tool named `app_` and a clash
  throwing; `callAppTool` as a fake user (a refusal's shape, a throw rejecting, a writer past
  its time limit answering `OUTCOME_UNKNOWN`, a viewer kept off a writer, `requireEntitlement`
  without an organisation); a reader past its limit saying try again and a writer's late
  success (logged, `wrote` true) and late failure (logged, `wrote` false); and an
  `HTTPException`, a BigInt and a circular result each answering `INTERNAL_ERROR` with no
  message, logged once, a writer's unsendable result still counted as written, and a
  `ToolError` passed on unlogged.
- `tests/integration/app-tools.test.ts`, against a database: tools listed over MCP by audience
  beside the starter's (none for nobody, the user tool for a member's token, the admin ones
  for a viewer's and an admin's, a writer only once on), called as the token's user, 401
  `UNAUTHORIZED` signed out and 403 `FORBIDDEN` for a member on MCP and REST, a bad token
  refused with 401, zod refusing bad input, a throwing tool answering `INTERNAL_ERROR` without
  its message, a writer off until turned on, kept from viewers, audited once on, and queued
  then run on approval; a member's proposal run as the member when an admin approves it (the
  audit's actor, with `approvedBy`), and one from someone banned since or demoted since failing
  cleanly; a writer past its time limit answering `OUTCOME_UNKNOWN` on MCP and 504 on REST, its
  late writes audited, and its approved proposal stored as `unknown`; an `HTTPException` and a
  BigInt result answering `INTERNAL_ERROR` (MCP still 200, REST 500), each logged once; a
  token's caller acting in their organisation and passing `requireEntitlement`, and a member
  removed from their active organisation getting their other one, then none, never the old
  one; every call in the call log without input, Admin → Developers' list, and a clash with a
  starter tool failing at start-up.
- `tests/unit/app-blocks.test.ts`: the example's fields, labels and what Insert adds (a fresh
  copy each time); `describeAppBlocks`' refusals, each naming the block; a list's fields, blank
  item and limit; a save refused for props the schema refuses, an unsafe image address and a
  missing or malformed name, through `unsafeContentLink` too; reading a page with stale props
  passing; a block no longer in code saving with the general checks; a section's layout only;
  `import_page`'s sections parsed into `AppBlock` layers with defaults, and refused with the
  prop; links, images and Markdown checked by field in a list's items; an imported image path
  turned into the old site's address (refused for an http:// site) and listed by
  `oldSiteImages`; and no starter block or import name starting with `app_`.
- `tests/integration/app-blocks.test.ts`, against a database: Insert's props saved and
  published, bad props and an unsafe photo refused with the page unchanged, stale props in a
  published page still served and opened, and the next save asking for the fix; a block no
  longer in code saving; Admin → Developers' list for an admin and the demo viewer (props,
  pages from drafts and published copies, the gone block after the ones in code); `list_blocks`
  giving the props as JSON Schema and the example; and `import_page` refusing bad props and
  storing the layer with defaults.
- `apps/web/tests/ssr-app-blocks.test.tsx`: the server bundle drawing the view with the props
  (defaults filled in) inside a section, what Insert adds, and nothing for a block gone from code,
  props that don't fit or a view that throws, with the rest of the page drawn; the Style panel's fields from the
  schema, and a list's fields and fresh items.
- `apps/web/tests/e2e/app-blocks.spec.ts` (desktop): Insert → Your blocks → Quote, the Style
  panel changing the canvas (name, tone, stars rounded and held to 0 to 5), Layers naming it and
  the save holding `{ block, props }`; and a block gone from code drawing its note, named Missing
  block in Layers, its props kept.
- `tests/integration/site-status.test.ts`: a save that changes nothing raises no
  `site.status_changed`.
- `tests/unit/migrations.test.ts`: the migration journal's `when` values strictly increase
  (Drizzle skips a migration older than the last applied).
- `tests/integration/store-checkout.test.ts`: a paid order raises `order.paid` once however often
  Stripe replays it, and each refund that changes the amount raises one `order.refunded`.
- `tests/integration/store-orders.test.ts`: fulfilling raises one `order.fulfilled` with the
  admin as `by` (a second fulfil is a 409 and raises nothing), and cancelling raises
  `order.cancelled` with its reason, refund and restock.
- `apps/web/tests/e2e/developers.spec.ts`: the page on desktop and mobile with the API stubbed,
  including a viewer's view, Run now, the job log (nothing past the right edge at 390 px), a
  mismatched schedule and a run still going, Replay from the outbox and from a run through its
  confirmation, and the plain warning for an event raised once; the delivery log's rows, an
  event's dialog (hook runs, deliveries with attempts and links, automation runs), Replay naming
  the integrations and sending them back, Replay for an event only integrations got in the list
  and the event's dialog alike, a changed list refused and read again, a refusal in place of
  the button, and a viewer without payloads; the agent tools card (empty, and a list with who
  may call each, reads or writes and whether it's on, nothing past the right edge on a phone);
  the page-editor blocks card (empty, and a list with props, page links, "and N more" and a
  block gone from code, nothing past the right edge on a phone).
- `apps/web/tests/e2e/agents.spec.ts`: an `app_` tool from the list registered with WebMCP like
  the starter's, its result and a refusal.
