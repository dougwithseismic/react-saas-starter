# PRD 150: License keys with each sale, checked from your app

## Goal

Planned 2026-12-10 from a gap scan, for the wave "the home for software sellers after Lemon
Squeezy".

Lemon Squeezy closed sign-ups on 2026-11-16 and stops taking payments on 2027-03-31. Stripe is
moving its sellers to Stripe Managed Payments. Lemon Squeezy's own comparison page lists what
Managed Payments doesn't do: license keys, file delivery, a storefront, affiliates and email
marketing. We have all of those except license keys. Polar sells keys with activation limits and
expiry. Nothing in this repo issues a key today.

Done means someone selling software on the site can:
- tick **Issue a license key** on a digital product (and, in part B, on a plan);
- have every paid order get a key, shown to the buyer in the order email and in Account → Orders;
- check a key from their own app with three public calls (validate, activate, deactivate), with
  an activation limit and an expiry;
- see and disable keys in Admin → Store → Licenses, and have a refund revoke the key without
  anyone touching it.

## Locked decisions

### Issuing

- A product setting, **Issue a license key**, for `digital` and `bundle` products, with:
  - **Activation limit**: a number, or blank for unlimited;
  - **Lasts**: forever, or a number of days from the order.
- Keys are issued by the code that marks a store order paid, the same listener that already
  grants downloads and course access. No checkout route issues one. A free order (a 100%
  discount) gets a key too.
- One key per unit bought: two of the same product get two keys.
- The key: 25 characters from an alphabet without look-alikes, shown in five groups of five
  (`K7QF2-…`), made with `crypto.randomBytes`. Stored as written, with a unique index; it isn't a
  password, and the buyer must be able to see it again.

### Checking a key (the public API)

- `POST /api/licenses/validate` `{ key, instance? }`, `POST /api/licenses/activate`
  `{ key, name }` → `{ instance }`, `POST /api/licenses/deactivate` `{ key, instance }`.
- No sign-in: the key is the secret. Open to any origin (CORS), so a desktop or browser app can
  call it.
- Answers give the key's status (`active`, `expired`, `disabled` or `refunded`), the product's
  name and id, the expiry,
  activations used and the limit, and for `validate` with an instance whether that instance is
  active. Never the buyer's name or email.
- An unknown key answers 404 with the same shape as any other failure, slowly enough to make
  guessing useless: a per-IP and per-key rate limit (the repo's existing limiter).
- Activating past the limit answers 409 and names the limit.

### Ending a key

- A full refund of its order revokes it (`refunded`). A partial refund leaves it.
- An admin can disable and re-enable a key, and remove one activation.
- An expired key answers `expired` and can't be activated.

### Where people see keys

- The buyer: the order email (the existing template gets a keys block), the order page and
  Account → Orders, each with Copy.
- The admin: Admin → Store → Licenses, a table built on the Pages list (search by key, product or
  buyer; filter by status), and the order's page lists its keys.
- The read-only demo account sees the sample data's keys whole and everyone else's cut to their
  last group (`•••••-…-4FQ2K`), as with other people's data (see the admin panel page).

### Not now

- Inviting the buyer to a private GitHub repository (needs a GitHub token per site).
- Machine fingerprinting beyond the app-supplied instance name.

## Parts

- **Part A: keys for store products.** The setting, issuing on paid orders, the three public
  calls, refunds and expiry, the order email, the order page and Account → Orders, Admin → Store
  → Licenses, demo masking, the handbook page, a public doc with copy-paste examples (curl,
  JavaScript, Python) and the changelog.
- **Part B: keys for plans and for agents.** A plan's key lasts while its subscription is active
  and stops when it ends; outbound webhooks (`license.activated`, `license.deactivated`,
  `license.revoked`) on the existing webhooks; agent tools to list, read, disable and re-enable
  keys; Account → Billing shows a plan's key.

## Lanes

Part A owns a new `licenses` module (`apps/server/src/modules/licenses`), `packages/contracts/src/
licenses.ts`, `packages/db/src/schema/licenses.ts` and its migration, and `apps/web/src/features/
licenses`. In the store it adds a keys block to `store/order-emails.ts` and a call from the paid-
order listener; it doesn't touch `store/checkout.ts`. It runs beside PRD 151 (automations and the
store's recovery file) and PRD 147 part C (events).

## Implementation notes

### Part A in production (2026-12-10, e1e8043d8, #333)

Built by a background agent for the lead, reviewed and fixed before merge. Migration
`0169_license-keys` (journal idx 168): `license_products`, `license_keys`,
`license_activations`.

- **Gates:** lint, types, web unit 1,665 passed (1 skipped), build; e2e 129 passed and 3
  skipped across licenses, store-orders, store-admin, store-checkout, store-payment-plans,
  store-bundles, store-bundle-plans, course-sales and admin-search, then 52 passed on licenses,
  meta-feeds and store-orders after the fixes. Server: licenses, the store suites, demo-privacy,
  demo samples, workspace audit and feeds pass on a fresh database.
- **Fixed before merge, from the review:**
  - A key kept validating after its order closed without a full refund (cancelled, a payment
    plan stopped, a bundle line taken back), while the download closed. Status now folds the
    order's `cancelled_at`/`suspended_at` and the line's `revoked_at` in as `disabled`, in the
    service and in the SQL behind the filter and counts. The key comes back if the order opens
    again.
  - The demo viewer could read a purchase's Stripe checkout session id in Feeds → Events, and that
    id opens the order's page after checkout, keys included. The viewer now sees `cs_…` and its
    last four characters.
  - The admin key page loaded every activation; it now loads the live ones plus the ended ones
    it shows.
- **Verified in production** (as the demo viewer and with curl): `POST /api/licenses/validate`
  answers 404 `LICENSE_NOT_FOUND` for an unknown key, with `access-control-allow-origin: *`; Admin →
  Store → Licenses shows its empty state; the product page's License keys card is there; the docs
  page `/docs/license-keys` is live. Site patch dry run 0/0.
- **Open:**
  - (Fixed the same day, 568b61b63.) The demo had no sample key: the sample order was stored
    before the setting existed, and `applySampleOrders` keyed only orders it wrote. It now issues
    what each open sample order's lines are owed, once; `demo:sample-data --apply` in production
    added the setting, the key for sample order #1008 and its sample device. The viewer sees it
    whole, and `validate` answers it `active`, 1 of 3.
  - (Fixed the same day, 36cc6649d.) The key page's activations table cut a device's name short
    ("Office MacBoo…") with room to spare; the Name column now takes the free width.
  - `activate` isn't idempotent: a retry uses another place.
  - `license_keys.order_item_id` has no index (order lines are rarely deleted).
  - There's no test of two concurrent activations; the code locks the key row.

### Part B in production (2026-12-10, 2d9571c33, #340)

- Migration `0174_license-plans` (built as 0173, renumbered at merge after PRD 147 C3's
  `0173_store-invoices`; the SQL is unchanged).
- Verified as the demo viewer: Admin → Store → Licenses opens with "Plans' license keys" (Pro and
  Team, each "0 workspaces on it now", the toggles read-only) above the keys table. No plan is
  ticked in production, so a workspace's Billing page shows no key; the e2e and integration tests
  cover a ticked plan.
- With part B, every part of PRD 150 is live.

