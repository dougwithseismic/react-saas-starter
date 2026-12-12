# PRD 167 — Public Roadmap & MRR-Weighted Feature Voting Board

## Goal

Give SaaS founders a built-in, Canny-grade public product roadmap and feature voting board at `/roadmap` backed by automatic MRR-weighted prioritisation in **Admin → Roadmap** (`/admin/roadmap`), turning paying customers' votes into immediate revenue-weighted signal without third-party tools.

## Locked decisions

- **Schema & media guard**: `roadmap_items`, `roadmap_votes` (unique `(item_id, user_id)`), and `roadmap_comments` live in `packages/db/src/schema/roadmap.ts` (migration `0183_public-roadmap.sql`), with all plain-text columns registered as non-media in `apps/server/src/modules/media/usage-sources.ts`.
- **Automatic MRR weighting**: `GET /api/admin/roadmap` joins distinct voting `organization_id`s per item against entitled `subscriptions` (`active`, `trialing`, `past_due`) and computes each organisation's monthly MRR in pence from `plans` in `@repo/contracts` (`pro` flat monthly price, `team` per-seat price × `quantity`, `free` = `£0`). Multiple voters from the same organisation count once toward that item's `voterMrrPence` and `payingVoterCount`.
- **Verified organisation attribution**: Submit and vote endpoints verify `session.activeOrganizationId` against `member` (falling back to the user's earliest membership if no active org is set), preventing client-side organisation spoofing.
- **Atomic voting**: `POST /api/roadmap/{id}/vote` runs inside a Postgres transaction, toggling the unique `(item_id, user_id)` row and updating `vote_count` atomically.
- **Best-effort voter notifications**: Moving an item's status via `PATCH /api/admin/roadmap/{id}` sets `shipped_at` when entering `shipped` and best-effort notifies distinct verified, non-sample voters via `templateEmail("notice", ...)`, never failing the status update if mail delivery fails.
- **Security & auditing**: Admin routes enforce `requireAdmin(auth)` and passkey step-up; `roadmap.created`, `roadmap.updated`, and `roadmap.deleted` are audited with target type `roadmap_item`; read-only `viewer` accounts can inspect `/admin/roadmap` with writes disabled on the client and rejected with `403` on the server.

## Acceptance criteria

- WHEN a visitor opens `/roadmap`, the system SHALL list public, non-declined items with status tabs (`All`, `Under review`, `Planned`, `In progress`, `Shipped`), search, category filter, and `Most voted` / `Newest` sorting.
- WHEN a signed-in member clicks **Request a feature**, the system SHALL create an item in `under_review`, auto-cast their upvote (`voteCount = 1`, `votedByMe = true`), and record their verified organisation.
- WHEN a signed-in member clicks an item's upvote button, the system SHALL atomically toggle their vote and update `voteCount`.
- WHEN a signed-in member or admin posts a comment on an item, the system SHALL persist it and mark admin comments `isOfficial = true`.
- WHEN an admin opens **Admin → Roadmap** (`/admin/roadmap`), the system SHALL display KPI tiles, a searchable 10/page `DataTable` with `Votes`, formatted `Voter MRR` (GBP) and paying org count, quick inline status updates, Create/Edit dialog, Delete confirmation, and disabled write controls for read-only `viewer` accounts.
- WHEN an admin changes an item's status, the system SHALL update `shippedAt` when shipped, best-effort email verified non-sample voters, return `notifiedVoters`, and record an audit log entry.

## Implementation notes

- Schema & migration: `packages/db/src/schema/roadmap.ts`, `packages/db/drizzle/0183_public-roadmap.sql`.
- Live verification (2026-12-12, PR #382, `c6947fbd0`): Railway `server` + `web` `SUCCESS`, `/health/ready` 200, `/api/roadmap` 200, `/api/admin/roadmap` 401 signed out, `/roadmap` & `/admin/roadmap` verified in browser with 0 failed network requests; switched `PublicRoadmapPage` from `React.lazy` to `lazyRouteComponent` in PR #383 to eliminate SSR hydration warning #419.
- Contracts & audit: `packages/contracts/src/roadmap.ts`, `packages/contracts/src/audit.ts`.
- Server: `apps/server/src/modules/roadmap/{service.ts,routes.ts}`, wired in `apps/server/src/routes/index.ts` and `apps/server/src/app.ts`.
- Web: `apps/web/src/features/roadmap/{queries.ts,page.tsx,admin/page.tsx}`, wired into `apps/web/src/app/router.tsx`, `apps/web/src/features/admin/nav.ts`, `apps/web/src/features/admin-search/registry.ts`, and `apps/web/src/features/shell/app-shell.tsx`.
- Tests: `apps/server/tests/integration/roadmap.test.ts` and `apps/web/tests/e2e/roadmap.spec.ts`.
