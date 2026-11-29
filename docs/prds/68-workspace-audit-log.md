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

(after shipping)
