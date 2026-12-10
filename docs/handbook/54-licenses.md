---
title: License keys
summary: License keys for the store's downloads and bundles (PRD 150, part A). A product's setting (issue a key, an activation limit or none, forever or N days from the order) makes one key per unit when Stripe's webhook pays the order, free orders included, revoked by a full refund and left by a partial one. Keys are 25 characters from an alphabet without look-alikes, in 5×5 groups, made with crypto.randomBytes and stored as written behind a unique index. Three public calls (validate, activate, deactivate) need no sign-in, answer any origin, are rate-limited per address and per key, and never name the buyer. Admin → Store → Licenses lists, searches and filters every key; a key's page disables, re-enables and removes activations; an order's page, its email, the page after checkout and Account → Orders show its keys with Copy. The read-only demo account reads other people's keys cut to their last group.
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

### The demo

`licenses/privacy.ts`: unless a row's key, order or buyer id is the demo's own or a sample's, the
key reads `•••••-…-<last group>` (`maskedLicenseKey`), the buyer's name and email are masked,
and an activation's name (an app's device name can hold a person's) is hidden. A viewer's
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
  `license_products`, `license_keys`, `license_activations`.
- `apps/server/src/modules/store/orders.ts` (the `licenses` dep, `pay()` and
  `revokeIfRefunded`) and `store/order-emails.ts` (`licenseKeysPart`).
- `apps/web/src/features/licenses/`: the list, a key's page, the product card, an order's keys,
  the buyer's keys (Account → Orders and the page after checkout), queries, search.
- Tests: `apps/server/tests/integration/licenses.test.ts`, the demo sweep in
  `demo-privacy.test.ts`, and `apps/web/tests/e2e/licenses.spec.ts`.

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

## Rules

- Only the paid-order path issues keys, and only the refund webhook revokes them. No checkout
  route, admin action or agent tool makes a key.
- The public calls never answer who bought a key, and an unknown key fails like any other.
- A key's terms are fixed at sale.
- Every admin write has an audit rule; a key in a label is its last group only.
- The demo account never reads another person's whole key or an activation's name.

## Check it

```bash
cd apps/server
TEST_DATABASE_URL=… pnpm -s tsx --test --test-concurrency=1 tests/integration/licenses.test.ts tests/integration/demo-privacy.test.ts
cd ../web
pnpm exec playwright test tests/e2e/licenses.spec.ts
```
