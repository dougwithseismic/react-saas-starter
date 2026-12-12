# PRD 171 — Unified Admin Tables (`DataTable` Everywhere) & Admin UI Polish

## Problem
The newer admin screens (**Admin → Health**, **Admin → Credits**, **Admin → Flags**, **Admin → Roadmap**, **Admin → Developers**, **Admin → Experiments**) use `@repo/ui`'s TanStack `DataTable` (10 rows/page default, crisp bordered frame, integrated search, filter toolbar, sortable headers, clean badges, and KPI summary header strips).

Meanwhile, a full codebase audit (2026-12-12) found **66 legacy `<Table>` screens** and **33 raw HTML `<select>` controls** across the older admin panel — most visibly **Admin → Analytics** (and all 10 sub-reports), **Users**, **Organisations**, **Subscriptions**, **Audit**, **Emails**, **Integrations**, **Pages**, **Affiliates**, **Store**, **Courses**, **Events**, **Bookings**, **Forms**, **Links**, **Newsletter**, **Audience**, **Reviews**, and **Agents** — leaving the admin panel visually fragmented between the crisp new design language and older flat tables.

## Audit: Where Else Admin UX Is Lacking
1. **66 files still on legacy manual `<Table>`** instead of `@repo/ui` `DataTable` (missing consistent bordered framing, sorting, inline search, 10/page pagination, and footer counts).
2. **33 files still using raw native `<select>` elements** (notably `community/admin/page.tsx` [7], `events/admin/editor.tsx` [5], `admin/automations.tsx` [4], `admin/agent-jobs.tsx` [3], `affiliates.tsx`, `affiliate-groups.tsx`, `agents-analytics.tsx`, `comments/admin.tsx`, `reviews/admin.tsx`, `events/admin/list.tsx`) that clash with the `@repo/ui` `Select` / `Combobox` controls.
3. **No first-class server-pagination / loading-skeleton support in `DataTable`**: server-paginated tables (`Users`, `Organisations`, `Subscriptions`, `Audit`, `Orders`, `Commissions`, `Submissions`) currently roll their own `<Table>` + separate `ListToolbar` + custom pager instead of reusing `DataTable` chrome.
4. **Inconsistent Admin KPI header strips & loading states**: newer screens (`Health`, `Credits`, `Flags`, `Roadmap`, `Subscriptions → Retention`) open with clean 3–4 tile KPI stat cards (`grid-cols-2 lg:grid-cols-4`), while older screens jump straight into flat rows and plain `"Loading…"` strings instead of table skeletons.
5. **11 remaining legacy `ListTable` / `ListRow` surfaces** (account orders/tokens/sessions/security, org members/invitations, automations) that can share unified row/table styling.

## Scope & Implementation Plan

### Part A — `@repo/ui` `DataTable` v2 + Shared `StatCard` / `KpiGrid` Primitives
- Extend `@repo/ui` `DataTable` (`packages/ui/src/components/data-table.tsx`) with:
  - Optional **server-side / manual pagination** (`manualPagination?: { page: number; pageCount: number; total: number; pageSize: number; onPageChange: (page: number) => void; onPageSizeChange?: (size: number) => void }`) so server-paginated admin pages keep identical `DataTable` framing and footer controls.
  - Optional **controlled external search** (`searchValue`, `onSearchChange`) so URL-backed search (`?q=...`) plugs straight into the `DataTable` toolbar without duplicating `ListToolbar`.
  - Optional **`loading` skeleton state** (renders 5 shimmer table rows preserving column layout instead of jarring `"Loading…"` flashes) and **`compact`** density variant for multi-table report dashboards.
- Export shared **`KpiGrid` / `KpiCard`** primitives in `@repo/ui` matching the exact visual grammar of **Admin → Health** and **Admin → Credits** (label, tabular value, muted sub-label, optional icon/accent).
- Update `packages/ui/src/components/data-table.workshop.tsx` and `@repo/web` unit tests.

### Part B — Core People, Billing & Ops Admin
Migrate the core operator tables onto the unified `DataTable` + `KpiGrid` + `@repo/ui` `Select`/`Combobox` shell:
- **Admin → Users** (`apps/web/src/features/admin/users.tsx`)
- **Admin → Organisations** (`apps/web/src/features/admin/organisations.tsx`)
- **Admin → Subscriptions** (`apps/web/src/features/admin/subscriptions.tsx` — main Subscriptions tab matching its Retention tab)
- **Admin → Audit** (`apps/web/src/features/admin/audit.tsx`)
- **Admin → Gifts** (`apps/web/src/features/admin/gifts.tsx`)
- **Admin → Emails** (`apps/web/src/features/email/admin/emails.tsx` + campaigns reach `<select>`)
- **Admin → Integrations** (`apps/web/src/features/admin/integrations.tsx` — endpoints table matching deliveries)

### Part C — Analytics & Reporting Suite
Upgrade every analytics & reporting view to unified `KpiGrid` + sortable, searchable `DataTable`s (`compact` or standard) with right-aligned `tabular-nums` metrics:
- **Admin → Analytics** (`admin/analytics.tsx` — 3 tables)
- **Revenue report** (`admin/revenue-report.tsx` — 5 tables)
- **Content, Events, Ads, Links, Newsletter, Store, Speed, Videos reports** (`admin/{content,events,ads,links,newsletter,store,speed,videos}-report.tsx`)
- **Admin → Live** (`admin/live.tsx`), **Support Reports** (`admin/support/reports.tsx`), **Overlay Results** (`admin/overlay-results.tsx`), and **Agents Analytics** (`admin/agents-analytics.tsx` — 3 tables + raw `<select>`)

### Part D — Content, Commerce, Growth & Remaining Raw `<select>` Cleanup
Migrate remaining admin tables and eliminate all remaining native `<select>` dropdowns in admin:
- **Content:** `admin/pages.tsx`, `answers/admin/{list,people}.tsx`, `glossary/admin/{list,import}.tsx`, `media/library.tsx`, `admin/docs-coverage.tsx`
- **Commerce & Bookings:** `store/admin/{products,orders,categories,discounts,variants}.tsx`, `feeds/admin/{list,feed}.tsx`, `licenses/{admin-list,admin-license}.tsx`, `bookings/admin/{page,packages}.tsx`
- **Courses, Events, Forms, Newsletter, Community & Growth:** `courses/admin/{list,import}.tsx`, `events/admin/{list,report,editor,shared}.tsx`, `forms/admin/{list,submissions,results,scores}.tsx`, `newsletter/admin/{posts,results,sending,grow,recommendations,import,fields}.tsx`, `audience/admin.tsx`, `admin/affiliate-commissions.tsx`, `admin/affiliates.tsx`, `admin/affiliate-groups.tsx`, `links/{list,stats,rotation}.tsx`, `paywalls/{overview,results}.tsx`, `admin/agents.tsx`, `community/admin/{page,join,profile-fields}.tsx`, `comments/admin.tsx`, `reviews/admin.tsx`, `admin/automations.tsx`, `admin/agent-jobs.tsx`.
- Add a lightweight static guard test (similar to `admin-search.test.tsx`) flagging any new raw `<Table>` or native `<select>` added under `apps/web/src/features/admin/` so regressions can never creep back in.

## Acceptance Criteria
- Zero legacy `<Table>` or native `<select>` regressions across all upgraded admin routes; **Admin → Health** visual quality becomes the uniform standard across the entire admin panel.
- Every server-paginated and client-paginated admin table uses `@repo/ui` `DataTable` with consistent bordered card chrome, 10 rows/page default, sortable headers, search/filter toolbar, clean loading skeletons, and responsive horizontal scroll on 375px viewports.
- All existing admin tests, URL search params (`?q=`, `?page=`, `?tab=`, `?selected=`), and read-only demo viewer guards remain 100% intact.
- Full `pnpm verify` + Playwright desktop & mobile WebKit suites pass with 0 console/network errors on live verification.
