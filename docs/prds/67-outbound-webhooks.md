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

(after shipping)
