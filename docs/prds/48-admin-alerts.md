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

Live 2026-11-29 (PR #29, e134fb5, migration `0025_admin-alerts.sql`).

- **Built:** `alert_settings` (one row: webhook URL, muted events) and `alert_deliveries` (unique
  `key` per moment, status, attempts, `next_attempt_at`, `last_error`). `modules/alerts`:
  `enqueue` (skips with no webhook or a muted event, never throws, posts at once), `deliver`
  (claims due rows for 5 minutes, posts, backs off 1m/5m/30m/2h, failed after 5 attempts),
  `settings` (masked webhook), `update` (refuses private and local hosts), `test`, `retry`.
  Producers: billing `invoicePaymentFailed` listener (after commit), affiliates `onApplication`,
  `runSchedule` stopped tests, an hourly `watchReadyTests` job over the dashboard's winner flag.
  A one-minute `deliverAlerts` job in `index.ts`. Slack gets `{ text }` in mrkdwn; other webhooks
  get `{ event, title, body, url, text }`.
- **Admin → Alerts** (`/admin/alerts`): webhook form with the Slack hint, masked destination with
  Send a test / Change / Stop, switches that save at once, last 20 deliveries with the webhook's
  answer and Try again, and a warning when any failed.
- **Audit:** `alerts.settings_updated`, `alerts.test_sent`, `alerts.delivery_retried`;
  `webhook_url` added to the redaction pattern.
- **Production:** `/api/admin/alerts` answers 401 signed out; the page loads real settings (no
  webhook yet, nothing sent), so both tables exist.
- **Open:** no webhook is configured in production (an admin pastes one when they want alerts).
  Country and email channels are out of scope.
