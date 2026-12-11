# PRD 158 — Better Experiments & Admin-Wide Picker / Table Polish

## Goal

Fix the friction in creating and managing experiments — replacing raw unsearchable `<select>` lists with our searchable `Combobox`, supporting multi-page experiment creation, letting admins jump straight into the Framer designer for a variant, and upgrading Experiments and remaining raw admin pickers/tables to `DataTable` and `Combobox`.

## Locked decisions

- Uses `@repo/ui`'s `Combobox` and `DataTable` from PRD 157 Part A.
- Stats integrity stays strict: each page under test keeps its own clean assignment & conversion metrics (multi-page creation either creates a cleanly linked group of per-page experiments or a multi-page scope — final shape verified against `apps/server/src/modules/experiments/service.ts` before Part A starts).
- No breaking changes to existing experiment URLs, API contracts, or running experiments.

## Acceptance criteria

### Part A — Experiments workflow overhaul
- WHEN an admin opens `/admin/experiments/new`, the Page picker SHALL be a searchable, grouped `Combobox` showing each page's title and `/slug` path (replacing the raw `<select>`).
- WHEN an admin creates a blank experiment, the system SHALL let them pick one or multiple target pages, choose templates from clear visual cards instead of a bare `<select>`, and offer **Create & edit variant** to jump directly into the Framer page designer.
- WHEN an admin uses the Goal builder or Compare view, raw `<select>` pickers SHALL be replaced with `@repo/ui` `Select` / `Combobox`, and Compare variants SHALL preview product/header/footer arms on their real page paths (closing PRD 110 C's open UX note).
- WHEN an admin views `/admin/experiments`, the experiments list SHALL render in `DataTable` (10 per page, sortable, filterable by status and search).

### Part B — Admin-wide raw `<select>` & unbounded list cleanup
- Remaining long-list raw `<select>` elements in admin (e.g. affiliate groups, automations, comments, reviews, newsletters, event pickers) SHALL be upgraded to `@repo/ui` `Select` or searchable `Combobox`.
- Unbounded admin log tables (Audit log, Webhook deliveries, Automation runs) SHALL use `DataTable` with 10 rows per page by default.

## Tasks

1. **Part A**: Overhaul `experiment-new.tsx`, `experiments.tsx`, `goal-builder.tsx`, `compare.tsx`, and split `experiment.tsx` (1,530 lines) into clean components; add multi-page creation support if helpful on server/contracts; update e2e and handbook `24-experiments.md`.
2. **Part B**: Upgrade remaining raw `<select>` pickers and log lists across admin screens.

## Implementation Notes

- **Part A (LIVE 2026-12-11, PR #361, `04e33d8df`):** Replaced raw `<select>` pickers in `experiment-new.tsx` with grouped searchable `Combobox` + `MultiCombobox` (One page / Multiple pages draft creation), visual template `RadioCards`, and **Create & edit variant** straight into Variant B's Framer designer; upgraded `goal-builder.tsx` and `compare.tsx` (also closing PRD 110 C's real-path preview UX note); upgraded `experiments.tsx` to 10/page `DataTable`; split `experiment.tsx` (**1,530 → 326 lines**) into `results-panel.tsx`, `draft-panel.tsx`, `setup-panel.tsx`; updated `docs/handbook/24-experiments.md`. Verified live on `starter.withseismic.com`: 0 raw `<select>`s on `/admin/experiments/new`, live grouped search for `"pricing"`, `/admin/experiments` `DataTable`, 0 console/network errors.
- **User follow-up (LIVE 2026-12-11, PR #365, `c0d66d7bb`):** Promoted **Compare variants** directly into the Experiment detail top bar (responsive on mobile), restored the scroll-fill `IntroStatement` section onto the homepage template and applied `site-patch.mjs --apply`, and rebuilt the live demo experiment against the current homepage via `demo-sample-data --refresh-experiment`. Verified live on `starter.withseismic.com`.
- **Part B (LIVE 2026-12-11, PR #364, `a6336cd5a`):** Upgraded `Admin → Audit` action filter to a grouped searchable `Combobox` (125 options across 9 groups, 0 raw `<select>`s) and upgraded `Admin → Integrations` webhook deliveries and `Admin → Automations` run log to 10/page `DataTable`s. Verified live on `starter.withseismic.com` with 0 console/page errors.
