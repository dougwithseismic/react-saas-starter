---
title: Automations
summary: Admin → Automations sends a weekly report and a note on every publish by email, to the Alerts Slack channel or to an Integrations webhook, claimed once across servers and logged run by run.
area: Product
order: 38
---

## What it does

Admin → Automations (`/admin/automations`) holds ready-made recipes an admin turns on, points at
channels and tests. Part A of PRD 82 ships two:

- **Weekly report**: on a chosen weekday and hour (UTC, Monday 08:00 by default), the last 7
  whole UTC days against the 7 before: visitors, the top 5 site pages, form answers, sign-ups
  and revenue, each with its change. The page previews the numbers it would send now.
- **Publish notification**: who published which page, the header or the footer, with a link.
  Publishes in the same minute go as one message.

Each recipe sends to any of three channels, each switched on its own and remembering its
choice while off:

- **Email** to the admins picked, through Loops' `notice` template (see [Email](email)).
- **Slack**: the channel saved in Admin → [Alerts](admin-panel). A non-Slack webhook there gets
  JSON instead of Block Kit.
- **Webhook**: one endpoint from Admin → Integrations, signed with its own secret and the same
  headers as [Outbound webhooks](webhooks).

Every run (scheduled, on an event, or a test) is logged with each channel's outcome.

## How it works

**Settings.** One `automations` row per recipe, written the first time an admin changes it; no
row means off with the defaults. `enabled_at` is when it was last turned on: a schedule never
sends for a time before it, so turning a recipe on never catches up. Email recipients are saved
only if they're admins, and sends only go to those who still are.

**The tick.** `automations.tick()` runs every minute from `apps/server/src/index.ts` and does two
things, each in its own `try`:

1. *The weekly report.* `lastDue(schedule, now)` is the latest time the schedule fell due. If it
   is at or after `enabled_at` and less than a day ago, the server claims it in `job_runs`
   (`automations.weekly-report`) with an upsert that only wins while `last_run_at` is more than
   four days before that due time. One replica wins; moving the day can never send two reports
   within four days, and a server down for more than a day skips that week.
2. *Publishes.* There is no hook in the pages module: the audit log already records
   `page.published` and `page.bulk_changed` (`action: "publish"`). A cursor in `job_runs`
   (`automations.publish-cursor`) moves to five seconds ago with a compare-and-set, so one
   replica reads each window, and late commits aren't missed. The first tick only sets the
   cursor. The window is read even while the recipe is off, so turning it on never sends old
   publishes. A tick reads at most 500 entries; when more are waiting, the cursor stops at the
   last one read and the next tick carries on. A page published twice in a window is one item
   ("2 times"). When the log stored a bulk publish's ids as "(changed)" (too long), the
   versions that admin published in the two minutes before the entry stand in.

**The numbers** (`modules/automations/report.ts`, `weeklyReport`): visitors are distinct
`visitor_id`s on client `page_viewed` events; top pages are those events by path with app
screens (`isAppPath`) left out; form answers are `form_submissions` from visitors that aren't
spam; sign-ups are `user` rows created; revenue is `paid_invoices`, amount paid less tax, per
currency, before refunds. The change is `(this − before) ÷ before`, or "New" when the week
before was 0.

**Revenue** comes from a `paid_invoices` ledger that billing's `invoicePaid` listener writes
inside the Stripe webhook's transaction, once per invoice (`on conflict do nothing`). It starts
empty when this ships: there is no backfill and no Stripe call.

**Sending.** Each channel is tried once; there are no retries. Results are `sent`, `failed` with
a readable reason ("Slack answered 404: no_service", "Loops didn't accept the email") or
`skipped` with why (no Slack channel, endpoint off or deleted, Loops not set up, no admin
picked). The run's status is `sent`, `partial`, `failed`, or `skipped` when nothing was tried.
Slack and webhook posts go through `sendWebhook` from the webhooks module (address checks, no
redirects, a deadline). Writing a run deletes that recipe's runs beyond the newest 200.

**Payloads.** Email: subject, plain-text `body` and an `html` data variable (the weekly report
only). Slack: Block Kit with a `text` fallback. Webhook:
`{ id, type, created, data }` with `type` `automation.weekly_report` (`data.report`, `data.url`)
or `automation.pages_published` (`data.published`), plus `test: true` on tests.

**Tests.** "Send a test now" runs the recipe immediately on the channels that are on, whether
the recipe is on or not, marked as a test. The publish test uses the latest real publish, or a
sample page when there's none.

## Where it lives

- `packages/contracts/src/automations.ts`: recipes, channels, limits, the report and publish
  shapes, formatting helpers and every DTO.
- `packages/db/src/schema/automations.ts`: `automations`, `automation_runs`, `paid_invoices`
  (migration `0056_automations`).
- `apps/server/src/modules/automations/service.ts`: settings, channels, runs and pruning, the
  weekly claim, the publish cursor, tests and the billing listener.
- `apps/server/src/modules/automations/report.ts`: the numbers and the report in text, HTML and
  Slack blocks.
- `apps/server/src/modules/automations/publishes.ts`: publishes from the audit log and their
  messages.
- `apps/server/src/modules/automations/routes.ts`: `GET /api/admin/automations`,
  `GET /api/admin/automations/weekly-report/preview`, `PATCH /api/admin/automations/{recipe}`,
  `POST /api/admin/automations/{recipe}/test`, `GET /api/admin/automations/{recipe}/runs`, all
  behind `requireAdmin`.
- `apps/server/src/modules/audit/actions.ts`: `automation.updated` and `automation.test_sent`.
- `apps/server/src/app.ts`, `routes/index.ts`, `index.ts`: wiring, the billing listener and the
  one-minute tick.
- `apps/web/src/features/admin/automations.tsx`: the page; the open recipe is `?recipe=`.

## Change it

### Add a recipe

1. Add it to `automationRecipes` in the contracts with its trigger (`schedule` or `event`).
2. Build its message in the service (`Message`: email, Slack, webhook data) and its run output;
   add any output shape to `automationRunSchema`.
3. Trigger it from `tick()` (claim it in `job_runs` if more than one server could send it) or a
   listener registered in `createApp`. Don't import automations into another module.
4. Show its settings and output on the page, and cover it in the integration test.

Webhook payload fields are a contract with other people's Zaps: add fields, never rename them.

## Rules

- Never touch the pages module or the publish UI to detect publishes: read the audit log.
- Every send is claimed first (`job_runs`), so two replicas never send the same thing.
- Billing's listener only writes `paid_invoices`; Stripe's webhook stays the only writer of
  subscription state.
- Never show the Alerts webhook or an endpoint's full URL: they're masked.
- Admin routes check the role on the server; viewers read, writes need an admin and a passkey
  step-up, and both writes are audited.
- No agent tools for automations yet.
- Tests never call Slack, Loops or any URL: the service takes `sendEmail` and `post` stubs.

## Check it

```sh
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/automations.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/automations.spec.ts
```

- `apps/server/tests/integration/automations.test.ts`: 401/403, viewers read but can't write,
  bad changes refused; the weekly numbers from seeded events, answers, users and paid invoices
  (each invoice once); never before turned on, claimed once by two servers, never twice within
  four days, skipped when a day late; each channel's payload and the webhook signature; a failed
  Slack post, failed email, missing channel, disabled endpoint and missing Loops recorded; the
  publish cursor (nothing old, a batch with repeats collapsed, the settling window, one send from
  two servers); the audit entries; and pruning to 200.
- `apps/web/tests/e2e/automations.spec.ts`: turning the report on, picking channels, the day, a
  test with a failed channel, the run log and its details, the recipe in the URL, "Show more", a
  viewer's read-only view and the load error, on desktop and mobile with the API stubbed.
