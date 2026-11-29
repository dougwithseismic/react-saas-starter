# PRD 68: Workspace audit log (what Team pays for)

## Goal

The Team plan lists "an audit log" (`auditLog` in `packages/contracts/src/billing.ts`), but only
platform admins have one. Team buyers check for a workspace audit log before they sign; give them
one, gated by the entitlement, so the plan delivers what it sells.

## Locked decisions

- Workspace settings get an Audit log tab: who did what, when, from where (IP, user agent), with
  filters by member and action, and CSV export.
- Recorded per organisation: member invited, joined, removed, role changed; invitation cancelled;
  SSO configured or changed; access token created or revoked; plan changed, seats changed;
  webhook endpoints added or removed; workspace renamed or deleted.
- Reuse the existing audit pipeline (`modules/audit`) with an organisation id rather than a second
  log; platform admins keep seeing everything.
- Owners and admins of the workspace see it; members don't. Without the entitlement the tab shows
  what it would record and an upgrade button (no data hidden behind a blur).
- Retention follows the plan (Team: 1 year), pruned by the existing job runner.

## Acceptance criteria

- WHEN a workspace owner on Team opens Settings → Audit log THEN they SHALL see the workspace's
  events newest first, filterable, and exportable as CSV.
- WHEN a member changes a role or an SSO setting THEN an entry SHALL record actor, action, target,
  time and IP.
- WHEN a workspace without `auditLog` opens the tab THEN it SHALL see the upgrade prompt and no
  events; the API SHALL refuse with 403.
- WHEN a non-admin member calls the API THEN it SHALL refuse with 403.

## Implementation Notes

Live 2026-11-29 as 6740bbe (PR #54). Migration `0041_workspace-audit` adds a nullable
`audit_log.organization_id` with an index on (organization_id, created_at); the table stays
append-only.

- Recording: audit rules can name where the organisation comes from (a body or response field,
  falling back to the session's active organisation). New rules cover Better Auth's invite,
  cancel and accept invitation, remove member, role change (from/to), leave, update and delete.
  SSO rules record their target organisation. New target types `member` and `invitation`.
- Plan and seat changes: billing gained a `planChanged` hook; `modules/audit/billing.ts` records
  `organization.plan_changed` / `organization.seats_changed` after the webhook commits, with
  Stripe as the actor.
- API: `GET /api/organizations/{id}/audit` (actor and action filters, 50 a page, last 365 days)
  and `audit.csv`. 403 for anyone but owners and admins; 403 `UPGRADE_REQUIRED` without
  `auditLog`.
- Web: `/organisations/$id/audit`, reached from Organisation settings → Audit log; without the
  feature it lists what the log records and links to billing. Admin → Audit gained an
  Organisations action group and shows the organisation id.
- Gate: verify green (312 server tests), 33 Playwright passed. Production: 42 migrations, column
  and index present, the audit route answers 401 signed out. The demo account belongs to no
  organisation, so the page itself was checked by the e2e spec only.

Open:
- Retention pruning is not built; the UI and API show the last 365 days.
- People who join through SSO sign-in aren't recorded as joining (needs a hook in the SSO
  plugin).
