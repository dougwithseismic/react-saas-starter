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
- **Part B (LIVE 2026-12-11, PR #363, `8e4c742e4`):** Split `apps/server/src/modules/events/tickets.ts` (**3,965 → 138 lines**, 10 sub-modules max 634 lines) and `apps/server/src/modules/media/service.ts` (**3,798 → 86 lines**, 9 sub-modules max 694 lines), updated `docs/handbook/52-events.md` & `37-media.md`. Verified live on `starter.withseismic.com`.
- **Part C (LIVE 2026-12-11, PR #368 `b9fe541fe` & PR #370 `c1a144dc5`):**
  - Split `apps/server/src/modules/audit/actions.ts` (**3,315 → 148 lines**) into 7 domain rule modules (`actions-shared.ts`, `actions-site.ts`, `actions-commerce.ts`, `actions-email-newsletter.ts`, `actions-platform.ts`, `actions-growth-content.ts`, `actions-community-events.ts`, max 664 lines), updated `docs/handbook/22-admin-panel.md`.
  - Split `apps/server/src/modules/bookings/service.ts` (**3,437 → 133 lines**) into 9 domain sub-modules (`shared.ts`, `schedule.ts`, `types.ts`, `packages.ts`, `emails.ts`, `reminders.ts`, `orders.ts`, `booking.ts`, `admin.ts`, max 691 lines) and `apps/server/src/modules/courses/service.ts` (**3,232 → 94 lines**) into 9 domain sub-modules (`shared.ts`, `access.ts`, `sample-install.ts`, `public.ts`, `cohorts.ts`, `catalog.ts`, `lessons.ts`, `progress.ts`, `learner.ts`, max 665 lines), 90/90 tests passing, updated `docs/handbook/55-bookings.md` & `40-courses.md`. Verified live on `starter.withseismic.com`.
- **Part D (LIVE 2026-12-11, PR #369 `43094c263` & PR #371 `5aa3da5b7`):**
  - Split `apps/web/src/features/editor/editor.tsx` (**3,042 → 1,722 lines**) into `editor-types.ts` (195), `editor-bars.tsx` (294), `editor-canvas.tsx` (389), `editor-panels.tsx` (553), and `apps/web/src/features/courses/admin/course.tsx` (**1,899 → 269 lines**) into `course-shared.tsx` (66), `course-access.tsx` (217), `course-details.tsx` (604), `course-outline.tsx` (867). Verified with Playwright (`courses.spec.ts` 2/2, `content-editor.spec.ts` 13/13) and live browser verification on `starter.withseismic.com` (0 console/page/network errors).
  - Split `apps/server/src/modules/experiments/service.ts` (**2,607 → 70 lines**) into 6 domain sub-modules (`service-shared.ts`, `service-admin.ts`, `service-variants.ts`, `service-assign.ts`, `service-revenue.ts`, `service-results.ts`, max 640 lines) and `apps/server/src/modules/pages/service.ts` (**2,523 → 89 lines**) into 7 domain sub-modules (`service-shared.ts`, `service-access.ts`, `service-admin.ts`, `service-publish.ts`, `service-redirects.ts`, `service-public.ts`, `service-template.ts`, max 645 lines), 179/179 unit + integration tests passing, updated `docs/handbook/24-experiments.md` & `23-site-editor.md`. Verified live on `starter.withseismic.com`.
  - **Note on `apps/web/src/app/router.tsx`:** Intentionally kept as a single route registry because `apps/server/scripts/design-manifest.ts` parses `src/app/router.tsx` directly to extract all 190 `createRoute(...)` definitions for the Design Map (and `apps/web/tests/support-widget.test.tsx` reads it directly). Splitting it safely requires updating the manifest AST parser alongside the route modules.
