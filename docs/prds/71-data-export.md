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

(after shipping)
