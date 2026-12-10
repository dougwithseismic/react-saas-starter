---
title: License keys
summary: Sell software or templates with a license key per copy, or give one with a paid plan, and check keys from your own app with three calls that need no sign-in, with an activation limit, an expiry, keys turned off by a full refund or the end of a plan, webhooks when a key is used, stops or works again, agent tools, and every key in Admin → Store → Licenses.
section: Billing
covers-screens: /admin/store/licenses, /admin/store/licenses/$licenseId
covers-api: Licenses
covers-tools: list_licenses, get_license, disable_license, enable_license
sources: apps/server/src/modules/licenses/**, packages/contracts/src/licenses.ts, packages/db/src/schema/licenses.ts, apps/web/src/features/licenses/**
---

A download or a bundle in your store can come with a license key, and so can a paid plan. Each copy sold makes one key, each workspace on a plan that gives keys has one, and your app asks your site whether a key is good: active, expired, turned off or refunded, and on how many devices it's in use.

A key looks like `K7QF2-9XHMA-4D2RT-W8NPE-4FQ2K`: 25 characters in five groups. It never uses the letters and digits that are easy to confuse (`0` and `O`, `1`, `I` and `L`), so a buyer typing it from an email gets it right. Your app can send it in capitals or not, with or without the dashes.

## Turn it on for a product

Open a download or a bundle in **Admin → Store → Products**. The **License keys** card is near the bottom.

- **Issue a license key.** Turn it on and every copy sold from then on makes a key. It saves straight away, apart from the product's own **Save**.
- **Activation limit.** How many devices or installs one key can be active on at once. Leave it blank for no limit.
- **How long a key lasts.** Forever, or a number of days counted from the order.

Press **Save license keys** after changing the numbers. A key keeps the terms it was sold with: changing the limit or the days later applies to new sales only.

Physical products, courses, pages and tickets don't have the card.

## What buyers get

Keys are made the moment Stripe confirms the payment, one per copy: two copies make two keys. A free order, from a 100% discount code, gets its keys too. A bundle with the setting gives a key for the bundle, and a product in it with its own setting gives a key for that product as well.

The buyer finds their keys, each with **Copy**:

- in the order email, under **Your license key**,
- on the page after checkout,
- in **Account → Orders**, on the order, if they bought it signed in.

## Give a key with a plan

A paid plan can come with a license key, so a subscription to Pro unlocks your desktop app, say. **Admin → Store → Licenses** has a **Plans' license keys** card with each paid plan.

- **Turn it on** for a plan and every workspace on that plan gets one key, those already subscribed included. New subscribers get theirs the moment Stripe confirms the subscription.
- **Activation limit.** How many devices one workspace's key can be on at once. Leave it blank for no limit. A change applies to the plan's keys straight away.
- **Turn it off** and you're asked first: the plan's keys stop working until you turn it back on, when the same keys work again.

A plan's key works for as long as the subscription does:

- While Stripe retries a failed payment (`past_due`), the key keeps working, as the plan does.
- A subscription set to cancel at the end of its period keeps its key until then, and `expiresAt` says when.
- When the subscription ends, the key answers `expired`. If the workspace subscribes again, the same key comes back, with its devices.
- Moving between plans that both give keys keeps the key. Moving to one that doesn't stops it.

A trial gets its key straight away, and so does a subscription bought during gifted months (it counts as a trial until the gift ends). If the trial ends unpaid, the key answers `expired`. A gift or a free month with no subscription doesn't come with a key.

The key's answer has `plan`: the plan giving it, such as `"pro"`, or `null` for a key from an order or a plan that has ended. Its `product` is the plan by name, with an `id` of `null`.

### Where your customers find it

Their workspace's **Billing** page, in **Organisation settings**, shows the key with **Copy**, how many devices it's on out of how many, when it ends if it's set to, and each device by the name your app gave it. Owners and admins can take a device off with **Deactivate**, to free its place; other members read the key but can't. A workspace on a plan without keys sees which plans come with one.

## Check keys from your app

Your app talks to three addresses on your site. They need no sign-in and no cookie, and they answer any website or app (the key is the secret), so a desktop app, a browser extension or a plugin can call them directly.

| Call | Send | What it does |
| --- | --- | --- |
| `POST /api/licenses/validate` | `key`, and optionally `instance` | Says whether the key works, and whether that instance is still active on it |
| `POST /api/licenses/activate` | `key`, `name` | Uses one of the key's activations for this device and returns its `instance` |
| `POST /api/licenses/deactivate` | `key`, `instance` | Frees that activation |

Each answers with the same shape:

```json
{
  "valid": true,
  "license": {
    "status": "active",
    "product": { "id": "focus-app", "name": "Focus app" },
    "plan": null,
    "expiresAt": null,
    "activations": { "used": 1, "limit": 3 }
  },
  "instance": {
    "id": "3f1c9a52-6d0e-4b8f-9a71-2c5e0d4b7a18",
    "name": "Sam's MacBook",
    "active": true,
    "activatedAt": "2026-12-10T09:14:03.000Z"
  }
}
```

- **`valid`** is `true` when the key is active and, if you sent an `instance`, that instance is still active on it.
- **`status`** is `active`, `expired` (past its expiry, or its plan has ended), `disabled` (you turned it off, or closed its order: cancelled it, its payment plan stopped, or its line was taken back) or `refunded`.
- **`expiresAt`** is when it stops working, or `null` for forever. A plan's key has one only when its subscription is set to end.
- **`plan`** is the plan giving the key, or `null`.
- **`activations.limit`** is `null` when there's no limit.
- **`instance`** is the one you activated, deactivated or asked about, or `null`.

The answer never says who bought the key.

### A good way to use them

1. On first run, ask for the key and call **activate** with a name the person will recognise, such as the computer's name. Keep the `instance` id it returns.
2. Each time the app starts, call **validate** with the key and the instance. If `valid` is `false`, stop or ask for another key. If your site can't be reached, carry on with the last answer for a while rather than locking the person out.
3. When they sign out or move to another computer, call **deactivate** so the activation is free for the next one.

### curl

```bash
curl -X POST https://yoursite.com/api/licenses/activate \
  -H "Content-Type: application/json" \
  -d '{"key": "K7QF2-9XHMA-4D2RT-W8NPE-4FQ2K", "name": "Sam'\''s MacBook"}'

curl -X POST https://yoursite.com/api/licenses/validate \
  -H "Content-Type: application/json" \
  -d '{"key": "K7QF2-9XHMA-4D2RT-W8NPE-4FQ2K", "instance": "3f1c9a52-6d0e-4b8f-9a71-2c5e0d4b7a18"}'
```

### JavaScript

```js
const site = "https://yoursite.com";

async function license(call, body) {
  const response = await fetch(`${site}/api/licenses/${call}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const answer = await response.json();
  if (!response.ok) throw Object.assign(new Error(answer.error.message), answer.error);
  return answer;
}

// First run: activate, and keep the instance.
const { instance } = await license("activate", { key, name: "Sam's MacBook" });

// Each start: is it still good on this device?
const { valid, license: details } = await license("validate", {
  key,
  instance: instance.id,
});
if (!valid) console.log(`This key is ${details.status}.`);
```

### Python

```python
import json
import urllib.error
import urllib.request

SITE = "https://yoursite.com"

def license(call, body):
    request = urllib.request.Request(
        f"{SITE}/api/licenses/{call}",
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request) as response:
            return json.load(response)
    except urllib.error.HTTPError as failed:
        error = json.load(failed)["error"]
        raise RuntimeError(f"{error['code']}: {error['message']}") from None

instance = license("activate", {"key": key, "name": "Sam's MacBook"})["instance"]
answer = license("validate", {"key": key, "instance": instance["id"]})
if not answer["valid"]:
    print(f"This key is {answer['license']['status']}.")
```

### When a call fails

A failed call answers with an HTTP status and `{"error": {"code", "message", "requestId"}}`, the same shape as the rest of the API. The message is written to show to the person.

| Status | `code` | When |
| --- | --- | --- |
| 404 | `LICENSE_NOT_FOUND` | No key like that, whatever was sent |
| 404 | `INSTANCE_NOT_FOUND` | Deactivating an instance this key never had |
| 409 | `ACTIVATION_LIMIT_REACHED` | Activating a key already active on as many devices as it allows; the message names the limit |
| 403 | `LICENSE_EXPIRED`, `LICENSE_DISABLED`, `LICENSE_REFUNDED` | Activating a key that isn't active |
| 400 | `INVALID_REQUEST` | Something missing, such as `name` |
| 429 | `RATE_LIMITED` | Too many calls; wait for the `Retry-After` header's seconds |

Validating a key that isn't active isn't an error: it answers 200 with `valid: false` and the status, so your app can say why.

Calls are limited to 120 a minute from one address, and 30 a minute about one key, so keys can't be guessed by trying them one after another.

## Manage keys

**Admin → Store → Licenses** lists every key, newest first. Search by part of a key, a product, an order number, or the buyer's name or email, and filter by status. The search and filter stay in the address, so a filtered list can be bookmarked.

A key's page shows its product, order and buyer, its limit and expiry, when an app last checked it, and each activation by the name the app gave it.

- **Disable** turns the key off: every check answers `disabled` and it can't be activated. **Turn back on** undoes it.
- **Remove** on an activation frees its place. That device's next check answers that it's no longer active.

An order's page in **Admin → Store → Orders** lists its keys, each with **Copy**.

**Licenses** shows keys from orders and from plans together: a plan's key names its workspace and plan instead of an order and a buyer.

## Refunds

A full refund turns every key from the order off: they answer `refunded` and can't be turned back on. A partial refund leaves them working. A refund is only counted once Stripe confirms it.

## Webhooks and hooks

Four events tell your other tools what happens to keys. Tick them on a webhook in **Admin → Integrations** (see [Webhooks and alerts](/docs/webhooks-and-alerts)), or write a hook for them (see [Hooks](/docs/hooks)).

| Event | Sent when |
| --- | --- |
| `license.activated` | Your app activates a key on a device |
| `license.deactivated` | A device comes off a key: your app's deactivate call (`by: "app"`), an admin (`"admin"`) or a workspace's owner or admin on Billing (`"workspace"`) |
| `license.revoked` | A key stops working: a full refund (`reason: "refunded"`), you or an agent disabling it (`"disabled"`), or its plan ending (`"plan_ended"`) |
| `license.reinstated` | A key that had stopped works again: its workspace subscribed again (`reason: "resubscribed"`), you turned its plan's key back on (`"plan_enabled"`), or you or an agent turned it back on (`"enabled"`) |

`license.reinstated` is sent once each time a key goes from not working to working, and only then: turning a key back on while its plan has ended sends nothing, since it still answers `expired`. Each event carries the key as it is after the change:

```json
{
  "id": "evt_…",
  "type": "license.revoked",
  "created": 1765359600,
  "data": {
    "license": {
      "id": "…",
      "key": "K7QF2-9XHMA-4D2RT-W8NPE-4FQ2K",
      "status": "expired",
      "product": { "id": null, "name": "Pro" },
      "plan": null,
      "order": null,
      "organization": { "id": "…", "name": "Acme" },
      "expiresAt": "2026-12-31T00:00:00.000Z",
      "activations": { "used": 1, "limit": 3 }
    },
    "reason": "plan_ended",
    "revokedAt": "2026-12-31T00:00:00.000Z"
  }
}
```

`license.reinstated` has the same shape, with `reinstatedAt` instead of `revokedAt`. `license.activated` has `instance: { id, name, activatedAt }` beside the key, and `license.deactivated` has the instance with its `deactivatedAt`, and `by`. A key from an order has `order: { id, number }` and `organization: null`. The payload has the whole key, so keep your webhook's address and secret to yourself.

## Agents

Agents connected to your site (see [Agents and the API](/docs/agents-and-the-api)) can work with keys as an admin:

- **`list_licenses`** lists keys 25 at a time, searched and filtered by status, by where they came from (`order` or `plan`) and by product.
- **`get_license`** reads one by its id or the key itself, with its devices.
- **`disable_license`** and **`enable_license`** turn a key off and back on. They're off until you turn them on in **Admin → Agents**, where you can also make each call wait for your approval. Each change is in the audit log. Disabling sends `license.revoked`, and turning a key back on sends `license.reinstated` if it works then.

No agent can make a key.

## Who can do what

- **Admins** change a product's or a plan's setting, disable keys, turn them back on and remove activations. Each change is in the audit log, with the key named by its last group only.
- **Viewers**, including the demo account, read everything and change nothing. The demo account sees the sample keys in full and everyone else's cut to their last group (`•••••-…-4FQ2K`), with the buyer's name and email, and the workspace's name, hidden. Agents it connects see the same.
- **Buyers** see the keys from their own orders.
- **Workspace members** see their workspace's plan key on Billing; its owners and admins take devices off it.
