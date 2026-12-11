# PRD 157 — Shared DataTable, Searchable Combobox & Admin → Developers Overhaul

## Goal

Give the starter two rock-solid, reusable admin UI primitives in `@repo/ui` — a TanStack Table–powered `DataTable` (paginated at 10 rows per page by default, sortable, searchable) and a searchable `Combobox` — and use them to turn `Admin → Developers` (and `Admin → Agents → Jobs`) from long, scrolling, unpaginated lists into a clean, tabbed, client-ready developer console.

## Locked decisions

- `@tanstack/react-table` is installed in `packages/ui` (and re-exported through `@repo/ui` as needed) so every admin table shares one accessible, Framer-styled implementation.
- `DataTable` defaults to 10 rows per page (`pageSize = 10`) with page size options (`10`, `25`, `50`), previous/next pagination, clear range count ("Showing 1–10 of 42"), sortable headers, and optional search/filter toolbar slots.
- `Combobox` supports single-select and multi-select, keyboard navigation (`cmdk` + Radix Popover), optional option groups, secondary descriptions/badges, and accessible `role="combobox"` semantics.
- Every new component file in `packages/ui/src/components/` ships its `.workshop.tsx` file registered in `packages/ui/src/workshops.ts` so `apps/web/tests/workshop.test.tsx` stays green.
- All existing deep-link URL search params on `/admin/developers` (`?run=`, `?log=`, `?event=`, `?status=`, `?outbox=`, `?job=`, `?jobStatus=`) keep working seamlessly, auto-selecting the right tab when linked directly.
- No database migration needed.

## Acceptance criteria

### Part A — `@repo/ui` primitives (`DataTable` & `Combobox`)
- WHEN a consumer renders `<DataTable columns={...} data={rows} />` with more than 10 rows, the system SHALL render only the first 10 rows, display the range and page controls, and let the user page forward/back or change page size (10 / 25 / 50).
- WHEN a column is sortable and the user clicks its header, the system SHALL sort the rows ascending/descending and reflect the sort direction via `aria-sort` and an icon.
- WHEN `searchPlaceholder` or a custom toolbar is provided, the system SHALL filter rows live and reset to page 1 on filter change.
- WHEN `<DataTable>` has zero matching rows, the system SHALL render its empty state cleanly inside the table card.
- WHEN a consumer renders `<Combobox options={...} value={...} onValueChange={...} />`, the system SHALL open a searchable popover, filter by label, description, or keywords, support keyboard selection, and display groups when provided.
- WHEN `<Combobox multiple ... />` is used, the system SHALL allow selecting and removing multiple values with clear chips/summary.
- WHEN `pnpm verify` runs, `apps/web/tests/workshop.test.tsx` and unit tests for `DataTable` and `Combobox` SHALL pass.

### Part B — `Admin → Developers` & `Admin → Agents → Jobs`
- WHEN an admin opens `/admin/developers`, the system SHALL organize the console into clean URL-driven tabs (`?tab=hooks|jobs|delivery|guards|extensions`, defaulting to `hooks`) instead of stacking all 7 cards on one endless page, while preserving `?run=`, `?log=`, `?job=`, `?jobStatus=`, `?event=`, `?status=`, and `?outbox=` deep links.
- WHEN an admin views **Job runs** on `/admin/developers?tab=jobs`, the system SHALL render a `DataTable` showing 10 runs per page with pagination, sorting (started, duration, status, job), search/filter by job and status, inline error/stack disclosure or detail dialog, and read-only masking for viewers.
- WHEN an admin views **Hook runs** (`?tab=hooks`) or the **Delivery log** (`?tab=delivery`), the system SHALL render a paginated `DataTable` (10 rows per page) with search, status/event filters, and click-to-open run/event detail dialogs.
- WHEN an admin views **Admin → Agents → Jobs**, the run log SHALL use `DataTable` (10 rows per page) with clean pagination and row selection into the inspector.
- `apps/web/src/features/admin/developers.tsx` (currently 1,388 lines) SHALL be split into focused modules (`developers.tsx`, `developers-hooks.tsx`, `developers-delivery.tsx`, `developers-guards.tsx`, `developers-jobs.tsx`, `developers-tools.tsx`, `developers-blocks.tsx`).

## Tasks

1. **Part A (`packages/ui`)**: Install `@tanstack/react-table` in `packages/ui`, build `data-table.tsx` + `data-table.workshop.tsx`, `combobox.tsx` + `combobox.workshop.tsx`, export from `packages/ui/src/index.tsx` and `packages/ui/src/workshops.ts`, add unit tests.
2. **Part B (`apps/web/src/features/admin/developers*`, `agent-jobs.tsx`, router search schema)**: Tabbed `Admin → Developers`, `DataTable` for Job runs, Hook runs, Delivery log, and Agent jobs log, split `developers.tsx`, update e2e tests and handbook `14-hooks.md`.

## Implementation Notes

- **Part A (LIVE 2026-12-11, PR #357, `cabe440f5`):** Added `@tanstack/react-table` v9 to `@repo/ui`; implemented `DataTable` (`packages/ui/src/components/data-table.tsx`, defaulting to 10 rows/page with 10/25/50 selector, sorting, search, custom toolbar, clickable rows, sub-rows) and `Combobox` / `MultiCombobox` (`packages/ui/src/components/combobox.tsx`) with workshops and unit tests (`apps/web/tests/data-table-combobox.test.tsx`). Verified live on `starter.withseismic.com`: `/ui-kit` renders 72 live component cards including `DataTable` (`Showing 1–10 of 14`), `Combobox`, and `MultiCombobox`, and `/changelog` lists the release entry with 0 console/network errors.
- **Part B (LIVE 2026-12-11, PR #360, `5bdb2c4fe`):** Organized `Admin → Developers` into URL-driven tabs (`hooks`, `jobs`, `delivery`, `guards`, `extensions`), split `developers.tsx` (1,388 → 160 lines) into focused sub-modules (`developers-shared`, `developers-hooks`, `developers-delivery`, `developers-guards`, `developers-jobs`), upgraded Job runs, Hook runs, Delivery log, and `Admin → Agents → Jobs` to `DataTable` (10 rows/page), updated `docs/handbook/42-hooks.md`. Verified live on `starter.withseismic.com`: `Admin → Developers?tab=jobs` shows `Showing 1–10 of 50 · Page 1 of 5`, `Delivery log` shows `Showing 1–10 of 50`, `Admin → Agents → Jobs` renders `DataTable`, 0 console/network errors.
