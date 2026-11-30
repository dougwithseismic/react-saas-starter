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

### Part B, locked

Preview links:

- A link is `/preview/<token>`: 32 random bytes, base64url. Only the token's sha256 is stored
  (`page_preview_links`: page, token hash, expiry, who made it, when, when revoked; deleted with
  the page). The full link is shown once, when it's made, to copy; the list shows each live
  link's expiry, who made it and Revoke, never the address again.
- Expiry is 1, 7 (the default) or 30 days. At most 20 live links per page.
- Links are for pages with an address and the not-found page, not the header, footer or an
  overlay (they show inside every preview, or have no page of their own). The page's default
  language only; translations aren't previewed in this part.
- The link shows the draft as it is when it's opened, between the header's and footer's drafts,
  as the editor's canvas does. It shows the draft whatever password the page or its folder asks
  for: making the link is the admin's choice to share it.
- `preview` joins `appPaths` (robots.txt disallows it, no speed samples, the app shell) and
  `reservedPaths` (no page can take the address). The server answers `/preview/*` with the
  shell (`<meta name="robots" content="noindex">`), `Cache-Control: private, no-store` and
  `X-Robots-Tag: noindex, nofollow`; the browser renders the draft with the site's own blocks.
  It isn't server-rendered: the shell carries none of the site's custom code, so nothing the
  site's head code loads (analytics, chat) runs on a preview.
- `GET /api/preview/{token}` is public, rate limited like site search, and answers with the
  same `private, no-store` and `X-Robots-Tag`. A token never made is 404; a revoked or expired
  one is 410 with which it is; the page shows a friendly screen for each, never an error.
- On a preview: no analytics events (paused on `/preview/*`), no experiment assignment (each
  test shows its control), no audiences, no overlays, no cookie banner, no custom code. The
  Form block runs in its preview mode (nothing is sent or uploaded) and any other form's submit
  is stopped with a note, so nothing a reviewer does writes data.
- A small "Preview — not live" pill sits at the bottom left with when the link expires; it can
  be hidden. The title starts with "Preview:".
- Admin routes check the role on the server: viewers can list links but not make or revoke
  them. Making and revoking are audited (`page.preview_link_created`,
  `page.preview_link_revoked`); the token is never recorded.

Scheduling:

- `page_schedules`: page, action (`publish` or `unpublish`), time (UTC), who scheduled it, when,
  and a failure (time and reason); one of each action per page, so scheduling again moves it.
  Deleted with the page. The browser sends the time from a local date and time field and shows
  it back in the browser's zone.
- A time must be at least a minute ahead and within a year. An unpublish of a page that isn't
  live needs a publish scheduled before it.
- The server checks every minute. Each due schedule, oldest first, is claimed with `for update
  skip locked` in a transaction held until it's done, so one server runs it however many check;
  it publishes through `pages.publish` (the button's own function: a version is stored, the
  checks run) or unpublishes through `pages.unpublish`, records `page.published` or
  `page.unpublished` in the audit log as the admin who scheduled it (with `scheduled: true`),
  clears the rendered pages, then deletes the schedule. It publishes the draft as it is then,
  and the dialog says so. An unpublish of a page that's no longer live just clears.
- If the person who scheduled it is no longer an admin, or the publish is refused (a case study
  not approved, an overlay's page gone), the schedule is kept as failed with the reason, logged
  and not retried; the editor and Admin → Pages show it with Try again (schedule again) and
  Dismiss. Any other error (the database) leaves it to the next minute.
- Scheduling and cancelling are audited (`page.schedule_set`, `page.schedule_cancelled`).
  Viewers see schedules but can't change them.
- Admin → Pages lists "Publishes 3 Dec, 09:00", "Unpublishes …" or "Schedule failed" by the
  page's status (`PageSummary.schedule`, filled by the list only).

Where: the editor's Publish button gets a menu (Schedule publish, Schedule unpublish, Share
preview), and a chip by it shows what's scheduled; Admin → Pages shows a page's schedule and
live links in its inspector, with the same dialogs. Agents get no new tools.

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

### Part B: preview links and scheduling (built 2026-11-30)

Branch `autopilot/81b-preview-links`, migration `0058_preview-links-schedules`
(`page_preview_links`: page, token hash (unique), expiry, maker, time, revoked; `page_schedules`:
page, action, time, scheduler, time set, failure, attempts; unique per page and action; both
cascade on page delete, makers set null).

**What was built**

- Preview links as locked: `GET /api/preview/{token}` (public, rate limited, `private,
  no-store`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer` on every answer)
  and `GET`/`POST`/`DELETE /api/admin/pages/{pageId}/preview-links[/{linkId}]`, with zod DTOs in
  `packages/contracts/src/page-preview.ts` and OpenAPI. The `/preview/*` shell carries the same
  headers, and so does Caddy for `/preview` and `/preview/*` (`deploy/Caddyfile`), errors and a
  server that's down included. The headers middleware runs before the rate limit, so a 429 has
  them too. The request log writes `/preview/:token` (and `/api/preview/:token`), never the
  token.
- The seo layer answers `/preview/*` before redirects and uploaded files, so no redirect or file
  an admin adds can send a token to another address.
- The preview screen (`features/site/preview.tsx`, lazy): header, page and footer drafts with
  the site's blocks; the "Preview — not live" pill with the expiry, foldable; "Preview:" title;
  robots and referrer meta; a screen each for expired, revoked and unknown links. Analytics
  paused, no goals, every test on control, no overlays, banner or custom code; the Form block in
  preview mode and other forms held with a toast.
- Share dialog from the Publish menu and the inspector: 1/7/30 days, saves first, copies the
  new link and shows it once, lists live links ("Expires in 6 days", who, "New") with Revoke,
  counts toward 20, read only for viewers.
- Scheduling as locked: `GET`/`PUT /api/admin/pages/{pageId}/schedule`, `DELETE
  …/schedule/{action}`; the runner every minute in `index.ts`; the dialog with quick times, a
  local date and time field, the zone, "in N hours" and the same `scheduleProblem` check as the
  server; a chip by Publish ("Publishes 1 Dec, 09:00", red when it failed, a read-only badge for
  viewers); the inspector's Schedule section with Change/Cancel or Try again/Dismiss; a badge in
  the pages list.
- The runner claims a schedule and its page with `for update of page_schedules, pages skip
  locked`, so a page being saved or deleted is skipped that minute, never waited on. Each
  schedule runs in its own transaction: one that hits an error is logged (page id and action),
  left out for the rest of the check and counted in `attempts`; after `errorAttempts` (3) in a
  row it's kept as failed ("It hit an error on the server 3 times in a row"). Scheduling again
  resets the count. The listeners (clearing the rendered pages) run in a `finally`, so a check
  that ends early still clears what it changed.
- A schedule set by an admin who has since been banned (`banned`, `banExpires` in the future)
  fails like one whose role is gone. A banned admin's preview links answer 410 revoked while the
  ban lasts (checked when a link is opened; the list still shows them live).
- Publishing or unpublishing by hand (the button, Admin → Pages, bulk) deletes the page's
  schedule of the same kind, pending or failed, in the same transaction, and the audit entry
  (`page.published`, `page.unpublished`, `page.bulk_changed`) lists it under
  `schedulesCleared`. A route adds audit details through the `auditDetails` context variable.
  The dialog says "Publishing by hand before then cancels it."
- Cancelling when there's nothing to cancel (it just ran) is a 404, so `page.schedule_cancelled`
  is never recorded for nothing.
- The hourly page-history prune also deletes preview links that closed (expired or revoked) over
  30 days ago (`previewLinkLimits.keepClosedDays`).
- The Book a call block holds bookings on a preview with a toast, as forms are held.
- Public docs: `/docs/preview-links-and-scheduling`.

**Decisions**

- The token is the secret, so it's random and hashed rather than signed: revoking is a row
  update and there's no key to rotate. The address is never shown again; lose it, make another.
- The preview isn't server-rendered. The browser renders the draft so no custom code, consent
  or overlay logic is involved, and `preview` is an app path, so speed samples skip it.
- A scheduled publish runs inside the claiming transaction (`pages.publish` and `unpublish`
  take `within`, a savepoint), so a refused publish leaves nothing half done and the row lock
  covers the whole run.
- A failure is kept rather than retried: a refusal (role gone, a ban, a check failing) won't fix
  itself, and a silent retry every minute would hide it. Other errors (the database, a bug) are
  retried, but only `errorAttempts` (3) times: the count is stored, so it holds across servers
  and restarts, and a schedule that keeps failing shows as failed instead of being retried
  forever.
- A manual publish clears a scheduled one rather than leaving it: Monday's scheduled publish
  would otherwise put the weekend's edits live after Friday's publish by hand.
- The publish split button and chip replace the old Publish button only for the page itself;
  translations keep the plain button (they're not previewed or scheduled in this part).
- `scheduleWhen` builds "3 Dec, 09:00" by hand: WebKit and Chromium format the same options
  differently ("3 Dec at 09:00").

**UX pass**

- The schedule badge was clipped in the inspector's Status row; the status now wraps.
- A schedule's date was cut off by its "in 22 hours"; the relative time now wraps under it.
- Icons in status badges sat against their text; they have a gap now.
- On a phone the split Publish button pushed the editor's top bar over: a "changed elsewhere"
  Reload sat on top of History. The title is hidden on phones, so the controls now take its room
  and the start's (`max-md:grid-cols-[auto_0_1fr]` on the editor's `TopBar`).
- The menu by Publish is labelled "Schedule or share", not "More ways to publish", so "Publish"
  names one button (for voice control, and for tests that look it up by name).

**Open**

- Pages already at `/preview` or `/preview/...` in a live database can no longer be reached by
  that address, and redirects from there no longer apply: check before deploying (`select slug
  from pages where slug = 'preview' or slug like 'preview/%'` and `select from_path from
  site_redirects where from_path = '/preview' or from_path like '/preview/%'`) and move them.
- Every server runs the minute check; the row lock makes each schedule run once.
- Preview links for translations; scheduling translations; an agent tool for either.

### Production (part B)

Live 2026-11-30 as 59ac208 (PR #88, migration 0058; production has 59 migrations). Checked as the
demo viewer: `/preview/<token>` answers `Cache-Control: private, no-store`, `X-Robots-Tag: noindex,
nofollow` and `Referrer-Policy: no-referrer`; an unknown token shows "This preview link doesn't
work" and `/api/preview/<token>` answers 404 `PREVIEW_NOT_FOUND`; the viewer reads a page's links
(none yet, limit 20) and schedule (none) and gets 403 creating either. No server errors since the
deploy. Before deploying, production had no pages at `/preview` and no `/preview` redirects.
