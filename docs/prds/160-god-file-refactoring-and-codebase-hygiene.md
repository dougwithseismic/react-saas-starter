# PRD 160 — God-File Refactoring & Client-Ready Codebase Hygiene

## Goal

Make this codebase something we are proud to hand to clients and developers to build on top of: break down the largest multi-thousand-line God files into cohesive, single-responsibility domain modules while keeping every public export, API contract, and test 100% green.

## Locked decisions

- Pure structural refactoring: zero unintended behavioral changes, zero schema changes, zero breaking export changes (barrel re-exports keep existing callers clean and untouched where appropriate).
- Every refactored module stays under ~600–800 lines per file with clear file headers describing responsibility.
- Each part updates the relevant `docs/handbook/*.md` "Where it lives" section and passes full `pnpm verify` (including `TEST_DATABASE_URL` integration tests) and relevant Playwright e2e specs.

## Acceptance criteria

- **Part A (Server Tier 1a):** `apps/server/src/modules/community/service.ts` (4,904 lines) split into cohesive sub-modules (spaces, posts, threads/replies, members/profiles, polls, moderation, DMs, chat) with `service.ts` as a thin barrel/coordinator.
- **Part B (Server Tier 1b):** `apps/server/src/modules/events/tickets.ts` (3,965 lines) and `apps/server/src/modules/media/service.ts` (3,798 lines) split into focused sub-modules.
- **Part C (Server Tier 2):** `apps/server/src/modules/bookings/service.ts` (3,437 lines), `apps/server/src/modules/audit/actions.ts` (3,315 lines), and `apps/server/src/modules/courses/service.ts` (3,222 lines) split into focused sub-modules.
- **Part D (Web & Core):** `apps/web/src/features/editor/editor.tsx` (3,029 lines), `apps/web/src/app/router.tsx` (2,893 lines), `apps/server/src/modules/experiments/service.ts` (2,607 lines), `apps/server/src/modules/pages/service.ts` (2,521 lines), and `apps/web/src/features/courses/admin/course.tsx` (1,899 lines) split into focused sub-modules.

## Implementation Notes

- **Part A (LIVE 2026-12-11, PR #358, `8dd71a3f6`):** Split `apps/server/src/modules/community/service.ts` from **4,904 → 255 lines** across 14 cohesive sub-modules (`admin.ts`, `chat.ts`, `digests.ts`, `feeds.ts`, `helpers.ts`, `join.ts`, `moderation.ts`, `notifications.ts`, `polls.ts`, `posts.ts`, `preferences.ts`, `queue.ts`, `scope.ts`, `shared.ts`), all under 680 lines, strict acyclic DAG, 100% backwards-compatible exports, updated `docs/handbook/45-community.md`. Verified live on `starter.withseismic.com`: `/healthz` 200, `/community` 200, `/api/community` 200 with sample spaces, `/api/admin/community/spaces` 401 signed out.
- **Part B:** Building on `autopilot/160b-tickets-media-refactor` (`events/tickets.ts` & `media/service.ts`).
