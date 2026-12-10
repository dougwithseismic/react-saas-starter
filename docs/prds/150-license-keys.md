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
