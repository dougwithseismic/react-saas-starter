# PRD 136: Take one feature from upstream with `pnpm starter:take`

## Goal

People copy the starter to start their own business, then make it theirs. Later the starter ships
a feature they want, and they want that one feature without merging everything else.
`pnpm starter:take` lists what's new upstream, grouped by PRD, and brings one PRD's commits
across onto a new branch: in order, with upstream's migrations regenerated in the copy's own
sequence, dependencies installed and `pnpm verify` run. Until now the public doc "Take new
features" told people to do this by hand with `git cherry-pick`.

## Locked decisions

- **Plain Node, no dependencies.** The command is TypeScript in `packages/starter-take`, run by
  Node's own type stripping (`node packages/starter-take/src/cli.ts`), so it works before
  `pnpm install` and while a take changes `node_modules`. It shells out to `git` and `pnpm`.
- **How a PRD's commits are found.** Upstream's `main` is read along its first parents: each
  first-parent commit is one change (a squash-merged pull request, a merged pull request taken
  whole with its first-parent diff, or a direct commit). A change belongs to PRD nn when its
  subject names `PRD nn`, as in "Title (PRD 126, part A2) (#252)". Its pull request number is the
  subject's closing `(#nnn)`. Subjects starting with a lower-case `docs:` are upstream's own
  planning notes: never listed, never taken. Branch names don't survive a squash merge and the
  changelog has no commit ids, so neither finds commits; `docs/prds/` and the changelog only give
  a PRD its title. Changes without a PRD are listed apart and taken by `'#nnn'` or a commit id.
- **Where the copy started (the base).** In order: `--base <commit>`; the merge base with
  upstream (a fork or clone); the base recorded in `.starter/taken.json`; the upstream commit
  whose tree equals the copy's first commit's tree (what GitHub's "Use this template" makes).
  Otherwise the command stops and suggests the nearest upstream commit by date.
- **Never taken as is.** Upstream's migrations (`packages/db/drizzle/`), the generated docs
  history (`apps/server/src/modules/docs/history.json`, rebuilt with `pnpm docs:history`) and
  upstream's own records (`CHANGELOG.md`, `docs/BACKLOG.md`, `docs/DECISIONS.md`,
  `docs/MARKET.md`, `docs/market/`, `docs/research/`, `docs/parity/`, `docs/prds/`,
  `.starter/`). The copy keeps its own versions; the report points at upstream's changelog entry.
- **Migrations are regenerated, per commit.** Each picked commit is applied without upstream's
  SQL, snapshots and journal changes. Then `pnpm db:generate --name <upstream's name>` writes the
  migration from the copy's schema (upstream's schema files came across with the code), so its
  number follows the copy's own sequence, and the commit carries it.
- **Hand-written SQL.** A statement in upstream's migration that the generated one lacks was
  written by hand (backfills, triggers). It is carried into the new file after the generated
  statement it followed upstream (first, if none), between marker comments, and listed for
  review. A migration upstream wrote wholly by hand becomes a `--custom` migration. When upstream
  had hand-written statements and the generated SQL also has statements upstream's lacked, the
  take stops for review, since a hand edit may clash with the generated one.
- **Dependencies come with the lockfile.** `pnpm-lock.yaml` is picked with its commit. A conflict
  only in the lockfile is resolved with `pnpm install --lockfile-only`. `pnpm install` runs once
  after the last commit when dependency files changed.
- **A new branch, never pushed.** The take runs on `take/<nn>-<slug>` made from the current
  commit. The user's branch never moves, nothing is merged or pushed, and `--abort` deletes the
  take branch and goes back.
- **Commits keep upstream's author, date and message**, plus `(cherry picked from commit
  <sha>)`. Hooks are skipped (`pnpm verify` runs at the end instead).
- **The record.** `.starter/taken.json` lists what was taken, committed on the take branch in a
  last commit. A take in progress keeps its state in the git directory, not the tree.

## Acceptance criteria

- WHEN `pnpm starter:take` runs with no argument, the system SHALL list the upstream changes
  since the base, grouped by PRD, oldest first, each PRD with its title (from `docs/prds/`, the
  changelog or the subject), its changes with date and pull request, a mark on changes that add a
  migration, and taken or already present changes marked; then the changes without a PRD.
- WHEN `pnpm starter:take <PRD>` runs, the system SHALL bring that PRD's new changes across in
  upstream's order onto a new branch `take/<nn>-<slug>` and commit each one.
- WHEN no `upstream` remote exists, the system SHALL use a remote that already points at the
  starter, or add `upstream` after a yes at a prompt or with `--yes`, and otherwise stop with the
  command to add it. WHEN `--upstream <remote|url>` is given, the system SHALL use that remote,
  or add the URL as `upstream`.
- WHEN `--dry-run` is given, the system SHALL show the commits, the files each changes, the
  files left out and the migrations it would regenerate, and change nothing.
- WHEN the working tree has changes or untracked files, or a merge, rebase or cherry-pick is in
  progress, the system SHALL refuse to take anything and say why.
- WHEN a commit conflicts, the system SHALL stop with the conflicted files, the earlier upstream
  changes to those files not yet taken, and the exact next steps: resolve, `git add`, then
  `pnpm starter:take --continue`, or `pnpm starter:take --abort`.
- WHEN `--continue` runs after the conflicts are resolved, the system SHALL commit that change
  and carry on; WHEN conflict markers or unmerged files remain, it SHALL refuse and name them.
- WHEN `--abort` runs, the system SHALL discard the take, return to the original branch, delete
  the take branch and leave the tree as it was.
- WHEN a taken commit adds a migration, the system SHALL drop upstream's SQL, snapshot and
  journal changes and regenerate it with `pnpm db:generate`, so the copy's own migrations keep
  their numbers and the taken one comes after them, with hand-written statements carried as
  above.
- WHEN dependency files changed, the system SHALL run `pnpm install` after the last commit and
  commit a changed lockfile with the record.
- WHEN the commits are in, the system SHALL run `pnpm verify` (unless `--no-verify`) and report
  whether it passed.
- WHEN a change is in `.starter/taken.json`, named by a `(cherry picked from commit …)` line in
  the copy's history, or has the same patch id as one of the copy's commits, the system SHALL
  mark it taken or present in the list and skip it in a take.
- The system SHALL never push, never merge into the user's branch and never edit upstream.

## Tasks

- [x] This PRD.
- [x] `packages/starter-take`: the command (`cli.ts`), git and pnpm helpers, the upstream
      listing, the take with its state, migrations and the record; root script `starter:take`.
- [x] Tests on fixture repos in a temp dir (an upstream with PRD-tagged commits, a migration and
      a schema change; a copy with its own migration and a customisation): the list, a dry run,
      a clean take, renumbered migrations, a conflict with `--continue` and `--abort`, taken and
      present changes, a dirty tree; one test runs the real `drizzle-kit generate`.
- [x] Docs: a handbook page and its entry in Start here, the README, the public doc "Take new
      features", the changelog.

## Implementation Notes

- **Picking without the left-out files.** Each change is turned into a synthetic commit first:
  a temporary `GIT_INDEX_FILE` reads upstream's tree, resets the left-out paths to the parent's
  version with `update-index --index-info`, and `commit-tree` writes it on upstream's parent. A
  change with nothing left out (and not a merge) is picked as it is. The synthetic commit is
  then applied with `git cherry-pick --no-commit`, so the take commits it itself with upstream's
  author, date and message. The working tree is never written to directly.
- **Steps.** A take's state (`.git/starter-take.json`) has a step: `pick` (apply the next
  change), `resolve` (stopped on a conflict) or `review` (stopped on a migration that needs a
  look). `--continue` on `resolve` or `review` checks for unmerged files and leftover markers
  (`git diff --cached --check`), then finishes the change; if the person committed it by hand
  it soft-resets that commit and makes its own, so the message and record stay right.
- **Migrations per commit.** The commit's own diff says which migrations it adds
  (`packages/db/drizzle/NNNN_name.sql`). Generation runs once per commit, named after the first
  of them, so drizzle-kit writes one migration for the commit's whole schema change; the
  statements of all of upstream's migrations in that commit are compared with it. Hand-written
  statements are found by comparing statements without comments, spacing or the trailing
  semicolon. `DATABASE_URL` gets a placeholder when unset, since `drizzle.config.ts` requires one
  and generation never connects.
- **Present, not taken.** Patch ids come from one `git log -p | git patch-id --stable` pipe over
  the copy's commits that aren't on upstream and one over upstream's changes since the base, so a
  cherry-pick by hand is found without a `cherry picked from` line.
- **Tests.** `tests/fixture.ts` builds an upstream and a template-style copy (unrelated history,
  same first tree) in a temp folder with git's global and system configuration switched off. A
  stub stands in for `pnpm db:generate`, writing the next number, journal entry and snapshot
  the way drizzle-kit does; `tests/drizzle.test.ts` runs the real drizzle-kit (through the repo's
  `packages/db/node_modules`) and checks the snapshot chain. The fixture ignores the empty
  `pnpm-lock.yaml` pnpm 11 writes before running a script in a folder with no lockfile.
- **Dependency choice.** `@types/node` is on the same range as the other packages (`^26.6.3`):
  taking the newest moved `@react-email/ui`'s peer resolution and duplicated `next` and `sharp`
  in the lockfile.
- **Older copies** don't have the command; the public doc says how to cherry-pick this PRD once
  by hand.
