# PRD 67: Outbound webhooks

## Goal

Parity with growth tools: buyers wire sign-ups, payments, test results and form enquiries into
Zapier, Make or their own systems without code.

## Locked decisions

- Admin → Integrations lists endpoints; each picks events (sign-up, first payment, experiment
  finished, enquiry, affiliate approved).
- Deliveries are signed (HMAC with a per-endpoint secret shown once), retried with backoff, and
  logged with status; a test button sends a sample.
- Delivery runs off the request path (the existing job or outbox pattern if there is one).
- Every admin write is audited; secrets are never returned after creation.

## Acceptance criteria

- WHEN a subscribed event happens THEN the endpoint SHALL receive a signed POST and the delivery
  SHALL be logged.
- WHEN the endpoint fails THEN delivery SHALL be retried and the log SHALL show each attempt.

## Implementation Notes

Live 2026-11-29 as 756dff0 (PR #52). Migrations `0039_outbound-webhooks` (endpoints, events,
deliveries, attempts) and `0040_payment-first-backfill` (custom: marks customers who had already
paid so their next invoice isn't sent as a first payment).

- Events: user signed up (from `createAuth`'s `onSignUp` option), first payment (billing's invoice
  listeners), experiment finished, enquiry received, affiliate approved. Each is stored once and
  fanned out to every endpoint subscribed to it.
- Deliveries are signed with the endpoint's secret (shown once), retried with backoff for about a
  day, and every attempt is logged with its status and response time. Admin → Integrations adds,
  tests, pauses and deletes endpoints and shows the log; every write is audited.
- Production check: 41 migrations applied, the four `webhook_*` tables exist, Admin →
  Integrations loads with the empty state (no endpoints yet). Gate: verify green, 33 Playwright
  passed.
- Found on the check: a tab opened before the deploy drew a blank page on its next lazy route
  (old build's chunk 404). Fixed separately by reloading on `vite:preloadError` (PR #53).

Open (review nits, not bugs today):
- Pruning old deliveries should also require `lease_until is null`, so it never removes a
  delivery a worker holds.
- The claim query would read better as a CTE.
- Secrets are stored in plain text because signing needs them; encrypting them at rest with a
  server key is the follow-up, alongside the SSO client secret.
