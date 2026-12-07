---
title: Take new features from the starter
summary: Your copy is yours, and nothing changes it behind your back. When the starter ships a feature you want, pnpm starter:take brings that one across onto a new branch, with its migrations renumbered after yours, and leaves the rest.
section: Get started
sources: package.json, packages/db/package.json, apps/server/src/app/**, packages/starter-take/**
---

A copy made from the template has no tie to the starter. Nobody can push an update into it,
take a feature away or change what it costs to run. You decide what goes in, and when.

The starter keeps shipping. Each change lands on its `main` branch as one commit, named for
what it does and ending in its pull request number, such as `(#175)`. Bigger features ship in
parts, and each part's commit names its PRD, such as "PRD 113, part A2". The
[changelog](/changelog) lists every change in plain words, with its PRD number.

## See what's new

From your copy's root:

```bash
pnpm starter:take
```

The first time, it offers to add the starter as a git remote named `upstream`. Then it lists
everything the starter has shipped since your copy started, grouped by PRD and oldest first,
with each PRD's title, which ones change the database, and what you've already taken. Fixes
that aren't part of a PRD follow, by pull request.

A copy made before 7 December 2026 doesn't have the command yet. Bring it across once by hand:

```bash
git remote add upstream https://github.com/dougwithseismic/react-saas-starter.git
git fetch upstream
git log upstream/main --oneline --grep "PRD 136"
```

Cherry-pick that commit with `git cherry-pick <commit>`. If the changelog or the lockfile
conflicts, keep your own side of it, then run `pnpm install`.

## Look before you take

```bash
pnpm starter:take 99 --dry-run
```

This shows the branch it would make, each commit with the files it changes, and the migrations
it would write. It changes nothing.

## Take one feature

Commit or put aside your own changes first: it won't start with uncommitted work. Then:

```bash
pnpm starter:take 99
```

It makes a new branch, such as `take/99-courses`, from the branch you're on, and brings the
feature's commits across in the order the starter made them. Along the way:

- **Migrations** are written again in your copy with `pnpm db:generate`, so the starter's next
  migration comes after your own instead of clashing with it. SQL the starter wrote by hand, such
  as a backfill, is copied in and marked so you can review it.
- **The starter's own records**, such as its changelog and backlog, stay out of your copy.
- **New packages** are installed with `pnpm install`.

Then it runs `pnpm verify` and tells you whether it passed. It never pushes or merges: look the
branch over, apply the migrations with `pnpm db:migrate`, and merge it when you're happy.

A single fix outside a PRD is taken by its pull request number, such as
`pnpm starter:take '#277'`.

## If it conflicts

When a commit clashes with your own changes, it stops and names the files. Resolve them, keeping
your changes where they matter, then:

```bash
git add <the files>
```

```bash
pnpm starter:take --continue
```

Or give up on it and go back to your branch as it was:

```bash
pnpm starter:take --abort
```

Your own code in `apps/server/src/app/` (your hooks and guards) rarely conflicts, because the
starter doesn't edit it. Pages and copy you've changed in the site template only matter for new
installs: your live site's pages are in your database, so a take never overwrites them.

## What it remembers

Each take is recorded in `.starter/taken.json` in your copy, so the list marks it as taken and a
second take skips it. A commit you cherry-picked by hand is recognised too.

## Or ask your agent

Claude Code, or any agent with a terminal, can run it for you. For example:

> Bring the starter's courses feature (PRD 99) into this project with `pnpm starter:take 99`.
> Resolve any conflicts in favour of my changes, review the hand-written SQL it marks, and tell
> me what `pnpm verify` says.

The starter's handbook in `docs/handbook/` explains how each part works, so the agent can read
up on a feature before it brings it across.
