# PRD 166 — Runtime Feature Flags & Gradual Rollouts

## Goal

Provide a first-class, database-backed runtime feature-flag and gradual rollout system for application code across server routes, buyer `defineApp` endpoints, and the React web app — with instant kill switches, deterministic percentage rollouts, plan-tier targeting, explicit organisation/user allow and deny lists, and an **Admin → Flags** management console.

## Locked decisions

- Pure deterministic evaluation (`evaluateFlag`, `evaluateFlags`, `flagRolloutBucket`) lives in `packages/contracts/src/flags.ts` so both server and tests share one exact source of truth.
- Evaluation precedence is strictly ordered:
  1. Kill switch: `!flag.enabled` → `false` (overrides all allow lists and rollouts).
  2. Explicit deny: `userId` in `denyUsers` or `organizationId` in `denyOrganizations` → `false` (overrides allow lists).
  3. Explicit allow: `userId` in `allowUsers` or `organizationId` in `allowOrganizations` → `true` (bypasses plan restrictions and percentage rollout).
  4. Plan targeting: non-empty `plans` requires a matching active organisation plan via billing (`organizationSubscriptions`).
  5. Rollout bounds: `rolloutPercent >= 100` → `true`, `<= 0` → `false`.
  6. Deterministic FNV-1a + Murmur3 finalizer bucket (`0..99`) of `${flag.key}:${organizationId ?? userId ?? "anon"}` `< rolloutPercent`.
- `GET /api/flags` is public/session-aware, reads the optional Better Auth session, verifies active organisation membership before reading its plan, and responds with `Cache-Control: private, no-store`.
- Server flag lookups use a short in-memory TTL cache (`15_000 ms` in production, `0 ms` in tests) invalidated immediately on any create, update, or delete.
- Admin mutations (`POST /api/admin/flags`, `PATCH /api/admin/flags/{key}`, `DELETE /api/admin/flags/{key}`) sit behind `requireAdmin(auth)`, enforce passkey step-up, keep viewers strictly read-only, and record `flag.created`, `flag.updated`, and `flag.deleted` in the append-only audit log.
- Buyer routes under `/api/app/*` can gate endpoints with `requireFlag(key)` (returning `404` by default or `403` when configured, with `FEATURE_DISABLED`) and inspect flags inline with `isFlagEnabled(c, key)`.

## Acceptance criteria

- WHEN a flag is created, updated, toggled, or deleted via `/api/admin/flags`, the system SHALL persist it in `feature_flags`, invalidate the in-memory cache immediately, enforce `requireAdmin` (401 signed out, 403 member/viewer writes), and record an audit log entry (`flag.created`, `flag.updated`, `flag.deleted`).
- WHEN `GET /api/flags` is called by a signed-out visitor, a signed-in user, or an active organisation member on a billing plan, the system SHALL return `{ flags: Record<string, boolean> }` evaluated strictly in precedence order with `Cache-Control: private, no-store`.
- WHEN a buyer `/api/app/*` route uses `requireFlag(key)`, the system SHALL return `404` (or `403` when `{ status: 403 }`) with `FEATURE_DISABLED` while off and allow requests immediately once enabled.
- WHEN web code calls `useFlag(key, fallback)` or `useFlags()`, TanStack Query SHALL fetch `GET /api/flags` with a 30-second `staleTime` and return the evaluated boolean or fallback.
- WHEN an admin opens **Admin → Flags** (`/admin/flags`), the system SHALL show summary tiles, a searchable 10/page `@repo/ui` `DataTable`, inline quick-toggle switches, rollout percentages, targeting badges, a create/edit dialog (key, name, description, kill switch, 0–100 slider/input, plan checkboxes, allow/deny org & user ID lists), and delete confirmation — and SHALL render everything with mutations disabled for read-only viewers.

## Tasks

- Schema & migration: `packages/db/src/schema/flags.ts`, `packages/db/src/schema/index.ts`, `packages/db/drizzle/0181_feature-flags.sql`, `apps/server/src/modules/media/usage-sources.ts`.
- Contracts & audit: `packages/contracts/src/flags.ts`, `packages/contracts/src/index.ts`, `packages/contracts/src/audit.ts`.
- Server module & middleware: `apps/server/src/modules/flags/{service,middleware,routes}.ts`, `apps/server/src/modules/hooks/{app-routes,index}.ts`, `apps/server/src/routes/index.ts`, `apps/server/src/app.ts`, `apps/server/src/modules/audit/{actions-platform,service}.ts`.
- Web client & Admin UI: `apps/web/src/features/flags/queries.ts`, `apps/web/src/features/flags/admin/page.tsx`, `apps/web/src/app/router.tsx`, `apps/web/src/features/admin/nav.ts`, `apps/web/src/features/admin-search/registry.ts`.
- Tests & docs: `apps/server/tests/unit/flags.test.ts`, `apps/server/tests/integration/flags.test.ts`, `apps/web/tests/e2e/flags.spec.ts`, `docs/handbook/22-admin-panel.md`, `CHANGELOG.md`.

## Implementation Notes

- Built on branch `autopilot/166-feature-flags` with Drizzle migration `0181_feature-flags.sql` (`feature_flags` table).
- Registered `schema.featureFlags` text columns in `apps/server/src/modules/media/usage-sources.ts` so media usage invariants stay 100% green.
- Registered `/admin/flags` in `apps/web/src/features/admin/nav.ts` (Settings group), `apps/web/src/app/router.tsx`, and `apps/web/src/features/admin-search/registry.ts` (⌘K command bar).
- Live verification (2026-12-12, PR #379, `a28bb95f4`): Railway `server` + `web` `SUCCESS`, `/health/ready` 200, `/api/flags` 200 `private, no-store`, `/api/admin/flags` 401 signed out, `/admin/flags` verified in browser with 3 tiles (`Total flags: 0`, `Enabled: 0`, `Gradual or targeted: 0`), sidebar nav link, read-only buttons disabled, 0 console errors, 0 failed network requests across 50 requests.
