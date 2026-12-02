---
title: Hooks and guards
summary: The buyer's own code in apps/server/src/app runs on 20 app events through an outbox (saved with the change, claimed with FOR UPDATE SKIP LOCKED, retried for about a day), guards can refuse a sign-up or a new organisation, and Admin → Developers shows every run.
area: Platform
order: 41
---

## What it does

`apps/server/src/app/index.ts` is the buyer's one place to plug code in (PRD 105, part A). It
exports `defineApp({ hooks, guards })`:

- **Hooks** are typed functions registered under an event's name
  (`hooks: { "user.signed_up": [welcome, crm] }`). Each runs after the change is saved, in the
  background, retried for about a day.
- **Guards** run inline before a sign-up (`beforeSignUp`) or a new organisation
  (`beforeOrganizationCreate`) and return `{ allow: true }` or `{ allow: false, message }`.

Starter updates never change `apps/server/src/app/` beyond the example file, and the starter's
modules import from it only through `index.ts` (in `apps/server/src/index.ts` and
`hooks-fire.ts`). The example file ships four examples, all switched off: a welcome email, a
Slack message on the first payment, tagging a form's sender in Loops, and a listed-domains
sign-up guard.

Admins and viewers open Admin → Developers (`/admin/developers`, in the Settings group):

- **Hooks**: each event with hooks, its label, name and "sent when"; each hook's time limit, its
  last run and its failures in the last 7 days (a link to the failed runs). Admins get **Send a
  test event** per event. With no hooks, the card shows the example to copy,
  `pnpm hooks:fire`, and a link to `/docs/hooks`. "The 20 events you can hook" lists the whole
  catalogue, marking the ones webhooks offer too.
- **Runs**: the latest 50, filtered by event and status in the address
  (`?event=user.signed_up&status=failed`). A run (`?run=<id>`) opens in a dialog with every
  attempt newest first (outcome, duration, error, stack collapsed except the latest's), the
  payload, and **Retry now** for a run that isn't succeeded.
- **Guards**: each guard, whether one is registered, what it's given, its refusals and failures
  in the last 7 days and the latest refusals.

Viewers see everything but payloads, errors, stacks and guard input (the API leaves them out),
and no buttons.

Developers also get `pnpm hooks:fire <event> [--payload file.json]` (`--list` shows the events
and their hooks; the runs are claimed as they're written, so a server on the same database
doesn't take them, and the context reads plans and records analytics as the server's does), the `fireAppEvent` test helper, and three read-only agent tools (see
[Agent tools](agent-tools)).

## How it works

**The catalogue.** `packages/contracts/src/app-events.ts` names each event once: label,
description, "sent when", a zod payload schema and a sample that parses. Webhooks' events are a
subset (`webhookEventIds`); `webhookEvents` in `webhooks.ts` is built from it with the same
labels, descriptions and order as before, and the webhook wire format didn't change. Payloads
are built in `modules/hooks/payloads.ts`, shared with webhooks, so a hook and a webhook get the
same `data` for the same event.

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
| `form.submitted` | `forms.onSubmitted`, keyed `form.submitted:<submissionId>` |
| `enquiry.received`, `affiliate.approved`, `experiment.finished` | the modules' `onEnquiry`, `onApproved`, `onFinished` |
| `page.published` | `createPages`' `onPublished`, inside the publish transaction |
| `course.enrolled`, `lesson.completed`, `course.completed` | `createCourses`' `onMoment`, once each |

Each hook-in point is one line calling a listener on `appEvents`
(`modules/hooks/service.ts`); no module imports the hooks module.

**The outbox.** Raising an event writes one `app_events` row (payload checked against its
schema) and one `hook_runs` row per hook registered for it, `pending` and due now. An event with
no hooks is still saved, for part B's replay. A keyed event is inserted with
`on conflict do nothing`, so it's raised once. Two ways in:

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
the hook and event, `email.send` (Loops transactional, through `createTemplateEmail` in
`auth/email.ts`; throws when Loops isn't set up so the run retries; stopped by the hook's
deadline, with an `Idempotency-Key` from the event, hook, template and address, so a retry
doesn't send it twice), `track` (first-party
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
that no run points at, then old guard records. The `payment.first:<orgId>` markers are never
deleted: they're how "first" stays first. Migration `0075_hooks-payment-first-backfill.sql`
copies the existing markers from `webhook_events`, so an organisation that already paid doesn't
send `payment.first` to hooks. An organisation that first pays on an older server after the
migration gets only webhooks' marker, so `invoicePaid` also skips `payment.first` when webhooks
marked another invoice (`paidBefore`); webhooks' marker for this invoice, written earlier in the
same transaction, doesn't count.

**Admin access.** `/api/admin/developers/*` sits behind `requireAdmin`: 401 signed out, 403 for
anyone without an admin-panel role, and viewers can only read. Payloads, errors, stacks and guard
input are sent to `role = admin` only. Retry now and Send a test event are audited
(`hook.retried`, `hook.test_sent`) and need a passkey step-up like every admin write.

## Where it lives

- `packages/contracts/src/app-events.ts`: the catalogue, `hookLimits`, `guardInfo` and the
  Developers DTOs.
- `packages/db/src/schema/hooks.ts`: `app_events`, `hook_runs`, `hook_attempts`, `guard_runs`
  (migration `0074_hooks`), and `0075_hooks-payment-first-backfill.sql`, a custom migration.
  Keep it after the schema migration if that one is regenerated.
- `apps/server/src/app/index.ts`: the buyer's file, with the examples.
- `apps/server/src/modules/hooks/`: `define.ts` (`defineApp`, the `Hook` and `Guard` types),
  `service.ts` (outbox, worker, guards, listeners, the admin methods), `run.ts` (deadlines and
  errors), `payloads.ts` (shared with webhooks), `testing.ts` (`fireAppEvent`), `routes.ts`
  (`/api/admin/developers`: `hooks`, `runs`, `runs/{runId}`, `runs/{runId}/retry`, `test`).
- `apps/server/src/hooks-fire.ts`: `pnpm hooks:fire`.
- `apps/server/src/index.ts` and `app.ts`: wiring the listeners, the 30-second nudge and the
  hourly check for the daily prune.
- `apps/server/src/modules/agent-tools/hook-tools.ts`: `list_app_events`, `list_hooks`,
  `hook_runs`.
- `apps/web/src/features/admin/developers.tsx`: the page.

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
- Billing events come only from Stripe's webhook, and the listeners stay read-only.
- Guards stay inside Better Auth's and the organisation plugin's own hooks. A broken guard
  refuses.
- Admin routes check the role on the server with `requireAdmin`; payloads and errors go to admins
  only, and every write has an audit rule.
- Keep `webhookEvents` and the webhook wire format exactly as they are; the webhook tests pass
  unchanged.

## Check it

```sh
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/hooks.test.ts
pnpm --filter @repo/server exec tsx --test tests/unit/hooks.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/developers.spec.ts
```

- `tests/unit/hooks.test.ts`: every sample parses, the retry schedule equals webhooks', the
  webhook events are unchanged, the example file has every example off, `defineApp`'s checks,
  `fireAppEvent`, plan changes and custom event properties.
- `tests/integration/hooks.test.ts`, against a database: 401 and 403 on every route, a sign-up's
  hook run once after the account is saved, a throwing hook keeping the sign-up and retried
  through the whole schedule, Retry now and its audit entry, Send a test event, guards refusing
  with their message (and a throwing or slow one refusing plainly) with no user created, the
  organisation guard, the Stripe `invoice.paid` fixture giving `payment.first` once, a rollback
  running no hook, two workers on one database running each hook once, and the daily prune
  keeping the first-payment markers.
- `tests/integration/store-checkout.test.ts`: a paid order raises `order.paid` once however often
  Stripe replays it, and each refund that changes the amount raises one `order.refunded`.
- `apps/web/tests/e2e/developers.spec.ts`: the page on desktop and mobile with the API stubbed,
  including a viewer's view.
