---
title: Outbound webhooks
summary: Admin → Integrations sends sign-ups, first payments, finished tests, enquiries, approved affiliates and form answers to Zapier, Make or your own server, signed, retried for about a day and logged attempt by attempt. Deliveries are queued from the app's event outbox, so Admin → Developers' delivery log shows them beside the hooks, and an event can be replayed to them.
area: Product
order: 35
---

## What it does

An admin adds a webhook endpoint at Admin → Integrations (`/admin/integrations`), picks the
events it wants, and the app POSTs each event to it as JSON when it happens. It's how the
business connects the product to the tools it already runs on: a Zapier "Catch Hook", a Make
"Custom webhook", or its own server.

| Event | Sent when | Raised into the outbox by |
| --- | --- | --- |
| `user.signed_up` | an account is created | Better Auth's `user.create.after`, once its transaction commits |
| `payment.first` | an organisation's first paid invoice (amount above zero) | billing's `invoicePaid` listener, keyed `payment.first:<orgId>`, once per organisation |
| `experiment.finished` | a test is completed, with or without a winner (a test paused at its end date isn't) | `experiments.onFinished` |
| `enquiry.received` | the contact form sends an enquiry | `audience.onEnquiry` |
| `affiliate.approved` | an admin approves an affiliate application | `affiliates.onApproved` |
| `form.submitted` | a visitor sends one of the admin-built forms (not spam; once more if a caught answer is restored) | `forms.onSubmitted`, keyed `form.submitted:<submissionId>` |
| `license.activated` | an app activates a license key on a device, once per instance | the license service's `activate`, keyed `license.activated:<activationId>` |
| `license.deactivated` | an instance comes off a key: the app's deactivate call, an admin, or a workspace's owner on Account → Billing | the license service, keyed `license.deactivated:<activationId>` |
| `license.revoked` | a key stops working: a full refund, an admin or agent disabling it, or a workspace's plan no longer giving one | the license service and its billing listener (see [License keys](licenses)) |
| `license.reinstated` | a key that had stopped works again: its workspace subscribed again, an admin ticked its plan again, or an admin or agent turned it back on | the license service and its billing listener, keyed `license.reinstated:<keyId>:<stripeEventId>` for a resubscription |

These are ten of the app's events (see [Hooks](hooks)). Since PRD 105 part B2, webhooks have no
listeners of their own: they read the same outbox (`app_events`) as the buyer's hooks, so an
event's hooks, deliveries and automation runs are one entry in Admin → Developers' delivery log.

An endpoint subscribed to `form.submitted` has a `formIds` list (`form_ids`, up to 50): empty
means every form, otherwise only those. The endpoint form in Integrations asks "Which forms" when
the event is ticked, and each row says which forms it hears. A form's Connect tab (see
[Forms](forms)) adds an endpoint that hears that form only, and lists every endpoint that hears
it.

The page lists each endpoint with its events and the last delivery's result, turns it on or off,
sends a test (`webhook.test`), and opens a log of its last 50 deliveries (`?endpoint=<id>`), each
with every attempt (status code, time taken, error, the start of the response) and the payload.
Any delivery can be sent again with Redeliver. A delivery made by replaying its event from Admin →
Developers is a delivery of its own, marked **Replay**.

This is separate from Admin → Alerts (see [Admin panel](admin-panel)), which posts moments that
need an admin to one Slack or webhook address. Admin → Automations (see [Automations](automations))
can also send to one endpoint here, signed with its secret and these headers
(`automation.weekly_report`, `automation.pages_published`). Those posts are tried once and logged
in Automations' run log, not as deliveries here, and need no event ticked on the endpoint.

## How it works

**Payload.** Every delivery has the same Stripe-style body:

```json
{
  "id": "evt_…",
  "type": "payment.first",
  "created": 1795946400,
  "data": {
    "organization": { "id": "…", "name": "Acme" },
    "invoice": { "id": "in_…", "amount": 4900, "tax": 0, "currency": "usd", "plan": "pro", "paidAt": "2026-11-29T10:00:00.000Z" }
  }
}
```

`created` is Unix seconds. `id` is the event's id: redeliveries and retries carry the same id,
so receivers can drop duplicates. `data` per event:

- `user.signed_up`: `{ user: { id, email, name, emailVerified, createdAt } }`
- `payment.first`: as above; amounts are in the currency's smallest unit, as Stripe sends them.
- `experiment.finished`: `{ experiment: { id, name, kind, page: { id, slug, title }, visitors, conversions, startedAt, endedAt, winner: { id, key, name } | null } }`
- `enquiry.received`: `{ enquiry: { id, name, email, company, website, topic, message, page, createdAt } }`
- `affiliate.approved`: `{ affiliate: { id, userId, name, email, code, groupId, approvedAt } }`
- `form.submitted`: `{ form: { id, name, slug }, submission: { id, answers, fields: [{ key, label, type, value }], context, createdAt }, test }`.
  `answers` is each value as sent, by field key; `fields` is every question in order with the
  value as people read it; `context` is the source data the inbox shows. `test` is `false`, and
  `true` on a form's Send a sample. The event key is `form.submitted:<submissionId>`, so a
  submission goes out once per endpoint.
- `license.activated`: `{ license, instance: { id, name, activatedAt } }`
- `license.deactivated`: `{ license, instance: { id, name, activatedAt, deactivatedAt }, by }`,
  `by` being `app` (the public deactivate call), `admin` (Admin → Store → Licenses) or
  `workspace` (Account → Billing).
- `license.revoked`: `{ license, reason, revokedAt }`, `reason` being `refunded` (a full
  refund), `disabled` (an admin or agent) or `plan_ended` (a plan's key whose subscription
  ended, moved to a plan without keys, or whose plan an admin stopped).
- `license.reinstated`: `{ license, reason, reinstatedAt }`, `reason` being `resubscribed` (the
  workspace subscribed again), `plan_enabled` (an admin ticked the plan again) or `enabled` (an
  admin or agent turned the key back on). Sent only when the key goes from not working to
  working, so turning on a key whose plan has ended sends nothing.

  `license` in all four is the key as it is after the change: `{ id, key, status, product: { id,
  name }, plan, order: { id, number } | null, organization: { id, name } | null, expiresAt,
  activations: { used, limit } }`. A plan's key has `organization` and no `order`, a `product`
  named for the plan with a null `id`, and `plan`, the plan giving it now (null once it ended).
- `webhook.test`: `{ message, endpoint: { id, description } }`

**Headers.**

- `X-Webhook-Signature: t=<unix seconds>,v1=<hex>`: HMAC-SHA256 of `<t>.<raw body>` with the
  endpoint's secret.
- `X-Webhook-Id`: the event id.
- `X-Webhook-Event`: the event type.
- `X-Form-Submission-Id`: on `form.submitted` only, the submission's id, for receivers that
  de-duplicate by answer rather than by event.
- `Content-Type: application/json` and a `User-Agent` naming the app.

**Verifying the signature (Node).** Check the raw body, before any JSON parsing, and refuse old
timestamps:

```js
import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyWebhook(rawBody, header, secret, toleranceSeconds = 300) {
  const parts = Object.fromEntries(
    header.split(",").map((part) => part.split("=", 2)),
  );
  const timestamp = Number(parts.t);
  if (!timestamp || !parts.v1) return false;
  if (Math.abs(Date.now() / 1000 - timestamp) > toleranceSeconds) return false;
  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
  const given = Buffer.from(parts.v1, "hex");
  const wanted = Buffer.from(expected, "hex");
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}
```

Zapier and Make can skip the check; a server should make it.

**Secrets.** Each endpoint gets a secret (`whsec_` and 24 random bytes) when it's created. The API
returns it in the create and roll-secret answers only; every other answer has `secretHint`
(`whsec_…` and the last four characters). Rolling replaces it at once. The secret is stored as is,
because deliveries are signed with it, and it never goes into the audit log.

**Delivery (the outbox).** `createWebhooks` (`modules/webhooks/service.ts`) never sends on the
request path. `createApp` adds `webhooks.outbox` to the app's event outbox
(`appEvents.addConsumer`), so raising an event (see [Hooks](hooks)) calls `outbox.enqueue` in the
event's own transaction (`outbox.enqueueMany` for a batch of events, such as a plan's keys
stopping at once: one endpoint lookup, deliveries inserted in chunks of 1,000): one
`webhook_deliveries` row per enabled, subscribed endpoint (a form's
answer only to endpoints for every form or that form), with `app_event_id` set and due at the
event's time. The worker is nudged after the commit. A rollback raises nothing, so nothing is sent
for a change that didn't happen, and a failed insert can't fail the change: the outbox raises in a
savepoint. That savepoint is shared: the event, its hooks' runs and every consumer's rows (these
deliveries among them) go in together or not at all, so a failure in any of them drops the event
for all of them (no hook runs on it and no integration gets it), while the change itself still
commits. Only the six webhook events (`isWebhookEvent`) are queued, and never a test event
(Developers' **Send a test event**), which only hooks hear.

The body is built from the outbox row each time it's sent (`outboxDelivery`): `id` is the event's
id with `aev_` swapped for `evt_`, `type` its name, `created` its time in Unix seconds and `data`
its payload as stored, in the key order the old stored events had (`{ id, data, type, created }`,
jsonb's). Receivers get the same bytes, headers and signature as before the outbox;
`tests/integration/webhook-wire.test.ts` pins them byte for byte. A test (`webhook.test`) and a
form's **Send a sample** aren't app events: each gets its own `webhook_events` row and delivery
(`queueOne`) and is sent in the request, once.

**First payments.** An organisation is "first" once: its marker is the keyed outbox event
(`app_events.key = payment.first:<orgId>`), which is never deleted. Webhooks also write their old
marker, a `webhook_events` row with the same key and the envelope as its payload but no
deliveries, so a server still on the previous release (mid-deploy) finds the organisation already
paid and doesn't send it again, and hooks' `paidBefore` check keeps working. Two caveats:

- Organisations that had paid before webhooks shipped were marked by the migration
  `0040_payment-first-backfill.sql`: any subscription not `trialing`, `incomplete` or
  `incomplete_expired`, and any referred payment above zero. So an organisation on a 100%-off
  coupon counts as already paid, and won't send `payment.first` when it later pays real money.
- The markers are written in the outbox's savepoint. If that savepoint fails (the database
  refuses an insert), they go with it and the organisation's next paid invoice sends
  `payment.first` instead. The Stripe event itself is never failed for a webhook.

**The worker.** One run at a time per process (`kick`): new events nudge it, and the server
nudges it every 30 seconds (`index.ts`) for retries and anything a restart interrupted. A run
claims up to 25 due deliveries with `FOR UPDATE SKIP LOCKED`, writing a random `claim_token` and
a 2-minute `lease_until` on the database's clock, so replicas with skewed clocks still never send
the same delivery at once. When a lease runs out, the delivery can be claimed again. The result
is written back only with the claim's token, in one transaction that locks the row, so a worker
that outlived its lease records nothing over the new one. Attempt numbers are unique per
delivery (`webhook_attempts_delivery_attempt_unique`). An attempt, DNS included, has one
10-second deadline, well inside the lease. When a delivery falls due is the app's schedule (the
backoff below); only the lease uses the database's clock. Every attempt is a `webhook_attempts`
row. A claimed delivery is sent from its event: the outbox row for one the outbox queued
(`app_event_id`), the stored body for a test, a sample or one queued before the outbox
(`event_id`).

**Retries.** A 2xx is delivered. Anything else, a timeout (10 seconds) or a refused address is a
failed attempt. Up to 8 attempts, waiting 1 minute, 5 minutes, 30 minutes, 2 hours, 5 hours,
8 hours and 10 hours between them (about 26 hours in all), then the delivery is **failed**. A test
is tried once. Redeliver makes one more attempt straight away, marked as redelivered, and never
schedules more. Tests and redeliveries take the same claim as the worker (409 while another run
holds the delivery), wait 5 seconds between sends to one endpoint (429), and a delivery can be
redelivered 20 times at most (409).

**Replay.** Admin → Developers' **Replay** (see [Hooks](hooks)) re-sends an event only to the
integrations that got it the first time: an endpoint with an original (not `replay`)
`webhook_deliveries` row for that `app_event_id` that's finished (delivered or failed), and is
still on and subscribed (for a form's answer, still listening to that form). An endpoint added
since never got the event, so it isn't sent it; one whose first delivery is still waiting or
retrying gets it then, so it's left out. Each gets one new delivery marked `replay`, due at once
and retried on the same schedule. It's the same event: the same `X-Webhook-Id` and body, freshly
signed, so a receiver that drops ids it has seen drops it. The first deliveries stay as they were;
a partial unique index (`webhook_deliveries_endpoint_app_event_once`, `where not replay`) keeps
those once per endpoint and event and lets replays repeat. It's refused (409) while any replay of
the event, a hook's run or a delivery, is still waiting or retrying, and once an endpoint has had
20 replays of it (`hookLimits.replaysPerEvent`, as for a hook).

The confirmation names each integration by its description or host (`replay.webhooks` in the
event's detail, `outbox.targets`), and the replay sends back the ids it named; the server works
the list out again under a lock on the event and refuses (409) if it's changed, so nothing goes
anywhere the admin didn't see. The `hook.replayed` audit entry records who got it:
`{ hooks, endpoints: [{ id, host }], deliveries }`, the host only, as `webhook.created` does.
Events from before the outbox (their deliveries are `event_id` rows), the `payment.first` markers
backfilled by `0075` (payload `{ organization, backfilled: true }`), test events and form answers
deleted since are never sent to an integration again.

**Deliveries queued before the outbox.** Migration `0081_deliveries-on-outbox` doesn't move or
copy anything: `webhook_deliveries.event_id` becomes nullable, `app_event_id` and `replay` are
added, and a check (`webhook_deliveries_one_event`) makes every row point at exactly one of the
two. A delivery the previous release queued (pending or retrying, `event_id` set) is drained where
it is, by the same worker and claim, from its stored `webhook_events` body, so it's sent once,
with its earlier attempts kept and its attempt count carrying on. The SQL only adds nullable or
defaulted columns and indexes, so the previous release keeps working against it for the minute or
two both run:

- What it queues the old way (an `event_id` row) is sent once, by whichever server claims it.
- When it claims a new row (an `app_event_id` row), it finds no `webhook_events` row to send and
  lets it be without writing anything; the delivery waits until that claim's 2-minute lease runs
  out, then the new release sends it, once. A bounded delay, never a loss or a second send.
- Its lists and logs skip new rows, and its own `payment.first` check finds the marker above.

**There's no rolling back past this migration.** Overlapping for a minute or two is safe; going
back to the previous release for good isn't. Its worker would claim every new row and never send
it (each lease runs out and it claims the row again), and its daily prune deletes outbox events no
hook run points at without checking deliveries, so the cascade would take their deliveries and
attempts with them. To undo this release, fix forward.

`tests/integration/outbox-deliveries.test.ts` builds the schema before 0081 on a fresh database,
queues a retrying and an untried delivery the old way, migrates, and checks each is sent once with
its stored bytes, then plays the previous release's insert and claim against the new schema.

**Retention.** Once a day (`prune`, claimed in `job_runs` as `webhooks.prune`, so one replica
does it), delivered and failed deliveries older than 30 days are deleted with their attempts, then
webhooks' own events (tests, samples, deliveries queued before the outbox) without a key that no
delivery points at. Pending deliveries and keyed events (the first-payment markers) stay. Outbox
events go on the hooks' daily prune, which keeps any event a delivery still points at.

**Viewers.** The `viewer` role can open Admin → Integrations, but the list gives it each address
masked to the host and the last four characters of the path (`https://hooks.zapier.com/…abc/`),
and the page hides every control that changes something. Only admins see an address whole.

**Auto-off.** When 5 deliveries in a row give up as failed (no success in between), the endpoint
is turned off with the reason shown on the page. Turning it back on clears the count. Pending
deliveries to a turned-off endpoint fail rather than wait.

**Address checks (SSRF).** `modules/webhooks/address.ts` checks every address when it's saved and
again before every attempt:

- `https://` only, on port 443 or 8443, with no user name or password in it.
- The host is resolved and every address it resolves to must be public. IPv4 refuses
  `0.0.0.0/8`, `10/8`, `100.64/10`, `127/8`, `169.254/16` (cloud metadata included),
  `172.16/12`, `192.0.0/24`, `192.0.2/24`, `192.88.99/24`, `192.168/16`, `198.18/15`,
  `198.51.100/24`, `203.0.113/24`, multicast and `240/4`. IPv6 must be global unicast
  (`2000::/3`), less `2001::/23`, `2001:db8::/32` and `2002::/16`; that leaves out unspecified,
  loopback, IPv4-compatible and IPv4-translated (`::ffff:0:a.b.c.d`), NAT64, discard, unique
  local, link-local, site-local and multicast. IPv4-mapped IPv6 (`::ffff:a.b.c.d`) is checked as
  the IPv4 address.
- DNS goes through c-ares (`dns.Resolver`, 2-second timeout, 2 tries) under a 5-second
  deadline, not `getaddrinfo`, so a slow nameserver can't stall an attempt or the libuv thread
  pool.
- A host that doesn't resolve and one that resolves somewhere private get the same answer ("We
  can't send to that address. Use a public https:// address"), so the form and the log can't be
  used to map internal DNS names. Which it was, and the address, go to the server's log only.
- The connection goes to the address that was checked (a pinned `lookup`), so a second DNS answer
  can't point it somewhere else. The host name is still used for TLS and `Host`.
- Redirects aren't followed: a 3xx is a failed attempt that says so.
- Only the first 500 characters of the answer are kept.

`WEBHOOKS_ALLOW_LOCAL=on` (off by default) also allows `http://localhost` and loopback addresses
on any port, for trying a receiver on your machine. It only takes effect when `NODE_ENV` isn't
`production` and both `BETTER_AUTH_URL` and `APP_ORIGIN` are on localhost
(`localWebhooksAllowed`), so a deployed server that forgot to unset it ignores it. Private
networks stay refused.

## Where it lives

- `packages/contracts/src/webhooks.ts`: the events (`webhookEvents`), limits, header names and
  every DTO.
- `packages/db/src/schema/webhooks.ts`: `webhook_endpoints`, `webhook_events`,
  `webhook_deliveries`, `webhook_attempts` (migration `0039_outbound-webhooks`); `form_ids`
  came with `0045_form-destinations`; `app_event_id`, `replay`, the one-event check and the
  once-per-endpoint index with `0081_deliveries-on-outbox`.
- `packages/db/drizzle/0040_payment-first-backfill.sql`: a custom migration that marks
  organisations that had already paid. Keep it after the schema migration if that one is
  regenerated.
- `apps/server/src/modules/webhooks/service.ts`: the outbox reader (`outbox`: queueing,
  targets and replays), `outboxDelivery` (the body), tests and samples (`queueOne`), the worker,
  retries and the admin methods.
- `apps/server/src/modules/webhooks/send.ts`: signing and the single POST.
- `apps/server/src/modules/webhooks/address.ts`: the address rules.
- `apps/server/src/modules/webhooks/routes.ts`: `/api/admin/webhooks` (list, create, update,
  delete, `/secret`, `/test`, `/deliveries`, `/deliveries/{id}/redeliver`), all behind
  `requireAdmin`.
- `apps/server/src/app.ts` and `index.ts`: adding the outbox reader
  (`appEvents.addConsumer(webhooks.outbox)`), the 30-second nudge and the hourly check for the
  daily prune.
- `apps/server/src/modules/hooks/delivery-log.ts`: an event's deliveries for Admin → Developers'
  delivery log.
- `apps/server/src/modules/audit/actions.ts`: the `webhook.*` audit rules; the middleware logs
  only the URL's host.
- `apps/web/src/features/admin/integrations.tsx`: the page.
- `apps/server/src/modules/forms/destination-routes.ts`: a form's own webhooks
  (`/api/admin/forms/{formId}/webhooks`, `/sample`) on top of this module.

## Change it

### Add an event

1. Make sure it's an app event (see [Hooks](hooks) → Add an event): the catalogue entry, the
   payload builder and the listener that raises it.
2. Add its id to `webhookEventIds` in `packages/contracts/src/webhooks.ts`; its label and
   description come from the catalogue. The outbox reader queues it for the endpoints that tick
   it, with nothing more to write.
3. Cover it in `apps/server/tests/integration/webhooks.test.ts` and list it in the table above.

Payload fields are a contract with other people's Zaps: add fields, never rename or remove them.

## Rules

- Never send on the request path. Deliveries are queued only by the outbox reader, in the
  event's transaction, or by `queueOne` for a test or a sample; the worker sends them.
- Never change what a receiver gets: the body, its key order, the headers and the signature are
  pinned by `webhook-wire.test.ts`.
- A replay only adds deliveries marked `replay`; it never touches the first ones. It only goes
  to integrations that got the event the first time, and only to the ones the admin confirmed.
- Keep the previous release working against a new migration for the minute or two both run:
  add nullable or defaulted columns, never move rows a running server might be sending.
- Never return a secret except from create and roll, and never put it, or the full URL, in the
  audit log. Zapier and Make put a credential in the URL's path.
- Every address is checked when it's saved and again before every attempt. Don't add a way round
  the checks; `WEBHOOKS_ALLOW_LOCAL` only covers loopback, and never in production.
- Never follow redirects.
- Never send or write back a delivery without holding its claim; tests and redeliveries claim it
  too. Never give an attempt a deadline that could outlast the lease.
- Only admins see an endpoint's full address, and only on Admin → Integrations; viewers get it
  masked. Admin → Developers' delivery log, the Replay confirmation and the `hook.replayed` audit
  entry name an integration by its description or host, for admins too.
- The billing listener stays read-only: Stripe's webhook is the only writer of subscription state.
- Admin routes check the role on the server with `requireAdmin`, and every write has an audit rule.
- Tests never call real URLs: use a local HTTP server and `WEBHOOKS_ALLOW_LOCAL`'s option.

## Check it

```sh
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/webhooks.test.ts tests/integration/webhook-wire.test.ts tests/integration/outbox-deliveries.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/integrations.spec.ts
```

- `apps/server/tests/integration/webhooks.test.ts`: the address rules without a database; then,
  against a database and a local receiver, 401/403, the secret only on create and roll, a signed
  POST and logged delivery for each event, nothing for unsubscribed endpoints, `payment.first`
  once per organisation, the retry schedule with every attempt logged, redeliver, test, the
  check again at send time, viewers' masked addresses, delete and the audit entries. A third test
  covers the outbox: two workers racing for one delivery, an expired lease taken over (the stale
  worker's result dropped), unique attempt numbers, the cooldown, a held delivery refusing a
  redelivery, the redelivery cap, the daily prune and the backfill SQL. Events are raised
  through the outbox, as the app raises them.
- `apps/server/tests/integration/webhook-wire.test.ts`: every event's body, headers and
  signature byte for byte, as receivers got them before the outbox.
- `apps/server/tests/integration/outbox-deliveries.test.ts`: one enquiry's hook run and two
  deliveries, and a publish's automation run, as one delivery log; the event's detail for admins
  (integrations by description or host), viewers (no payload, answers or whole addresses),
  members (403) and signed-out (401); Replay to a hook and two integrations with the same id and
  body, marked replay, the audit entry's `{ hooks, endpoints: [{ id, host }], deliveries }`, a
  confirmed list that's changed refused (409), its other 409s (a replay still retrying, 20
  replays, a deleted form answer), an endpoint created after the event, one turned off and one
  whose first delivery is still retrying left out, an event from before the outbox and a
  backfilled `payment.first` reaching no integration, test events never delivered and 400 when
  nothing would get it; and the migration drain above, with the `payment.first` marker.
- `apps/web/tests/e2e/integrations.spec.ts`: the page on desktop and mobile with the API stubbed,
  including a viewer's read-only view and a replayed delivery's badge.
