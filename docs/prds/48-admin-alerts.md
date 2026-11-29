# PRD 48: Alerts to Slack when something needs an admin

## Goal

Admins hear about the moments that need them where they already are: a test that's ready to call
or hit its scheduled stop, a new affiliate application, a payment that failed. Parked since PRD 26
("Slack an admin when a test is ready to call").

## Locked decisions

- Thin until reached. A Slack incoming webhook URL (and optionally any HTTPS webhook) set in Admin →
  Settings; stored on the server, shown masked, with a "Send a test" button.
- Events come from code that already exists: the daily experiment check and the scheduled stop
  (PRD 43), affiliate applications, Stripe's `invoice.payment_failed`.
- Admins choose which events go out. Sends retry through `job_runs`; failures show in the panel.
- New admin write routes get audit rules. Migration 0025.

## Acceptance criteria

- WHEN a test becomes ready to call THEN the system SHALL post one message with a link to it.
- WHEN the webhook answers an error THEN the system SHALL retry and show the failure in settings.
- WHEN an event type is turned off THEN the system SHALL not send it.

## Implementation Notes

Filled in after shipping.
