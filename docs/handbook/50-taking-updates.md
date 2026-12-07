---
title: Taking features from the starter
summary: pnpm starter:take lists what the starter has shipped since a copy started, by PRD, and brings one PRD across onto a new branch, in upstream's order, with its migrations regenerated after the copy's own, then installs and runs pnpm verify. It stops on a conflict with --continue and --abort, records what was taken in .starter/taken.json, and never pushes.
area: Operate
order: 50
---

## What it does

A buyer's copy of the starter has its own changes: a brand, its own tables, its own pages. When
the starter ships a feature they want, they want that one feature, not a merge of everything.
`pnpm starter:take` does that from the copy's root:

- `pnpm starter:take` lists what's new upstream since the copy started, grouped by PRD, oldest
  first, with each PRD's title, its commits, which ones carry migrations, and what's already
  taken. Changes that aren't part of a PRD follow, by pull request.
- `pnpm starter:take 129` brings PRD 129 across: every commit of it, in upstream's order, onto a
  new branch `take/129-verified-reviews` cut from the current one. `'#277'` takes one pull
  request, and a commit id takes that commit.
- `--dry-run` shows the branch it would make, each commit with the files it changes, which
  migrations it would regenerate and what it leaves out, and changes nothing.
- On a conflict it stops and says what to do: resolve, `git add`, then
  `pnpm starter:take --continue`; or `pnpm starter:take --abort` to throw the take away and go
  back to the branch it started from.

It refuses to start on a dirty working tree (untracked files included) or while a merge,
cherry-pick or rebase is in progress. The current branch never moves. Nothing is pushed or
merged: the buyer looks the branch over and merges it themselves.

## How it works

**Upstream.** The starter is a git remote, `upstream` by default (`--upstream <remote|url>`
picks another). With none, it offers to add
`https://github.com/dougwithseismic/react-saas-starter.git` as `upstream` (asking in a terminal,
or with `--yes`), and otherwise prints the `git remote add` line. It fetches the remote's `main`
first (`--no-fetch` skips that, `--upstream-branch` picks another branch).

**What's new.** Upstream's `main` is read along its first parents, so each commit there is one
change: a squash-merged pull request, or a merge read as its whole diff. A subject's
`PRD 129` (or `PRD-129`) names the PRD and its closing `(#272)` the pull request. Subjects
starting `docs:` are the starter's planning notes and are never listed or taken. A PRD's title
comes from upstream's `docs/prds/<nn>-*.md`, then its changelog heading, then the commit subject.

**Where the copy started.** The base is, in order: `--base <commit>`; the last upstream commit
the copy's history shares (a clone or a fork); the base recorded in `.starter/taken.json`; the
upstream commit whose files are exactly the copy's first commit (GitHub's "Use this template"
makes an unrelated history with the same files). If none fits it stops and suggests the upstream
commit nearest the copy's first commit by date, to pass as `--base`.

**Already taken.** A change is taken if `.starter/taken.json` lists it or a commit in the copy
says `(cherry picked from commit <sha>)`, and already in the copy if a commit there has the same
patch (`git patch-id --stable`), which catches a cherry-pick made by hand. Both are marked in the
list and skipped by a take.

**A take.** Code, docs and tests come across as upstream wrote them. Some files never do:

| Left out | Why |
| --- | --- |
| `packages/db/drizzle/**` | Migrations are regenerated (below). |
| `apps/server/src/modules/docs/history.json` | Regenerated with `pnpm docs:history` at the end. |
| `CHANGELOG.md`, `docs/BACKLOG.md`, `docs/DECISIONS.md`, `docs/MARKET.md`, `docs/market/`, `docs/research/`, `docs/parity/`, `docs/prds/`, `.starter/` | Upstream's own records. |

For each commit it builds the commit without those files (a temporary index and
`git commit-tree`, so the working tree isn't touched), then `git cherry-pick --no-commit` it and
commits with upstream's author, date and message plus `(cherry picked from commit <sha>)`. Hooks
are skipped for these commits; `pnpm verify` runs at the end instead. If `pnpm-lock.yaml` is the
only conflict it's rewritten with `pnpm install --lockfile-only`.

**Migrations.** When a commit adds upstream migrations, after the commit's code (and so its
schema change) is applied, it runs `pnpm db:generate --name <upstream's migration name>`, so
drizzle-kit writes the copy's next number, journal entry and snapshot, chained after the copy's
own migrations, and the commit carries it. Upstream's hand-written SQL (statements in its migration that drizzle-kit didn't
generate, such as a backfill or a lock timeout) is put after the generated statement it followed
upstream, under `-- starter:take: written by hand upstream in <tag>`. A migration upstream wrote
wholly by hand (its snapshot unchanged) is made with `--custom` and its statements copied in. It
stops for review, like a conflict, when the generated SQL has statements upstream's lacks
alongside hand-written ones, or when a migration that changes the schema generates nothing.
`DATABASE_URL` is set to a placeholder for generation when it isn't set; generating never
connects.

**The end.** If a `package.json`, `pnpm-workspace.yaml` or the lockfile changed it runs
`pnpm install`. It runs
`pnpm docs:history` when that script exists, writes `.starter/taken.json` (upstream's URL, the
base, and each taken commit with its PRD, pull request, subject, date and migrations), and
commits them as "Record taking PRD nn from upstream". Then it runs `pnpm verify` (unless
`--no-verify`) and reports the result with the commits, migrations, statements to review and how
to merge the branch.

**State.** A take in progress is kept in `.git/starter-take.json`: the original branch and
commit, the changes and the step. `--continue` checks every conflict is resolved (no unmerged
files, no conflict markers), carries on, and accepts a commit made by hand for the stopped
change. `--abort` resets the take branch, switches back to the original branch and deletes the
take branch.

## Where it lives

| Path | What it holds |
| --- | --- |
| `packages/starter-take/src/cli.ts` | The entry point `pnpm starter:take` runs, with the real pnpm tasks. |
| `packages/starter-take/src/main.ts` | Options, finding upstream, the list, the dry run and starting a take. |
| `packages/starter-take/src/take.ts` | Applying each change, conflicts, `--continue`, `--abort` and the end of a take. |
| `packages/starter-take/src/upstream.ts` | Reading upstream: changes, PRDs, titles, the base, and what's taken or present. |
| `packages/starter-take/src/migrations.ts` | Regenerating migrations and placing hand-written SQL. |
| `packages/starter-take/src/paths.ts` | The files left out of every take, and dependency files. |
| `packages/starter-take/src/record.ts` | `.starter/taken.json` and the take's state. |
| `packages/starter-take/src/tasks.ts` | The pnpm commands: `db:generate`, `install`, a script, `verify`. |
| `packages/starter-take/tests/` | Fixture repositories in a temp folder and the tests that take from them. |

## Change it

### Leave another file out of every take

1. Add its path or folder to `upstreamRecords` in `src/paths.ts` (or to `regenerated` with the
   root script that rebuilds it).
2. Add a case to `tests/units.test.ts` and run the tests below.

### Change how migrations are regenerated

1. Edit `regenerateMigrations` in `src/migrations.ts`; `mergeHandWritten` places hand-written
   statements.
2. Keep the stub in `tests/fixture.ts` writing what drizzle-kit writes, and run
   `tests/drizzle.test.ts`, which uses the real drizzle-kit.

## Rules

- It never pushes, merges or moves the branch it started from.
- It never takes upstream's own records or its migration files as they are: migrations are
  always regenerated in the copy, after the copy's own.
- Planning commits (`docs:`) are never taken.
- Tests never touch the network or the machine's git configuration: they build fixture
  repositories in a temp folder with `GIT_CONFIG_GLOBAL=/dev/null`.

## Check it

```bash
pnpm --filter @repo/starter-take test
```

```bash
pnpm --filter @repo/starter-take check-types
```

To see a real listing in this repo, pick a base some way back:

```bash
pnpm starter:take --upstream origin --base origin/main~30
```
