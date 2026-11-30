# PRD 81: Versions, preview links and scheduled publishing

## Goal

Framer keeps every published version with restore, and shares previews. We keep one draft and one
live copy.

## Locked decisions

- Every publish of a page, site part, style set or component stores a version (who, when, a
  summary of what changed); Admin and the editor list them with a visual diff and Restore (restores
  to the draft).
- Shareable preview links for a draft (signed, expiring, noindex) that non-admins can open.
- Schedule a page publish or unpublish for a time, through the job runner.
- Retention: the last 100 versions per page, older ones pruned weekly.

## Parts

Split 2026-11-30 so each ships on its own:

- **Part A: versions.** Every publish stores a version (who, when, what changed); Admin and the
  editor list them with a visual diff and Restore to the draft; the last 100 per page are kept,
  older ones pruned weekly.
- **Part B: preview links and scheduling.** Signed, expiring, noindex preview links for a draft,
  and scheduled publish or unpublish through the job runner.

### Part A, locked

- A version is stored by publishing and by installing the template, never by a draft save. It
  keeps the published copy (content, title, description, head code, share image, "Show in search
  engines", "Show in site search"), the address it had, who published it and when, numbered per
  page under the page's row lock. The header, footer and not-found page are versioned like any
  page.
- Styles and components (PRD 77 and 78) get versions when they ship: they have no tables yet.
  Translations aren't versioned in this part.
- Publishing a live page again with nothing changed stores nothing. A page live before history
  began gets version 1 from its live copy the next time it's published, so nothing published is
  lost; there is no backfill.
- What changed is worked out on the server, by block id, and kept with the version as counts
  plus changed settings; the summary line ("Changed 3 blocks, title") is built from that.
- The list returns summaries only; one version's content is its own request. Restore copies a
  version into the draft through the same update as the editor (conflict check and today's
  validation), never into the live copy and never the address, and is audited
  (`page.version_restored`). Undo is a normal draft save with the conflict check.
- Admin only, checked on the server. Agents get no version tools in this part: they never
  publish, and restoring is left to a person (see Open).
- The newest 100 versions per page are kept. The job runner prunes older ones once a week
  (claimed in `job_runs`, so it runs once across servers) and logs the count. Deleting a page
  deletes its versions.
- History opens over the editor and from Admin → Pages; which version, what it's compared with
  (the draft or live) and the width are in the URL. Both sides render as the canvas does, with
  changed blocks outlined by kind; no diff library.

## Acceptance criteria

- WHEN an admin restores an older version THEN the draft SHALL match it and publishing SHALL make
  it live.
- WHEN a preview link is opened signed out THEN the draft SHALL render until the link expires.

## Implementation Notes

### Part A: versions (built 2026-11-30)

Branch `autopilot/81a-versions`, migration `0055_page-versions` (`page_versions`: page, number,
address, snapshot, changes, publisher, time; unique per page and number; cascade on page delete).

**What was built**

- Every publish stores a version in the publish transaction (`recordVersion` in
  `modules/pages/versions.ts`); installing the template records each new page's first version.
  Server summaries: "First publish", "Live before history began", "Changed 1 block, added 1
  block, title", "Changed share image, site search", "Published again, no changes".
- `GET /api/admin/pages/{pageId}/versions` (summaries, `live`, `keep`), `GET
  …/versions/{versionId}` (with title, content and settings) and `POST …/versions/{versionId}/restore` (draft only,
  `baseUpdatedAt`, audited with the version id), with zod DTOs in
  `packages/contracts/src/page-versions.ts` and OpenAPI.
- History dialog (`features/admin/page-history.tsx`): versions grouped by day with relative time,
  who, the summary and a Live badge; arrow keys and prefetch of the next version; a version
  beside the draft or the live page at Desktop, Tablet or Phone width, both rendered as on the
  canvas in a lazy chunk with changed blocks outlined (added, removed, changed, moved); a list of
  changed settings (before and after) and blocks, each scrolling the previews to it. On phones,
  list then version, one preview at a time.
- Restore to draft is off when the draft already matches. In the editor it saves the canvas and
  settings first, then the restored draft replaces the canvas. The toast says "Restored to draft
  — publish to make it live" with Undo.
- Opens from a History button in the editor's top bar and from a History section (the latest
  three) in a page's inspector in Admin → Pages.
- Weekly pruning to the newest 100 per page through `job_runs` (`page-versions.prune`), checked
  hourly by the server, logged.
- Public docs: `/docs/page-history`.

**Decisions**

- No diff library: blocks are matched by id, with an LCS over each container's kept children for
  moves, about 150 lines in contracts that both the server summary and the dialog use. The JSON
  compare and the LCS (`sameTree`, `movedItems`) moved from the experiments module to
  `packages/contracts/src/tree-diff.ts`, so split tests and versions share them.
- The previews mount Craft's `Editor` with editing on (so every block is tied to its element and
  motion is off, as on the canvas), inside an inert, `zoom`-scaled frame; nothing is clickable.
- No confirm before restoring: it only changes the draft, and Undo is in the toast.
- History navigation turns off the router's view transition, so moving through versions with
  the keys doesn't crossfade the screen each time.

**Known limits**

- A page published straight from the template and later saved by the editor can show its page
  block as changed once: the editor fills in the page's default props when it saves.
- Blocks that show live data (plan prices, the changelog) show today's in both previews, not
  what they showed then.

**Open**

- An agent tool to list versions (`list_page_versions`) was left out: it needs a versions field on
  the agent tools' page service and its test fakes, and agents can't restore or publish anyway.
- Versions for translations, styles and components; part B (preview links and scheduling).
