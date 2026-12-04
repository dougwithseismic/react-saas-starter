# PRD 70: Usage-based billing

## Goal

AI and API products in 2026 charge for usage, not just seats. Starters that only do flat and
per-seat plans force buyers to wire Stripe meters themselves. Give plans included usage and
metered overage through Stripe Billing Meters, with a usage bar customers can see.

## Locked decisions

- Meters are declared in `packages/contracts/src/billing.ts` next to plans: id, name, unit,
  included amount per plan, overage price per unit (or a hard cap).
- `billing.recordUsage(orgId, meterId, quantity, idempotencyKey)` on the server, stored locally
  first and reported to Stripe meter events off the request path (outbox, retried); the Stripe
  webhook stays the only writer of subscription state.
- Billing shows usage this period against what's included, the projected bill, and a warning at
  80% and 100%; a hard-capped meter refuses past the cap with a clear error.
- An example meter (API calls via access tokens) wired end to end so buyers copy the pattern.
- Tests use fixtures and signed payloads only; no Stripe calls.

## Acceptance criteria

- WHEN usage is recorded THEN it SHALL count once per idempotency key and reach Stripe as a meter
  event, retried until accepted.
- WHEN a workspace passes 80% of an included amount THEN its owners SHALL see a warning (and an
  email if email is set up).
- WHEN a hard-capped meter is exhausted THEN further usage SHALL be refused with 402 and a message
  naming the plan that lifts it.
- WHEN Billing is opened THEN it SHALL show usage, included amount and projected overage per meter.

## Implementation Notes

Built in one PR (2026-12-04, email lane). Every acceptance criterion is covered; nothing was
split off.

**What shipped**

- Contracts (`billing.ts`): `meterIds`, `meters` (the example `apiCalls`: Free none, Pro 10,000
  capped, Team 100,000 then £0.50 per 1,000), `meterAllowance`, `usageLevel`/`usageCrossed` (80%
  and 100%), `overageCost`, `liftingPlan`, `usageLimitMessage`, `usageLimitCode`
  (`USAGE_LIMIT_REACHED`) and `meterUsageSchema`; the billing summary gained `usage`.
- DB: `usage_events` (the outbox, unique on organisation, meter and key), `usage_periods` (the
  running total per period, whose row lock serialises recordings and holds the cap) and
  `usage_alerts` (each warning once a period, `notified_at` once emailed). The migration is
  numbered at merge.
- Server: `modules/billing/usage.ts` (`record`, `summary`, `report`, `prune`, `usagePeriod`);
  `billing.recordUsage` and `billing.usage`; `BillingGateway.reportUsage` (Stripe
  `billing.meterEvents.create`, the event id as `identifier` and idempotency key); checkout adds
  `STRIPE_USAGE_PRICE_<PLAN>` as metered line items; a one-minute reporter timer and the daily
  prune in `index.ts`; owner emails in the `notice` template.
- App routes: `meterUsage(meter, quantity)` and `recordUsage(c, meter, quantity, key)` from
  `modules/hooks`, with 402 in the OpenAPI document; the example `GET /api/app/hello` is
  metered.
- Web: the Usage panel on the Billing tab (every member), amber from 80%, the usage banner for
  owners and admins on other pages.

**Decisions and deviations**

- *Access tokens.* The PRD's example said "API calls via access tokens". Routes under
  `/api/app` take the session cookie only, and personal access tokens are for MCP and admins
  (PRD 105), so the example meters the session route `GET /api/app/hello` instead. A buyer's
  token-authenticated API would call `billing.recordUsage` the same way.
- *Who picks the key.* `meterUsage` counts every call under a random key. Taking the client's
  `Idempotency-Key` (or `X-Request-Id`, which Hono's request id trusts) would let a client
  replay one key and be counted once while the handler ran every time. Server code passes its
  own keys to `recordUsage`.
- *Counted before the handler.* A call `meterUsage` lets through counts even if the handler
  then fails; a refused one (402) doesn't count and isn't stored.
- *Billing off.* Without Stripe keys nothing is capped or warned (as with seats: no plan can be
  bought); usage is still counted and shown, and events are stored `local`.
- *Period.* The live subscription's period from the webhook, carried forward while a renewal's
  webhook is late; otherwise the UTC calendar month.
- *Emails go from the reporter*, within a minute, so a request that crosses 80% never waits on
  the email provider. The in-app warning is immediate.
- *Customer.* Usage is reported to the latest subscription's customer (which carries the
  metered price), else the checkout's; `sample_` customers are never sent.

**Stripe setup (test mode)**: a meter per `meters` entry (`api_calls`, sum, mapped on
`stripe_customer_id`); for Team a graduated usage-based price on it, the first 100,000 at £0
then £0.0005 a call; set `STRIPE_USAGE_PRICE_TEAM` (Pro is capped and needs none). See
handbook 20, Set up usage in Stripe. No new Railway settings are required: without the price
ids usage is counted and reported, and Team's overage isn't billed.

**Left open**

- One meter event per recording. A high-volume product would aggregate per customer and minute
  before sending (Stripe's v2 meter event stream); the outbox and identifiers stay as they are.
- Existing subscribers don't get the metered price added; add it in Stripe or the portal. A
  store bundle that starts a subscription (PRD 93, part D2) doesn't add it either.
- The projection is linear over the period so far.
- No admin view of `failed` or long-pending usage events; they're in the logs and the table.
- Agent tools (MCP) aren't metered.

### In production (2026-12-04)

Live in #213 (97893731); server and web deployed at 11:38Z.
- Migration 0120_usage-billing is applied (121 in all); `usage_events`, `usage_periods` and
  `usage_alerts` exist, all empty.
- `/api/organizations/{id}/billing` answers 401 signed out. The example metered route
  `/api/app/hello` is off, as all of `apps/server/src/app/index.ts`'s examples are by default.
- No template point.
- Production has no Stripe keys, so nothing is reported to Stripe yet. The optional usage price
  for Team is in BACKLOG, Needs you, under Stripe keys.
