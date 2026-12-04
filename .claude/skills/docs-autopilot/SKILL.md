---
name: docs-autopilot
description: Write and refresh the public docs (docs/public, served at /docs) until every feature, screen, setting, agent tool, API area and server setting has a doc and no doc has fallen behind its code. Each round asks `pnpm docs:coverage --next` for the work, writes or refreshes the doc with its covers and sources lines, runs the docs checks and opens a pull request with a changelog-style note. It stops when coverage is complete and nothing is stale, and never merges or deploys. Use when asked to "run the docs autopilot", "document everything", "close the docs gaps", "refresh the stale docs", "what isn't documented yet", for a docs round, or to catch the docs up after features land.
---

# Docs autopilot

Rounds that close the gaps between the product and its public docs. The report that drives the
rounds reads the code itself: the feature catalogue, the design manifest's screens, the
contracts' settings schemas, the agent tool registry, the OpenAPI tags and the server's
environment schema. Nobody keeps a list of what should be documented. A round picks the next
piece of work, documents it, proves the checks pass and opens a pull request. A person reviews
and merges.

Never merge, deploy, or publish anything. Never change a registry to make the numbers go up.

## Read first

- `docs/handbook/47-public-docs.md`: how docs get their dates, what `covers-*` and `sources`
  mean, what makes a doc stale, and the check's rules.
- [writing.md](writing.md): the docs' voice, a page's shape, sections and numbering, and what
  to check before calling a page done.
- `docs/handbook/` has a page for each part of the product. Read the area's page before you
  write about it.

## Start a run

1. Start on a fresh branch from the default branch, for example `docs/autopilot-2026-12-04`.
2. Run `pnpm install`, then `pnpm docs:coverage` and keep the counts: the pull request reports
   coverage before and after.
3. Agree the batch size: how many rounds go in one pull request. The default is one round per
   pull request. When the user asks to batch, keep committing rounds to the same branch and open
   the pull request after the batch, or at the stop.

## A round

### 1. Pick

Run `pnpm docs:coverage --next` (add `--json` to parse it). It answers with one piece of work,
in this order:

| Work | Means | Do |
| --- | --- | --- |
| `fix` | a doc declares a key its registry doesn't have, or a source glob that matches no file | correct the key to the registry's spelling, or remove it; repoint or remove the glob |
| `cover` (features) | a live feature no doc declares, which fails the check | declare it in its catalogue page's `covers-features`, and explain it there |
| `refresh` | the stalest doc: commits changed its sources after the doc's last commit | read each change (`git show <commit> -- <files>`) and update what it changed for readers |
| `declare` | a doc declares nothing | add its `covers-*` and `sources` lines |
| `cover` | the kind with the most items no doc covers, with the items | group the items by topic and document the largest group |
| `done` | coverage is complete and nothing is stale | stop (see the stop rule) |

**Refresh.** Stale means "check me", not "wrong". For each listed change:

- if it changes something the doc says, or adds something its readers now need (a new option,
  label, limit, step or sample), fix the doc;
- if it doesn't touch what the doc describes, the doc's `sources` are broader than the doc.
  Narrow them to the files whose changes would change the doc. A frontmatter edit clears the
  staleness without dating the doc for readers.

If neither is true, don't invent an edit. Report the doc in the pull request and stop.

**Cover.** The items come in a flat list. Group them by the code that defines them:
`git grep` the key, and look at the module and the screen it belongs to. Document the group
with the most items. Prefer adding a section to the doc whose subject already includes them
(its `sources` usually name the defining files). Start a new page only when no doc's subject
fits. One topic per round. If a topic would need more than one page, take its first page now.

### 2. Research

Document only what you've read in code or seen on screen, never from a key's name.

- Read the code that defines each item: the route, the screen's component, the settings schema
  and its form, the tool's description and input, the env var's schema comment and where it's
  read.
- Read the area's handbook page.
- Look at the screens. Run the app (`pnpm dev`), sign in as an admin and open each screen you
  describe. Copy labels as they appear on screen.
- Take limits, defaults and units from the code: a schema's `max`, a default, a constant.

### 3. Write

Follow [writing.md](writing.md). Then:

- Declare in `covers-*` only what the doc explains, not what it mentions in passing. A declared
  key counts as documented, so a doc that only names a key hides a real gap.
- Add `sources` globs for the files the doc describes, and no broader. A glob over a file that
  changes with every release makes the doc stale with every release.
- A clip where it helps: `::video{demo="<key>"}`, only for a key in `demos/published.json`.
  Recording (`pnpm demos:record`) and publishing (`pnpm demos:publish`, which writes to the live
  site's media library) are a person's call. Name the clip or screenshot the page wants under
  "Wanted" in the pull request instead.

### 4. Check

Run these after every round:

```bash
pnpm docs:history
```

```bash
pnpm docs:coverage --check
```

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/public-docs.test.ts tests/unit/docs-coverage.test.ts
```

- `pnpm docs:history` rewrites `apps/server/src/modules/docs/history.json`. The docs test fails
  without it.
- Run `pnpm docs:coverage --next` again. The work you picked must be gone. If it comes back, the
  round didn't do its job: fix it before going on.
- Run `pnpm docs:coverage --write-baseline` once coverage has risen, so the check holds the new
  counts.
- Open the page in the running app (`/docs/<slug>`). Check that headings, lists and tables
  render, that every `/docs/...` link opens a doc, and that a clip plays.

A round that changes code (a registry that reads the wrong thing, a broken label) needs the
repository's full gates (`pnpm verify` and the browser tests), not just these.

### 5. Commit

Commit by explicit paths, never `git add -A`:

- the docs;
- `history.json`;
- `coverage-baseline.json`;
- `CHANGELOG.md`.

The message is plain: what the docs now cover, for example "Docs cover the store's shipping
settings".

### 6. Pull request

At the end of the batch, push the branch and open the pull request. Its body has:

- **Documented**: one changelog-style line per round, for readers. For example: "The store's
  shipping settings: where to set rates and free shipping, and what buyers see at checkout."
- **Coverage** before and after, covered of total per kind, and the stale docs before and after.
- **Wanted**: clips or screenshots the pages would use, and items that need a person.
- **Checks**: what ran, and the results.

Add one `CHANGELOG.md` entry per pull request under today's date, in the repository's style,
for example "The docs now cover …".

Never merge it.

## Stop rule

Stop when `pnpm docs:coverage --next` says `done`. Coverage is then complete and nothing is
stale. Say so in one line with the final counts. If the autopilot runs on a loop, end the loop.

Stop early, and say why, when:

- the same work comes back after its round;
- a round's checks fail twice;
- a stale doc's changes neither change what it says nor can be left out of its `sources`;
- what's left needs a person: an item you can't see working without production keys, or one
  you think shouldn't be documented publicly. Don't hide such an item from the report: there's
  no exclusion list, by design.

Everything a registry lists is the buyer's to run, so it gets a doc. An internal-sounding server
setting still belongs in the doc about running the server.
