# PRD 71: Export your data

## Goal

Trust table stake (GDPR access and portability, and buyers' "can we leave?" question): users can
download everything held about them, and workspace owners can export their workspace. Account
deletion already exists; export doesn't.

## Locked decisions

- Account → Privacy: "Download my data" builds a zip (JSON plus CSV where tabular) of profile,
  sessions, memberships, consents, affiliate records and analytics identity, off the request path,
  and emails or shows a link valid for 24 hours.
- Workspace settings (owners): export members, invitations, subscription and invoices metadata,
  audit log, webhook endpoints (secrets excluded), as the same zip shape.
- One export at a time per account or workspace; rate-limited; every export audited.
- Files live in the existing storage (or the database for the starter default), deleted after
  24 hours by the job runner.

## Acceptance criteria

- WHEN a user requests their data THEN they SHALL get a zip with every table that references
  them, and nothing about other users.
- WHEN an owner exports a workspace THEN secrets and other workspaces' data SHALL be absent.
- WHEN the link is older than 24 hours THEN it SHALL be gone.

## Implementation Notes

Built in one part (2026-12-04, `autopilot/71-data-export`), since every locked decision fit.

- **Storage.** The zip lives in `data_exports.file` (bytea), the "database for the starter
  default" option, so no bucket setting is needed. Migration `0112_data-exports` (renumbered at
  merge if another lands first) adds the table with partial unique indexes for one building
  export per person and per organisation. The server's minute sweep restarts stalled builds
  (ten-minute lease) and deletes rows past `expires_at`; downloads check `expires_at` too, so a
  link older than 24 hours is gone even before the sweep runs.
- **What's in a person's export.** `collectAccount` reads every table in the Drizzle schema by
  its foreign keys to `user` (or a column named `email`, only once the address is verified,
  since sign-in doesn't require it), so new tables are covered without a list to maintain; on the first run that was 130 tables. Rows that are theirs keep every column
  except other people's ids; rows they only acted on (`*_by`, `actor_id`, `inviter_id`) keep the
  id, dates and their actor column. Child tables without a user column come through their parent
  (`throughParents`), each row once. The audit log gives their own actions in full and only id,
  date and action for entries about them. Columns matching `isSecretColumn` (including
  `*_config`, where single sign-on keeps its client secret) and binary columns are never
  written.
- **What's in an organisation's export.** Organisation, members with name and email,
  invitations, subscription, billing customer, seat changes, plan grants, and invoices from
  Stripe when billing is on (the README says if Stripe failed). The audit log is included on
  plans with `auditLog`, filtered and shaped as the Audit log tab shows it, so the export
  doesn't hand out a paid feature or admins' entries.
  Webhook endpoints are site-wide (Admin → Integrations, PRD 67), not per organisation, so
  there are none to export.
- **Limits and audit.** 409 while one builds, 429 past three a day, 24 hours each.
  `user.data_exported` and `organization.data_exported` (on the organisation's audit log).
  Refused while an admin impersonates someone, downloads included.
- **Email.** The `notice` kind through the PRD 116 sender, linking back to Account → Privacy
  or the organisation's General tab; shown on the page either way.
- **Tests.** `apps/server/tests/integration/data-export.test.ts` covers the acceptance
  criteria against Postgres (other people's ids and emails absent, no secret columns, no other
  organisation, owners only, gone after 24 hours). `apps/web/tests/e2e/data-export.spec.ts`
  and `apps/web/tests/data-export.test.ts` cover the screens.
- **Open.** No part B. A bucket-backed store would only matter for very large accounts; the
  zip is built in memory.

**In production (2026-12-04).** Live in #201 (cbe641be); server and web deployed. Migration
`0113_data-exports` is applied (114 in all), and `data_exports` exists, empty until someone asks.
The three routes, `/api/account/data-export`, `/api/organizations/{id}/data-export` and
`/api/data-exports/{id}/download`, answer 401 signed out. No template point. In the lead's gate
the full e2e passed 1481 with none failing, and the demo-privacy sweep covers the new routes.
