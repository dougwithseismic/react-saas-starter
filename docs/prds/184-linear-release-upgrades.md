# PRD 184: Linear Release Upgrades (`pnpm starter:upgrade`), Removing `starter:take` & Forkable Platform Docs

## Goal

Deprecate and remove the fragile PRD cherry-picking tool (`packages/starter-take` / `pnpm starter:take`) and replace it with the industry-standard **linear release upgrade CLI (`packages/starter-upgrade` / `pnpm starter:upgrade`)** backed by protected buyer `app/` zones, Core drift detection, and updated handbook & public documentation.

## Locked decisions

- **Remove `packages/starter-take` completely:** Delete `packages/starter-take/`, remove the `starter:take` root script, and replace all doc references with `pnpm starter:upgrade`.
- **Linear release model (`pnpm starter:upgrade`):**
  - Upgrades follow linear upstream releases (`v*` semver tags or `upstream/main`) — never cherry-picking arbitrary PRDs out of order.
  - Records fork state in `.starter/release.json` (`upstream`, `branch`, `base`, `version`, `upgradedAt`, `history`).
  - **Protected buyer zones** are never overwritten by upstream merges:
    - `packages/contracts/src/app/**`
    - `packages/db/src/schema/app/**`
    - `packages/db/drizzle-app/**`
    - `apps/server/src/app/**`
    - `apps/web/src/app/blocks.tsx`
    - `apps/web/src/app/extensions.tsx`
  - **Upstream internal records** are excluded from upgrades:
    - `docs/prds/**`, `docs/BACKLOG.md`, `docs/DECISIONS.md`, `docs/MARKET.md`, `docs/market/**`, `docs/research/**`, `docs/parity/**`, `.starter/**`.
  - **Zero migration regeneration hacks:** Upstream Core migrations in `packages/db/drizzle/**` come across directly and cleanly because buyer tables live in `packages/db/drizzle-app/**` (PRD 183).
  - **Core Drift Report:** `pnpm starter:upgrade` (status/check mode) lists available upstream releases/commits since base AND lists every Core file modified by the buyer outside the protected `app/` zones so teams see upgrade risk before merging.
  - **Safe workflow:** Refuses dirty working trees, never moves the current branch, creates `upgrade/<target>` branch, auto-regenerates `pnpm-lock.yaml` if it's the only conflict, runs `pnpm install`, `pnpm docs:history`, `pnpm verify` (unless `--no-verify`), supports `--dry-run`, `--continue`, `--abort`, and never pushes or merges automatically.
- **Docs & URL preservation:**
  - Replace `docs/handbook/50-taking-updates.md` with `docs/handbook/50-forking-and-upgrades.md` and update `docs/handbook/00-start-here.md` and `docs/handbook/42-hooks.md`.
  - Update `docs/public/04-take-new-features.md` in place (keeping its existing public URL intact so no inbound links 404) to explain the solved forkable architecture: declarative modules (`defineModules`), custom `app` schema tables (`pnpm db:app:generate`), custom web/server extensions, and linear upgrades (`pnpm starter:upgrade`).

## Acceptance criteria

- WHEN `packages/starter-take` is checked in the repo, it SHALL no longer exist, and `package.json` SHALL expose `"starter:upgrade"` instead of `"starter:take"`.
- WHEN `pnpm starter:upgrade` runs with no arguments (or `--check`), it SHALL display the current fork base/version, any new upstream releases/commits since base, and a **Core Drift Report** distinguishing protected buyer `app/` edits (0 upgrade risk) from Core edits (potential conflict).
- WHEN `pnpm starter:upgrade <target>` runs on a fixture fork that has custom tables in `packages/db/src/schema/app/`, custom migrations in `packages/db/drizzle-app/`, custom hooks in `apps/server/src/app/index.ts`, custom modules in `packages/contracts/src/app/modules.ts`, and custom web extensions in `apps/web/src/app/extensions.tsx`, while upstream added Core code and Core migrations in `packages/db/drizzle/`, the upgrade SHALL complete with **zero conflicts**, preserve every buyer file untouched, bring across upstream Core code & migrations cleanly, write `.starter/release.json`, and leave the original branch untouched.
- WHEN a buyer modified a Core file that also changed upstream, `pnpm starter:upgrade <target>` SHALL pause cleanly on the `upgrade/<target>` branch, save state to `.git/starter-upgrade.json`, explain how to resolve + `pnpm starter:upgrade --continue` or `--abort`, and both `--continue` and `--abort` SHALL work cleanly.
- WHEN `pnpm docs:coverage --check` and `pnpm verify` run, all handbook and public doc references SHALL be consistent with zero stale `starter:take` references.

## Tasks

1. **Remove `packages/starter-take`:**
   - Remove `packages/starter-take/` and `starter:take` from root `package.json`.
2. **Build `packages/starter-upgrade` (`@repo/starter-upgrade`):**
   - `src/paths.ts`: protected buyer zones, upstream-only internal records, and drift classifier (`protected` | `core` | `record`).
   - `src/git.ts`, `src/upstream.ts`, `src/record.ts`: upstream remote discovery, semver tag & commit listing, base resolution (shared merge-base, `.starter/release.json`, or tree-match for GitHub template copies), Core Drift Report computation.
   - `src/upgrade.ts`: linear upgrade execution onto `upgrade/<target>` branch using safe synthetic merge / patch application that preserves buyer protected zones, excludes upstream records, handles `pnpm-lock.yaml`, writes `.starter/release.json`, runs `pnpm install` + `pnpm docs:history` + `pnpm verify`, and supports `--dry-run`, `--continue`, `--abort`.
   - `src/cli.ts` & `src/main.ts`: clean CLI UX, wired to `"starter:upgrade"` in root `package.json`.
   - Comprehensive fixture-repo test suite in `packages/starter-upgrade/tests/` (zero network, `GIT_CONFIG_GLOBAL=/dev/null`).
3. **Update `Admin → Developers → Platform` & Docs:**
   - Surface the `pnpm starter:upgrade` command & `.starter/release.json` version badge in `Admin → Developers → Platform`.
   - Replace `docs/handbook/50-taking-updates.md` with `docs/handbook/50-forking-and-upgrades.md`, update `docs/handbook/00-start-here.md`, `docs/handbook/42-hooks.md`, and `docs/public/04-take-new-features.md`.
   - Run `pnpm docs:history` and `pnpm docs:coverage --check`.
   - Changelog entry in plain value-first language.

## Implementation Notes

- **Shipped:** PR #407 (`56aa37789`), 2026-12-13, no migration.
- **Built:** Removed `packages/starter-take` and `starter:take` completely; shipped `packages/starter-upgrade` (`@repo/starter-upgrade`, `pnpm starter:upgrade`) with linear release tracking (`.starter/release.json`), Core Drift Report, protected buyer zone preservation, upstream record exclusion, `--dry-run` / `--continue` / `--abort` conflict workflow, fixture-repo tests (`packages/starter-upgrade/tests/upgrade.test.ts`), `docs/handbook/50-forking-and-upgrades.md`, and updated `/docs/take-new-features`.
- **Verified live on https://starter.withseismic.com:** Railway `server` + `web` `SUCCESS`; `/docs/take-new-features` 200 SSR with `"Pick modules, customise cleanly and upgrade linearly"` and all 5 CLI/config workflows (`defineModules`, `pnpm db:app:generate`, `defineWebApp`, `pnpm check:boundaries`, `pnpm starter:upgrade`); `/changelog` shows all 3 2026-12-13 entries with 0 console/network errors.
- **Open:** None.
