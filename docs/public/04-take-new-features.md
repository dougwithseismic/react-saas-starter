---
title: Take new features from the starter
summary: Your copy is yours, and nothing changes it behind your back. When the starter ships a feature you want, bring that one across with git or ask your agent to, and leave the rest.
section: Get started
sources: package.json, packages/db/package.json, apps/server/src/app/**
---

A copy made from the template has no tie to the starter. Nobody can push an update into it,
take a feature away or change what it costs to run. You decide what goes in, and when.

The starter keeps shipping. Each change lands on its `main` branch as one commit, named for
what it does and ending in its pull request number, such as `(#175)`. Bigger features ship in
parts, and each part's commit names its PRD, such as "PRD 113, part A2". The
[changelog](/changelog) lists every change in plain words, with its PRD number.

## Add the starter as a remote

Run this once in your copy:

```bash
git remote add starter https://github.com/dougwithseismic/react-saas-starter.git
```

Then fetch whenever you want to see what's new:

```bash
git fetch starter
```

## Find the feature

Search the starter's history by the PRD number from the changelog:

```bash
git log starter/main --oneline --reverse --grep "PRD 99"
```

Pick the commits that end in a pull request number. Commits starting `docs:` only update the
starter's own plan, so you don't need them.

## Bring it across

Cherry-pick the feature's commits, oldest first:

```bash
git cherry-pick <commit>
```

This works on a copy made from the template even though the two histories aren't related,
because a cherry-pick applies the change itself. Then install, migrate and check:

```bash
pnpm install
```

```bash
pnpm db:migrate
```

```bash
pnpm verify
```

## If it conflicts

- **Your own code** in `apps/server/src/app/` (your hooks and guards) rarely conflicts, because
  the starter doesn't edit it.
- **Migrations.** If you've added migrations of your own, the starter's next one may take the
  same number. Keep your side of `packages/db/drizzle/meta/`, delete the starter's new SQL file
  and its snapshot, and run `pnpm db:generate` to write a fresh migration from the combined
  schema. Then compare it with the starter's SQL and copy across any hand-written lines, such
  as a lock timeout.
- **Pages and copy you've changed** in the site template only matter for new installs. Your
  live site's pages are in your database, so a cherry-pick never overwrites them.

## Or ask your agent

Claude Code, or any agent with a terminal, can do all of this. For example:

> Bring the starter's courses feature (PRD 99) into this project. Fetch the `starter` remote,
> cherry-pick its commits in order, resolve conflicts in favour of my changes, regenerate any
> clashing migration, and run `pnpm verify`.

The starter's handbook in `docs/handbook/` explains how each part works, so the agent can read
up on a feature before it brings it across.
