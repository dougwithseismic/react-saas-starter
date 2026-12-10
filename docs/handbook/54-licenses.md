---
title: License keys
summary: License keys for the store's downloads and bundles (PRD 150, part A), and for plans (part B). A product's setting (issue a key, an activation limit or none, forever or N days from the order) makes one key per unit when Stripe's webhook pays the order, free orders included, revoked by a full refund and left by a partial one. Keys are 25 characters from an alphabet without look-alikes, in 5×5 groups, made with crypto.randomBytes and stored as written behind a unique index. Three public calls (validate, activate, deactivate) need no sign-in, answer any origin, are rate-limited per address and per key, and never name the buyer. Admin → Store → Licenses lists, searches and filters every key; a key's page disables, re-enables and removes activations; an order's page, its email, the page after checkout and Account → Orders show its keys with Copy. The read-only demo account reads other people's keys cut to their last group. Part B: a ticked paid plan gives each workspace on it one key, read live from the subscription (valid while it's entitled, past due included, expired once it ends), shown on Account → Billing with deactivate for owners and admins; `license.activated`, `license.deactivated`, `license.revoked` and `license.reinstated` go to hooks and outbound webhooks; agent tools list, read, disable and re-enable keys.
area: Product
order: 54
---

## What it does

A digital product or a bundle can issue **license keys**. Its setting, on the product's page in
Admin → Store → Products, says whether it does, how many activations a key allows (a number, or
none for no limit) and how long a key lasts (forever, or a number of days from the order). Each
unit sold on a paid order makes one key, free orders (`no_payment_required`) included. The key
goes in the order email, on the page after checkout, in Account → Orders and on the order's
admin page, each with Copy.

A seller's app checks keys with three public calls under `/api/licenses`: **validate**,
**activate** (on a named device, returning an instance) and **deactivate**. They need no
sign-in, answer any origin, and say the key's status (`active`, `expired`, `disabled`,
`refunded`), product, expiry and activations, never who bought it. The public doc is
`docs/public/72-license-keys.md`, with curl, JavaScript and Python.

Admin → Store → Licenses lists every key with search (key, product, order number, buyer) and a
status filter in the URL. A key's page disables it, turns it back on and removes an activation.
A full refund revokes an order's keys; a partial one leaves them.

A paid **plan** can give a key too (part B). Admin → Store → Licenses has a card with each paid
plan: ticked, every workspace whose subscription gives that plan has one key, with the plan's
activation limit. The key works while the subscription does, past due included, and one set to
cancel at period end works until then; once it ends the key reads `expired`. Account → Billing
shows the workspace's key with Copy, its activations and the devices it's on; owners and admins
deactivate one. A key that stops sends `license.revoked`, an activation `license.activated`
and a deactivation `license.deactivated`, to the buyer's hooks and outbound webhooks. Agents
list, read, disable and re-enable keys.

## How it works

### The setting

`license_products` holds one row per product that has ever had the setting: `enabled`,
`activation_limit` (null for unlimited) and `days` (null for forever). It's its own table so the
product's DTO and form stay as they were: the card (`features/licenses/product-setting.tsx`)
reads and writes `GET`/`PUT /api/admin/store/products/{productId}/license` on its own, outside
the product's Save. Turning it on for a product whose kind isn't `digital` or `bundle`
(`issuesLicenseKeys`) answers 400.

### Issuing

Keys are made only in the paid-order path, never by a checkout route. `storeOrderHooks` takes
`OrderWriterDeps.licenses` (the `orderSide` of `createLicenses`), and `pay()` calls
`licenses.issue(tx, order, items, paidAt)` in the webhook's transaction, after the tickets. For
each line with a product, a kind of `digital` or `bundle` and no `revoked_at`, whose product has
an enabled setting, it makes `min(quantity, 100)` keys less those the line already has, so
Stripe's retries make none twice. A bundle's own line and the items under it (their own lines)
each issue keys if their product has the setting; so does an order bump.

A key snapshots its terms when it's made: `product_title`, `activation_limit` and `expires_at`
(paid time + `days`). Changing the setting later changes new sales only. Answers name the
product by its current title, or the title at sale once the product is deleted. A sample
order's keys get ids starting `sample_license_`, so the demo shows them whole.

`issue` returns the order's keys, and `confirm()` passes them to `confirmationEmail`, which adds
`licenseKeysPart` (`store/order-emails.ts`) after the downloads: a heading, a note (a guest's
says to keep the email; an account's points at Account → Orders) and each key in monospace with
its product and terms.

### The key

`generateLicenseKey` draws 25 bytes from `crypto.randomBytes` and maps each byte's low five bits
to `23456789ABCDEFGHJKLMNPQRSTUVWXYZ` (32 characters, so every character is equally likely),
grouped `XXXXX-XXXXX-XXXXX-XXXXX-XXXXX`: 125 bits. It's stored as written, with a unique index
(`license_keys_key_idx`); a collision would fail the insert and Stripe would retry the webhook.
`normaliseLicenseKey` uppercases what an app sends, drops spaces and dashes, checks the alphabet
and length, and regroups it; anything else is treated as unknown.

### The public calls

`routes.ts` serves `POST /api/licenses/validate|activate|deactivate`.

- **CORS.** `app.ts` picks `licenseCors` (`origin: *`, POST and OPTIONS, `Content-Type`, no
  credentials, `Retry-After` exposed) for paths matching `isLicenseApiPath`, and the app's own
  credentialed CORS for everything else.
- **Limits.** `fixedWindow` from `middleware/rate-limit.ts`: 120 a minute per address block
  (`addressBlock` of the trusted client IP header) on every `/api/licenses/*` call, then 30 a
  minute per normalised key in each handler. Over either: 429 `RATE_LIMITED` with `Retry-After`.
  Answers are `Cache-Control: no-store`.
- **Unknown keys.** 404 `LICENSE_NOT_FOUND`, the usual `{ error: { code, message, requestId } }`.
- **validate** answers 200 for any known key: `valid` is true when the key is active and, with
  an `instance`, that instance is active on it. It sets `checked_at`.
- **activate** locks the key's row (`for update`), refuses a key that isn't active with 403 and
  `LICENSE_EXPIRED`, `LICENSE_DISABLED` or `LICENSE_REFUNDED`, counts the active activations
  and refuses one past the limit with 409 `ACTIVATION_LIMIT_REACHED`, naming the limit. Each
  activation is a `license_activations` row (a UUID, the app's `name`).
- **deactivate** sets `deactivated_at` on the key's own instance; doing it again answers the
  same; another key's or an unknown instance is 404 `INSTANCE_NOT_FOUND`.

Status is worked out when read (`licenseStatusOf`): refunded (`revoked_at`) before disabled
(`disabled_at`, or the order closed the way a download closes: cancelled, a payment plan
stopped (`suspended_at`), or the line taken back; `closed` in the service, the same in SQL for
the filter and counts) before expired (`expires_at` past) before active. A closed order's keys
come back when it opens again, a resumed plan say.

### Refunds

`revokeIfRefunded` in `store/orders.ts` calls `licenses.revoke(tx, order, at)` when Stripe's
refund webhook leaves the order `refunded` (a full refund), setting `revoked_at` on all its
keys. A partial refund (`partially_refunded`), even one that takes back a bundle's grant, leaves
keys alone. An admin can't re-enable a refunded key (409).

### Admin

`/api/admin/store/licenses` (list, with `q`, `status` and `page`; counts per status),
`/{licenseId}`, `/{licenseId}/disable`, `/{licenseId}/enable` and
`DELETE /{licenseId}/activations/{activationId}`, plus `GET /api/admin/store/orders/{orderId}/licenses`.
All sit behind `requireAdmin` (viewers read). Removing an activation sets its `deactivated_at`
and `removed_by`; activations are kept, not deleted, so the key's page shows its history. The
writes have audit rules (`store.license_setting_saved`, `license.disabled`, `license.enabled`,
`license.activation_removed`), and a key's audit label is its last group (`licenseKeyEnding`).

### Buyers

`GET /api/account/orders/{orderId}/licenses` answers the signed-in buyer's own paid,
partially refunded or refunded order (404 otherwise). `GET /api/store/orders/session/{sessionId}/licenses`
answers the order a Checkout Session paid for, as the page after checkout already reads the
order by its session.

### Plans' keys (part B)

`license_plans` holds one row per paid plan an admin has saved: `enabled` and
`activation_limit`. `GET /api/admin/store/license-plans` lists Pro and Team with how many
workspaces are on each now and how many of them have a key; `PUT /{planId}` saves one (audit
`store.license_plan_saved`, with what it made and stopped). The card is
`features/licenses/plan-setting.tsx`, above the list.

A plan's key is a `license_keys` row with `organization_id` set and no `order_id` (a check
constraint holds exactly one), unique per workspace. Its terms aren't fixed at sale: status,
limit, plan and end date are read live, in SQL fragments in `service.ts`:

- `subscribedPlanOf`: the plan of the workspace's newest subscription in an entitled status
  (`active`, `trialing`, `past_due`), as billing resolves the plan. A trial counts, so its key
  works straight away, and so does a subscription bought during gifted months (it's `trialing`
  until the gift ends); if the trial ends unpaid the key reads expired. Prepaid grants and gifts
  on their own don't count: a gift with no subscription gets no key.
- `keyPlan`: that plan, while its `license_plans` row is enabled; null otherwise.
- `ended`: a plan's key whose `keyPlan` is null. `licenseStatusOf` takes it after disabled, so
  an ended key reads `expired` (`LICENSE_EXPIRED`, "This license key's plan has ended").
- `limitNow`: the plan's current `activation_limit` while the key has a plan.
- `endsAt`: the subscription's `cancel_at`, or `current_period_end` when it's set to cancel at
  period end; after it ends, its `ended_at` (or `canceled_at`). Null while it renews.

Keys are made two ways, never by a route a buyer calls:

- **Billing's `planChanged` listener** (`hooks`, combined in `app.ts` and `index.ts`), inside
  Stripe's webhook transaction. It first share-locks (`FOR SHARE`) the `license_plans` rows of
  the plans it moves between, in plan order (`lockedPlanSetting`; a plan never saved gets an
  off row first, so there's always one to lock), so it can't interleave with an admin's save of
  the plan, which locks the row for update: whichever comes second waits and reads what the
  first saved. It then locks the workspace's key for update, so an admin's disable or enable
  waits too. Moving onto a plan with the setting on gives the workspace its key
  (`givePlanKeys`: an insert with `onConflictDoUpdate` on the workspace, so a move from Pro to
  Team keeps the key and its activations and renames it). If the plan it came from gave no key
  (the subscription had ended, or it was on a plan without keys) and the key is neither disabled
  nor refunded, the key works again: `license.reinstated` with `resubscribed`. Moving off one
  (the subscription ended, or moved to a plan without keys) raises `license.revoked` with
  `plan_ended`, unless an admin had disabled the key. Both are keyed on the key and the Stripe
  event (`license.revoked:<keyId>:<eventId>`, `license.reinstated:<keyId>:<eventId>`), so a
  retried webhook adds nothing. It reads subscription state; billing's webhook stays its only
  writer. Past due changes no plan, so it fires nothing.
- **Ticking a plan** in Admin → Store → Licenses gives a key to each workspace already on it, in
  the same transaction as the setting, which `savePlan` locks for update first. Ticking it
  again (it was off) raises `license.reinstated` (`plan_enabled`) for each key made before it
  that works now. Unticking reads the keys the plan gives now (not disabled or refunded) and
  raises `license.revoked` (`plan_ended`) for each. Both read the keys in one query
  (`eventLicenses`) and save the events in batches of 500 (`events.licenses`, `insertMany` in
  `hooks/service.ts`; webhooks queue each batch's deliveries with `enqueueMany`), so a busy
  plan is a handful of statements. Saving a plan that was already on (a new limit) raises
  nothing.

A key that ended and comes back (a new subscription, the plan ticked again) is the same key,
with its activations. `license.reinstated` goes out whenever a key goes from not working to
working, and only then: a resubscription, the plan ticked again, or an admin or agent turning a
disabled key back on (`enabled`, only if it works then; a key whose plan has ended stays
expired and says nothing).

### Account → Billing

`GET /api/organizations/{organizationId}/billing/license` answers any member: the key (masked
for the demo as below), its plan, activations, end date, its active instances (at most 100),
the paid plans that give a key, and `canManage` (owner or admin). `DELETE
.../activations/{activationId}` lets owners and admins take one off (`removed_by` set, audit
`organization.license_activation_removed`, on the workspace's own log too). Others get 403, a
workspace without a key 404. The panel is `features/licenses/workspace-key.tsx`, after the plan's
panels in `features/billing/page.tsx`; with no key and no plan giving one, it shows nothing.

### Events

`createLicenses(db, { events })` takes the app events service; `events.license(tx, name,
payload, { key, context })` writes to the outbox in a savepoint of the caller's transaction
(`within` in `hooks/service.ts`), so a failed event never fails the activation or the webhook.
Each payload has the whole key as it is after the change (`eventLicense`): id, key, status,
product, plan, order or workspace, end date, activations.

| Event | Raised | Key |
|---|---|---|
| `license.activated` | `activate`, once per instance | `license.activated:<activationId>` |
| `license.deactivated` | the public `deactivate` that took the instance off (`by: app`), an admin's removal (`admin`), Account → Billing (`workspace`) | `license.deactivated:<activationId>` |
| `license.revoked` | a full refund (`refunded`, once per key), an admin or agent disabling a live key (`disabled`), a plan's key stopping (`plan_ended`) | refunds and the plan listener only |
| `license.reinstated` | a key that had stopped works again: its workspace subscribed again (`resubscribed`), an admin ticked its plan again (`plan_enabled`), an admin or agent turned it back on (`enabled`) | the plan listener only |

`license.reinstated` has the same payload as `license.revoked` with `reinstatedAt` for
`revokedAt`. Admin changes aren't keyed: the row locks and the state checks (the plan was off,
the key was disabled) make each fire once per change.

Webhooks offer all four (`webhookEventIds`); their bodies are pinned in
`tests/fixtures/webhook-wire.json`. Viewers never see hook or webhook payloads, so they carry
the whole key.

### Agent tools

`agent-tools/license-tools.ts`: `list_licenses` and `get_license` (read-only; a key by its id or
the key itself, any case, dashes or not) and `disable_license` and `enable_license` (writes,
admin audience, off until Admin → Agents sets them to approval or on). They call the same
service, so disabling raises `license.revoked` and turning a key back on raises
`license.reinstated` when it works then, and each write adds its own audit entry
(`license.disabled`, `license.enabled`) beside the tool call's. A viewer's results go through
`licenseRowShown`/`licenseShown`, as the admin panel's do. No tool makes a key.

### The demo

`licenses/privacy.ts`: unless a row's key, order, workspace or buyer id is the demo's own or a
sample's, the key reads `•••••-…-<last group>` (`maskedLicenseKey`), the buyer's name and email
and the workspace's name are masked, and an activation's name (an app's device name can hold a
person's) is hidden. Account → Billing's key follows the same rule
(`workspaceLicenseShown`): the demo's sample workspace's key shows whole. A viewer's
search matches sample rows only. `licenses/samples.ts` gives the sample spreadsheet model the
setting, so the demo's sample order that bought it gets a key (through the order writer, like
any other) and one sample activation. A paid sample order stored before the setting existed
gets its keys on the next `demo:sample-data --apply`, once (`applySampleOrders` issues what each
open order's lines are owed). The demo's read-only middleware refuses a viewer
cookie's POSTs, so the public calls made from the demo's own browser are refused; apps don't
send cookies.

## Where it lives

- `apps/server/src/modules/licenses/`: `service.ts` (keys, issuing, the calls, admin, buyer),
  `routes.ts`, `privacy.ts`, `samples.ts`.
- `packages/contracts/src/licenses.ts`: the alphabet and format, statuses, limits, schemas,
  error codes, `isLicenseApiPath`.
- `packages/db/src/schema/licenses.ts` and `packages/db/drizzle/0168_license-keys.sql`:
  `license_products`, `license_keys`, `license_activations`; `0173_license-plans.sql`:
  `license_plans` and a key's `organization_id`.
- `apps/server/src/modules/agent-tools/license-tools.ts`: the four tools.
- `packages/contracts/src/app-events.ts`: the four events and their samples.
- `apps/server/src/modules/store/orders.ts` (the `licenses` dep, `pay()` and
  `revokeIfRefunded`) and `store/order-emails.ts` (`licenseKeysPart`).
- `apps/web/src/features/licenses/`: the list, a key's page, the product card, the plans card,
  an order's keys, the buyer's keys (Account → Orders and the page after checkout), the
  workspace's key on Account → Billing, queries, search.
- Tests: `apps/server/tests/integration/licenses.test.ts` and `licenses-plans.test.ts`
  (subscriptions through signed fixtures, Account → Billing, events, the tools), the demo sweep
  in `demo-privacy.test.ts`, `webhook-wire.test.ts`, and `apps/web/tests/e2e/licenses.spec.ts`
  and `billing.spec.ts`.

## Change it

### Change the format

The alphabet, group count and group length are in `packages/contracts/src/licenses.ts`. Keep
the alphabet at 32 characters (or change `generateLicenseKey`'s mapping so every character stays
equally likely), and keep existing keys valid: `normaliseLicenseKey` must still accept them.

### Add a field to the public answer

Add it to `publicLicenseSchema`, fill it in `publicLicense` in `service.ts`, and update the public
doc's example. Never add the buyer's name, email or order.

### Change the limits

`licenseRateLimits` in `routes.ts`; the integration test reads them, so it follows.

### Give another plan a key

Plans come from `paidPlanIds` in `packages/contracts/src/billing.ts`; a new paid plan shows in
the card by itself. Its key follows `subscribedPlanOf`, so whatever billing counts as the
workspace's plan counts here.

## Rules

- An order's keys come only from the paid-order path, and only the refund webhook revokes them.
  A plan's key comes only from billing's `planChanged` listener or an admin ticking the plan. No
  checkout route, buyer route or agent tool makes a key.
- A plan's key reads the subscription; it never writes it.
- The plan listener share-locks the plans' `license_plans` rows and `savePlan` locks its row for
  update, so a webhook and an admin's save never interleave.
- `license.reinstated` goes out once per change from not working to working, never otherwise.
- The public calls never answer who bought a key, and an unknown key fails like any other.
- An order's key keeps the terms it was sold with. A plan's key follows the plan's setting and
  the subscription.
- Every admin write has an audit rule; a key in a label is its last group only.
- The demo account never reads another person's whole key or an activation's name.

## Check it

```bash
cd apps/server
TEST_DATABASE_URL=… pnpm -s tsx --test --test-concurrency=1 tests/integration/licenses.test.ts tests/integration/licenses-plans.test.ts tests/integration/webhook-wire.test.ts tests/integration/demo-privacy.test.ts
cd ../web
pnpm exec playwright test tests/e2e/licenses.spec.ts tests/e2e/billing.spec.ts
```
