---
title: Site editor and pages
summary: How the marketing site's pages are stored, built from blocks in a Craft.js editor, edited in place, published without a deploy, and put behind a coming soon or maintenance page.
area: Product
order: 23
---

## What it does

The starter ships a full marketing site: home, about, features with a page for every feature, the
demos, pricing, guides, a blog, a changelog, contact, terms, privacy and a not-found page. Every word, link and image on it
can be changed in the browser by an admin and published without a deploy.

Admins can:

- install the site template in one click (Admin → Pages → Install site template);
- create a new page, blank or from a saved template, build it from layers and blocks and publish
  it at its own address;
- put a password on a page or a whole folder of pages;
- edit a page in the full-window editor, or in place on the live page;
- keep working on a draft while visitors see the last published version;
- look back through every publish of a page, compare one with the draft or the live page, and
  restore it into the draft;
- compare the draft with the live page, or any two versions, drawn live side by side, as a
  slider or as an overlay that blacks out what didn't change (Compare, in the editor's top bar
  and in History; see [Design workspace](design-workspace));
- share a page's draft with a link anyone can open without signing in, for a day, a week or
  a month, and revoke it;
- schedule a page to publish or unpublish at a time, which runs even when nobody's signed in;
- translate a page into the site's other languages and publish each one at `/<lang>/…`;
- pin comments on a page in the editor, mention another admin to email them, and see who else
  has the page open, with a calm warning when someone else is editing it.
- put the whole site behind a coming soon page with a waitlist and a countdown to a launch time,
  or a maintenance page with a back-by time, while they and anyone with a preview link still see
  the real site (Admin → Site settings → Site status).
- design how every product and every category looks, once, on the store's Product and Category
  pages, and put product cards, grids and category lists on any page (see [Store](store)).
- set the site's colours, text styles, link styles and fonts once, in the editor's Styles tab,
  and publish them to every page at once: a Google font is copied into the media library, so
  visitors never load anything from Google, and dark mode can follow each visitor's setting.
- hide a section, or change its spacing, on tablets or phones only.
- make any layer a reusable component with variants and props, place it on any page, and edit
  it once to change every copy when it's published (see "Reusable components" below).

Published pages are served as finished HTML with their head tags and structured data, and listed
in the sitemap and llms files; see [Search engines and assistants](seo-and-crawlers). A page's
title and description set its `<title>`, meta description and share card.

**The newsletter's pages (PRD 100).** `/newsletter` and `/newsletter/<slug>` are system
pages, like the store's: Newsletter archive (`newsletter/archive`) and Newsletter post
(`newsletter/post`), designed once in the editor with the newsletter's blocks (the post's
header, body with its paywall break, and the archive's list with topic filters, search and
signup). Admin → Newsletter adds them from the template, the pages list badges them System, and
they can't be deleted. The paid part of a post is sealed on the server like a Locked block. See
[Newsletter](newsletter).

**Members' home (PRD 101).** Members' home (`account/members-home`) is a system page too, at the
address Site settings → Members' home gives it (`/home` by default), designed once with the
editor's Members' home blocks and rendered on the server for each signed-in member, never cached
or indexed. Its slug sits under `account/`, which no page could ever take, so it never takes over
one of the site's own pages. It takes its address only once it's published; until then the
address shows what it did before. The pages list badges it Members and it can't be deleted.
Install site template or the site patch adds it to a site installed before PRD 101. See
[Members' home](members-home).

**The community's page (PRD 102).** Every address under the community's base (`/community`
until Site settings → Community moves it) shows one system page, Community (`community/home`),
designed in the editor with the Community block's heading and intro. The pages API asks the
community hook even for an address a page could have, since the base can be moved to one (after
members' home, which is asked first). Site settings refuses a base that a page has, or has pages
under, and the pages service refuses to make, rename or move a page to the base or under it
("/talk is the community's address…"), duplicates included. The page response carries the base
and what the address shows, never posts: the block reads those in the browser with the member's
session. The pages list badges it Community, and it can't be deleted. The site patch adds it to
a site installed before template point 40. See [Community](community).

## How it works

**Storage.** One `pages` table (`packages/db/src/schema/pages.ts`, migration
`0005_pages.sql`). Each row has a unique `slug`, a `title`, a `description`, and two copies of
the page:

| Column | What it holds |
| --- | --- |
| `content` | The draft: Craft.js's serialized node tree. Every save writes here. |
| `published` | `{ title, description, content }` copied from the draft on publish, plus `headCode`, `shareImage` and `noindex` when set (PRD 80). Visitors only ever get this. `null` means unpublished. |
| `head_code`, `share_image`, `noindex` | The page's own head code, share image and "Show in search engines" off (PRD 80): drafts, edited in the page's settings and published with it. |
| `password_hash` | The page's password (PRD 80, part C), hashed with Better Auth's scrypt (`better-auth/crypto`). Not a draft: set or removed at once through `PUT /api/admin/pages/{id}/password`, which doesn't move `updatedAt`. The DTO's `passwordProtected` puts "Password" in the pages list. |
| `publishedAt`, `updatedAt` | `updatedAt` moves on draft edits only. `hasUnpublishedChanges` is true when nothing is published, or when `updatedAt` is later than `publishedAt` and the draft (title, description, content and the settings that publish with it) no longer matches the published copy, so a save that changes nothing leaves the page reading as published (`draftState` in `pages/service.ts`; translations and overlays use the same rule). A layer's lock and its Layers name (`custom.locked`, `custom.displayName`) save and publish but are left out of that comparison (`withoutEditorKeys` in `packages/contracts/src/pages.ts`), as visitors see neither. |
| `agent_drafted_at` | Set when `draft_article` (PRD 59) made the page; cleared by a person's save or by publishing. The DTO's `draftedByAgent` puts "Drafted by an agent" in the pages list and the editor's top bar. |
| `imported_from` | The old site's URL when `import_page` (PRD 66) made the page; kept for good. The DTO's `importedFrom` puts "Imported" in the pages list and the editor's top bar (in place of "Drafted by an agent"), a details section with the one-step redirect, and the editor's list of images on other sites (the old host or its CDN). |

**Drafts and publishing** (`apps/server/src/modules/pages/service.ts`). `update` writes the
draft. `publish` copies the draft into `published`. `unpublish` sets `published` to `null`.
Later draft edits stay hidden until the next publish. The admin list shows Draft, Published, and
Edited (published with unpublished changes).

**Versions (PRD 81, part A)** (`modules/pages/versions.ts`, table `page_versions`, migration
`0055_page-versions.sql`). Every publish stores a version: the published copy (content, title,
description, head code, share image and the two search settings), the address it had, who
published it and when, numbered per page. `publish` locks the page row, copies the draft and calls
`recordVersion` in the same transaction, so numbers never clash; installing the template records
each new page's first version. The header, footer and not-found page are versioned like any
page. Translations aren't, and styles have no versions yet; reusable components keep their own
(see "Reusable components" below).

- A page that was live before history began gets version 1 from its live copy (by nobody, at its
  last publish) the next time it's published, so the old copy can always be restored. Publishing a
  live page again with nothing changed stores nothing; publishing after an unpublish always does.
- What changed is worked out on the server when the version is stored (`pageVersionDiff` and
  `versionChanges` in `packages/contracts/src/page-versions.ts`) and kept as counts plus the
  fields that changed; `versionSummary` turns them into "Changed 3 blocks, title". Blocks are
  matched by id: changed means its type, props, layer name or hidden flag differ (key order
  ignored, `sameTree`); moved means a new parent or a new place among the siblings both sides
  keep (`movedItems`, both in `packages/contracts/src/tree-diff.ts`, shared with split tests); a
  block inside an added or removed one isn't counted again.
- Routes (`version-routes.ts`, all `requireAdmin`): `GET /api/admin/pages/{pageId}/versions`
  lists summaries only (no title or content), newest first, with `live` on the one visitors see
  and `keep`; `GET …/versions/{versionId}` returns one version with its title, content and
  settings (which one is live comes from the list); `POST
  …/versions/{versionId}/restore` (audited as `page.version_restored`, with the version id)
  writes the version into the draft through `pages.update`, so it takes `baseUpdatedAt` (409
  CONFLICT when the draft changed since) and today's checks (409 with the reason when the old
  copy no longer passes). It never touches the live copy or the address.
- A restore takes the version's library files through the media library (PRD 131; see
  [Media library](media), "History, and restoring a version"), inside the save's own
  transaction: `pages.update` takes `inside`, with `first` run before the page is locked and
  `last` once the draft is written. A file replaced everywhere since the version was
  published becomes the file its uses went to, a file the saved draft uses comes out of the
  bin, and the answer carries `media` beside the page (`restoredPageSchema`: `replaced`,
  `unbinned`, and `missing`, the addresses of files deleted since, read from the draft as
  saved). A missing file doesn't stop the restore; `features/media/restored.ts` says it in
  a notice of its own, and the audit entry has the counts. The kept version is never
  rewritten. `GET …/versions/{versionId}` answers `replacedSince`, and the history's list
  of changes says when the version names a file replaced since: its preview shows the file
  as it was, and a restore keeps the replacement.
- Retention: the newest 100 per page (`pageVersionLimits.keep`). `prunePageVersions` claims
  `page-versions.prune` in `job_runs` once a week (the server checks hourly) in the same
  transaction as the delete, so a failed run gives the week back and the next check retries; it
  logs how many it deleted. Deleting a page deletes its versions (cascade).
- History (`features/admin/page-history.tsx`, `PageHistoryDialog`) opens from the editor's top
  bar (not for a variant or translation) and from a page's inspector in Admin → Pages
  (`PageHistorySection`, the latest three). Its state is in the URL (`pageHistorySearch`:
  `history`, `version`, `against=live`, `device=tablet|phone`). The list groups versions by day;
  arrow keys move through it and the next version's content is prefetched. The previews
  (`page-history-preview.tsx`, a lazy chunk) render both sides as the canvas does, inert, scaled
  to fit at the editor's widths (`features/editor/viewports.ts`: 1440, 810 or 390) in one
  scroller, and tag each block's element (`data-version-node`, `data-version-change`);
  `styles.css` outlines changes (added green, removed red, changed amber, moved dashed blue). A
  copy with a block this build no longer has says so in its pane (an error boundary) instead of
  breaking the page, and a side that fails to load shows the error with Try again. The changes list beside them (a popover on narrower
  screens) shows each changed setting before and after and each changed block; clicking one
  scrolls to it. Restore is off when the draft already matches; in the editor it saves the canvas
  and settings first and puts the restored draft on the canvas. Its toast offers Undo, which
  saves the canvas too, then the previous draft back with the restored draft's `updatedAt`, so
  it's refused if the draft changed again (edits made since are kept, never raced). **Compare**
  beside the width control opens the selected version against what it's compared with in the
  compare view (PRD 110), drawn live at the same width, with a slider and a Difference overlay.

**Preview links (PRD 81, part B)** (`modules/pages/preview-links.ts`, table
`page_preview_links`, migration `0058_preview-links-schedules.sql`). A link is
`/preview/<token>`: 32 random bytes, base64url (`previewTokenSchema`). Only the token's sha256
is stored (`previewTokenHash`), so the address is sent once, in the answer that makes it, and
never listed or audited.

- Expiry is 1, 7 (the default) or 30 days; at most 20 live links per page
  (`previewLinkLimits`). Links are for any page but the header, footer and overlays
  (`isPreviewablePage`), in the default language only.
- `open(token)` returns the page's draft between the header's and footer's drafts
  (`pagePreviewSchema`, each with `noindex`), whatever password the page or its folder asks
  for: making the link is the admin's choice to share it. A malformed or unknown token is 404
  `PREVIEW_NOT_FOUND`; a revoked one 410 `PREVIEW_REVOKED`, as is one whose maker is banned
  while the ban lasts (checked on open; the list still shows it live); an expired one 410
  `PREVIEW_EXPIRED`.
- `prunePreviewLinks` deletes links that closed (expired or revoked) over 30 days ago
  (`previewLinkLimits.keepClosedDays`); `index.ts` runs it with the hourly page-history prune.
- Routes (`preview-routes.ts`): `GET /api/preview/{token}` is public and rate limited like site
  search (`publicLimit`), and every answer, errors and 429s too, carries `previewHeaders`
  (`Cache-Control: private, no-store`, `X-Robots-Tag: noindex, nofollow`,
  `Referrer-Policy: no-referrer`): their middleware is registered before the rate limit. The
  request log writes the path as `/preview/:token` (`loggedPath` in
  `middleware/request-log.ts`). `GET`, `POST` and `DELETE
  /api/admin/pages/{pageId}/preview-links[/{linkId}]` go through `requireAdmin`; viewers can
  list but not make or revoke. Making and revoking are audited (`page.preview_link_created`
  with the link id and expiry, `page.preview_link_revoked`). Revoking twice is a no-op.
- `preview` is in `reservedPaths` and `appPaths`, so robots.txt disallows it, no page can take
  it and no speed samples are taken. The server answers `/preview/*` with the plain app shell
  plus `previewHeaders` (`seo/routes.ts`, before redirects and uploaded files, so neither can
  take a token elsewhere); nothing the site's head code loads runs there. Caddy sets the same
  headers on `/preview/*` (see the SEO handbook page).
- The browser (`features/site/preview.tsx`, a lazy chunk; `preview-query.ts` holds
  `previewOptions` and `previewHead`) renders the drafts with the site's blocks inside an empty
  `ExperimentContext` (every test shows its control), with `SiteContext.preview` set. Root
  pauses analytics on `/preview/*`, the experiments runtime sends no goals there, and no
  overlays, consent banner or custom code load. The Form block runs in its preview mode; any
  other form's submit is stopped (`onSubmitCapture`, unless inside `[data-preview-safe]`) with a
  toast, and so is a Book a call block's booking (its calendar and its email or link fallback). `PreviewMark` is the "Preview — not live" pill (bottom left, with the expiry, can be
  folded away); the title starts with "Preview:" and the head carries robots `noindex,
  nofollow` and `referrer: no-referrer`. Each closed reason has its own screen with "Go to the
  site"; anything else has Try again.
- Share (`features/admin/page-share.tsx`, `ShareDialog`, `PreviewLinksSection`) opens from the
  Publish menu and from the page's inspector. In the editor it saves the canvas and settings
  first. The new link is copied to the clipboard and shown once in a copy field; the list shows
  each live link's expiry ("Expires in 6 days", `previewExpiryCopy`, rounded), who made it and
  Revoke.

**Scheduling (PRD 81, part B)** (`modules/pages/schedules.ts`, table `page_schedules`). A page
has at most one scheduled publish and one unpublish (unique on page and action), so scheduling
again moves it.

- `set` checks `scheduleProblem` (contracts; the dialog runs the same check before sending): at
  least a minute ahead, within a year, an unpublish of a page that isn't live only after a
  scheduled publish, and a publish of a draft page before its scheduled unpublish. Scheduling
  again clears an earlier failure and its error count. A publish can carry `components` (PRD
  78): reusable components on the page to publish with it when it runs, the answer to the same
  question the editor's Publish asks (400 for one not on the page). Without `components`, or as
  an unpublish, it publishes the page alone: a publish moved from Admin → Pages drops the ones
  the editor chose, and its dialog says so. The runner publishes those still on the page and not
  deleted in the page's transaction, audited as `component.published` with `scheduled: true`.
- `run()` (every minute from `index.ts`, up to 50 per check) takes the oldest due one with `for
  update of page_schedules, pages skip locked` in a transaction held until it's done, so one
  server runs it however many check, and a page being saved or deleted is skipped that minute.
  It publishes through `pages.publish` with `{ within: tx }` (the button's own function,
  in a savepoint: a version is stored and today's checks run) or unpublishes through
  `pages.unpublish`, as the admin who scheduled it, audits `page.published` or
  `page.unpublished` as theirs with `scheduled: true`, deletes the schedule and calls the
  `onRun` listeners (`app.ts` clears the rendered pages; they run in a `finally`, so a check
  that ends early still clears what it changed). An unpublish of a page that's already down
  just clears. Each schedule runs in its own transaction and returns `{ published,
  unpublished, failed, errors }`.
- If the scheduler is no longer an admin or is banned (`banned` with `banExpires` unset or
  ahead), or the publish is refused (an `HTTPException` under 500, its savepoint undoing what it
  wrote), the row is kept with `failedAt` and `failure`, logged, and never retried. Anything
  else rolls back, is logged with the page id and action, is left out for the rest of that
  check (the ones after it still run) and adds one to `attempts`; after `errorAttempts` (3) it's
  kept as failed ("It hit an error on the server 3 times in a row").
- Publishing or unpublishing by hand (`pages.publish`, `pages.unpublish`, bulk) deletes the
  page's schedule of the same kind, pending or failed, in its transaction (`clearSchedule`),
  and the route adds it to the audit entry as `schedulesCleared` through the `auditDetails`
  context variable (the audit middleware merges it into the details).
- Routes (`schedule-routes.ts`, `requireAdmin`, viewers read only): `GET` and `PUT
  /api/admin/pages/{pageId}/schedule`, `DELETE …/schedule/{publish|unpublish}` (cancels, or
  dismisses a failure; 404 when there's none, so nothing is audited for it), audited as
  `page.schedule_set` and `page.schedule_cancelled`. The pages
  list carries `PageSummary.schedule` (`publishAt`, `unpublishAt`, `failed`) for the badge.
- The UI (`features/admin/page-schedule.tsx`): `ScheduleDialog` has quick times (in an hour,
  tomorrow 09:00, Monday 09:00), a `datetime-local` field read in the browser's zone and sent as
  UTC, and says the time zone, that the draft is published as it is then and that publishing
  (or unpublishing) by hand before then cancels it; it saves the canvas first in the editor. `PageScheduleSection` (the inspector) lists what's scheduled with
  Change and Cancel, or Try again and Dismiss when it failed; `ScheduleBadge` sits by the
  page's status in the list. Times read "3 Dec, 09:00" (`scheduleWhen`, built by hand so every
  browser says the same).

**Comments and presence (PRD 83, part A)** (`modules/pages/comments.ts`, `presence.ts` and
`comment-routes.ts`; tables `page_comment_threads`, `page_comments`, `page_comment_reads` and
`page_presence` in `packages/db/src/schema/page-comments.ts`, migration
`0060_page-comments.sql`; contracts in `packages/contracts/src/page-comments.ts`). Comments
belong to a page's own draft in the full editor, not a translation or a variant; every table
cascades with the page and the user.

- A thread is a pin plus comments. The pin (`commentAnchorSchema`) is the Craft node under the
  click, x and y as fractions of that node's box, the breakpoint (`desktop`, `tablet`, `phone`)
  and the click's place in the page frame at that width (`pageX`, `pageY`, CSS pixels). The
  canvas shows a pin only at its own breakpoint; when its node is gone it sits at `pageX`/`pageY`
  and the card says "on a removed block".
- Text is plain, up to 2,000 characters (`commentLimits`). A page holds up to 500 open threads
  (resolved ones don't count; past it a new thread is 409 "This page has 500 open comments.
  Resolve some first."), a thread up to 200 comments. Mentions are stored as `<@userId>`
  (`encodeMentions` on send, `decodeMentions` to edit, `commentParts` and `commentText` to
  show) and shown with the person's current name; each mention in the answer says whether
  that person can be mentioned now (`mentionable`: an admin who isn't banned), and one who
  can't reads as plain "@Name", in the card and back in the edit box. Web addresses become
  links only when `isSafeUrl` passes. No HTML anywhere.
- Unread is per person (`page_comment_reads.read_at` per thread): a thread is unread when
  someone else commented after the caller last read it. Opening a thread or replying in it
  reads it: `POST …/comments/read` with `{ threads: [{ id, seen }] }` (up to 200), `seen`
  being the newest comment's `createdAt` the editor showed. The server stores the earlier of
  `seen` and now and never moves a read back, so a reply that arrived after the last poll stays
  unread. Viewers can't write and can't mark anything read, so their list always answers
  `unread: false` and the editor shows them no dots.
- Mentions email each newly mentioned admin who isn't banned and isn't the author, once
  (an edit only emails people it adds), through `createEmailSender` as a `notice` with
  `subject`, `body` and `url` = `/admin/pages/{id}/edit?comment={threadId}`. Sending runs after
  the response (`flush()` waits for it in tests). With email not set up it logs "Mention emails
  skipped" with the reason and sends nothing.
- Routes (all `requireAdmin`, so viewers read and every write is 403): `GET`/`POST
  /api/admin/pages/{pageId}/comments`, `POST …/comments/read`, `POST
  …/comments/{threadId}/replies`, `PATCH`/`DELETE …/comments/{threadId}/comments/{commentId}`
  (authors only, except that any admin may delete a whole thread, its first comment, once it's
  resolved or when its author's account is gone or is no longer an admin who isn't banned;
  deleting the first comment deletes the thread and answers `{ thread: null }`),
  `POST …/{threadId}/resolve` and `…/reopen`, `GET /api/admin/page-comment-people` (admins who
  aren't banned). Writes are audited as `page.comment_added`, `_replied`, `_edited`, `_deleted`,
  `_resolved`, `_reopened` and need the passkey step-up like other admin changes; reads don't.
- Threads on emails (PRD 146, part C): an email in the email editor is commented on as a page
  is. A thread has `email` (the email's key, such as `account:resetPassword` or `post:<id>`)
  instead of `page_id` (migration `0159_email-history`), and its routes are the same under
  `/api/admin/emails/{key}/comments`, with `pageId` in each answer holding the key. The editor
  picks the address with `isEmailKey` (contracts): a key always has a colon and a page id never
  does. `VariantMode.comments` is the key: the email editor passes it, and the canvas shows the
  pins, the Comment tool and the panel as it does on a page's own draft. A mention's link opens
  the email in its editor with `?comment=`. See [Email](email).
- Threads on components (PRD 111, part A): a thread can be pinned on a component in Admin →
  Design instead of a page. It has no `page_id`; `component`, `variant`, `pin`,
  `design_task_id` and `fixed_at` say where and how far its agent has got (migration
  `0097_annotations`). The page routes never list them. Replies, mentions and their emails
  (linking the note in Design), unread and resolve are the same code, behind
  `/api/admin/design/annotations`; see [Design workspace](design-workspace). Unread mentions,
  on pages and components, count in the inbox in the admin header.
- Presence: `POST /api/admin/pages/{pageId}/presence` with `{ tab, editing }` upserts the
  tab's row and answers who else is there plus the draft's `updatedAt`; `GET` answers the same
  without beating (viewers); `DELETE …/presence/{tab}` is the goodbye; `GET
  /api/admin/page-presence` lists every page someone has open. A person shows while a tab beat in
  the last 60 seconds, as editing when a beat said so in the last 60 (`presenceLimits`), one
  entry per person, editing first. A goodbye doesn't delete the row: it leaves a marker
  (`seen_at` at the epoch, `editing_at` when it was said), and a beat's upsert only updates a row
  that isn't a marker, so a beat that was in flight when the tab closed can't bring back a ghost
  "editing" row. Rows whose later of `seen_at` and `editing_at` is over ten minutes old are
  swept on each beat. Beats,
  goodbyes and reads are not audited, need no step-up (`notChanges`, `notAdminChanges`) and,
  with every comment route, don't clear the rendered-page cache (`commentPaths` in `app.ts`).
- In the editor (`features/editor/comments/`): `state.ts` (`useComments`: comment mode, the
  open thread from `?comment=`, the deep link, C and Escape), `layer.tsx` (`CommentsLayer`: pins
  placed over the canvas each frame from the node's box, the card beside its pin or a bottom
  sheet on phones, and a capture-phase guard on the canvas scroller that stops Craft's select,
  drag and text editing while commenting or in view mode), `pins.ts` (`placePin`, `placeCard`:
  where they're drawn), `history.ts` (when closing a thread steps back), `thread.tsx`, `composer.tsx` (the
  @ autocomplete as a combobox), `panel.tsx` (the toolbar button, the right panel, and a sheet
  below 1024px), `queries.ts` (optimistic changes that roll back) and `presence.tsx`
  (`usePagePresence`, `PresenceAvatars`, `useSoftLock`, `SoftLockBanner`, `PageOpenBy` for Admin
  → Pages). An admin's tab beats every 20 seconds while visible and at once when its first edit
  starts; editing means an unsaved change, a save in flight, or an edit in the last minute (a
  save stuck in error stops counting after that minute). The tab says goodbye on `pagehide` and
  beats no more; coming back from the back-forward cache starts it with a new tab id.
- Pins stay whole and in reach. The layer sits over the canvas's own chrome (z 15, above the
  suggested-edits and old-site images panels) but each pin keeps 6px clear of it: the canvas
  toolbar (`data-slot="floating-toolbar"`), anything marked `data-canvas-chrome` (the "N
  comments" button below 1024px) and any positioned panel beside the layer. A pin that would sit
  under one, or stick out past the canvas's top or edges, moves the shortest way to a clear spot
  inside it and gets a rounded bottom-left corner to show it's off its point; one whose point is
  scrolled out of the canvas hides. On phones the open thread's pin (or a new one's) also keeps
  clear of its sheet. The card opens right of its pin, else left, and when that runs into
  chrome takes the nearest clear place above, below or on the other side.
- History: opening a thread (from a pin, the list or another thread) pushes an entry with
  `?comment=`; closing it steps back when it was opened from this same address with no thread
  open, so there's no second identical entry to step through and Forward opens it again, and
  otherwise replaces the entry. Back or Forward onto `?comment=<id>` opens that thread as a
  link does (comment mode on, its breakpoint, resolved shown if it's resolved, scrolled to its
  pin; "That comment was deleted." when it's gone); onto an address without it closes the thread.
- What's typed isn't lost: a post, reply or edit that fails puts its text back (a new thread's
  pin and box come back, and a new thread never puts its pending id in `?comment=`); Escape in a
  box with unsaved text hands the focus to the card, so a second Escape closes; and a click on
  the canvas while a new comment is half-written focuses it with a toast instead of replacing
  it. Image drops on the canvas (`image-drop.tsx`) are refused while commenting or in view mode.
  Optimistic changes refetch only when the last comment mutation settles, so a poll can't
  overwrite one just saved.
- Soft lock: decided once, on the first presence answer. If another admin is editing and this
  person made no edit in the last minute, the editor opens in view mode (canvas guarded, image
  drops refused, side and style panels faded and `inert`, Select not shown pressed, undo off;
  Publish, its menu and History → Restore wait, with the tooltip "Someone else is editing —
  choose Edit anyway first"; breakpoints and comments still work) under a warning banner with
  Edit anyway, which reloads the draft first. View mode reloads the draft when presence reports
  a newer `updatedAt` (adopting a draft from elsewhere clears undo history, so Undo can't walk
  back through someone else's saves), and ends when nobody is editing. Someone who starts editing later
  gets a dismissible banner instead. The save's `baseUpdatedAt` check stays the hard guard.

**Content editors (PRD 83, part B)** (`packages/contracts/src/content-editor.ts`, the
`contentOnly` save in `modules/pages/service.ts`, `features/editor/content-mode.ts` and
`content-panel.tsx`). A user whose role is `content-editor` (see
[Auth and organisations](auth-and-organisations) for the role, the switch and the routes they may
use) changes the words and pictures on pages and nothing else. What counts as content, written
down:

- **Content**: a Text's or Heading's words, a Button's and a tab's, question's or slide's label,
  an Image's `src` and `alt`, a Section's, Stack's or Grid's background picture where it has
  one, and in a site block or a block from code the fields that are words or pictures: `text`
  (not a tag, an id, a slug, an address, a download, a parsed link or a code-like key: any key
  named or ending `id`, `slug`, `href`, `url` or `download` is left out), `markdown`, a `link`'s
  `label`, an `image`'s `src` and `alt` (or the address alone for `srcOnly`), and the same
  inside a list's items. Pages here include blog posts, the header and footer, and every other
  page in Admin → Pages; that is the "CMS items" the PRD names.
- **Not content**: adding, removing, moving, reordering, renaming, hiding or locking a layer;
  any style, size or layout prop at any breakpoint; a link's address, in a field or inside
  words; a Text's `format` (whether its words are inline Markdown); a list's length or order;
  words or a picture where the layer has none (an absent prop stays absent); choices, numbers,
  toggles, icons, forms, code and embeds; a component instance and its props (a component is
  the same wherever it's used, so it's an admin's) and a split test's versions; the page's
  title, address, description, head code, share image, `noindex` and site search; translations,
  variants, components, site styles and settings.

Each block's content paths come from the block registry, not a second list: `primitiveContent`
and `primitivePictures` by hand for the primitives, `siteBlockContent` and `siteBlockPictures`
(`content-fields.generated.ts`) from each site block's `schema.fields` through `contentPathsOf`
and `picturePathsOf`, and a block from code's from its props' fields at run time
(`appBlockContentPaths`), leaving out the same names: a text prop called `videoUrl`, `slug` or
`formId` isn't words, whatever its field.
`apps/web/tests/content-fields.test.ts` fails when a block's fields change without the
generated tables (`WRITE_CONTENT_FIELDS=1` rewrites them), because the server can't load the
React registry, and checks no path is an id, slug, address or download.

- The server: `contentEditorSave(current, input)` (contracts) compares the save with the
  locked draft it replaces. `contentChanges` walks both trees: the same node ids, types,
  parents, children in the same order, linked nodes, `hidden`, `custom` and `displayName`, and
  every changed prop on one of the node's content paths. On a content path only a string that
  was a string may change; the parts that hold content paths (a list, an `image` object) keep
  their shape, so a key isn't added or dropped, an object doesn't stand in for a list, and a
  `*` (a list item's place) lets items change but not the list's length. Words keep their
  links (`keepsLinkTargets`): every changed string is read three ways, whatever its field, and
  in each the addresses after the save must be among those before, so a link's words change
  and where it goes doesn't. Two readings are the site's own parsers, collecting the `url` of
  every link, image and reference definition: `markdownTree` (GFM, as a Markdown field
  renders: an address after a digit or `_`, a `www.` one, a definition on the next line, in a
  quote or with entities) and `inlineMarkdownTree` (formatted text). The third,
  `possibleLinkTargets`, reads loosely for what no parser makes a link: HTML `href`/`src`-like
  attributes, a directive's `src`, and a bare address typed into plain words. Each reading
  is made of the words as stored and as the site shows them (`shownWords`, which the Article
  and `EText` render): plan tokens filled in, and trimmed as an Article's Markdown is. A token
  that fills in empty (`{plan.free.yearly}`) can't join two pieces into a link, and an
  indented line (code as stored) can't become a definition once trimmed. A picture path
  takes only a media library address (`libraryPictureId`, `/media/<id>/<file>`), and the
  service then checks each one is a public image in the library (not a PDF or a video), not in
  its bin. The
  first thing outside all this is a `ContentIssue` with a kind (`add`, `remove`, `move`,
  `items`, `parts`, `pictures`, `layout`, `styles`, `links`, `settings`, …) and a plain message
  ("Content editors can change words and pictures only, so you can't change where a link
  goes"), sent as 403 `CONTENT_EDITOR`. A save identical to the draft passes. An admin's saves
  aren't held to it.
- Publishing: `contentEditorPublish(draft, live)` lets a content editor publish only a page that
  was published before, whose title, description, head code, share image, `noindex` and site
  search match the live page and whose content differs from it only as above; the service also
  refuses a draft an agent wrote (`agentDraftedAt`), which a content editor's save keeps
  marked. Otherwise it's 403 "This page has changes only an admin can publish", which the
  editor shows under the top bar.
- The editor: `EditorShell` turns content mode on for a content editor on a page's own draft
  (a translation's and an experiment variant's routes aren't on their list), passing `contentEditorHandlers`
  (`canvas-tools.tsx`: Craft's handlers without `drag` and `create`) and
  `ContentOnlyContext`. In it the top bar has no Insert, language menu, History or Compare; the
  left panel is Pages and Layers only, and Layers selects (no drag, rename, hide or lock, no
  menu); the canvas has no right-click menu, layer menu, image drops, agents' edits or old-site
  images; the clipboard and `structuralShortcuts` (delete, duplicate, group, lock, hide, styles,
  rename, components, move, cut, paste, the palette) do nothing. Writing on the canvas
  (double-click, as an admin does) works on a layer's words only: `EText` asks
  `contentText` (`site/kit/content-only.ts`, where `ContentOnlyContext` lives) and leaves other
  text, like an agent session's command, as it is. Formatted text edits with the menu but adds
  no links, and plain text stays plain, so `format` never changes.
- `ContentPanel` replaces Style on the right: the selected layer's name and breadcrumb, then its
  content fields. It sets `ContentPathsContext` to the layer's content paths, and `Fields`
  (`site/kit/fields.tsx`; a multiline text field grows to fit its words up to 240px, with
  `field-sizing: content`) then shows only the fields `contentShown` passes: text and Markdown on
  a path, a link as its label alone, a picture where there is one (an optional picture can't be
  added or removed), and a list with items whose rows keep their words but lose Add, Move and
  Remove. A picture is chosen from the library or uploaded to it: no address, template art or
  Remove, and alt text only where the layer has some. A layer with nothing of its own says
  "This layer has no words or pictures of its own to change"; a split test says an admin
  changes its versions.
- A component instance is locked to them: selecting one swaps the note under the top bar
  (`ContentEditorBar`, so a phone sees it too) and the Content panel's for
  `sharedComponentNote` ("This is a shared component, the same wherever it's used, so only an
  admin can change it."), and `useComponentsFor` leaves `edit` out of `EditorComponents`, so a
  double-click doesn't open the component.
- Saving: `useAutosave(…, { contentOnly })` runs `contentSave` (`features/editor/content-save.ts`):
  `contentChanges(baseline, canvas, { all: true })` and `applyContentChanges` onto the stored
  draft from the query cache, so the save carries only their words and pictures on top of the
  latest draft. A change that isn't theirs is left out and the rest are saved; the baseline
  moves on by what was sent only, so the state stays `refused` ("… That change won't be saved;
  your others are.") until it's undone. A save the server refuses as `CONTENT_EDITOR` (a
  picture that left the library) is `refused` too, with "Undo your last change to keep
  saving." While a save is refused or fails, `ContentEditorBar` shows why under the top bar at
  every width, with Reload (the draft as saved), and the badge reads "Not saved"; Publish waits
  on the save and says the same.
- Publishing: without `canPublish` the top bar shows a "Saved as a draft" badge ("An admin
  publishes your changes, or lets you publish"); with it, Publish publishes the page alone, with
  no scheduling, preview links or forms and components to publish with it, and only as the
  server's publish rules allow (above). A note under the top bar says which.
- Comments and presence: a content editor beats (so others see them, and the soft lock counts
  them) and reads comments, but writes none (the comment routes aren't on their list).
- Admin → Pages lists their pages without the inspector, New page, templates, import, ticks or
  folder menus; a row opens the editor. Admin → Media lets them browse and upload, and nothing
  else (no edits, bin or bulk actions). They see the public site as visitors, without the
  in-place editor.

**Addresses.** A page lives at `/<slug>`. The page with slug `home` is `/`. Slugs are lowercase
words joined by single hyphens, up to four parts split by `/` (`pageSlugSchema` in
`packages/contracts/src/pages.ts`). First segments the app routes itself (`reservedPaths` in
`packages/contracts/src/site.ts`: `account`, `admin`, `api`, `p`, `sign-in` and others) are
refused for a new page or a move; a page that already has such an address keeps answering there
(`address()` in `pages/service.ts` checks for its row). Its folder can still be renamed (from,
never to, a reserved name) or have its password set or removed (`anyPageSlugSchema` for the
existing name in `pageMoveSchema` and `pageFolderPasswordSchema`), and moving a published page
off a reserved address leaves no redirect behind (`keepOldAddresses` skips it), so the app gets
the address. A taken slug is 409. Old `/p/<slug>` links redirect to `/<slug>` (`legacyPage` in
`apps/web/src/app/router.tsx`). Changing a published page's address keeps the old one working
with a 301 to the new one; the editor says so under the Address field, and the redirects are
listed in Admin → Site settings (see 25-seo-and-crawlers).

**List or grid (PRD 107, part B).** The toolbar's List and Grid toggle shows every page as a
large live preview of its draft instead of a row, grouped by folder (`pageGroups`), with a
folder's **Show only** button for one folder alone (`pagesInFolder`). Both are in the URL
(`?layout=grid&folder=blog`). The list's rows have no preview here: each would boot a copy of the
app. On a phone the toolbar's New page and Install site template are icons, so the toggle fits.
Admin → Design → Pages renders the same `PagesList`, where a click opens the page's map (so it
has no double-click) and each row has a small live preview; the previews, their limits and the
draft route they read are in [Design workspace](design-workspace). A content editor's click opens
the page editor, so their rows and cards have no double-click either, and a card's button is
named "Open" and the page's title. A card whose click opens something (`GridCard` without
`onDoubleClick`) ignores a double-click's second click, so it opens once.

**Folders, many pages at once and duplicates (PRD 80, part G).** A folder is the start the
addresses of its pages share (`inFolder`, `pageName` in `packages/contracts/src/pages.ts`), so it has no
row of its own and exists while it has pages; `pageRows` (`features/admin/page-folders.tsx`)
draws the tree, home first, then by name, a page beside the folder of the same name, and the
pages without an address (`pageHasAddress`: header, footer, not-found) last. These never move or
get copied. Three admin routes, each with its audit action:

- `POST /api/admin/pages/move` (`page.moved`) takes up to 200 `{ id, slug }` and applies them in
  one transaction of five statements whatever the count: every page is locked, parked at `~<id>`
  (no address can start with `~`) and then given its new slug in one `case` update, so swaps
  work, and any clash refuses the lot (409). Moving onto the header's, footer's or not-found
  page's address is refused (400), as it is in `update` (PATCH), which also refuses to change
  those three pages' own slugs; the editor shows them no Address field. Published pages keep a
  redirect from where they were
  (`keepOldAddresses`, shared with `update`), and redirects from the new addresses are dropped.
  The panel builds the moves with `slugInFolder` (Move to folder keeps the last part) and
  `slugInRenamedFolder` (a rename moves the folder's own page and everything under it).
- `POST /api/admin/pages/bulk` (`page.bulk_changed`, `pages.bulk`) runs publish, unpublish or
  delete on each id on its own and answers `{ done, failed: [{ id, message }] }`; the panel keeps the failed ones
  ticked and says why.
- `POST /api/admin/pages/{id}/duplicate` (`page.duplicated`) copies the draft, description,
  head code, share image, search switches and password to a draft at `<slug>-copy` (then
  `-copy-2`, …), titled "… (copy)" within the title limit (`copyName`), through `create`, so it
  gets the same language-prefix check; two copies made at once retry for the next free address.
  A page kept at a reserved address is copied to the top level with its last part
  (`/shop/sale` to `/sale-copy`), since a new page can't go under a reserved one.
  Translations, tests and the published version stay behind: each split test in the copy's
  draft becomes its control (`withoutSplitTests` in `modules/experiments/tree.ts`; one it can't
  resolve stays, pointing at no test).

**A page's own settings (PRD 80).** The page's settings panel (the page itself selected, not a
variant, a translation or the header and footer) has "Search and sharing" (not on the not-found
page): a share image, typed or chosen from the media library, shown as a 1200×630 thumbnail
with Remove, a "Show in search engines" switch and a "Show in site search" switch (see
25-seo-and-crawlers). It also has "Custom code": head code for this page only. Each is saved as
it changes (an address or code on blur) as `shareImage`, `noindex`, `inSiteSearch` or
`headCode` and published with the page; they live in
`features/editor/page-settings.tsx` with one save hook (`usePageSave`). Publish waits
for any settings save still in flight (`trackSettingsSave` / `settingsSaved` in `autosave.tsx`),
since clicking it blurs the field first. The live page
carries it after the site's own code; the editor canvas and previews never run it. Code for every
page is in Admin → Site settings → Custom code (see 25-seo-and-crawlers).

**Password-protected pages (PRD 80, part C).** The page's settings panel has "Password" (not on
the header, footer or not-found page): "Ask for a password", an inline field checked by
`pagePasswordSchema` (4 to 128 characters), then "Change password" or "Remove". It takes effect at
once, without publishing, and every change is audited as `page.password_changed` (the password
itself is dropped from the audit row). How the gate works (`apps/server/src/modules/pages/gate.ts`):

- `GET /api/pages` asks `pageAccess.allows`: a visitor holding a valid `page_pass_<pageId>` cookie,
  or anyone whose session can open the admin panel, gets the page. Everyone else gets
  `locked: true` with the site's header and footer, an empty "Private page" in place of the page
  (no content, description, page id or experiments), and no site code beyond the site-wide slots.
  Either way the answer is `Cache-Control: private, no-store`.
- `POST /api/pages/unlock` (`{ path, password }`, 10 tries per 10 minutes per address) checks the
  password and sets the cookie: `<expires>.<HMAC>` over the page id, the expiry and the stored hash,
  signed with `BETTER_AUTH_SECRET`, HttpOnly, SameSite Lax, secure in production, for 7 days. A new
  password changes the hash, so every cookie for the old one stops working.
- The site shows `PasswordGate` (`features/site/password-gate.tsx`) for a locked answer, on the
  page's own root (`pageRoot` in `primitives`, with the locked page's background and colour) so the
  site's type and buttons apply. The right password refetches the page in place.
- Server rendering has no visitor cookies, so the HTML for a protected page is the gate. A request
  that carries a page cookie or a session (`access.mayAllow`, a cookie check only) for a page the
  cached published list marks protected, and passes `access.allows`, gets the app shell instead,
  which loads the page with the visitor's cookies, kept by no one. `createApp` builds one
  `pageAccess` and passes it to `apiRoutes`, so the shell and the API decide alike.
- A protected page is noindex while it asks (`pageSeo`), so it's left out of the sitemap and the
  llms files. Its `SeoEntry` is `private`, so its share card is the site's own, and a protected
  home page isn't used for the site's name and summary (`siteInfo`).
- `POST /api/site/personalise` gives an audience's copy of a protected page only to a visitor
  `pageAccess` lets in. The header, footer and not-found page can't take a password (400).
- The right password refetches the page and re-runs the route's loader (title, tests, forms); if
  the page still comes back locked, the browser dropped the cookie and the gate says so.

**Folder passwords (PRD 80, part H).** A folder's menu in Admin → Pages has "Ask for a password",
then "Change password" (`FolderPasswordDialog` in `features/admin/page-folders.tsx`, its field
`PagePasswordInput`, shared with the editor's page settings) and "Remove password" (a
confirmation, `RemoveFolderPasswordDialog`), with the page password's rules:
`pagePasswordSchema`, Better Auth's scrypt, at once without publishing, audited as
`page.folder_password_changed` without the password. The dialog says how many pages will ask and how many ask for another password instead.
The hash lives in `page_folder_passwords` (one row per folder, migration
`0053_folder-passwords-templates.sql`), set through `PUT /api/admin/page-folders/password`
(`setFolderPassword`: 204, or 404 once the folder has no pages).

- What a page asks for is the pages service's `gateFor`: its own password, else the deepest
  folder over it with one (`foldersOver`, `passwordFolderOf` in `packages/contracts/src/pages.ts`;
  "blog" covers `blog` and `blog/…`, not `blogroll`). Home and the pages without an address are in
  no folder. `site` and personalisation (`createPageRules` takes `gateFor`) go through it; the
  shell check, sitemap, llms files and site search read `publishedPages`' `asksForPassword`,
  which counts folders; `list_site_pages` skips pages `pageProtection` names. So a
  folder-protected page is locked, noindex and left out exactly like a page with its own.
  `gate.ts` keeps the cookies, the password check and `locks`.
- Each server keeps the folders with a password in memory (`folderPasswords`, for up to
  `folderPasswordsTtl`, 10 seconds), so a render doesn't look them up. The service's own writes
  and `clearRendered` (after any admin write) drop the copy, so only another server can lag, by
  those 10 seconds at most. The admin list and moves read them fresh.
- Giving a folder's password sets `page_pass_folder.<folder, slashes as dots>`, signed as
  `folder-pass:<folder>:<expires>:<hash>` (a page's is `page-pass:…`, so neither stands in for
  the other). It opens every page that asks for that folder's password and nothing else: not a
  page with its own, not one under a deeper folder with a password. Same unlock route, rate limit
  and `PasswordGate`.
- `GET /api/admin/pages` and the move route answer `{ pages, folderPasswords }` (`PageList`):
  `passwordFolder` on each page, the folders with a password on the list. `pageProtection(page)`
  says which password a page asks for (its own, its folder's or none); the status badge says
  "Password" for either (its tooltip names the folder), the folder row shows a lock, and the
  inspector's "Password" fact says "Its own" or "/blog/'s".
- Renaming a folder sends `folder: { from, to }` with the moves; `renameFolderPasswords` moves
  its password and those of folders inside it in the same transaction, and refuses (409, "Reload")
  if the moves don't cover every page in the folder. Visitors give the password again at the new
  address, since the cookie is named for the folder.
- A page moved out of the folder stops asking at once, and a folder whose last page inside goes
  loses its password (`dropEmptyFolderPasswords`, after update, remove and move), which opens the
  folder's own page (/blog) too. The move and rename dialogs say which pages stop or start asking
  (`passwordChanges`, moved or not), and the delete confirmations name the published pages a
  delete opens (`deleteWarning`, worked out when the confirmation opens), before anything
  changes.
- A duplicate that lands outside the folder whose password its page asks for (/blog's copy is
  /blog-copy) gets that password's hash as its own, so a copy never opens what was private.

**Page templates (PRD 80, part H).** "Save as template" is in a page's inspector and the editor's
page settings ("Template"; it saves the draft first). `SaveTemplateDialog`
(`features/admin/page-templates.tsx`) takes a name (the page's title by default, 80 characters)
and an optional description; a longer title is cut to fit (`templateNameFor`, on both sides).
`createPageTemplates` (`modules/pages/templates.ts`) stores the draft with its split tests
resolved to the control (`withoutSplitTests`), its outline (`sections`, so listing templates
doesn't read their content) and the settings that suit any page (head code, "Show in search
engines", "Show in site search") in `page_templates`; never the address, password or share image. At most 50 (`pageTemplateLimits`, counted under a
table lock; 409 past it). The header, footer and not-found page can't be saved (400). A template
is a snapshot: later edits to the page don't change it.

- New page has "Start from" (`TemplatePicker`): Blank or a template, each with its description
  and its top-level sections (`pageOutline` when saved: the visible ones, by layer name). `POST
  /api/admin/pages` with `templateId` starts the draft from it (404 if it was deleted).
- "Manage templates" there renames (inline) and deletes them (`ManageTemplatesDialog`).
- Routes, all `requireAdmin` and audited: `GET` and `POST /api/admin/page-templates`
  (`page.template_saved`), `PATCH` and `DELETE /api/admin/page-templates/{templateId}`
  (`page.template_updated`, `page.template_deleted`). There are no agent tools for templates or
  folder passwords: agents have no page create, move or password tools to match.

**Members-only content (PRD 94, part A).** A page, a folder or a section can be for members only;
everyone else meets a paywall that sells the plans that open it. The server cuts out what a
visitor doesn't pass before anything leaves it, so locked content never reaches their browser,
search, assistants or the share card.

- The rule (`accessRuleSchema` in `packages/contracts/src/paywalls.ts`) is one of
  `{ signedIn: true }` (free with an account), `{ paid: true }` (any paid plan), `{ plans }` or
  `{ feature }` (the plans whose entitlements include it, now or later), or since part B
  `{ email: true }` (free with your email; see Lead-ins below). `passes(rule, viewer)`
  decides. Admins (`role` admin, `viewers.of` in `modules/paywalls/access.ts`) pass every lock
  on the live site. A read-only `viewer` (a demo login) is treated like anyone else there: it gets
  what its plans open. **A viewer can still read every page's draft in the admin, locked parts
  included**, so a viewer login is not for anyone who shouldn't read members' content. Anyone
  else passes on the plans of every organisation they belong to (`plansOf` in `modules/paywalls/access.ts`: each
  organisation's subscription when it's active, trialing or past due, raised by a running
  prepaid term from a store bundle (PRD 93, part D2), else Free). Subscription
  state is only read: the Stripe webhook stays its only writer. A rule this build can't read
  locks to paid members.
- A page's own setting is its `access` column (`pageAccessSchema`): `rule` (null is Everyone,
  which keeps a page open inside a locked folder), `paywall` (an id, null for the site's
  default) and `visible` (how many of the page's first top-level sections show above the
  paywall, 0 to 20, default 1). A page with no setting (`access` null) follows the deepest folder
  over it that sets one: a row in `page_folder_access`, which covers pages added later too. Folder
  access is kept, moved, renamed and dropped like folder passwords (`createFolderAccess`,
  `renameFolderAccess`, `dropEmptyFolderAccess`; `lockOf` and `effectiveAccess` pick the one that
  applies). A folder's own page (`/guides` for `/guides/`) counts as in it, so the folder's
  access stays while that page does. Duplicating a page copies its access; a copy of a page that
  followed its folder, landing outside it, takes the folder's setting as its own. The header,
  footer, overlays and the not-found page can't be locked (400).
- Access takes effect at once, not on publish, like a password. Page settings has "Access"
  (`PageAccess` in `features/paywalls/access.tsx`), a folder's menu in Admin → Pages has "Make it
  members-only", and both open `AccessDialog`: Everyone (or "Same as /folder/"), Free with your
  email, Signed in, Any paid plan, These plans or This feature, the paywall, "Shown above it" and
  the Lead-ins (free reads and early access, part B). The routes are
  `PUT /api/admin/pages/{pageId}/access` and `PUT /api/admin/page-folders/access`, both
  `requireAdmin` and audited as `page.access_changed` with the setting before and after (the
  folder's with its `scope`). Admin → Pages badges a locked page or folder "Members".
- A course's lesson (a page at `courses/<course>/<lesson>`, PRD 99) is locked by its course, not
  by Page settings: on a lesson, Page settings shows a Lesson section (`LessonSettings` in
  `features/courses/admin/lesson-settings.tsx`: the course and module, free preview, length,
  when it opens and how it's completed) in place of Password and Access. See [Courses](courses).
- The Locked block (`Locked` in `features/site/paywall/locked.tsx`, settings in
  `features/editor/locked-block.tsx`) is a plain Craft canvas node with `rule`, `paywall` (null
  for the default) and `otherwise` (`paywall` or `hide`). It's in the Insert tab's Members group
  on pages, and it copies, pastes and undoes like any block. On the canvas it's badged with its
  rule, and in Layers with a lock (an eye struck through when it hides), whose label is the rule
  (`badges` on the component, the `LayerNamer` hook in `features/editor/icons.ts`). An overlay
  (a paywall included), its translations and a form's screens refuse it (400, and the Insert tab
  doesn't offer it there); one that got in another way is sealed as everyone sees it. For a
  visitor who passes, it's a plain wrapper.
- Sealing (`lockContent` in `contracts/paywalls.ts`, `sealTrees` and `paywallsFor` in
  `modules/paywalls/site.ts`). `pages.site` asks who's looking (`viewers.of`) only when the page,
  its header or footer has a lock. Sealing keeps only the nodes reachable from `ROOT`, so a
  stray node left in the content can't carry locked text out. A Locked block the visitor doesn't pass loses its children and
  gets `sealed: true`; one set to hide is removed. A page lock keeps the first `visible` ROOT
  sections and appends a sealed Locked node with the id `locked-page` (`lockedPageNode`) and
  `page: true`. Each sealed node's `paywall` is pointed at the published paywall it shows (its
  own, else `site_settings.default_paywall`, else the first published one), and the answer
  carries those paywalls as `paywalls`, plus `paywalled: true` whenever anything on the page is
  locked. The same sealing runs on every other answer that carries the page's content: a split
  test's variant (`sealVariant`), an audience's content (personalisation), a preview link
  (`sealPreview`, the locked state unless an admin adds `viewing=`), translations, site search,
  the sitemap readers and the llms files (all as everyone: `publishedPages` seals as
  `everyoneViewer` and marks `locked`, for the header, footer and translations too). A
  variant's or audience's answer carries the paywalls its own sealed locks show, and the page
  merges them with its own.
- Caching: `GET /api/pages` for a page with a lock is `private, no-store` to anyone signed in and
  `public, max-age=0, must-revalidate` signed out (the locked copy everyone signed out shares),
  and varies by `Cookie`. The HTML route renders a locked page for a signed-in visitor with their
  cookie (`personal` in `app.ts`, the renderer's `cookie`), never kept and `private, no-store`;
  signed out, the shared locked render is kept as usual, and every answer for a locked page varies
  by `Cookie`. The render reports `locks` (a site page with a lock, or any page whose loader asked
  `lock-check`), so a coded page with a `<Locked>` is rendered for the visitor too; the
  renderer's fetch passes the method, body and content type for that. A signed-in visitor gets 30
  personal renders a minute (`personalRenders`); past that they're served the shared locked
  render, and the browser, seeing it was rendered signed out, fetches their own copy once. An
  access change clears only this server's caches (`clearSite` in `app.ts`: the 60-second render
  cache, the 10-second folder access, the published list and site search); another instance
  catches up when those expire, and a CDN's copy of the HTML on its next revalidation, as after a
  publish. The head says
  `isAccessibleForFree: false` with a `hasPart` for `.site-locked` (`headFor`, `paywalled`), as
  Google asks of paywalled pages.
- On the site, `page.tsx` hands the page's paywalls to sealed nodes (`PagePaywallsContext`), and a
  sealed node draws its paywall (`PaywallView` in `features/site/paywall/view.tsx`), or
  `FallbackPaywall` when none is published. The paywall's own blocks (`PaywallPlans`,
  `PaywallSignIn`, `PaywallWhy` in `paywall/blocks.tsx`) read the lock from `LockContext`;
  `{page title}` and `{plan}` in its words are filled in (`withPaywallWords`). The Sign in block's
  "Already a member?" reads "Already bought it?" on a "Bought a product" lock, whose buyers
  aren't members, unless the paywall's words were changed. "In place" is a
  region in the page's flow with the text above fading into it; "Over the page" is an
  `aria-modal` dialog that holds focus and locks scroll (a bottom sheet on phones), over the
  visible sections faded behind it, with "Back to {site name}" as its way out (none on the home
  page). A page draws one dialog: the page's own lock's, else the first lock whose paywall shows
  over the page, header first (`dialog` in `PagePaywallsContext`). Every other lock shows only
  its place, "Members only." and why. Both draw in the server's HTML, so plan links work before
  the code loads. `paywall_shown` is sent once per paywall per page view, when it comes into view
  (`firstShowing` in `paywall/shown.ts`).
- Subscribing. Signed out (or while the session is still loading), a plan's button is a link to
  `/sign-up?redirect=<page>?paywall-plan=<plan>`; sign-up (email, social, magic link and SSO,
  through `newUserCallbackURL`) and onboarding keep the redirect, onboarding is only "Name your
  workspace" on the way to a paywall's checkout (its last button says "Back to where you were"),
  and back on the page `PaywallReturn` (`paywall/return.tsx`) starts that plan's checkout.
  When a plan it sells has a `yearlyPrice` and checkout sells it yearly (PRD 125,
  `GET /api/billing/plans`), the Plans block shows Monthly and Yearly
  above the plans (`PeriodSwitch` in `site/kit/period.tsx`, monthly to start with), each plan's
  yearly label with "Save N%", and a yearly choice adds `&paywall-interval=year` to the
  redirect and `interval` to the checkout.
  Signed in, the button calls `POST /api/site/paywall-checkout` (`paywalls.checkout`). The payer
  (`payer` in `modules/paywalls/service.ts`, also `GET /api/site/paywall-payer`) is an
  organisation the visitor owns or administers without an open subscription, their active one
  first. With none, it answers 409 `NO_WORKSPACE` (the Plans block sends them to name one) or
  `ALREADY_SUBSCRIBED` (it points at that workspace's billing). With several workspaces the
  block says "Billed to {name}". A trial is once per buyer (see [Billing](billing)). Checkout
  comes back to `<page>?paywall=done` (or `cancelled`, which tidies the address and stays put).
  Back from Stripe, the page says "Subscription started. Opening the page…" and asks
  `GET /api/site/page-access?path=` every 1.2 seconds, stopping if the reader leaves. That
  answers `open` (nothing at the address is locked for them, the page in its language, header
  and footer included) and `closed`, the locks still shut, sealed or hidden. The page opens when
  none of the locks it holds is still closed; a variant's or audience's lock isn't in `closed`
  (the check can't know which one they saw), so for those the page asks `POST
  /api/site/lock-check` with the lock's rule. Then it refetches itself and says "You're in"
  (after 20 seconds it says access can take a minute, with Refresh; neither mentions payment,
  since a trial takes none). When they choose a plan or Sign in, `rememberPlace` keeps their
  scroll position and where that paywall starts in session storage (`paywall-place`, for an
  hour). Once the page opens they land at the start of what was locked, 120px of the text above
  in view, if they'd scrolled into the paywall (the members' part is usually shorter than the
  paywall, so the old offset can be past the end), else where they were; back from a cancelled
  checkout, exactly where they were. A signed-in visitor holding a locked copy (signed in in
  another tab) asks once and opens it.
- Viewing as (`features/editor/viewing-as.tsx`) is in the canvas toolbar when the page has a
  lock: Has access, Everyone, Signed in (Free), Pro or Team. Locked blocks show their blocks or
  their paywall's draft, and a locked page shows its first sections with the paywall under them.
  It's kept for the editor session and changes nothing. On the live site an admin adds
  `?viewing=everyone|signedIn|pro|team` (or `view=visitor`); anyone else's is ignored.
- A coded page (`site-code`) uses `<Locked rule={…}>` from `features/site/paywall/code.tsx`,
  with `loadLock` in its route's loader (`POST /api/site/lock-check`). Its children ship in the
  route's bundle, so it's for upsells, not secrets (the public docs say so). The paywall's
  `{page title}` defaults to the route's title. Several `<Locked>`s share one over-the-page
  dialog, claimed after hydration (`paywall/claims.ts`), so the server's HTML draws each in place
  and the two agree.
- Paywalls themselves are overlays of the kind `paywall` (see Overlays below and
  [Admin panel](admin-panel)): five starters in the gallery (one for "Free with your email"),
  Design only in the Overlay tab, and no triggers, audience, frequency, link or pause.

**Lead-ins (PRD 94, part B).** Ways in short of a plan, and locks on answers (see
[Answers library](answers)). A page's, folder's or answer's access gains `meter` and `opensAt`,
and a Locked block's `opensAt`; the Access dialog's Lead-ins (`LeadIns` in
`features/paywalls/lead-ins.tsx`) and the Locked block's settings set them.

- **Free with your email** is a rule (`{ email: true }`). No plan sells it; a paying member
  passes it as is, and anyone else passes when `viewers.of` finds them a `subscriber`
  (`readers.subscriber` in `modules/paywalls/readers.ts`, asked only when a lock on the page asks
  for an email: `asksForEmail` in contracts, `asksEmail` in `modules/paywalls/site.ts`): this
  browser gave an address this session (the signed `site_reader_email` cookie, with no Max-Age
  and at most 12 hours), or a confirmed subscriber backs them. Signed in, that's the account's
  verified address, as courses decide (PRD 99). Signed out, it's this browser's reader once it is
  bound (`paywall_readers.bound_at`) to a confirmed address, and only the link that names the
  reader binds it: the confirmation email's link carries `open`, a signed reader token
  (`openToken`: reader id, expiry in 14 days, HMAC over the reader, the subscriber and the
  expiry), and `audience.confirm(token, { open })` hands it to `readers.openFor` through
  `audience.onOpen`, which binds only the reader the token names, only while that reader still
  holds the address, and never with another address's confirmation. A confirmation names the
  browser that started the signup: `audience.subscribe` asks the `open` callback with `resend`
  when the address was already waiting on a confirmation, and a resend (two minutes on,
  `resendMinutes`) names the browser the first confirmation named (`namedFor`: the reader still
  holding the address with the latest `link_sent_at`), whichever browser asked for it. So
  someone else typing a pending address, within the resend window or after it, never gets what
  its owner's confirmation opens. An address confirmed before, given in a new browser while
  signed out, answers `result: "already"`, opens the page for the session, and sends the
  address a link that opens this browser (`audience.openLink`, the `paywallLink` email,
  `packages/emails/src/templates/paywall-link.tsx`: the page's title, the same
  `/email/confirm?token=…&next=…&open=…` link; see [Email](email)). Without email set up no link
  goes, the server logs it once and Admin → Audience warns. A browser given the same address
  again within a day keeps the time it was first given it (`email_at`) and is sent no second
  link. Limits: links to one address are counted in `paywall_link_sends` (the subscriber and the
  UTC day, `claimLink` under an advisory lock): at most three a day (`linksPerDay`) and two
  minutes apart, whichever browsers ask, so one browser switching between addresses can't send
  any of them more. Past that, the answer is the same as when a link went and nothing is sent,
  so it doesn't say the address is busy. At most five browsers bind a day for one address
  (`opensPerDay`), and at most five stay bound (`openBrowsers`): a sixth closes the one bound
  longest ago. The confirm page (`ConfirmPage` in `features/audience/landing.tsx`) says whether
  the browser opened ("You can read on", or "This link has run out", which names the age, a
  browser given another address since and the day's limit) and offers "Keep reading" back to the
  page (`next` takes a tool's result or any path on the site).
  A paywall for that rule shows the form (`PaywallEmail` in `features/site/paywall/email.tsx`)
  instead of plans: the address, the audience's consent line as a checkbox the button waits for,
  and the audience's bot checks (honeypot, time to fill). `POST /api/site/paywall-email` shares
  the audience's public forms budget (`publicForms()` in `modules/audience/routes.ts`: 20 posts in
  10 minutes per address, an IPv6 /64 counted as one, one bucket for all of them), subscribes
  through `audience.subscribe` with the source `paywall` and the page as `firstPage`, so the
  double opt-in, consent record and resend rules are the audience's, and stores the paywall the
  address was given on (`email_paywall`, for Admin → Paywalls): only one of the site's published
  paywalls (`publishedPaywall`), else null, the plain message a lock with a draft or deleted
  paywall shows. It answers `{ state, confirmed, result, joined, link }`: `open` (the page
  refetches) or `verify` (signed in with an unverified address: nothing is sent, and the paywall
  asks them to confirm their address first). `link`, signed out, is what opens this browser for
  good, and the page promises only that (`paywallOpenedWords`): `sent` ("Confirm your email from
  your inbox to keep this browser open.", or for `result: "already"`, "We've emailed you a link
  that keeps this browser open."), `sent-earlier` (one went today), `open` (it's open for good
  already) or `none` (no email names this browser, such as a confirmation sent from another one:
  "You're in for this visit."). Signed in it's "Confirm your email from your inbox to keep it
  open.", or "You're in. Enjoy the rest." when `confirmed`. `joined` is true only for a new
  signup (`audience.subscribe`'s `joined`: not a pending address given again, a confirmed one or
  the bot checks), and only then does the browser track `subscribed`; `paywall_clicked` with the
  target `email` counts every send. Signed in, the
  account's address is used and the form has no field: "With {email}." for a verified address,
  "With {email}. We'll ask you to confirm it first." otherwise. A browser that used free reads
  signed out has its reader linked and its reads moved to the account, as signing in does. A
  preview link shows the locked state to a signed-out holder of the email cookie, as to anyone.
  An email lock without a paywall of its own never shows the site's default (written for paying
  members): it shows the plain email message (`FallbackPaywall`, "Free with your email"), or the
  "Free with your email" starter (`paywall-free-with-email`) when a lock picks a paywall made from
  it. Neither says `{plan}`. A lock can still pick a paywall that does (a members' one): there
  `{plan}` reads "a free subscription" (`rulePlanWords`), and the Access dialog's paywall choice
  (`PaywallSelect`, from the list's `namesPlan`) warns that it names a plan.
- **Free reads** (`meter: true` on a lock) let a visitor without access open N locked pages or
  answers a month (`site_settings.paywall_meter`, `{ reads }` from 0 to 30, default 3; 0 turns
  them off), counted on the server in `paywall_reads` (`subject`, `month` in the site's time
  zone, `target`: a page's id or `answer:<id>`). The subject is the account (`u:<id>`) when
  signed in, else the account this browser's reader is linked to, else the reader (`r:<id>`,
  from the signed, httpOnly `site_reader` cookie, kept a year). Signing in links the browser's
  reader and moves its reads to the account, so signing out or clearing the cookie counts on from
  the account. `readers.meter` returns null, and the lock stays shut, for bots and crawlers (an
  empty user agent included), admins, free reads off, or a signed-out browser past the network's
  mint limit. The meter is soft, as every metered paywall's is: it counts a browser, and a
  visitor who isn't signed in and clears cookies or opens a private window gets a new reader with
  new free reads. What keeps that from going far is the network, an address block (an IPv4
  address, or an IPv6 address's /64: `addressBlock` in `lib/client-ip.ts`), whatever the user
  agent says: a network starts at most 60 new readers an hour (`readerMints`, in each server
  process), and readers less than a day old share 20 times the month's free reads a day per
  network (`paywall_source_reads`, keyed on an HMAC of the block, `freshReadsPerMeter`). Readers a
  day old or more are never counted, so an office, campus or
  phone network's regulars read on; the limits are set high for that, and a determined visitor
  rotating networks still gets more. Past the day's share, a new reader's meter says `capped`
  and its lock shows "Too many free reads from your network today. Leave your email or sign in
  to keep reading." ("Sign in to keep reading." on a lock without the email rule,
  `meterCappedWords`) until the next UTC day. A cookie we signed for a reader since pruned counts
  as no cookie: a new reader is made through the same limits. Don't put anything behind free reads
  that must never leak: use a rule without them. A
  link's preload (the router's `defaultPreload: "intent"`) asks with `?preload=1`
  (`meterPreloadParam`), which `readers.meter` ignores, so hovering a link never uses a read: the
  visit asks. The client drops such an uncounted copy from the cache once nothing shows it
  (`preloadUncounted` in `features/paywalls/preload.ts`), and the site header and footer that
  answers and tools borrow from a page (`ensureSiteChrome`) are always fetched that way. A page
  read already this month opens again for nothing, from one query and no lock (`take`'s fast
  path); a new one uses a read while any are left, under a per-subject advisory lock so two tabs
  can't both take the last, with the month's count and whether this target is in it read in one
  query. The browser's reader row is read once a request (`current`), and an answer's lock once
  (`answerLockAt` in `app.ts`). Pages, paywall variants and answers decide alike through
  `meterOpen` (`modules/paywalls/site.ts`), which asks only when the lock allows a read and doesn't
  pass the visitor. An opened page is sealed as a member's would be (its Locked blocks still decided on
  their own rules), with a `metered` note node where its paywall would be ("2 of 3 free reads
  left this month." and the plans), and the answer carries `meter` (`limit`, `used`, `left`,
  `resets`, `opened`). Past the last read the page stays sealed, with "You've used your 3 free
  reads this month." ("your free read" for one) over the paywall. Pages and answers draw these
  with the same `LockNotes` and `MeterNote` (`features/site/paywall/notes.tsx`). The HTML route
  renders a metered page for any browser that isn't a bot, minting its reader before that render
  (`readers.renderCookie`, for a browser with no reader or one since pruned) and setting its
  cookie on the HTML response, the one the browser keeps, so the first paint is the counted one;
  the shared render sends no user agent, so it never uses a read. Personal renders are limited
  per reader, or per network without one (`renderKey`). A browser holding a sealed copy of
  a metered lock that didn't ask the meter (`meter` on the sealed lock, none in the answer) asks
  once more after its first commit (`PaywallReturn`, `AnswerLock`). A course's lesson is never
  metered.
- **Early access** (`opensAt`, an ISO instant) keeps the lock until then and opens to everyone
  from then on the server's clock, with no publish (`lockLifted`, read by `effectiveAccess`,
  `sealTrees` and answer locks). The editor's picker is in the site's time zone (Admin → Site
  settings), writes the moment out with its zone ("09:00 GMT on 15 December 2026, on the site's
  clock.") and adds the editor's own time when that differs. A sealed lock carries `opensAt`, and
  its paywall says "Members first. Open to everyone from …". Caches end at the lift: the
  published list carries `lifts` (the earliest of the page's or folder's date, its Locked
  blocks', and the header's or footer's), the renderer keeps a shared render no later than
  that, site search rebuilds at the earliest `until` of its entries, and the sitemap and llms
  files are kept (`max-age`) no longer than the seconds to the next `until` among theirs (see
  [SEO and crawlers](seo-and-crawlers)). A tab left open asks for the page again two seconds after
  the date, and again 30 seconds after it, when the date is within a day (`useReopenAt`).
- A paywalled answer from `/api/pages` carries `timeZone`, so its dates are written in the
  site's.
- The events prune (`pruneEvents` in `index.ts`, daily) also runs `prunePaywallReaders`: reads
  from before the month 62 days ago, networks' and addresses' day counts from before yesterday
  (`paywall_source_reads`, `paywall_link_sends`), readers older than 62 days that never read
  anything and were never linked to an account or given an address (a browser that comes back
  with that cookie counts as new, through the mint limit), and readers older than a year never
  linked to an account or an address.
  Deleting an account (Better Auth's `user.delete.before` hook, self-service or an admin's) runs
  `forgetPaywallAccount` inside the deletion: its `u:<id>` reads go first, so a failure stops the
  deletion with the account still there to delete again; its readers go with the account's row
  (the readers' `user_id` cascades).

**Sell it once (PRD 94, part C).** A lock can open for people who bought something in the
store, and a page can be sold on its own.

- **Bought a product** is the rule `{ products: [...] }` (store product ids, 1 to
  `accessProductLimit`, 20). It passes a signed-in viewer who owns any of them
  (`AccessViewer.products`, filled by `viewers.of` only when a lock on the page names products).
  What a person owns is `ownedProducts` in `modules/store/owned.ts`: the products on order lines
  of theirs, a bundle's items included, whose order is `paid` or `partially_refunded`, not
  cancelled, and whose line isn't taken back. A guest's order counts once their account has the
  order's address verified (`store_orders_email_idx` on `lower(email)`). A full refund, a cancel or
  an admin taking the line back closes the lock again. Course access reads the same viewer, so a
  community space can be for a product's buyers too (Admin → Community offers "Bought a
  product"). The Access dialog picks the products by search (`ProductsField`, Admin → Store's
  products); saving a page, folder, answer or space rule naming a product that doesn't exist
  answers 400 (`assertRuleProducts` in `modules/paywalls/product-locks.ts`). A newsletter post
  can't use it: an email reader's purchases aren't known.
- A product a lock names can't be deleted while it does: Admin → Store's delete answers 409
  `PRODUCT_IN_LOCK`, naming up to three of the locks ("The page /guide opens for its buyers, so
  deleting it would lock them out. Take it off that lock first, or archive it: archived, its
  buyers keep what they bought."). `locksNaming` looks in pages' and folders' locks, answers,
  community spaces, and Locked blocks in pages (draft and published), their translations and
  rules, test variants and components not deleted (`lockedBlockProducts` in the contracts walks
  a tree). Archiving keeps the product and its buyers' access, so it's the way to stop selling.
- The paywall of a products lock lists what's on sale and a Buy button for each (`ProductOffers`
  in `features/site/paywall/offers.tsx`, in place of the plans), from public
  `GET /api/store/offers?products=` (`lockOffers` in `modules/store/service.ts`: active, priced,
  with a variant on sale, and a course or page product only while its course or page is
  published). Buy puts the item in the cart and goes to checkout, remembering the page
  (`rememberPaywallReturn`), so the order's page offers "Back to …". A product with options to
  pick opens its own page. A course or page goes on an account: signed out, Buy is "create an
  account first" with a sign-in link, back to the page. With no Stripe keys the button shows the
  checkout preview label, as product pages do. Its click is `paywall_clicked` with target `plan`
  and plan `product`.
- Buy remembers the paywall too (`paywallSaleOf`: the paywall, page, device, source and the
  product, kept in this tab with the way back; a second Buy on the same paywall adds its
  product). Checkout sends it as `paywall` (`paywallSaleSchema`) and the order keeps it in
  `store_orders.attribution`. When Stripe's webhook marks the order paid it sends
  `paywall_converted` with plan `product`, the order, its currency and `sale`: the lines of the
  products the paywall offered, less their share of the order's discount, without the rest of
  the cart, shipping or tax (`paywallSaleConversion` in `modules/paywalls/attribution.ts`). An
  order with none of them sends none. It's first-party, like a subscription's, whatever the
  cookie banner said. Results count it as a conversion with its takings as store sales, not new
  monthly revenue.
- **Pay to unlock** (`PUT /api/admin/pages/{pageId}/unlock`, `requireAdmin`, audited as
  `page.access_changed` with the product and price) sells one page. It makes the page's own
  product the first time (kind `page`, `store_products.page_id`, unique, deleted with the page;
  `sellPage` in `modules/store/page-sales.ts`), sets its price and makes it active, and sets the
  page's lock to Bought a product naming it, with the paywall, what shows above it and early
  access as any lock. Not free reads: a read would open the whole page, so the dialog hides the
  choice and the server drops `meter` (switching a lock with free reads to Pay to unlock turns
  them off). A price must be above zero. Choosing another lock later turns the
  product back to a draft (`stopSellingPage`); its orders stay, and selling again reuses it.
  `GET /api/admin/pages/{pageId}/unlock` answers the dialog: the price, whether it's on sale,
  and how many paid orders bought it. A page product never shows in the shop, its product page
  (404), the catalogue, the product feeds, bundles or the store's agent tools; Admin → Store
  lists it, and its editor keeps its kind. It's bought once per account (checkout answers 409 to
  someone who owns it), needs an account (401 signed out), counts as delivered when paid, and
  Account → Orders links it to the page.

**Long-form writing** (`Article` in `features/site/blocks/article.tsx`, PRD 39). A guide, post or
case study written as Markdown rather than assembled from sections. Its props are `kicker`,
`title` (the page's `h1`), `lead`, `markdown` and three switches, `hero`, `contents` and
`readingTime` (all on unless set to false). With `hero` off there's no title or lead: the
article carries on from the one above it, as the part of a guide behind a lock does (the
template's members' guide, PRD 106). The Style panel's `markdown` field (`MarkdownField` in `kit/fields.tsx`)
is the formatted text editor (PRD 97; see [Admin panel](admin-panel)) in its own full-width
section, with `outline="article"` so it offers `####` too. It is written as it will look and
stored as Markdown; it commits a quarter of a second after each pause and on blur, so the canvas
shows the text as it's typed and each pause is one undo step. Opening the block, or clicking into
the field, commits nothing and adds no undo step. Under the field it counts words, minutes and
sections, with the writing checks beside them (PRD 97 part B; see [Admin panel](admin-panel)).

**Writing an article in place** (PRD 97 part B). Double-clicking the body on the canvas (or, on
an empty article, Enter or Space on its placeholder) opens the same editor in the body's place
(`Article` in `features/markdown/canvas-editors.tsx`, opened through `canvasEditing` in
`kit/canvas-text.tsx`), styled as published: the page's own `.answer-body` type and widths, so
nothing moves as it opens or closes. The cursor lands where the click was (a frame after the
editor mounts, once its videos have drawn); from the keyboard it starts at the top. It passes the
text on 250 ms after each pause, so each pause is one undo step on the page, and on Escape, Done
or choosing another layer. The writing checks sit in its footer. Links in it stay put rather
than leaving the editor. Its menus (over a selection, an image, a link) go on the page's body
above the canvas's own tools (`rich-text-bubble-canvas`, z-index 45) and follow the canvas as it
scrolls (`canvasMenuOptions`). No key in the text, its menus or its Done button reaches the page
editor's shortcuts but Escape and ⌘S (`keepCanvasKey` in `components/rich-text/commands.ts`), so
Backspace or Delete on the menu's Bold or on Done never deletes the block. The editors load with the editor's screens
(`CanvasEditorsProvider`, `features/markdown/canvas-editors.tsx`) and never on a published page;
without them, a double-click puts the cursor in the panel's field as before. Typing in place in a
58,000-character article in a production build kept every input under 10 ms at full speed, and
under 20 ms with the CPU slowed three times (PRD 97's Implementation Notes have the numbers).
Agents' proposals and translations of the block stay Markdown with their own guards. A `::video`
line (`::video{src="media:<id>" title="…"}`, from the slash menu's Video) plays a library video
as the docs play it; the page's media manifest carries its sources, so it is in the first
response too; a video in a list or a quote is refused there with the reason, and one picked
there goes in after it. A page is refused (400) when an Article or a formatted Text links to a
`javascript:` address or the like; a page saved before that check still opens, to be fixed (see
*Unsafe links* below). The
body renders with the answers' `AnswerMarkdown` (GitHub tables and lists, `skipHtml`, internal
links through the router), so it is in the server's first response like every block; `##` and `###`
get the ids `answerOutline` lists. On the canvas it renders with `LiveMarkdown` instead: the same
markup to the byte (`tests/live-markdown.test.tsx` checks the template, the answers and the docs),
cut before each `#` heading line outside code (`markdownSections`) and rendered a section at a time,
each memoised and keyed by its heading, from a deferred copy of the text (`useDeferredValue`), so
a commit in a 60,000-character article re-renders the section being typed in, not the whole text.
Text it can't cut (reference links, footnotes, HTML blocks) renders whole. Text that links
glossary terms is cut too (part B): a term links at its first mention in the whole text, so each
section starts where the linker left off in the ones before it (`useSectionTerms`), and typing in
one section re-reads only that one, and the ones after it only if it changed what they link. The outline, reading
time and "On this page" are memoised too. With two or more headings, "On this page" (`OnThisPage` in
`features/answers/outline.tsx`) sits beside the text from 1280px and folds above it below that. A
`markdown` prop may hold `pageLimits.markdown` (60,000) characters; every other string keeps
`pageLimits.string`. The template's `guides/write-an-article` and `guides/get-found` use it
(`site-template/pages/articles.ts`).

**Shared header and footer.** The pages `site-header` and `site-footer` (`siteParts`) are
drawn around every public page. They are edited like other pages but have no address of their
own. The header is a fixed 80px bar of frosted white with a hairline under it, so every page
either leaves room for it or puts it over its hero: the page's root `Page` block has a `nav`
prop, `light` (a `--nav-space` spacer under the header) or `transparent` (the hero leaves
`padding-top: var(--nav-space)` itself). On a `transparent` page whose hero is the home page's
`PhotoHero`, the bar is clear with white words until the page scrolls or a menu opens
(`nav-header-top`, `:root:has(.os-hero)` in `nav.css`). The footer (`SiteFooter` in
`blocks/global.tsx`, `blocks/footer.css`) is ink on white that warms to yellow and cools to
blue at its foot: link columns, the release-notes signup and social links beside them (a
network's bare home page, the template's `https://x.com` placeholder, is left out until the
owner sets a profile: `isProfileLink` in `kit/social.tsx`; the editor still shows it), a
hairline, the copyright, credit and language switcher, then the `ticker` text in Tanker
capitals across the full width (`Wordmark` in `kit/brand.tsx`, fitted to the width from
Tanker's glyph metrics), its foot cropped.

**Header mega menu** (`SiteNav` in `features/site/blocks/nav.tsx`, bar and motion in
`blocks/nav.css`). The bar's links are Geist in ink, 34px pills with a faint ink pill on
hover, the round search button and the yellow button on the right; it
slides away while scrolling down and returns while scrolling up or on a new page (a page too
short to scroll has no scroll up to bring it back). Each entry in the header's
`links` is a plain link unless it has `items` or `features`; then it opens a mega menu, a white
card 8px under the bar. With `items` it has three columns: the intro (`kicker`, `intro`, and `more`, the label of a
link to the entry's own `href`), the items (`label`, `text`, `icon` from `featureIcons`, `href`)
and an optional featured card (`feature.tag`, `title`, `text`, `image`, `href`). With `features:
true` (the template's Features entry, "Every feature" in the Style panel's Menu switch) it lists
the live features from the feature index as the page renders (PRD 104): each group a column of
names and `short` lines, a group of more than eleven over two columns and the small groups
sharing one (`featureColumns`), then a row with the `intro`, the entry's own link (`more`) and
`demos` (the link to every clip, "Watch the demos"). It scrolls inside the panel on a short
screen, and allows for a banner above the header (`--site-banner-offset`). The "What's built
in?" switch (Feature spotting, below) is in that last row, and in the drawer's Features fold. So
a feature that ships joins the menu with no edit to the stored header. A link with `whenLive`
(a feature's key) waits, hidden, until the feature index lists that feature as live: the
template's Community link does, so it shows the day the community ships. Its 43 links are drawn when the menu first opens
(the drawer's, while it's open), not with every page: `/features` and the footer are the lists
crawlers and visitors without scripts follow. The entry on the current feature's page has
`aria-current="page"`. The Style panel shows the fields the entry's menu uses: `kicker`,
`items` and the card for an entry of its own, `demos` for an Every feature one (`when` on each
field). For visitors a
menu opens on hover after 70ms, moves instantly to the next menu, slides between menus in the
direction of travel, and closes 200ms after the pointer leaves the header, on Escape, on a
click on the dimmed page and on navigation. Click and ArrowDown open it from the keyboard. In
the full editor a click toggles a menu and it opens in the canvas, so its text edits in place;
every field is also in the Style panel. Below 1280px the links fold into a white drawer under
the bar, opened by the round menu button, where each menu folds open with its items, card and a
44px See all link; the
Features entry folds open into one fold per group (48px rows with the count, 44px links, two
columns from 810px) and the links to every feature and every clip. Escape closes the drawer and
puts focus back on the menu button, as it does on a menu's trigger; it's handled on `document`
and marked taken (`preventDefault`), so the same press doesn't also end Feature spotting. Below 992px the button is
also full width at the foot of the drawer, and the bar keeps the visitor's "Get the code" beside the
menu button (`.nav-bar-button` in `nav.css`), so a phone's first screen has a way in; someone
signed in has "Your account" in the drawer only. To make room the brand's name truncates
(`min-w-0 truncate`) before anything overlaps, down to 320px. The changelog's "New" marker sits on the
Changelog item inside a menu, or on a top-level Changelog link.

**The header's button when signed in.** Someone signed in doesn't see the visitor's button
(`cta`, "Get the code"): they see `member` ("Button when signed in" in the Style panel, "Your
account" when empty), on the bar and in the drawer. Site pages are rendered without cookies and
shared by every visitor, so both buttons are in the HTML (`.nav-cta`, `.nav-member`) and
`<html data-signed-in>` picks one in `nav.css`, before the first paint: `index.html`'s inline
script sets it from a boolean hint in localStorage (`signedInHintKey`), every read of the session
in the browser keeps the hint and the attribute in step with it (`noteSignedIn` in
`lib/signed-in-hint.ts`, from the session query in `features/auth/queries.ts`; signing out clears
it at once), and a page the server renders for one signed-in visitor (a locked page, see
[SEO and crawlers](seo-and-crawlers)) carries it itself (`markSignedIn` in
`modules/seo/renderer.ts`). Without the attribute, or without scripts, it's the visitor's. The
hint holds no name or id and grants nothing. Neither is done in a frame (Admin → Design draws the
site as a visitor sees it), and the editor shows the visitor's button alone, to edit. "Your
account" goes to `/dashboard` until the session is read, then, for a member, where a sign-in from
the site lands (Site settings → Members' home, `membersLandingPath`); staff stay on `/dashboard`.
Only its address changes, never its words.

**Overlays (PRD 79, part C; PRD 88, parts A, B and C).** A modal, slide-in (`drawer`), banner, full
screen or corner is a page under `overlays/` (`overlayFolder`, in `reservedPaths`), built in the
same editor and published, unpublished and deleted through the page routes. Like the header it
has no address (`pageHasAddress` is false, so `/overlays/<name>` is a 404 and it's left out of
the sitemap, search and Admin → Pages); `pages.list` skips it and Admin → Overlays
(`features/admin/overlays.tsx`) lists them as cards (see *Managing them* below). Its settings are the root layer's `overlay` prop
(`overlaySettingsSchema` in `packages/contracts/src/overlays.ts`), and the box's look is the
root's own `background`, `color` and `style` (fill, radius, border, shadow, padding, max height),
so both save with the draft, undo like any edit and go live on publish. Settings saved before
PRD 88 parse unchanged: every new key has a default, so an overlay from before part B has an
empty rule and is for everyone, as before. `overlayUpgradeSettings` moves its old page lists and
countries into the rule; the editor, the verdict and the server read it through that.

- `kind` (`overlayKinds`), `position` per kind (`overlayPositions`), `width` (280–1200px),
  `phone` (`same`, `sheet`, `fullscreen` or `hidden`, per kind in `overlayPhoneOptions`);
- `backdrop` (`color`, `opacity` 0–100, `blur` 0–24px) for modals, slide-ins and full screen
  (`overlayHasBackdrop`); `entrance` (`slide`, `fade`, `scale`, `pop`, `none`, a duration of
  0.1–1.5s and an easing); a banner's `banner.scroll` and `banner.push`;
- `closeButton`, `closeOnEscape`, `closeOnBackdrop` and `closeLook` (icon or label, inside or
  outside, a colour). Everyone must be able to close it: the button, or where there's page
  around it (`overlayHasOutside`: a modal or slide-in that doesn't fill a phone) both Escape and
  a click outside;
- `triggers` (any one opens it; its rule decides whether it may): `load` (as the page opens),
  `exitIntent`, `delay` (1–600s), `scroll` (1–100%), `view` (a layer with this anchor id comes
  into view), `idle` (3–600s with no scrolling, typing, pointer or touch), `visitPages` (the
  visit's Nth page, 2–50), `siteTime` (5–3600s since the visit began, across pages), `afterForm`
  (a form id, sent on the page or in another overlay) and `click` (a click on a layer with this
  anchor id, as on a link to it). Anchor ids are a layer's `anchor` prop (`overlayAnchorSchema`).
  `countries` is from before part B: read as a country condition (and "as the page opens" when
  it was the only trigger);
- `audience` (`overlayAudienceSchema` in `packages/contracts/src/overlay-rules.ts`), "Who sees
  it": `match` (`all` or `any`) over up to 30 items, each a condition with `not`, or a group
  (`type: "group"`, its own match, up to 20 conditions, one level deep). The types, as the
  builder offers them (`overlayConditionGroups`): page address (`is`, `folder`, `starts`,
  `contains`), page language, device, country, source (`overlaySourceOf`: email from UTM tags or
  a webmail referrer, then search, social, another site, direct), referrer domain, UTM tag,
  query parameter, new or returning, visit number, pages this visit, time on the site, signed
  in, plan, on a trial, items in the cart, has ordered, product sold out, free delivery reaches
  them (the four store rules, PRD 95 part C, below), sent a form (ever, in the last N days or more than N days ago, PRD 95
  part B: `when` and `days` up to `overlayRuleLimits.formDays`, read through
  `overlayFormWindow`; unset is ever), another overlay (seen, closed or acted on), split-test
  variant, dates, days of the week, hours of the day, share of visitors (`overlayShareNumber`:
  this browser's 0–99 per overlay) and accepted cookies. Limits are `overlayRuleLimits`;
- `pages` (`show`, `include`, `exclude`) is from before part B too, moved into page conditions;
  `overlayShowsOn` reads the rule's page conditions, so the server carries an overlay only to
  pages they allow;
- `frequency`: `cap` (`always`, `session`, `days` with `days` 1–365, `once`), `closeWait` (days
  to wait after a close), `closes` (stops for good after that many closes) and `stopWhen`
  (`sent`, the default and the old rule; `acted`, its form sent or a link in it followed; or
  `never`); and `afterSubmit` (`success`, `close` after `closeAfter` seconds, or `redirect` to
  `redirectTo`);
- `paused` and `pausedLinks` (`open` or `off`), set only by Pause and Resume (part C), and
  `teaser` (`on`, `position`: a corner from `overlayTeaserPositions`), whose tab is the root's
  linked canvas `teaser` (`overlayTeaserSlot`).

`overlayBehaviour(settings, phone)` turns these into what a screen gets: its layout (a card, an
edge, a bar, the full screen or a sheet), whether it's a dialog (modal, slide-in, full screen)
or a region (banner, corner), and whether a click outside closes it. The live runtime, the
editor's stage and the gallery all draw it with `OverlayShell` (`features/site/overlays/shell.tsx`)
and `overlays.css`, so the three can't drift apart. The root is a `page` container for the
frame's own tablet and phone styles (they follow the screen); `.site-overlay-scroll`, inside the
box, is the `page` container for its content (but for full screen's, which follow the screen), so
a 480px modal's blocks are set as on a 480px page. A close button outside the box (a card's only,
never on a phone, where it sits inside) gets its own room on the screen above the box (below it
at the top), so a tall box never pushes it off.

`pageContentSchema` runs `overlayIssue` on every root, so a bad setting (a rule included) is
refused on save with the panel's own words, and `pages.publish` calls `assertOverlaySettings`
(`modules/overlays/site.ts`), which refuses an overlay without settings. A link to `#overlay-<name>` (`overlayHref`)
opens it from any button or layer on any page; inside one, `#close` (`overlayCloseHref`) closes
it. The link field (`HrefField` in `kit/fields.tsx`) has a kind switch (an address, open an
overlay, or close the overlay inside one) with an overlay picker, a warning for a deleted one and
a New overlay link.

*Admin.* `modules/overlays/` adds `GET /api/admin/overlays` (summaries),
`POST /api/admin/overlays` (`overlayCreateSchema`: a `starter` from `overlayStarters`, an
optional `title`, numbered when taken by `overlayTitleFor`, and an optional `formId`; audited
as `overlay.created`), `GET /api/admin/overlays/{pageId}/preview` (the draft as a
`SiteOverlay`, its components' instances expanded with their drafts by `expandDrafts`) and
`GET /api/admin/overlays/{pageId}/checks` (`overlayChecksSchema`: whether a published page
links to it, its targets with no page any more, and its Form blocks' forms with
their status), all behind `requireAdmin` (viewers read, only admins write). Part B adds
`GET`/`PUT /api/admin/overlays/rules` (`overlaySiteRulesInputSchema`: quiet time `off`, `visit`
or `minutes` with `minutes` 1–1440; audited as `overlay.rules_updated`) and
`PUT /api/admin/overlays/order` (`{ order }`, every id an overlay; audited as
`overlay.reordered`), kept in `site_settings.overlay_rules` (jsonb, migration
`0065_overlay-rules.sql`). Both answer `OverlayRules`: quiet time, the full priority order
(those put in order, then the rest, oldest first, by `overlayPriorityOrder`) and the site's time
zone (`site_settings.time_zone`, an IANA name, default `UTC`, set in Site settings → General
and checked by `timeZoneSchema`), which dates, days and hours follow wherever the visitor is
(`overlayClock`). Admin → Overlays lists overlays in priority order, each with a handle to drag
or move with Alt+Up and Alt+Down (focus stays on the handle; a failed move puts the list back),
and a Quiet time picker above them; viewers see both disabled. A starter
(`packages/contracts/src/overlay-starters.ts`) is its kind, settings, the frame's look, its
layers and, for one that asks for something, a form (`overlayStarterForm`): create makes that
form as a draft named after the overlay (removed again if the page can't be made), and a
starter's pages that the site doesn't have fall back to every page.

*Managing them (PRD 88, part C).* Each card in Admin → Overlays has a thumbnail of its draft
(`OverlayPreview` in `features/admin/overlay-preview.tsx`, loaded once the card comes near the
screen), its status (`overlayStatusOf`: Live, Draft, Scheduled or Paused), the plain-words
summaries (`overlayDesignSummary`, `overlayOpensSummary`, `overlayWhoSummary`; a paused one says
whether its links still open it), and its last 7 days (`week`: shows and the rate, counted by
`overlayWeeks` in `modules/overlays/results.ts`). Status chips, Kind, Goal (`overlayGoalOf`: a
form asking for an email is `list`, other answers `ask`, a link out `convert`, else `announce`),
the search and the sort (`overlaySorts`) are URL search (`overlayListSearch` in
`features/admin/search.ts`, applied by `filterOverlays`); priority moves only on the whole list in
priority order. The card's Results link, its Pause/Resume button and the menu
(`features/admin/overlay-actions.tsx`) call:

- `POST /api/admin/overlays/{pageId}/pause` (`{ links: "open" | "off" }`) and `/resume`: set
  `paused` and `pausedLinks` on the draft and the live copy in one transaction
  (`overlayWithPause`), without moving `updatedAt`, so nothing new waits to publish. Only a
  published overlay pauses (409). Saving the page keeps the stored state (`keepOverlayPause` in
  `pages.update`, and in the experiments service's `saveDraft` when a test's winner is applied),
  so an editor opened before a pause, a restored version or a winner copied before it can't
  undo it.
  Audited as `overlay.paused` and `overlay.resumed`. The live site sees it with the page's next
  answer (cached `public, max-age=60`), so within a minute;
- `POST .../duplicate`: a new draft "<title> (copy)" with its own link name, the draft's layers
  and settings, not paused, any split test unwrapped to its original, the same form
  (`overlay.duplicated`);
- `GET .../links` (`overlayLinkersSchema`: each page, part or overlay whose draft or live copy
  links to it, and under `elsewhere` the page tests and audiences' content that do) and
  `PUT .../name` (`overlayRenameInputSchema`): in one transaction, with the linking rows locked
  (`for update`), the overlay's slug becomes `overlays/<name>` and every draft that linked to
  `#overlay-<old>` (translations included) is rewritten as an edit by the admin (`updatedAt` and
  `updatedBy` move, so each shows unpublished changes and an editor opened before it gets the
  409 for a stale `baseUpdatedAt` rather than saving the old name back). The answer lists those
  that are live, which keep the old link until published. Page tests' variants (`content` and
  `base`, whatever the test's status) and audiences' content (`page_rules.content`) have no
  publish step, so they're rewritten in the same transaction and listed as `relinked`. So are
  reusable components (PRD 78, a deleted one left out): an instance shows its main's links, so
  the published copy is rewritten at once and the draft as an edit (`updatedAt` and `updatedBy`
  move, so a component editor opened before it gets the 409), each listed in `rewritten` as
  "<name> (component)" (`overlay.renamed`, 409 when the name is taken);
- `POST .../test` (Test it): wraps the root's layers in one SplitTest
  (`wrapChildrenInSplitTest` in `packages/contracts/src/section-tests.ts`; the teaser canvas stays
  put) with a draft experiment of two arms whose goal is `overlay_converted` for this overlay
  ("Acted on this overlay"), then opens the editor. Refused (409) with nothing made when it's
  empty or has a split test already (`overlay.test_created`; the experiment's own history has
  it too);
- `GET .../results?days=7|30|90` and `.../results/export` (CSV, `overlayResultsCsv`): see the
  results page below. The CSV is counts with no one in it, so viewers download it too
  (`csvExports.content`, PRD 114).

Every write is admin only and audited; viewers see the cards, the results and a menu with Open
in the editor, See results and Copy link only.

*Results.* `/admin/overlays/<id>` (`features/admin/overlay-results.tsx`, window `?days=` 7, 30 or
90, 30 by default) reads `overlayCounts` (`modules/overlays/results.ts`): `overlay_shown`,
`overlay_closed` and `overlay_converted` for this overlay from `analytics_events`, from the start
of the window's first UTC day (`windowDays`, as Admin → Analytics), so its numbers match
Analytics for the same window. Tiles (shows, conversions, rate, closes) with sparklines, a chart
by day, then shows, conversions and rate by trigger (`overlayTriggerLabels`), page (top 25),
device and source (`overlaySourceOf`), how it was closed (`overlayCloseHowLabels`), and its
form's answers (a link to the form's inbox filtered with `?overlay=<id>`). Events from before
part C have no device or source and count as "Not recorded". The CSV holds the same rows, with
cells that would run as a spreadsheet formula escaped.
The cookie banner gates these events, so every place a show count appears (the tiles, the chart,
the tables' headings, the list's card, and a paywall's report) says it counts visitors who
allowed analytics, with why in a tooltip (`ShowsLabel`, `ShowsWhy` in
`features/admin/shows-label.tsx`, PRD 95).

New overlay (`features/admin/overlay-new.tsx`, `/admin/overlays/new`) is a gallery of
`overlayStarterList`, each card drawn by `OverlayShell` in `stage` mode over a sketched page in
a 1080×675 screen scaled to the card, with the site's styles and a form sample
(`SiteContext.formSample`). A card draws its preview only while it's near the gallery's
scroll area (`useNear`: one IntersectionObserver shared by every card on `[data-gallery]`,
reaching a screen above and below) and drops it again once it's far, so 49 live renders don't
all stay mounted, and draws it in a transition (`startTransition`), so a filter tapped while
previews draw isn't held up or lost. Its search (`q`, matching the name, description, goal, kind, what opens it and where it fits) and filters,
`goal` (a goal or `blank`), `kind` and `fit` (`overlayFits`: any page, pricing, articles and
docs, after sign-up), are URL search (`overlayGallerySearch` in `features/admin/search.ts`); each
chip is a link that keeps the other filters, marked current by the router, and each row keeps
its label on a phone. Unfiltered, the cards are grouped by goal (Grow your list, Ask your
visitors, Convert, Announce, Engage, Start blank) with a line on each. A card replays its
entrance on hover and focus; its "Use this" button is stretched over it, and one click creates
and opens the editor. Viewers see the gallery without the buttons.

*The starter library (PRD 95, part A).* `overlayStarters` (in `overlays.ts`) lists 58: ten to
grow a list, eleven questions, eleven to convert plus PRD 94's five paywalls, nine announcements,
two to engage, four to sell in the store (part C) and a blank of each kind. Three of them carry PRD 95 part B's growth blocks: "Join
the others" (`social-proof`, a corner with a Social proof line and a Start free button), "Which
plan is right for you?" (`plan-quiz`, a modal on /pricing with the Plan quiz) and "What's new"
(`whats-new`, a corner with the What's new block); see "Growth blocks" below. The tenth list starter, "Sent by a friend"
(`sent-by-a-friend`, PRD 100 part B), is a corner whose audience rule is a `query` condition on
the newsletter's referral parameter (`friend`, written out in `list.ts` because importing
`referralParam` would loop back through the page contracts; a unit test keeps them equal), and
its form's signup carries the referral code (see [Newsletter](newsletter)). Each lives as data in its goal's module under
`packages/contracts/src/overlay-starters/` (`list.ts`, `ask.ts`, `convert.ts`, `announce.ts`,
`engage.ts`, `paywalls.ts`, `shop.ts`, `blanks.ts`), built from the helpers in `kit.ts` (`card`, `bar`,
`corner`, `formBlock`, `countdown`, the fields and form builders, `onPages`, the looks). A
starter is `{ name, description, goal, kind, fit, look?, settings?(base), form?(), content(make) }`:
`settings` gets its kind's defaults and returns what suits it (trigger, pages, rule, frequency,
phone layout); `form` returns the definition the draft form starts with; `content` gets the
title, the new form's id and the site's `zone`, and `overlayStarterContent(id, { zone })`
builds it. Copy never invents a fact: what only the admin knows is a word in braces (`{code}`,
`{date}`, `{download}`, `{event}`, `{feature}`, `{discount}` and so on), a link only the admin
knows (a social profile, a contact address, an event or launch page) starts empty, and a
Countdown starts with no time on the site's clock. `overlayPublishProblems` warns of each
(`fillInProblems`): `placeholder` for the braces left (`overlayPlaceholdersIn(content,
{ paywall })`; a paywall's `{page title}` and `{plan}`, `overlayLiveTokens`, are filled in on the
page and don't count), `link-missing` naming each button with a label and no link
(`overlayUnlinkedButtons`), and `countdown-unset` (`overlayUntimedCountdowns`). They're warnings,
so an admin can still publish. `withOverlaySamples` fills the gallery's cards only: braces from
`overlaySamples`, and an empty Countdown counting to a week from now at 17:00 (`countdownStart`)
(Plans' label is left alone, and an empty Video shows as the room it takes). A starter's form is made with its Thank you screen designed
already (`defaultFormScreen("success", settings, { again: false })`): asked once, in an overlay,
it offers no Send another, which would count a second score from the same visitor. Adding one:
an entry in its goal's module, its id in `overlayStarters`, and the two starter tests
(`apps/server/tests/unit/overlay-starters.test.ts` checks every one's settings, layers, form
and copy; `apps/web/tests/overlay-starters.test.tsx` renders every card and checks each control
has a name and no braces show) cover it.

*"Until they answer" (PRD 95, part B).* A starter's rule can name the form made with it before
it exists: `overlayStarterOwnForm` (`starter:own-form`), written with `unanswered(days?)` in
`kit.ts`. `overlayStarterContent` swaps it for the form it's given (`withStarterForm`): create
passes the new (or chosen) form, and with none those conditions go, with any group left empty. NPS shows to signed-in or
returning visitors who haven't sent it in the last 90 days; How did you hear about us? and Which
best describes you? show until they're answered. A sent form's time is kept in the browser
(`site-forms-sent-at`, `noteFormSent`); a send from before times were kept is dated at the next
visit (`datePastForms`), and one with no time counts as just now. Would it show? asks how many
days ago each dated form was sent.

*Store starters (PRD 95, part C).* The goal `shop` ("Sell in the store") has a free delivery bar,
a cart reminder, back in stock and a first-order discount, with four rules in the builder's
"Their shopping" group: `cart` (items in the cart, from the browser's count hint), `ordered`
and `freeDelivery` (server facts in `GET /api/site/visitor`), and `soldOut` (the product on
the page, read only for an overlay whose rule needs it, `overlayReadsProduct`). Would it show?
asks for each. Two store blocks go in overlays: Free delivery, whose `{amount}` and `{left}`
are its own words, so publishing doesn't ask for them (`overlayPlaceholdersIn` skips them
inside it), and Discount code, which the server fills in (`withDiscountCodes`): an overlay
whose code isn't chosen or doesn't work isn't carried at all, and `{code}` and `{discount}`
anywhere in it are the code's. A Discount code with no code chosen is the `code-unset`
publish warning, and stands in for the `{discount}` placeholder warning. Free delivery goes on
pages too; Discount code only in overlays, since only an overlay's gets its code: a page's
Insert tab and quick actions (`insertHidden`, one set for both) and a component
(`componentRefusedBlocks`) leave it out. Gallery cards show a
sample store (`sampleFreeDelivery`, `sampleDiscount`, set by `withOverlaySamples`). The rules,
the blocks and back in stock's `stock` destination are in [Store](store), Overlays for the
store.

*In place (PRD 95).* Kind `inline` ("In place") is part of the page: `settings.inPlace.at` is
`article` (after the top-level section holding the page's article: an `Article`, `PostArticle`
or `CustomerStory` block, or a layer drawn as `<article>`, as a post's preset lays it out; the end
when there's none) or `end`. `inPlaceOverlays` in `modules/overlays/site.ts` picks up to
`overlayInPlacePerPage` (3) for the page, published, not paused, shown on it by its rule's page
conditions (`overlayShowsOn`) and not stopped by an ended countdown, and `pages.site` returns
them as `inPlace`. `page.tsx` adds a node for each (`withInPlaceOverlays`, an `InPlaceOverlay`
block) to whichever version of the page the visitor gets, and `loadSite` fetches its forms with
the page's own, so it's whole in the server's HTML and nothing jumps; it removes any `InPlaceOverlay` node saved in the page first, so only the server's
choice shows; `features/site/overlays/in-place.tsx` draws it in the overlay's own box like
PRD 94's paywall in place, and sends `overlay_shown` (trigger `place`) once it scrolls into view
and `overlay_converted` when its form is sent or a link in it is followed. If its countdown stops
the overlay, it goes once the time passes while the page is open (`useCountdownEnded`), except in
a preview. It has no triggers, frequency, teaser or close button; the editor's stage draws it
over the page behind, and its "Preview on page" is greyed out with a tooltip saying it shows
inside its pages once published.

The docs and the answers aren't site pages, so they get theirs from `GET /api/site/in-place?path=`
(and `language`; public, cached for a minute; `overlays.inPlaceAt`), the same choice for an
address no page answers, less any overlay that doesn't name it: `inPlaceOverlays(..., { named:
true })` keeps one only if `overlayNamesAddress` finds a page or folder in the address's own
first folder in its page list (Only these pages) or in a page condition that isn't "is not"
("/docs/*" or "in /docs" names /docs/forms). One set for every page stays on the site's
pages, so deploying this drew none of a site's own overlays, or the forms in them, on its docs
and answers; the template's Was this helpful?, which names both, comes with the site patch
(`showcase-gate.test.ts`). Their routes' loaders fetch it and its forms with the page
(`ensureInPlaceAt` in `features/site/overlays/in-place-queries.ts`) and `InPlaceAt`
(`in-place-at.tsx`) draws them after the text, so they're whole in the server's HTML too (PRD
106). `hydration.spec.ts` checks both: the guide's launch checklist and an answer's Was this
helpful?. A crawl of the docs asks for one address after another, so the service reads the
published overlays (`live`, which `GET /api/site/overlays/{name}` uses too) at most once every
ten seconds per language, and forgets them after any change to the site: its own writes, and
`clearSite` in `app.ts` (each admin or agent change, a scheduled publish), which `apiRoutes`
hands `overlays.forget` through `onSiteChange`. An overlay written straight to the database (a
script, the site patch from the command line) shows within the ten seconds.

*Countdown (PRD 95).* The Countdown block (`site/blocks/countdown.tsx`, settings in
`features/editor/countdown-block.tsx`, rules in `packages/contracts/src/countdown.ts`) counts to
`at` (the picker's local time) in `zone` (the site's time zone when it was set), as Tiles or One
line, left or centred. Once it's over it says `endedText`, hides, or (`ending: "overlay"`)
stops the overlay it's in: `overlayCountdownEnded` keeps an ended one out of `publishedOverlays`
and `inPlaceOverlays`, and the runtime won't open one whose time has passed since the page
loaded. The server renders dashes for the numbers and the client hydrates the same markup, then
reads its clock and ticks every second until it's over (`apps/web/tests/ssr-countdown.test.tsx`
checks the two match), so an ended "hide" or "text" countdown shows dashes until hydration.

*Growth blocks (PRD 95, part B).* Three blocks in the Insert panel's Marketing group
(`site/blocks/growth.tsx` and `growth.css`, rules in `packages/contracts/src/social-proof.ts`,
`plan-quiz.ts` and `changelog.ts`), each fitting a page's column between sections or the box of
an overlay or layer it's in, and taking its colour from it:

- *Social proof* says a real count in a line of the admin's ("Join {count} people already using
  it."): verified people who aren't banned (`signups`) or organisations paying for a plan now,
  by a live subscription or a prepaid grant (`customers`), never the sample workspace's. `GET
  /api/site/proof` (`modules/proof/`, public, cached five minutes on the server and in the
  browser) rounds each down to two figures (`socialProofRound`: 123 says 120, 4,567 says 4,500)
  and sends null below its floor (`socialProofFloors`: 100 people, 10 customers), so a new site
  says nothing rather than something small; the block's own `minimum` can only raise the floor.
  Visitors see "1,200+" or no line at all; the editor shows the line with a note saying what
  visitors see or why they see nothing yet. `{count}` is filled in on the page, so it's not one
  of the starters' braces.
- *What's new* shows the changelog's newest entry (`latestChange`): the date, its title, its first
  point as plain text and a link to its day on /changelog (each day's `<li>` has the date as its
  `id`). It hides once the entry is older than its window (`within`: 7, 14, 30 or 90 days, or
  always), and while there's no changelog.
- *Plan quiz* asks how many people, how many projects and which features (`planQuizQuestions`,
  from the plans' limits and entitlements in `billing.ts`, leaving out a question every plan
  answers the same way) and recommends the cheapest plan that fits (`recommendPlan`), with its price, why it fits, a sign-up button (with the trial
  when it has one) and a link to compare every plan. Past the biggest plan it says which comes
  closest and points to /contact. Focus moves to the answer, and Start again goes back to the
  first question. It runs in the browser and sends nothing.

An overlay that would be empty is left out on the server, like an ended countdown: the pages
service is given `siteFacts` (the changelog's newest date and the proof counts, from
`app.ts`), and `withoutStaleFacts` (`modules/overlays/site.ts`) drops a carried or in-place
overlay whose What's new is past its window or whose Social proof has no count yet, asking for
either only when an overlay has that block. The overlays service gets the same `siteFacts`
(through `apiRoutes`) and drops them from `live` too, so a link to one, by name from `GET
/api/site/overlays/{name}`, opens nothing (PRD 95, part C). `loadSite` fetches the counts and the changelog with
the page when a block on it or in an in-place overlay shows them, so the server's HTML holds
them (`apps/web/tests/ssr-growth.test.tsx`), and in the browser for carried overlays. The
overlay gallery's cards pass `samples` in `SiteContext`, so its growth cards show
`socialProofSample` and `latestChangeSample` instead of asking. The three blocks are template
point 54 only because the home page's hero and `customers/this-site` count `siteBlockNames`.

*The editor.* An overlay's canvas is a stage (`features/editor/overlay-stage.tsx`): the overlay
drawn over a page of the site at the breakpoint's screen (`stageHeights`), read only and dimmed
by the backdrop, at its kind's place and width, with its phone layout on Phone. "Behind it"
(`?behind=<pageId>`, or `none` for a plain canvas; `behindDefault` picks the first page it shows
on, else home) and Play (`replayOverlayEntrance`) sit in the toolbar. The page behind renders in
its own read-only `Editor`; the frame (the root, labelled Frame in Layers and outlined on the
canvas) is selected from Layers or its edge. With the frame selected the Style panel has two
tabs (`?panel=overlay|style`): Overlay (`OverlayTab` in `features/editor/overlay-panel.tsx`),
whose parts (`overlaySections`: Design, Opens when, Who sees it, How often, After sending,
Teaser, the open one in `?section=`) each show a summary while folded and keep a refused value in the panel
beside its reason, unsaved; and Style (`FrameStyleSections` in `layout-panel.tsx`). The top bar
has the `#overlay-<name>` badge and "Preview on page" (greyed out for In place), which opens the first published page its
triggers run on (`overlayPreviewPath`) with `?overlay-preview=<id>` for this admin only, and a
bar (`overlays/preview-bar.tsx`) that fires each trigger by hand and shows "Would it show?" for
this browser on that page, as the live site decides it, with each reason. A paused overlay has a
Paused badge beside its name; it's resumed from Admin → Overlays.

*The teaser (PRD 88, part C).* Turning on "Show a teaser" in the Teaser part opens the Teaser
screen (`?screen=teaser`, in `features/editor/search.ts`); with a teaser on, the canvas toolbar
has an Overlay/Teaser switcher (`StageControls`). The same Frame stays mounted (Craft reads its
data once): the screen only changes `SiteContext.teaser`, and the Page primitive then renders the
root's linked canvas `<Element id="teaser">` instead of its children, made the first time with
a dark pill reading "Open the offer". The stage draws it at its corner as a corner card with no
backdrop, close button or entrance. It saves in the draft (`ROOT.linkedNodes.teaser`), so it
translates, undoes and publishes with the overlay; the publish checks and Test it leave it alone.

*Who sees it.* The part holds `RuleBuilder` (`features/editor/overlay-rules.tsx`): Show when
(All match or Any match), the conditions as cards, each with its fields, "is not" and a
sentence (`overlayConditionSentence`), Add a condition (by kind) and Add a group. Folded, the
part reads the rule as one sentence (`overlayWhoSummary`: "Everyone, on every page" for none).
Below it, `RuleChecker` ("Would it show?") runs `overlayVerdict` on a visitor described in
fields for the conditions the rule uses, or "fill in this browser", and lists a yes, no or not
yet known per condition with why (`VerdictList` in `site/overlays/verdict-list.tsx`). It leaves
out how often and quiet time, which depend on each browser's history. The lists it needs
(forms, overlays, tests, languages) come from `useRuleLists`.

*Forms in place.* A Form block's form field is `FormPlace` (`features/editor/form-place.tsx`): a
searchable picker of the site's forms with their status and question count (`fields` on
`formSummarySchema`), New form (`createForm` with the `email` template, named after the overlay,
or "<page> form" on a page, and chosen at once; audited as `form.created`), Edit fields, and
"On the canvas", the screen switcher. Edit fields opens the form's Form screen canvas (the Forms
page's Build tab, `FormCanvas`) in a sheet over the editor (`forms/admin/fields-sheet.tsx`, a
`[data-workspace]` dialog loaded when first opened). It saves the draft and its layout as the
Forms page does and has the canvas's own undo; the sheet meets the forms editor in one place,
`useFormFields` in `forms/admin/form-fields.tsx`. Done (or Escape, or its close button) sends
what's waiting. When something can't save (a problem in the form, a failed save, someone
else's newer version) it stays open and asks before closing without those changes; Reload
fetches only the form again and carries on from it. Escape first leaves a field being typed in,
then closes a panel over the canvas and lets go of the selection, then closes. On close the
form's queries refresh, so the Form block shows the new draft. The switcher's choice is view state, not content: a module store
keyed by the block's node id (`showFormScreen` and `useShownFormScreen` in
`site/kit/form-screen.ts`), never saved, undone or read live. The Form block's editor view
(`DraftForm` in `site/blocks/form.tsx`) reads it and, for Thank you, Error or Closed, draws that
screen of the draft (`FormScreen` with `formScreenContent`, the designed screen or its default)
under the block's heading, with a note and "Show the form". Choosing another form puts it back
on the form. The editor ignores its own shortcuts while a `[data-workspace]` sheet is open
(`workspaceOpen` in `autosave.tsx`).

*Publishing.* Publish, for a page or an overlay, runs `usePublishChecks`
(`features/admin/publish-checks.tsx`, also used by the overlays list's row menu, which toasts
why when it can't publish): it saves, then checks the draft. An overlay gets
`overlayPublishProblems` from its checks: nothing opens it (no automatic trigger and no
published link), a target with no page, a banner over a third of a phone screen, and a form
that's a draft, closed or missing. The banner is measured at a phone's screen
(`overlayPhoneScreen`, 390 wide) off screen by `admin/phone-measure.tsx`, whatever the canvas
shows and from the list too. A page gets `formPublishProblems`: a Form block whose form is a
draft or was deleted. With none it publishes at once. Otherwise a dialog lists them, each with
Fix (which opens the Overlay tab at its part) where it's a setting, and offers its draft forms
(ticked by default; Publish both). They go in one call, `POST /api/admin/pages/{pageId}/publish`
with `{ forms }` (`pagePublishSchema`; admins only, as every publish): `pages.publish` runs
`forms.publishWithin` in its transaction, so all of them go live with it or nothing does, and
the audit log has `page.published` and a `form.published` per form (`details.with`). A form
named that isn't on the page is a 400; a body with no content is read as `{}`
(`emptyBodyAsJson` in `lib/openapi.ts`). They are warnings: it can publish anyway. Schedule runs
the same checks first. A scheduled publish can't ask, so the runner refuses one while a form on
the page is a draft or gone (`assertFormsLive` in `schedules.ts`; the schedule fails with the
reason), and the dialog offers to publish those forms now instead. Saving an overlay refreshes Admin → Overlays; the dashboard's
page counts and the pages list leave overlays out, and the media library names one
"Overlay: <title>".

*Live.* `pages.site` adds `overlays: SiteOverlay[]` only when the page has any. It reads every
published overlay (`publishedOverlays` in `modules/overlays/site.ts`, alongside the page's other
queries) and `carriedOverlays` keeps, highest priority first, those with an automatic trigger
or an anchor click whose rule's page conditions allow the page (`targeted`) and those a link
opens (`overlayNamesIn`): in the page, header or footer, in its running tests' variants or its
audiences' content, or in an overlay already carried (so one overlay can open another), at most
`overlayLimits.perPage` (10). Each carries its `priority`, and the page answer carries
`overlayRules` (quiet time and the time zone). Their images join the page's media manifest and
their split tests its running experiments. With
none, `page.tsx` loads nothing; with some, the lazy `features/site/overlays/runtime.tsx` mounts
after hydration, so the server's HTML never holds an overlay, but for one room. It loads only
while one of them can still open without a link (`overlaysMayOpen` in `overlays/facts.ts`, PRD
106): a click on its anchor layer, its teaser, or an automatic trigger on a page its rule allows,
not paused, that how often it shows still lets through. A visitor who closed the site-wide
banner for good loads none of it on the next page; a link to an overlay still loads it then
(`useOverlaysWanted`). A top banner
that makes room (`banner.push`) and opens as the page opens with no other trigger
(`overlayOpensOnlyOnLoad` in contracts; `overlayRoomOn` in `overlays/room.tsx`; only one whose
rule asks nothing but the page, since who the visitor is, where they're from and what they've
done are known only later) is drawn by the server in the page's flow above the header, unseen
and out of reach (`BannerRoom`): its height is the room, so the page never jumps. A line of
script after it (`roomScript`, running `holdRoom`, in `overlays/room-script.ts`) reads this browser's storage before the
first paint by the runtime's rules: how often (`site-overlay:<id>`, "this visit" read from
`site-visit` and its 30-minute timeout); quiet time leaves banners be (PRD 106). A paused banner
keeps no room. A banner that isn't due takes no room, and the fixed header moves below one that is
(`--site-banner-offset`). That offset is on the root, so every change restyles the whole page:
the script, the room and the opened banner all measure it the same way
(`getBoundingClientRect`) and write it through `setBannerOffset`, which writes only a new value,
so hydrating and opening over the room cost nothing. Opened over its room, the banner is drawn
once: the room lets its copy go and keeps its height, following the open banner's layout size
(`adoptBannerRoom`), until it closes. The runtime arms that banner like any other, so priority applies:
when another overlay opens first, or its verdict says no, the room goes (`releaseBannerRoom`),
and it opens later, if it still may, making its own. A push banner with any other trigger keeps
no room and moves the page down as it arrives; the Overlay tab says which.

*Paused, teasers and languages (PRD 88, part C).* `carriedOverlays` marks a paused overlay not
`targeted`, so no automatic trigger arms, and the runtime skips `settings.paused` too; a link or
its anchor layer still opens it unless `pausedLinks` is `off`, when it isn't carried at all and
`GET /api/site/overlays/{name}` answers 404. A paused overlay's room and teaser go with it. On a
translated page, `pages.site` and `GET /api/site/overlays/{name}?language=` serve each overlay
through `overlaysInLanguage` (`modules/overlays/site.ts`): one with a published translation in
that language carries the translation's title and layers with the overlay's own live settings,
so a translation never changes how it opens, who sees it or whether it's paused; the rest stay in
the default language. The runtime asks for a linked overlay in the page's language
(`publishedOptions(name, language)`, `["site", "overlay", name, language]`).

A teaser shows once its overlay is closed without being acted on, for the rest of that visit
(`noteTeaser`/`teaserDue` in `overlays/seen.ts`: the visit id it was closed in, kept with its
other history in `site-overlay:<id>`), on pages it's targeted on and on the page it was closed
on. Hiding it (`hideTeaser`) or acting on the overlay ends it for the visit. Only the highest
priority one shows; none while an overlay or the cookie banner is open; not when paused or on a
phone where it's hidden. `TeaserShell` (`overlays/teaser.tsx`) portals a full-screen
`pointer-events: none` root (a `page` container, like an overlay's) with the tab in its corner:
the drawn tab is inert and `aria-hidden`, under one `<button>` named by the tab's words
(`overlayTeaserText`) or "Open <title>", with `aria-haspopup="dialog"` for a dialog, and a small
Hide button. It never takes focus by itself; it enters with a short slide, a fade under reduced
motion. Opening it shows the overlay with the trigger `teaser` (explicit, like a link: it takes
focus, ignores quiet time and doesn't count towards it), and focus goes back to the tab after.

*Opening one by name.* A click on a link to `#overlay-<name>`, `?overlay=<name>`
(`overlayAddressParam`) or `#overlay-<name>` in the address (on arrival, typed in or gone back
to), `window.site.overlays.open("<name>")` and a `site:open-overlay` event with
`{ detail: { name } }` open it whatever its rule, how often it shows and quiet time
(`isExplicitOverlayTrigger`), on any page. `useOverlayRequests` (`overlays/context.ts`) listens
from the first paint: a request made before the runtime is up waits in `summonOverlay` and makes
the page load the runtime (`useOverlaysWanted`), even on a page that carries none. An overlay
the page doesn't carry is fetched once by name from `GET /api/site/overlays/{name}` (published
only, its components' instances expanded by `expandLive` like a page's, `public, max-age=60`,
404 for a draft or none, through TanStack Query
`["site", "overlay", name]`); an unknown name does nothing. The address is tidied after
(the hash dropped). When one opened by its address closes, focus goes to the first link to it
a visitor can reach (`linkTo`: not inert, hidden, `aria-hidden` or `tabindex="-1"`, and
visible by `checkVisibility`); opened from code or the event, to what had focus before. A click
on a layer whose anchor id is an overlay's `triggers.click` opens it the same way. The runtime
makes such a layer, unless it's already a control, a button (`data-overlay-anchor`,
`role="button"`, `tabindex="0"`, `aria-haspopup="dialog"` for a dialog), watched by a
`MutationObserver` as the page changes, and opens it on Enter or Space; a click on a link,
button or field inside it does its own thing. A screen reader reads a button's children as its
label, so a link inside an anchor layer is heard as text there.

One overlay shows at a time; a modal, slide-in or full screen is `role="dialog"` with
`aria-modal`, takes focus, wraps Tab, locks scroll (`useScrollLock`), closes on Escape and gives
focus back to where it was (the link that opened it, or what had focus when it opened itself); a
banner or corner is a labelled `region` that never locks scroll and, when it opens by itself,
never takes focus (if focus is in it when it closes, focus goes back too). Entrances
(`overlays.css`, from `--overlay-from` over the entrance's duration and easing) sit behind
reduced motion.

*Automatic triggers and the verdict (PRD 88, part B).* Each automatic trigger listens only on
pages the overlay is `targeted` on. Exit intent is `isExitIntent` under `(hover: hover) and
(pointer: fine)` (a `mouseout` with no `relatedTarget` at `clientY <= 10`); elsewhere it's
`isPhoneExitIntent` (a quarter of the screen back up within 400ms after reading a third of the
page) or the tab becoming visible again after more than `overlayTabAwayMs` (10s) away
(`isTabReturnExitIntent`), so phones and tablets both get it. `view` uses an `IntersectionObserver` on the anchor
layer; `idle` restarts on scroll, keys, pointer and touch; `visitPages` and `siteTime` read the
visit (`lib/visit.ts`); `afterForm` hears a form sent on the page or in another overlay. When a
trigger fires, the runtime asks `overlayVerdict` (`packages/contracts/src/overlay-verdict.ts`),
the one function the runtime, the checker, the preview bar and the tests share (the server
reads only the rule's page conditions, through `overlayShowsOn`): the rule (`browserFacts` in `overlays/facts.ts`: the path, language, device by
the site's phone breakpoint, else the user agent, with an iPad that says it's a Mac (`Macintosh`
and `maxTouchPoints > 1`) a tablet (`deviceFrom`), the referrer's host (a condition matches
when it contains the value, case-insensitive, `www.` dropped), UTM tags, query, visit number, pages and seconds this
visit, forms sent, other overlays' history, test variants, consent and the browser's seed), the
phone setting, how often (`overlayDue` with closes and the wait after one) and quiet time. It
answers `yes`, `no` or `maybe` with a reason per part; `maybe` means only the server's facts can
decide. Those (`overlayServerNeeds`: country, signed in, plan, trial) come from
`GET /api/site/visitor` (`siteVisitorSchema`: `country`, `countryHeader`, `signedIn`, `plan`,
`trial`, never who they are; `private, no-store`), asked once and only when a rule on the page
needs them (`visitorOptions`, `["site", "visitor"]`); a failed answer reads as unknown, which
never matches. The country comes from the proxy's header set in Site settings (PRD 61). With
none set (`countryHeader: false`), a country condition's reason says so, the checks route
returns `countryHeader` so the rule and "Would it show?" warn and link to Site settings →
Countries, and publishing warns (`country-unknown`).
`GET /api/site/country` stays for pages loaded before this release; the site no longer calls
it. When several fire at once, `overlayPick` opens the highest priority that's allowed, and the
rest wait for it to close; after each pass `flush` looks at the queue again, so an offer made
while it ran isn't lost. Quiet time `visit` lets one overlay open by itself per visit;
`minutes` one every N minutes. When the minutes are all that stands in the way, the verdict's
`quietUntil` says when they're up and the runtime tries once more then, waiting only the rest.
Links never count. Automatic triggers wait while the cookie banner asks, and on a site that
asks by region until the server has said whether it asks this visitor (`useConsent().deciding`),
so a popup never opens over a banner about to appear: one interruption at a time. The
exception is a top banner that makes room and opens as the page opens: the page already holds
its room, so it opens over it rather than leave an empty band above the header until the
visitor answers.

*The pricing page.* An overlay that interrupts (anything but a banner, `overlayInterrupts`)
doesn't open by itself on the pages where buyers decide (`overlayQuietSlugs`: `pricing`),
unless it was made for them: its rule names the page (a page condition, not "is not", as the
Pricing nudge starter's "page is /pricing") or its older page list does. `overlayShowsOn`
decides it, so `carriedOverlays` marks the rest not `targeted` there; a link still opens them.

*On a phone.* A corner or banner whose phone layout is a bottom sheet covers the page, so there
it's a dialog like any other (`overlayBehaviour`: `role="dialog"`, `aria-modal`, labelled by its
title, a backdrop, Escape, focus taken and given back). On a desktop a corner card stays a
labelled region beside a page that's still usable.

*Frequency and consent.* What this browser has seen of an overlay (when it last opened by
itself, whether its form was sent or a link in it followed, how often and when it was closed:
`OverlayHistory`, with the visit it opened in) is kept in `localStorage` under
`site-overlay:<id>`, and when and which overlay last opened by itself, in which visit, under
`site-overlays:quiet`, with an in-memory fallback when storage is refused (`overlays/seen.ts`).
Closing one after its form was sent counts as sent (`overlay_closed` with `how: "form"`), never
towards its closes or the wait after one. The visit facts (`site-visit`, `site-visits`,
`site-seed`, `site-forms-sent`, `site-forms-sent-at`, `site-variants`) are in `lib/visit.ts`,
counted by `noteVisit` on every page view, overlays or not. The same page view keeps the visit's
landing (referrer and UTM tags, `rememberLanding` in `features/audience/api.ts`) for the tab,
so a form sent pages later, in an overlay, carries where the visit came from. A visit (`site-visit`: its id, start, last page view,
pages, referrer and UTM tags) is in `localStorage`, so every tab shares it, and the next page
view after `visitTimeout` (30 minutes) without one starts the next; with storage refused it
lasts the tab. None of it is a
cookie or sent anywhere: the rules are decided in the browser. That's functional storage, to
stop it nagging, so it doesn't wait for consent. `stopWhen` decides when automatic triggers
stop for good for that visitor; a link always opens it. Its analytics events go through
`analytics`, which the cookie banner gates like any other.

*Forms and analytics.* A form inside one (`OverlayFormContext`) posts `overlay: <id>`; the
server keeps `context.overlay { id, title }` only for a published overlay, and it shows in the
inbox list and detail, the CSV, Slack, email and webhook payloads, and the inbox filters by it
with `?overlay=<id>` (see [Forms](forms)).
`afterSubmit: close` closes it 1.5s after the thank-you. The runtime sends `overlay_shown`
(with its trigger, the page's path, and from part C the `device` and `source`), `overlay_closed`
(how; `form` once its form was sent) and `overlay_converted` (form or link, once per showing,
with the trigger, device and source); see [Analytics](analytics). To split-test an overlay, use
Test it in Admin → Overlays (or put a SplitTest inside it yourself), or test a page section's
button that opens it, and use "Acted on an overlay" or a form goal.

**Validation.** Every save is checked by `pageContentSchema`:

- only names in `pageComponentNames` (`basicBlockNames`, `layoutBlockNames`, `siteBlockNames`
  and `experimentBlockNames`) are accepted;
- `ROOT` must be a `Page`, every listed child must exist, and no node may sit under two parents;
- at most `pageLimits.nodes` (1,500) nodes, nested at most `layoutLimits.depth` (32) deep
  counting linked nodes; strings up to 10,000 characters, titles up to 200; props nested deeper
  than 8 levels are refused;
- every `href` and `src` at any depth of a block's props must pass `isSafeUrl` (so a video's
  `poster`, an image object, is checked through its `src`):
  `http(s)://`, `mailto:`, a site path starting with a single `/`, or `#`, with no whitespace or
  control characters (browsers drop tabs and newlines, so `/\t/evil.com` would leave the site);
- every primitive passes `layoutIssues` (`packages/contracts/src/layout.ts`): its tag is in
  `primitiveTags`, its type preset, button variant, motion and text effect are known, its style
  buckets and properties are in the whitelist (`styleKeys`), and every style value passes
  `isSafeStyleValue` (no `url(`, `image-set(`, `;`, braces, quotes, comments, over 300
  characters); a style's `transition` and `scroll` have only their own keys, a known easing
  and range, and numbers within `transitionLimits` and `scrollLimits` (refused as "an
  unsupported transition" or "scroll");
- every embed and interactive primitive passes `embedIssue` (`packages/contracts/src/embeds.ts`):
  a video's `url` and a map's `place` are on the allowlist below, an HTML embed's `html` is at
  most `embedLimits.html` (20,000, the same as `siteCodeLimits.code`) characters, titles and labels are strings, and heights,
  zooms, ratios, looks and switches are in range. The editor's fields refuse the same things
  with the same words before a save;
- a root's `overlay` settings, when present, pass `overlaySettingsSchema` (`overlayIssue`).

A failed check is 400. The `Button` and `Image` primitives check `isSafeUrl` again when they
render.

**Blocks.** Five groups, all resolved by name:

| Group | Names | Defined in |
| --- | --- | --- |
| Page (1) | `Page`, the root | `apps/web/src/features/site/primitives/index.tsx`, settings in `features/editor/settings.tsx` |
| Primitives (10) | `Section`, `Stack`, `Grid`, `Text`, `Heading`, `Button`, `Image`, `Icon`, `Divider`, `Spacer` | `apps/web/src/features/site/primitives/` |
| Embeds and interactive (7) | `VideoEmbed`, `MapEmbed`, `HtmlEmbed`, `Tabs`, `Accordion`, `Slideshow` and their `Item` (PRD 79) | `primitives/embeds.tsx`, `interactive.tsx`; the Image lightbox in `lightbox.tsx` |
| Site sections (71) | `SiteNav`, `SiteFooter`, 18 home sections (`HomeHero` … `LetsTalk`), the Operator Stack home's 13 (`PhotoHero`, `TourFilm`, `UsePicker`, `FeatureRows`, `PathCards`, `BadgeMarquee`, `CardGroup`, `FilmSplit`, `PlanRates`, `AgentBand`, `LaunchBand`, `ScreenMosaic`, `QuestionStack`; `blocks/stack/`) and its selling pages' 4 (`FeatureSplit`, `FeatureGroup`, `ClipLibrary`, `PhotoBand`; PRD 133), 15 inner-page sections (`PageHero` … `RelatedCards`), `BookCall` (see [Free tools](free-tools)), `AnswerCards`, `Comparison`, `Alternatives` `CustomerStory` (see [Comparisons and case studies](comparisons-and-case-studies)), `SolutionHero`, `SolutionPoints`, `DemoSteps`, `SolutionCards` (see [Use-case and integration pages](use-cases-and-integrations)), `Form` (a form from Admin → Forms, see [Forms](forms)), `SiteSearch` (a field that opens site search, see [SEO and crawlers](seo-and-crawlers)), `FeatureBand`, `FeatureSections`, `FeatureClip`, `FeatureHero`, `FeaturePoints` and `DemoLibrary` (the features, their pages and their demo clips, below) and `Article` (long-form Markdown, below) | `apps/web/src/features/site/blocks/` |
| Experiments (2) | `SplitTest`, `SplitArm` | `apps/web/src/features/experiments/split-test.tsx` |

`resolver` in `features/site/resolver.ts` joins them: `primitives`, `siteResolver` from
`registry.ts`, and the two split-test blocks. The full editor and the live editor import it from
`features/editor/panels.tsx`, which attaches a Style panel to each block first (see below).

Visitors' pages draw with `visitorResolver` (`features/site/visitor-resolver.tsx`) instead: the
same names, but only the primitives, `SiteNav`, `SiteFooter` and the blocks that hold others
(split tests, paywalls, in-place overlays, components' instances, blocks from code) load with the
page. Every other block stands in for its file, listed in `blockFiles`
(`features/site/block-files.ts`), which loads once a page holds one of its blocks, so the home
page doesn't download the store's, the courses' or the community's code. `loadSite` calls
`preloadBlocks` with everything it fetched (the page, header, footer, overlays, paywalls, a
test's variant, an audience's content and the forms it shows) before anything draws, so
hydration and navigations draw at once. A link's hover preload skips that: in a tab opened
before a deploy, a file that's gone reloads the page (`main.tsx`), which mustn't happen under
someone filling in a form, and the visit runs the loader again and waits for the files. Pages
drawn inside the site's header and footer (tools, answers, the cart) preload those with
`preloadParts`, and the tools pages their Book a call too. The server render loads every
block's file once before its first page (`loadAllBlocks` in `entry-server.tsx`), so a section
no loader asked for is still in its HTML. A block nothing preloaded (in a form or an overlay
fetched later) waits alone, inside its own Suspense, drawing nothing until its file is in; one
whose file fails to load draws nothing (`Optional`, `components/optional.tsx`) and asks again
when it's next drawn, while an error in the block itself still reaches the page's error
screen. `tests/visitor-resolver.test.tsx` holds the two resolvers to the same blocks,
`tests/optional-parts.test.tsx` the failed files and `tests/ssr-tools.test.tsx` the first
server render.

**Layout primitives** (PRD 23). Pages are trees of small layers, as in Framer: a `Section` holds
`Stack`s and `Grid`s, which hold `Text`, `Image`, `Button` and `Icon`. `Section`, `Stack` and
`Grid` are containers; the rest are leaves. The model lives in `packages/contracts/src/layout.ts`,
shared by the web and the server:

- `primitiveNames`: the ten primitives `layoutIssues` checks. `layoutBlockNames` (`Grid`, `Icon`)
  are the names PRD 23 added to `pageComponentNames`; the rest were already basic blocks.
- `style`: up to five buckets, `desktop`, `tablet`, `phone`, `hover` and `pressed`
  (`Styles`), plus a `transition` and a `scroll` effect (PRD 79, part B, below). Tablet
  inherits desktop and phone inherits tablet. Values are numbers (pixels for lengths, degrees
  for `rotate`) or short CSS strings. `paddingInline: "wrap"` is the site container
  (`wrapPadding`): content centred in `--container` with `--gutter` inside it, the background
  still full-bleed.
- `primitiveTags`: the tags each type may render as, the first being the default.
- `typePresets` (the site's type scale, `display` … `tag`, plus `btn` and `kicker`),
  `buttonVariants` (`accent`, the yellow default, `light`, `dark`, `outline-light`,
  `outline-dark`, `link`), `motionTypes` (`appear`, `appear-zoom` and `appear-grow` on load;
  `reveal`, `grow`, `fade` and `wipe` into view; `line`, `zoom`, `zoom-out`) and `textEffects`
  (`fill`, `chars`, `count`). Motion never runs in the editor, and reduced motion turns it off.
  Nor does it run in a still preview: `StillMotion` (`site/kit/motion.tsx`) draws everything
  inside it in its final state (figures at their value, headings filled, reveals and entrances
  shown, scroll effects, tickers, parallax, rotations and step scrolls held). Insert's component
  thumbnails and a component's version history, an instance on the editing canvas, and the
  overlay cards and gallery starters (`admin/overlay-preview.tsx`) draw inside one. Motion reads
  it through `useStill()`; the page root then leaves `data-motion` off, a layer drops its entrance
  class, and `useStyleClass` draws the `canvas` view. A still preview stays still all the way
  down: `still={false}` inside one doesn't undo it.
- `compileStyles(styles, selector, view)`: one CSS rule per bucket, tablet and phone inside
  `@container page` queries at 1280 and 810, then the states, the transition and the scroll
  effect. `view` (`StyleView`) is where it's drawn: `live` for visitors, `canvas` for the
  editor at rest, or `rest`, `hover`, `pressed` and `scroll` for the editor previewing one layer.

`features/site/primitives/style.ts` (`useStyleClass`) hashes each compiled style to an
`lp-<hash>` class and inserts its rules once with `useInsertionEffect`, so identical layers share
a class and responsive values are never inline. `primitives.css` holds each primitive's base
look in the `components` layer, so a layer's own styles win. Every primitive root carries
`data-block="<type>"`.

**States, transitions and scroll effects** (PRD 79, part B). All of it is CSS from
`compileStyles`, in the server's head like any layer style, so it needs no script on the page
and nothing changes on hydration:

- **States.** `styleStates` are `hover` and `pressed`. Live, Hover applies on `:hover` inside
  `@media (hover: hover) and (pointer: fine)` (a touch would leave it stuck on) and on
  `:focus-visible`; Pressed applies on `:active`, after Hover, so it sits on top of it. A state's
  selector outranks the breakpoint rules, so a state looks the same at every width (states are
  not per breakpoint). A state bucket takes any style key, but the panel offers only
  `stateStyleKeys`: fill, overlay, text and border colour, radius, shadow, opacity and the
  individual transforms `scale`, `rotate` and `translate` (`"x y"`), which compose with a
  layer's own `transform`. The transforms sit inside `prefers-reduced-motion: no-preference`;
  under reduced motion a state changes its colours only. A layer can also be a **state group**
  (`style.group`, class `sg-<group>`, `stateGroupClass`) or play with one (`style.within`), both
  short names matching `stateGroupPattern`: a layer `within` a group plays its Hover on
  `.sg-<group>:hover` (fine pointer) and `.sg-<group>:has(:focus-visible)`, and its Pressed on
  `.sg-<group>:active`, instead of on its own; the group itself adds `:has(:focus-visible)` to
  its own Hover. Components set these (see "Reusable components"); a hand-placed layer with a
  name that isn't a group's plays as before.
- **Transition.** `style.transition` (`{ duration, easing, delay }`, seconds, 0 to 5) applies
  once a layer has a state, to every property a state sets plus the colours a button's own
  hover changes; unset values use `defaultTransition` (0.3s, `ease-out`, no delay).
  `transitionEasings` are `ease-out`, `ease-in-out`, `ease-in`, `linear`, `spring` and `bouncy`;
  the springs are `linear()` curves sampled from a damped spring, each after a cubic-bezier for
  browsers without `linear()`. A reveal motion keeps its own timing for opacity and transform.
- **Scroll effect.** `style.scroll` is `{ type: "transform", from, to, range }` (each pose has
  `x`, `y`, `scale`, `rotate`, `opacity`; unset is at rest; `range` is `pass`, `enter`, `exit` or
  `center`) or `{ type: "parallax", speed }` (0.5 to 1.5; 1 does nothing). It compiles to one
  `@keyframes <class>-scroll` (transform for the moves, `filter: opacity()` for the fade) with
  `animation-composition: add`, so it adds to the layer's own transform and multiplies its own
  opacity (Default, tablet, phone and a state's opacity all still count), on
  `animation-timeline: view()` with an `auto` duration and the range's `animation-range`, inside
  `prefers-reduced-motion: no-preference` and `@supports (animation-timeline: view())`. While it
  runs it replaces the layer's on-load animation and shows a reveal at once, and
  `.site:has(<class>)` clips sideways overflow so a layer coming in from the side never widens a
  phone's page. A view timeline follows the nearest scroll container, and `overflow: hidden`
  makes one that never scrolls, so an effect inside such a layer stays put: the Style panel's
  Overflow "Clip" writes `overflow: clip` (not a scroll container), and "While scrolling" names
  any layer around the selected one that hides or scrolls its overflow, or an Accordion or
  Slideshow, which clip or scroll their items themselves.
- **No script fallback.** Scroll-driven animations are in Chrome and Edge 115, Safari 26 and
  Firefox 159; elsewhere the layer simply stays at rest. A JavaScript fallback would put a
  scroll listener on every page with an effect for a shrinking share of visitors, so there
  isn't one.
- **Editor.** The canvas compiles every layer in the `canvas` view, so a mouse over the canvas
  never triggers a state, nothing scrolls and an edit at rest shows at once (no transition). `StyleStateProvider`
  (`features/editor/style-state.tsx`, around both editors' canvas and panel) holds which state
  the Style panel edits and puts the selected layer's preview view in a small store
  (`createStylePreview`, given through `StylePreviewContext`) that each layer's `useStyleClass`
  subscribes to, so a new selection re-renders only the layers it concerns: the state's tab
  draws the layer in that state (`hover`/`pressed` views, at a state's specificity, with its
  transition and its moves even under reduced motion, since the editor asked to see them),
  Preview replays the transition (the `rest` view: the canvas with the transition) or plays the
  scroll effect once (`scroll`), on a timer, from a painted frame without it so a second click
  starts it over. A new selection starts on Default. Nothing about it is saved. The editor's
  Preview mode renders the live CSS.

**Embeds and interactive primitives** (PRD 79, part A). Seven more primitives, in
`primitiveNames` and `layoutBlockNames`, checked on save by `embedIssue`:

- **Allowlist** (`packages/contracts/src/embeds.ts`). `parseVideoUrl` takes only https links,
  with no login, port, whitespace or backslash, on YouTube (`youtube.com`, `www.`, `m.`,
  `youtu.be`, `youtube-nocookie.com`: watch, embed, shorts, live), Vimeo (`vimeo.com`, its
  channel, group and showcase links, `player.vimeo.com`, with an unlisted video's hash) or Loom
  (`loom.com` share and embed), and checks each id's shape. `parseMapPlace` takes an address or
  place (up to 200 characters, no `<` `>`, not a link) or a Google Maps embed link: on
  `/maps/embed` only its raw `pb` is kept, and only when it matches `^[!A-Za-z0-9._~%*-]+$`; an
  older `output=embed` link on a `/maps` path becomes the place in its `q`. The editor's fields
  go through `videoInput` and `mapInput`, which add a missing https, take the `src` of a pasted
  `<iframe>` snippet, store an embed link as Google's own address and a Maps place, search or
  `output=embed` link as its place name, and turn short `maps.app.goo.gl` links away with their
  own message. The player and map addresses are rebuilt from what these parse
  (`videoEmbedSrc`, `mapEmbedSrc`: `https://www.google.com/maps/embed?pb=…` or a place search),
  never passed through from the pasted text.
- **Consent** (`useConsent` from `lib/consent.ts`, the cookie banner's, PRD 80 part D). A map and
  an HTML embed load other sites' code, so they load only when the banner allows it (`allowed`:
  mode off, a notice, a yes, or a region that isn't asked) or the visitor presses the embed's own
  button (`useEmbedConsent`: `show = allowed || clicked`). Until then each shows a placeholder the
  embed's size (`data-waiting`): its icon, the place or title, the button ("Show map", "Load
  content"), one line on where it loads from ("Loads from Google Maps, which may set cookies",
  "Runs code from other sites"), an "Open in Google Maps" link for a place
  (`mapOpenHref`), and "Cookie settings", a plain link to `#cookie-settings`
  (`cookieSettingsHref`), which the banner's own click listener opens it on. The server and hydration don't
  know consent, so they always draw the placeholder; the frame then takes focus after a click.
- **`VideoEmbed`** (`url`, `title`, `ratio`, `poster`). A poster and a labelled play button
  ("Play video: <title>") until it's pressed: the layer's own poster, else (once consent allows)
  the YouTube frame from `i.ytimg.com`, else a dark card with the title. Until consent the poster
  says "Plays from YouTube" (Vimeo, Loom) and no YouTube image loads; the 1280px frame is probed
  only when the poster is near the screen and consent allows. The press is the visitor's
  consent for that video: it swaps in the player, focused, from `youtube-nocookie.com` or Vimeo
  with `dnt=1`. On a live page a YouTube or Vimeo player loads with its message API on and its
  own controls off, under the site's player, which measures the view (PRD 132, see
  [Video analytics](video-analytics)); a Loom video keeps Loom's player. The editor shows the
  poster and never the player. `ratio` is one of
  `embedRatios` (16:9 by default), as `--embed-ratio`, so the box is reserved in the server's
  HTML.
- **A library video** (PRD 89): `VideoEmbed` with `src`, a media-library video's canonical
  address (`/media/<id>/original.mp4` or `.webm`, `isLibraryVideo`), plays it instead of the
  link, from the site's own storage, so it needs no consent. `clip` (a boolean) plays it muted and
  looping, and `ratio` may also be `auto` (`videoOwnRatio`): the poster's own shape. The player is
  `LibraryVideo` (`kit/video.tsx`), shared with the docs' `::video` lines. It reads the video
  from the page's media manifest (its `video` entry: sources, poster, captions) and renders the
  poster (`useMediaImage`, lazy, with `srcset`), a play button and a `<video preload="none"
  playsinline>` with no sources. Within 200px of the screen (`IntersectionObserver`) it adds the
  sources (WebM first) and a default captions `<track>` (not on a clip: it has no controls to
  turn them off and the cues covered a small card's buttons; a demo clip's Watch player shows
  them); the file itself loads when it plays.
  Pressed, it plays with the site's own controls (`chrome`, PRD 132: see
  [Video analytics](video-analytics)) and their Pause button takes focus, as do the `::video`
  lines of a live doc, answer or Article block; an editor's preview of a `::video` line and other
  `LibraryVideo`s still use the browser's own. As a clip it plays while a
  quarter of it is on screen and pauses off it, with a small pause button, and a clip the visitor
  paused stays paused; with `prefers-reduced-motion`, or when the browser refuses to autoplay,
  it waits on its poster and play button. A source that fails says "This video can't play in
  this browser" with a download link. The canvas shows the poster alone. The block's own
  `poster` still overrides the library's. A video missing from the manifest (deleted, private)
  renders nothing on the live site. The inspector's **Source** (`kit/video-field.tsx`,
  `VideoSourceField`, the `video` field type in `kit/fields.tsx`) switches between Link and
  Library: Library shows the chosen video with its poster, then its own Upload and Replace (the
  picker filtered to videos) right under it, then the video's Poster and Captions rows from the
  library (`CompanionRows`), and **Plays** (On press, As a clip). Switching back to Link drops
  the library video and its clip setting. Choosing a video sets the shape to "Video's own" when it was
  16:9. `sitePageStructuredData` adds a `VideoObject` for each library video the page plays
  (`pageVideos`, `videoStructuredData`: name, description, poster, upload date and file); one
  without a poster is left out.
- **`MapEmbed`** (`place`, `zoom`, `ratio`, `title`). A lazy Google Maps iframe titled "Map of
  <place>"; a place needs no API key. It runs in
  `sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"` (its
  own origin, never the page's navigation) with `referrerPolicy="strict-origin-when-cross-origin"`.
  The editor shows a placeholder, not the map.
- **`HtmlEmbed`** (`html`, `height`, `fit`, `title`). The admin's own code in an iframe's
  `srcdoc` with `sandbox="allow-scripts allow-popups"` (`htmlEmbedSandbox`), never
  `allow-same-origin`, so it gets an opaque origin of its own and can't reach the site's cookies,
  storage or page. The code is never put in the page's DOM, on the live site or the canvas (the
  canvas shows its first lines as text). `fit` adds a small script to the frame that posts the
  height of its `body` (a `flow-root`, so it shrinks as well as grows; the document is never
  shorter than the frame), and answers a `{lpEmbedMeasure: true}` message the page sends once it
  listens. The page accepts heights only from that frame's window and keeps them within
  `embedLimits.height`. While it waits for consent the placeholder is at least 200px tall. Only
  admins can save pages, so only admins can add one. `pageText` (site search and
  `llms-full.txt`; a formatted Text gives its words, not its Markdown) skips `html`, `url` and `ratio`, so an embed is found by its title, place,
  labels and poster's alt, never its code.
- **`Tabs`, `Accordion`, `Slideshow`** hold only `Item`s (`canMoveIn`); an `Item` sits only in
  one of them and holds any blocks. The container's Style panel lists its items (`ItemsSection`
  in `features/editor/items.tsx`): pick one, reorder, remove, or add one with content
  (`itemSpec`). Clicking a tab, a question or a slide on the canvas selects its Item and shows
  it; in the editor every question is open and nothing autoplays or drags.
  - Tabs: `role="tablist"` named by the `label` prop (Name in the panel, "Tabs" by default),
    buttons with `aria-selected` and `aria-controls`, a roving tabindex, Left/Right/Home/End
    with automatic activation; panels are `role="tabpanel"` and `hidden` when not shown, so all
    of them are in the HTML. Looks: `pills`, `line`.
  - Accordion: each question a button in an `h3` with `aria-expanded` (in the editor a span
    holding the editable text); answers open with a height transition, and a closed answer is
    `inert` (it still draws while it closes). `multiple` lets several
    stay open, `first` opens the first. Looks: `cards`, `lines`.
  - Slideshow: a `section` with `aria-roledescription="carousel"` over a scroll-snap track, so
    touch swipe is native; mouse drag (snapping to the next or previous slide past 40px; the
    position is read from a ref so a drag isn't restarted as the strip moves), arrows
    (rewinding with `loop`, else disabled at the ends) and dots. `perView` (1–4) on desktop, at
    most 2 on tablet, 1 (with a peek when more) on phones. `autoplay` is off by default; it
    pauses on hover, on focus, while hidden or off screen, has a pause button, and doesn't run
    under reduced motion.
- **Lightbox** (`lightbox` on `Image`). The image becomes a button that opens it full screen in
  a modal `<dialog>` (`lightbox-dialog.tsx`, loaded on the first press or when the pointer
  arrives): Escape and the close button close it, focus starts on Close, goes round the
  dialog's buttons (`wrapTab` in `kit/focus.ts`, shared with site search) and returns to the
  image on show; the page behind doesn't scroll (`useScrollLock`); arrows (and a swipe) move
  through the lightbox images in the same section. Images in a hidden tab or a closed answer
  (`[hidden]` or `[inert]`) are skipped.
  In a linked box (`InsideLink`) the image stays part of the link, with no button, and the
  editor's badge is faint.

Site CSS for all of them is in `primitives/interactive.css`, in the `components` layer, from the
site's tokens; reduced motion drops their transitions.

Pages saved before PRD 23 still render. `upgradeContent` in `primitives/index.tsx` converts the
old basic-block props (padding, gap, colour, height and so on) to styles before Craft sees the
tree. The public renderer and both editors run it on load.

**Section presets.** Many site sections are plain layout, so they are stored as trees of
primitives rather than as one block. `packages/contracts/src/site-template/presets/` holds a
`Preset` per converted section: a function from the section's props to a `BlockSpec` tree built
with the helpers in `presets/kit.ts` and `presets/info-kit.ts` (`section`, `stack`, `grid`,
`text`, `button`, `sx`, `merge` …). `expand(spec)` in `site-template/build.ts` swaps a block for
its preset's tree, or returns it unchanged. `buildContent` and the Insert tab both call it, so a
converted section looks the same from the template and from Insert. 10 sections have presets:
`PageHero`, two home sections (`IntroStatement` and `ImageCallout`, `presets/group-home.ts`) and
seven inner-page sections (`presets/group-pages.ts`). The others stay whole blocks because their
behaviour isn't layout yet: the nav menu, tabs, the FAQ accordion, tickers, the sticky
scroll-linked rows, carousels, forms, and cards whose hover changes a child. Old section blocks stay registered, so pages saved with them keep rendering.

**Site section blocks.** Each is a component wrapped by `defineBlock(View, { label, fields })`
from `features/site/kit/ui.tsx`. Content lives in nested props. Inline-edit components read and
write one prop by path, like `"cards.2.title"`:

- `EText`: text, double-click to edit. Escape, Enter or clicking away finishes. In a heading
  (a Heading layer, or any text set as h1–h6) Shift+Enter breaks the line; in body text Enter
  does and ⌘Enter finishes; one-line text (a button's label) takes no line breaks;
  - **Formatting a Text** (PRD 97 part B, `formattable` on the `Text` primitive): in the page
    editor, the inline editor and a form's canvas, a double-click turns the block's own element
    into a TipTap editor (`components/rich-text/inline.tsx`) with the word there chosen, and a
    menu over a selection offers Bold, Italic, Code and Link (⌘B, ⌘I, ⌘E, ⌘K). Alt+F10 moves to
    the menu, arrow keys move along it, and Escape goes back to the text; Escape again finishes.
    Every button has a label. The block keeps its size and place while it's edited. While it's
    edited it's a textbox to a screen reader, named for what it is ("Text", "Heading 1"), and a
    heading's is one line (`aria-multiline="false"`): it's a heading again when it closes. ⌘S
    passes the words on and saves the page. ⌘A (Ctrl+A off a Mac) selects the whole text, here
    and in the article editor (`SelectAllKey` in `components/rich-text/select-all.ts`): TipTap
    takes its Mac keys, where Ctrl+A goes to the line's start, from an iPhone's user agent, so a
    phone emulated on Linux (the mobile e2e project in CI) typed before the words instead of over
    them. Until the canvas's editors have loaded (or if they
    can't), a formatted Text isn't typed into as plain text, which would show its Markdown: a
    double-click puts the cursor in the panel's Text field, which says it's written as Markdown
    there. Once a word
    is formatted, the text is saved as inline Markdown (`**bold**`, `*italic*`, `` `code` ``,
    `[words](/path)`) with the block's `format: "markdown"`, one undo step per edit; with every
    mark taken off it's saved plain again. A text without the flag is plain and shows as typed,
    asterisks included, so nothing saved before changed. `packages/contracts/src/inline-markdown.ts`
    is the one reader (`inlineMarkdownTree`) for the page's render (`InlineMarkdown` in
    `kit/inline-text.tsx`, server-rendered, links through `SiteLink`), the editor
    (`inline-convert.ts`), the server's link guard (a formatted Text with an unsafe link is
    refused, 400) and the agents' `sameLinks`. Effects (a typewriter, a scramble) show the words
    without the marks. The glossary's auto-links skip formatted text. Other `EText`s (a card's
    title, a button) stay plain.
- `ELink`: a `{ label, href }` button or link;
- `EImage`: a `{ src, alt }` image.

Images from the media library render with `srcset`, width, height, a placeholder and the focal
point through `useMediaImage` (`kit/media.tsx`); image fields show the image itself (PRD 130, part D1: `ImageField` in `kit/fields.tsx` is a thumbnail and the image's name, which opens `MediaPicker` with the template's art (`siteImages`) as tiles above the library; its "More" menu has "Use an address…" and, where the image is optional, Remove), with Upload and Library under it, and an
image file dropped on the canvas becomes an Image layer. Dropped on a form's screen or its Form
canvas (PRD 87) away from any block, the image joins the screen's band or the form's last step,
never the top. See [Media library](media).

All three are in `kit/editable.tsx`. `fields` drives the generated Style panel (`SchemaSettings`
in `kit/fields.tsx`), which `features/editor/panels.tsx` attaches. Field types are `text`, `link`, `href`, `image`, `choice`, `number`,
`toggle`, `icon`, `code` (a monospace box with its length against a `max`, counted by `CodeCount`
in `apps/web/src/components/code-count.tsx` like the custom code boxes, saved on blur unless its
`validate` returns an error, which shows under it) and
`list` (add, reorder and remove items, with `make()` and `max`). A `text` field may have a `parse`
that turns what's typed into the stored value or an error shown under it (the video and map
fields use it). When a
section is inserted, `templateProps(name)` in `features/site/template-props.ts` gives it the
props of its first use in the site template. It's apart from `registry.ts` so the template (and
the catalogue's page copy in it) loads with the editors, not with every public page.

**The full editor** (`features/editor/editor.tsx`, route `/admin/pages/$pageId/edit`):

- left panel: Pages, Layers and Insert;
- Layers (`features/editor/layers.tsx`, `LayersTab`): the page as a tree, with an icon per type,
  the layer's name and its text as a hint, and collapse. Drag a layer before, after, or into the
  middle half of a container. Drops into the layer's own descendants, or into a layer that
  can't hold it, are refused. `rootLabel` names the root ("Page" by default; the form canvas
  says "Form"), and `Breadcrumb` takes the same. A block can name its own layers with a static
  `layer(data, nodes)` (`LayerNamer` in `icons.tsx`) returning a name, hint and icon: the form's
  steps read "Step 1" and its fields their label, in Layers, the breadcrumb and the selection's
  label. Its optional `badges(props, context)` adds small marks after the name (the form's
  Required, Shown by a rule and Needs attention), with the context from `LayerContext`. With the
  editor disabled (a viewer) rows select but don't drag, and the drag hint goes. In the page
  editor (PRD 77, part A) ⌘/Ctrl-click toggles a row in the selection and ⇧-click selects the
  range in the tree's visible order; dragging a selected row carries the whole selection
  (`dragSet`), its outermost layers in tree order, as one move and one undo step; a drop into
  one of the dragged layers (or a layer inside one) or into a locked layer is refused
  (`dropsInto`, `lockedAt`), locked layers in the selection stay where they are, and grabbing a
  locked row says so; double-click (or F2, or Rename in the menu) renames a layer in place into
  `custom.displayName` (`renameLayer`: trimmed, at most 100 characters, an empty name gives the
  block's own back; a linked layer isn't renamed); a lock mark shows on a locked row;
  right-click, long-press or ⇧F10 opens the layer menu on the row it came from (a right-click
  in the rename field keeps the browser's own menu); the selection's row opens its parents and
  scrolls into view. Since PRD 130, part B: a Stack's icon says how it runs at
  the breakpoint on screen (`layerIcon(data, breakpoint)` in `icons.tsx` with `stackFlow` in
  `layer-marks.ts`: rows, columns, or a grid of four for one that wraps; the page editor gives
  Layers the canvas's breakpoint through `BreakpointContext`); a row's right edge marks what
  its layer carries (`layerMarks`: hidden on this breakpoint, a link, a motion or scroll
  effect, a hover or pressed state, its own styles on this breakpoint, each an image with a
  label, after an eye struck through for a layer hidden everywhere); pointing at a row (or
  reaching it with the keyboard) adds Hide and Lock buttons beside its marks (mounted only
  then, in the row's `data-row` wrapper, which the context menu's row lookup also reads), that
  act on that row's layer in one undo step, whatever is selected (`tree.hide`, `tree.lock`; not in the forms editors, on the
  root or on a linked layer, and a component's variant refuses the lock as it does a rename);
  the layers inside a selected one are tinted (`data-within`); and the search box above the
  tree (`searchLayers`) keeps the layers whose name or text has every word, with their parents,
  opening whatever was folded, until it's cleared (Escape); a ⇧-click range while searching
  takes only the rows shown, and a rename clears the search first;
- Insert (`insertGroups` in `features/editor/blocks.tsx`): Layout (`Section`, `Stack`, `Row`,
  `Grid`, `Spacer`, `Divider`), Basic (`Heading`, `Text`, `Button`, `Image`, `Icon`),
  Interactive (`Tabs`, `Accordion`, `Slideshow`, each with three items to edit), Embeds (`Video`,
  `Map`, `HTML embed`, empty until given a link or code), Sections (every site section), Your
  blocks (the buyer's blocks from code, PRD 105 part C2, shown only when there are some) and
  Testing (`SplitTest`). Clicking a block adds it into the selected container only if that
  container takes it (`isDroppable`); otherwise it goes after it. `Row` is a `Stack` named Row that runs
  horizontally and stacks on phones. Sections with a preset arrive as primitive trees with the
  template's content;
- Insert's Images (PRD 130, part D2; `InsertImages` in `features/editor/insert-images.tsx`,
  above the block groups in the page editor (`InsertTab`'s `images`; the form editors' Insert has none): the template's art
  (`siteImages`) as tiles, six until "Show all". A click adds an Image layer with that picture
  where Insert's own Image would go (`useInsertBlock` with Insert's Image element and its `src`
  changed), a drag drops one on the canvas, and "Library…" opens `MediaPicker` to add one of the
  site's own. A right-click on a tile (one menu on the grid, the tile found by `data-image`)
  offers Add to the page, Replace the selected image (with exactly one Image selected) and Copy
  address;
- canvas: Desktop 1440, Tablet 810 and Phone 390 widths, and zoom from 10% to 400%: the
  toolbar's zoom menu (it names the level, and "fit"), ⌘+ / ⌘- in steps, ⌘0 to fit, ⌘1 for
  100%, ⌘/Ctrl and the wheel or a pinch around the pointer; Space-drag or a middle-drag pans;
- right panel: the selected block's settings with a `Breadcrumb` of its parents (choosing one
  selects it), or the page's title, address and description when nothing is selected;
- primitive Style panel (`PrimitivePanel` in `features/editor/layout-panel.tsx`): edits the
  bucket for the width on screen, read from `BreakpointContext` (Desktop, Tablet, Phone). A value
  set at a smaller breakpoint shows an override dot and a reset. It offers presets for spacing,
  the section gap (`var(--section-gap)`, which follows the reference's tiers), site colours and the type scale, and accepts any custom value.
  Colour fields show a swatch and name a theme token ("Black", "Orange") instead of its
  `var(--…)`. The site's palette and names are in `features/site/kit/palette.ts`; a feature with
  tokens of its own adds them through `PaletteContext` (form screens add the form's, from
  `features/forms/tokens.ts`). The swatch reads the token's value from the canvas.
  An old-style layer is converted to styles on its first edit. A Default / Hover / Pressed
  switch (every primitive but Spacer; a dot marks a state with values) changes what it edits:
  a state shows only what it can change (`StateSection`), each unset value's placeholder
  showing what it inherits (Pressed from Hover, then Default at the width on screen), a dot to
  reset each set value, Reset for the whole state, and the layer's Transition. Default ends
  with "While scrolling" (`ScrollSection` in `features/editor/effects-panel.tsx`). A new
  selection starts on Default. Number fields there are empty until set, keep values in range,
  and step with the arrow keys (Shift for ten);
- spacing and size controls (PRD 130, part A; `features/editor/style-controls.tsx`): every
  control writes the style keys the layer already has, in the bucket the panel edits, through
  `useStyles()` (`style-fields.tsx`, with `BreakpointContext`, `Override` and `parseValue`).
  `ValueInput` is the field (a number or any CSS value; a preset shows its name; ↑ / ↓ step a
  number, Shift for ten); `Scrub` makes a row's label drag its number; `Slider` sits beside Gap,
  Row gap and Opacity. `SidesRow` is Padding and Margin as one value or four sides, on
  `box-sides.ts`: `readBox` follows the buckets from desktop down in the order the keys were
  written (as CSS does), `setAll` and `setSide` rewrite this bucket's keys widest
  first (`padding`, `paddingBlock`, `paddingInline`, then the sides) so a shorthand never undoes
  a side, and the site container or gutter (`paddingInline: "wrap"` or `"gutter"`, the
  Container row, `setContainer`) holds the left and right, whose fields are then off.
  `CornersRow` is Radius as one value or four corners in `borderRadius`. `SizeRow` is Width and
  Height with a mode (`sizeMode`: Auto unset, Fixed a number, Fill `100%`, Fit `fit-content`,
  Relative a percentage, Custom anything else). An unset value's placeholder is the layer's
  computed pixels (`useMeasured` in `measure.tsx`, layout pixels at any zoom). Align and
  Distribute are icons from `alignOptions(row)` and `distributeOptions(row)`;
- units, border sides and the library's tiles (PRD 130, part F): `UnitRow` in
  `style-controls.tsx` is a size as a number and a unit (`readUnit`, `writeUnit`): font size
  in px, rem, em or %, line height as a multiple (×), px or %, letter spacing in px or em. A
  bare number in a layer's styles is the property's plain unit (pixels for a length, a multiple
  for a line height), so nothing saved before reads differently; a token or a calc keeps a
  plain field. `BorderRows` adds Sides: one border on the sides chosen, saved as `border` when
  it's all four and as `borderTop` … `borderLeft` otherwise. `shorthand.ts` reads and writes
  them through the breakpoints: `resolveBorderSides` gives each side as CSS draws it (the
  buckets from desktop down, keys in order), `readBorderSides` turns that into one border and
  the sides it's on, and `writeBorderSides` writes the bucket so it draws exactly those sides:
  below a breakpoint that has a border it says `border: "none"` first, then its own sides.
  Sides that differ from each other stay typed rows. A unit picked before there's a number
  waits for one, and a unit other than the property's plain one has only its step, not the
  pixel limits (0.875rem is a size). `InsertImages` lists the site's own newest library
  images (the media list, images only) before the template's art, and works without the
  library;
- border, shadow, type and optional rows (PRD 130, part C; in `layout-panel.tsx` on
  `shorthand.ts`): `BorderRows` shows the `border` key as a colour, a width and a line
  (`readBorder`, `writeBorder`), with "Add…" for none and a remove button; `ShadowRows` shows
  `boxShadow` as a preset or its X, Y, blur, spread and colour (`readShadow`, `writeShadow`). A
  value that isn't that plain shape (a border with a width in words, two shadows) reads as
  null and keeps its typed field, so nothing saved before is rewritten until it's edited.
  Type has the font the text is drawn in (read from the canvas; it's set by the text style),
  weight as named presets, and Decoration (none, underline, strikethrough). `useOptional`
  keeps a section's rarely used rows (max width, min height, grow, self align, position,
  inset, layer order) out of the panel until they have a value at the breakpoint on screen or
  are added from the section's "+" menu; a text layer's max width stays with its type;
- menus (PRD 130, part E1): the layer menu (`LayerMenuItems` in `layer-menu.tsx`, on the canvas,
  in Layers and behind the phone's Layer button) is built only from the layer tools, so a menu
  item, its key and ⌘K do the same thing with the same checks: copy, cut, paste, duplicate;
  Copy style and Paste style (`copyStyle`, `pasteStyle` in `layer-actions.tsx`: the layer's
  whole `style` held in the tab, pasted as a fresh copy in one undo step onto every selected
  layer that takes one: the layout primitives but a Spacer (`takesStyle`), never a site
  section, a component instance or a Split test arm, whose saves a foreign style would fail;
  the state group a layer is or plays with stays its own); Select parent and Select first layer inside; Move up and Move down; group, ungroup and
  components; rename, lock, and Hide or Show (`toggleHidden`); delete. `tools.can()` says what
  applies, and what doesn't is dimmed, not removed. The Style panel's rows have their own
  (`StyleMenu` around `PrimitivePanel`): a right-click on a row's label finds its key from the
  label's `data-style-key` and offers Reset (the value where the panel is editing,
  `useStyles().own`), Copy value and Paste value (a colour only into a colour row, and any
  other value only into another); a field being typed in keeps the browser's menu, as does
  anywhere that isn't a row, and on a touch screen the rows have no menu;
- measurements on the canvas (`features/editor/measure.tsx`): `Measurements`, drawn inside the
  selection's outline box by `NodeBox` in `overlay.tsx`, shows the layer's size (W × H) under
  it and, while a `<Measures kind>` group of rows in the Style panel is pointed at or focused
  (the `measure` store; it lingers 0.7s), shades the padding (inside the border), the margin
  (outside) or the gaps (between each pair of in-flow children, a wrapped row's included) with
  the pixels on each band. It reads the DOM (`getComputedStyle`, the children's boxes) and
  divides by the canvas zoom (`zoomOf`, the frame's `zoom`), so the numbers are layout pixels.
  Nothing is added to the page or saved; with several layers selected the size badge goes;
- inserting: drag onto the canvas, or click to add into the selected container (sections go
  after the selected section; loose layers go into the last section);
- keys (the full list is the shortcuts sheet, `?`): ⌘Z / ⇧⌘Z undo and redo, ⌘S saves now
  (while typing on the canvas too, after the text is passed on),
  ⌘C / ⌘X / ⌘V copy, cut and paste layers, ⌥⌘C / ⌥⌘V copy and paste a layer's style, ⇧⌘H
  hides or shows, ⌘D duplicates, ⌫ deletes, ⌥⌘G groups the
  selection in a Stack and ⌥⇧⌘G ungroups one, ⇧⌘L locks or unlocks, F2 renames, ↑ / ↓ select
  the previous or next sibling, Enter the first layer inside (on a layer's row that isn't
  selected, Enter selects it, as a click does) and Escape the parent, ⌥↑ / ⌥↓
  move the selection among its siblings, ⌘K opens quick actions. Windows and Linux use Ctrl
  for ⌘ and Alt for ⌥, and every label says so;
- History (PRD 81) opens the page's versions over the editor;
- Compare (PRD 110, `EditorCompare`) saves, then opens the draft against the live page in the
  design workspace's compare view, drawn live (see [Design workspace](design-workspace)). It's
  off, with a tooltip, until the page is published, and isn't there for a variant, a translation
  or an overlay;
- Publish is a split button (`features/editor/publish-menu.tsx`, `PublishControls`): its menu
  schedules a publish or unpublish and shares a preview link, and a chip beside it shows
  what's scheduled (or that it failed) and opens the schedule. A translation keeps the plain
  button, and viewers get no menu: they see the schedule as a read-only badge with a tooltip;
- Comment (the speech bubble beside Select, or C) turns comment mode on: a click drops a pin,
  the right panel lists threads; Escape closes a draft, then a thread, then the mode, and ⌫
  deletes nothing while it's on (PRD 83);
- Publish saves, then calls `POST /api/admin/pages/{id}/publish`.

Selection outlines are drawn in screen space by `RenderNode` in `features/editor/overlay.tsx`.
With several layers selected the outlines drop their name tags.

**Editor speed (PRD 77, part A).** Each action below is one undo step (one `actions.setState`,
or Craft's own `delete`/`move`), works in the page, overlay and variant editors where the
blocks' rules allow, and lives in `useLayerToolsFor` (`features/editor/layer-actions.tsx`),
which the page editor provides through `LayerToolsContext`. `useLayerTools()` only answers
inside the editor that made the tools, so the forms editor in a sheet over the page doesn't
pick them up.

- Clipboard (`features/editor/clipboard.ts`): copying writes the selected trees (`pickLayers`,
  the selection tidied to its outermost layers in tree order) to the system clipboard as
  `application/x-site-layers+json`, as HTML carrying the same JSON in a `data-site-layers`
  attribute (what browsers keep across tabs and sites), and as their words in plain text, with
  the page and the site (`source.origin`) they came from. The copy events carry it; a keyboard
  fallback uses the async clipboard and a copy held in the tab. A clipboard over `clipLimit`
  (2 MB) is never parsed ("Copy fewer layers at a time"). `parseLayers` checks what's read
  against `pageContentSchema`'s node rules and rebuilds each layer from its known fields only:
  its `custom` keeps just a string `displayName` of 100 characters or fewer, since another site
  can write anything there. `remapLayers` gives every layer, linked canvases included, a fresh
  id and drops `locked`. From another site, `absoluteMedia` makes its `/media/` paths full
  addresses there (the library serves public files to any site; a private file won't load) and
  the result is checked again; on this site library references are kept as they are. Paste
  goes after the selection, or into the selected container when it takes the layers
  (`pasteTargets` in `layer-ops.ts`, using Craft's `canMoveIn`/`canDrop` rules), and selects
  what it added. The copy a paste or duplicate just made counts as an original for the next
  paste of the same layers, so ⌘V twice puts two copies side by side, not one inside the
  other. `pasteIssue` refuses, with a toast
  saying why, the header and footer blocks, a variant without its split test, a split test of
  an experiment (on another page, or already on this one), a Close link outside an overlay and
  going over `pageLimits.nodes`. Native copy and paste are left alone in a field, inline text
  and a text selection outside the canvas. ⌘D duplicates the selection in place, once the
  parent's `canMoveIn` takes each copy (a row of email columns takes no extra column) and
  leaving out a `kept` layer. Plain text
  from anywhere else (`readClip`, `textLayers`) pastes as one new Text layer (body preset, a
  `p`) in the same place, its line breaks kept, so a blank line still parts paragraphs; past
  `pageLimits.string` characters a toast says to paste it in parts. "Nothing to paste" shows
  only when the clipboard is empty or can't be read and the tab holds no copy; an image says to
  drop it on the canvas.
- Multi-select: `editorHandlers` (`features/editor/canvas-tools.tsx`) extends Craft's
  `DefaultEventHandlers` so ⇧-click (and ⌘-click) on the canvas adds or removes a layer.
  Dragging from the empty canvas draws an area (`marqueePick`; near or past the canvas's sides
  it scrolls the canvas the way the area grows, `edgeScroll`): it selects the layers it
  touches, all children of one parent (it looks inside a layer while the area touches only that
  one and doesn't cover it whole), ⇧ adds it to the selection, and Escape mid-drag puts the
  selection back. With several selected the right panel is `SelectionPanel`
  (`features/editor/layer-menu.tsx`): "N layers selected", Group, Duplicate, Copy, Lock and
  Delete, and each layer (choosing one selects only it). Delete, duplicate, copy, cut, group,
  lock and ungroup work on the whole selection, and ⌥↑/⌥↓ on siblings of one parent.
- Group and ungroup (`groupInto`, `ungroupFrom` in `layer-ops.ts`): Group wraps siblings in a
  Stack named Group at the first one's place, laid out the way their parent runs. A toast says
  why when it can't: layers of different parents, sections, layers on the page itself outside
  an overlay (a split test, say: the stack would sit outside every section), a variant, a
  layer that has to stay in its parent, or the nesting limit. Ungroup puts each selected
  Stack's layers in its place and selects them.
- Lock (`custom.locked`; `lockedAt` walks up from a layer to the outermost lock over it): on
  the canvas a locked layer can't be selected, hovered, dragged or edited, and a press on it
  goes to its parent (`layerAt` in `overlay.tsx` finds a press's layer from its element). A
  canvas drag doesn't start while the selection holds a locked layer, and a drag over a locked
  layer is placed among its parent's children, so it lands beside it. Nothing goes inside a
  locked layer: a paste takes the next place in line, a block added from Insert or quick
  actions goes next to a selected locked container, and a duplicate of a layer inside one is
  refused, each with a toast. Selected from Layers, a locked layer and the layers inside it
  aren't deleted, cut or moved by keys pressed on the canvas or by the settings panel's delete
  (a toast says to unlock it or do it in Layers); from Layers they are, ⌥↑/⌥↓ included, but a
  drag in Layers leaves them be. The menu, the panel and ⇧⌘L unlock it.
- Zoom: the level is a UI preference (`editorZoom` in `stores/ui-store.ts`), so it stays
  between pages. The fit is measured before the canvas's first paint and again on every resize,
  so a canvas that has just opened (after Detach all and delete, say) never shows a frame at
  100% first. The frame is drawn with CSS `zoom`; a zoom around a point keeps the spot under
  it still: the pointer for the wheel and a pinch, the canvas's middle for the keys. At any zoom
  each edge of the page scrolls into view, ⌘0 fits and centres it, and ⌘1 keeps the middle.
  Ctrl-wheel and Safari's gesture events are taken over on the canvas only (its scroller holds
  the one non-passive wheel listener), so the panels, Layers and dialogs scroll as usual and the
  browser's own zoom still works over them; the zoom keys never zoom the page anywhere in the
  editor.
- Quick actions (`features/editor/command-palette.tsx`, ⌘K): add any block the Insert tab offers, Publish, Preview,
  page or overlay settings, save, viewports, zoom, the shortcuts sheet, every edit above, jump to
  another page, and (once something is typed) select a layer by its name or text. It's
  fuzzy-searched with cmdk and every action shows its keys. ⌘K stays the editor's while someone
  types too (it does nothing there), so "Search the admin" in quick actions is how the editor
  opens the admin's search (PRD 139), which the full-screen editors mount through
  `<AdminGate search>`.
- The shortcuts sheet (`features/editor/shortcuts-sheet.tsx`, from `shortcutGroups` in
  `shortcuts.ts`) opens from `?`, the toolbar's keyboard button (with a dot until it's been
  seen, `shortcutsSeen`) and quick actions. Off a Mac the labels say Ctrl and Alt, joined with
  "+" (Ctrl+Shift+L), except that a symbol or digit stands apart (Ctrl +, Ctrl −, Ctrl 0), so
  zoom never reads "Ctrl++"; zoom out shows a minus sign everywhere.
- The layer menu (`LayerMenuContent`): Copy, Cut, Paste, Duplicate, Group in a stack, Ungroup,
  Rename, Lock and Delete, each with its keys, on a right-click on the canvas or in Layers.
  A right-click on an unselected layer selects it first. Closed, it hands focus back where it
  was. A right-click in a field or inline text keeps the browser's own menu (`keepTextMenu`).
  The canvas menu is off on touch screens, in preview and in comment mode. Phones, without
  Layers or a right-click, get the same items behind the toolbar's Layer button
  (`LayerMenuButton`, under 810px wide), and Rename there opens a dialog (`RenameDialog` in
  `layers.tsx`) with the same rules as renaming in Layers.
- Panels on a narrow screen (PRD 146): the left panel is hidden under 810px and the Style panel
  under 1024px, so each comes up as a sheet over the canvas instead (`panelSheet` in
  `EditorShell`). **Insert** in the top bar brings up the left panel on its Insert tab (its other
  tabs are there too), and the canvas toolbar's **Style** button (Content for a content editor,
  under 1024px) the right. A tap on the dimmed canvas behind it, **Done** or Escape puts it
  away, and a block added from Insert puts it away so the block shows. Escape shuts one layer at
  a time: a dropdown, menu or dialog open in the sheet goes first. While one is up, the top
  bar, canvas, canvas toolbar and the other panel are `inert`, so Tab stays in the sheet; the
  focus moves into it as it comes up (its current tab, else **Done**: not its first button,
  which may be Delete, and never a text field that would raise a phone's keyboard) and goes
  back to what opened it when it goes. The dimmed backdrop's close button is pointer-only;
  **Done** sits above the sheet on the panel's fill. A variant's own controls
  open one with `sheet("left" | "right" | null)` on `useVariantChrome()`; it does nothing on a
  screen wide enough for the panel.
- Keys go by the letter typed (`shortcutFor`), so a German keyboard's Ctrl+Y isn't undo; where
  the key sits counts only with ⌥ held (⌥ changes a Mac's letters) or on a layout without
  Latin letters. Space pans only with the pointer over the canvas and focus on the page, the
  canvas or a link or button on the page itself; a focused toolbar button, Layers row, switch
  or field takes Space as usual.

The editor's key handler runs in this order: nothing while a `[data-workspace]` sheet is open
or focus is in a dialog, menu or list box; Escape leaves preview, and nothing else runs in
preview; the zoom keys (which also work from a field, as the browser's own zoom would); nothing
while typing in a field or inline text; the comments `onKey`, and nothing inside the comments
pane; ⌘K and `?`; nothing while the soft lock holds the page; undo, redo and save; nothing else
in comment mode; then the layer shortcuts. Moving and selecting with the arrows wait while
focus is on a toolbar or panel control.

**Empty containers.** In the editor, an empty `Page`, `Section`, `Stack` or `Grid` shows a hint
saying how to fill it ("Empty row. Drag blocks here, or select it and click a block in
Insert."), named after its layer name. `useEmptyInEditor` and `EmptyHint` in
`features/site/primitives/layer.tsx` render it only while editing, with `pointer-events: none`
so drops land on the container; published pages never show it. Split test arms have their own
hint in `features/experiments/split-test.tsx`.

**Autosave** (`features/editor/autosave.tsx`). `useAutosave` waits 800ms after a change, sends
one `PATCH /api/admin/pages/{id}` at a time with `{ content, baseUpdatedAt }`, and warns before
leaving with unsaved changes. The first fully loaded tree is the baseline, so opening a page
doesn't save it: the canvas as it is when autosave starts listening (Craft's frame loads first),
else the first complete tree it hears about. `persist` lets the variant editor save to an
experiment variant instead.

`baseUpdatedAt` is the draft's `updatedAt` this tab last loaded or saved (`noteDraft`, also
called when "Test with an agent" loads an agent's draft). Every write this tab makes to the
draft goes through `saveDraft(pageId, change)`: the canvas's autosave, the page's details (title,
address, description, an overlay's name) and its settings (head code, sharing). It sends the
base with each, one write at a time per page, so each goes over the draft the one before it left
and the canvas and a details save never refuse each other. The base moves only with a write the
server accepted. When the row has moved on since, because an agent drafted a test or another tab
saved, the server refuses the write with 409 `CONFLICT` (checked under the row lock in
`pages.update`). Autosave then stops, whichever write was refused, the save-status area says the
page changed elsewhere and offers Reload, and the person's edits stay on the canvas until they
choose it; Reload loads the draft as it is now. (Before 2026-12-03 a details save sent no base
and moved it forward anyway, so a later canvas save could write over the other edit unwarned.) The on-page editor
does the same per part. Requests without `baseUpdatedAt` save as before. Agent tools that write
the page go through `pages.update`, which moves `updatedAt`. `adopt(page)` puts a draft saved
elsewhere on the canvas and saves on top of it from then on; Reload and an accepted agent edit use
it.

**Public rendering** (`features/site/page.tsx`). The `/` and `$` routes call `loadSite`
(`features/site/queries.ts`). It fetches `GET /api/pages?path=<pathname>`, which returns
`{ page, header, footer, experiments }` from published copies only, with
`Cache-Control: public, max-age=60`. A 404 falls back to the `not-found` page, rendered with
`<meta name="robots" content="noindex">`. With no pages at all it says to install the template.
Header, page and footer render as three read-only Craft `Editor`s with `visitorResolver` from
`features/site/visitor-resolver.tsx` (each block's file loaded by `loadSite` first; see above),
after `upgradeContent`. Title and description are set in the
browser. Visitors never download Style panel code: blocks don't import their panels;
`features/editor/panels.tsx` attaches them, and only the editors import it.

**On-page editing** (`features/site/live-editor.tsx`, a lazy chunk loaded only when the
session's role is `admin`). It asks `GET /api/admin/pages`. Only if the server answers does a
toolbar appear with "Edit page" and a link to the full editor, fixed at the bottom of the
screen. While the admin writes in the page (a text field or editable text has the focus: a live
room's message box, a reply, the search), it slides away, so it never covers the field (on a
phone, right above the keyboard), and comes back when the focus leaves or the field goes (the
room closing). That's CSS, the `writing` variant in `app/styles.css` (`:root:has(...:focus)`),
not focus events, which some browsers don't send when a focused field is removed. The tools
wait for the page to
hydrate (`useHydrated`), like the preview bar and the status pill: the server renders without the
session, which can arrive before the page's Suspense boundary hydrates, and tools drawn then are
markup the server never sent (React's #418). Editing turns header, page and
footer into three Craft editors over their drafts, each autosaving. A floating card styles the
selected block, with the same `Breadcrumb` and `BreakpointContext` as the full editor, and
Publish publishes every part with unpublished changes.
The visitor's page keeps one place in the React tree: `page.tsx` renders it first and the tools
beside it, never around it, so the session, the tools' chunk and the page list arriving never
redraw the page (a redraw replays every entrance animation). While editing, the visitor's page
is left out and the editors take its place. The first load also skips the router's view
transition (`router.shouldViewTransition = false` in `main.tsx`); navigations keep theirs.

**Changelog** (PRD 24). The `/changelog` page shows `CHANGELOG.md` from the repo root, the file
the team adds an entry to with each user-visible change, so there is one list. The server reads
and parses it (`parseChangelog` in `packages/contracts/src/changelog.ts`: `## YYYY-MM-DD` days,
`### Title · New|Improved|Fixed` entries, `- ` bullets, a bullet starting `Try it:` as where to
try it, and `(PRD nn)` dropped from titles) and serves it at `GET /api/changelog`, public and
cached for five minutes. It reads the file once, or on every request in development. The server
image copies `CHANGELOG.md` next to `docs/handbook`. The `ChangelogFeed` block renders the days;
its entries aren't editable, only the labels around them. On every screen the feed comes ten
entries at a time (PRD 133, part B on a phone, where the whole list was about 225,000px tall;
the follow-ups of 2026-12-09 on wider screens), by day, with **Newer** and **Older** links and
"2 / 29" under it (`newer` and `older` set their words), and above it the days by month
("December 2026 9 8 7 …"), each a link to the page its day starts on (`changelogMonths`), the
days on the page shown marked. The page is in the address (`/changelog?page=2#releases`), the
same on every screen; without one, a day's address (`/changelog#2026-11-27`, where What's new
links) opens the page that day starts on and scrolls to it. Every entry is in the HTML on every
page, the others hidden, for search engines and link previews. The page opens with the inner pages' Photo hero and ends with the
photo band that ends the feature pages. Links to `/changelog` in the site
header, and "What's new" in the app sidebar, show a "New" marker while the latest day is under
30 days old and newer than the `changelogSeen` date `useUiStore` keeps in this browser. Opening
the page sets it (`features/changelog/queries.ts`).

**Status** (PRD 72). The `/status` template page is a `PageHero` and the `StatusBoard` block,
which shows the server's checks from `GET /api/status`: the overall line in a mint, lemon or pink
card, open incidents, each component with its state and 90 daily uptime bars, recent incidents
and the link to `/status/rss.xml`. The states and incidents aren't editable, only the labels
around them. `loadSite` prefetches the status when a page has a `StatusBoard`, and the overall
line (`GET /api/status/summary`) when the footer links to `/status`. The footer then shows a dot
beside that link while something is degraded or an incident is open (`StatusDot` in
`blocks/global.tsx`). A component changing state clears rendered pages, as a publish does. See
[Status page](status).

**UI kit** (PRD 108, part C2). The `/ui-kit` template page is a `PageHero`, the `UiKit` block and
`LetsTalk`. The block shows every UI kit component live, from the workshop's own frames: a card
each, in groups, with its states to pick and Light and Dark for all of them. Its props are only
the labels (`light`, `dark`, `jump`, `drawing`). The components come from the code, so a site
can't edit or break them. The gallery is a lazy chunk that loads once the page has hydrated, and
in the editor each card shows the `drawing` label instead of a frame. How the frames work, and
what keeps the public frame to the UI kit, is in
[the design workspace's handbook page](45-design-workspace.md).

**Theme.** The site's design system is the Operator Stack look, measured from ideogram.ai's
home page (its layout, type scale, colours and motion; none of its images, logos or copy), and
lives in `features/site/kit/site.css`, scoped to `.site`. The look keeps the name the product
had when it was drawn. The product itself is **WithSeismic Starter** since PRD 144
(2026-12-08): the full name in titles, descriptions, the header's wordmark, the footer and the
first mention on a page, "the Starter" after that where the full name reads heavily. "Operator
Stack" is in public copy in two places only: `siteDefaults.alternateNames` (the home page's
structured data, see [Search engines and assistants](seo-and-crawlers)) and, in lower case as
a description, the uses picker's heading on the home page. The copy calls the product
"public" or "free, with the code on GitHub", never "open source".

- Colours: `--primary` (#2f6bff, `--primary-2` on hover), `--accent` (#ffe270, the main
  buttons' yellow, `--accent-2` on hover), `--blue`, `--neutral` (ink, #141b33), `--secondary`,
  `--night`, `--off-white`, `--dark-text`, `--light-text`, `--grey`, `--stroke`, `--card`, and
  the pastel card fills, all yellows and blues (`--sky`, `--lemon`, `--ice`, `--cyan`, `--sand`;
  the earlier palette's `--mint`, `--rose`, `--peach`, `--pink`, `--leaf`, `--apricot`,
  `--pistachio` and `--lilac` keep their names and draw in the same two families). The old
  names (`--ink`, `--deep`, `--lime`, `--paper`…) are aliases, so older pages still resolve, and
  a saved site still holding a colour of the orange look reads as today's (`formerColors` in
  `packages/contracts/src/site-styles.ts`).
- Type: Tanker (display and headings: `.t-display`, `.t-hero`, `.t-h1`, `.t-h2`, `.t-h3`, the
  stats; one weight, no tracking; its lowercase letters are capital forms, so headings read as
  capitals whatever their case), Geist (`.t-h4` down, medium; text and buttons) and Geist Mono
  for code. Tanker is the site's face from before the port (the user, 2026-12-06), self-hosted
  from `kit/fonts/` under the ITF Free Font License; Geist is from Fontsource under the OFL.
  Headings are written in sentence case; the small labels (`.t-tag`, `.t-kicker`) are set in
  capitals. `.t-hero`/`.t-h1` is 64px,
  `.t-h2` 40, `.t-h3` 24, `.t-h4` 20, stepping down at 992, 768 and 480; `.t-display` is 240
  for the 404.
- Tiers: `--container` (1440 of content), `--gutter` (80; 40 from 1120 down, 24 from 700 down),
  `--section-gap`, `--global-gap`, `--title-gap`, `--nav-pad` and `--nav-space` change as
  container queries on the page, so the editor's frames show the real layouts. The Style
  panel's Tablet and Phone buckets stay at 1280 and 810.
- Buttons: `.site-btn` with `data-variant` (`accent`, `dark`, `light`, `outline-dark`,
  `outline-light`, `link`), 40px pills in Geist 13 medium; on hover the label slides up to a
  copy of itself (`RollLabel` in `kit/editable.tsx`).
- Motion: `--ease-out-quad`, `--ease-in-out`, `--ease-out`, `--ease-out-expo`; slide (30px,
  0.75s), grow (from 0.75, 1s), fade and the title wipe (`.site-wipe`). Shared pieces are in
  `kit/brand.tsx`: `SectionHead`, `Wipe`, `ExploreStamp`, `Wordmark`, and `tones`/`toneField`
  for a card's pastel fill. `ExploreStamp` is the round "Explore" disc: on hover or focus its
  label gives way to an arrow; from 991px down it shrinks to 64px (48 from 767) and shows only
  the arrow.
- Line breaks: a multiline `EText` keeps the author's line breaks on the published page as in
  the editor (the zero-specificity `.site-lines` class, `white-space: pre-line`), so a title
  typed over two lines breaks there.
- Forms: the contact and signup forms share `features/audience/contact-form.css`
  (`.site .aud-form`): grey fields, Geist labels, the yellow button.

Site resets use `:where(.site)`, so any component class overrides them. The admin and editor
chrome use separate tokens in `packages/ui/src/tokens.css`.

**Template.** `packages/contracts/src/site-template/` holds the template pages (the header and footer included) as data:
`global.ts` (header and footer props, `brand`), `home.ts`, `inner.ts` and `pages/*.ts`. Pages
list sections by name with their content. The home page is `stack-home.ts`'s
`stackHomeSections`, the Operator Stack blocks (`blocks/stack/`, `stack.css`): `PhotoHero`
(landscape photos cross-fading every 3.5s behind the title, two buttons, a card linking the
demos that opens the montage clip full screen once it's published, and the stack's logos from
simple-icons running along its foot), `TourFilm` (`uses.tsx`, `uses.css`: the montage at full
width, playing muted while it's on screen with Watch for sound, and the counters under it),
`UsePicker` ("WithSeismic Starter is the operator stack for…", then Everything and the uses as badges like the
features' that tick on and off like checkboxes (an empty box on hover, a filled tick when on),
several at once: newsletters, communities, courses, stores, websites and SaaS apps. Each ticked
use shows its row with what it replaces, linked to the comparison pages, its line, its features
as badges, a button to try it on this site and its clip (once published; until then the words
take the row). A feature's badge opens it on the row's right in place of that clip: its own
clip, with what it does, its points and a link to its page under it at the clip's width (its
badge again, or Escape, closes it); the template fills those from the feature catalogue. With none ticked, or Everything pressed,
every row shows; the template opens on Everything. Uses marked "Ticked at first" show before anyone presses, so the server render
and hydration agree; in the editor the badges are text and those rows show), `FeatureSplit`
(`/#your-design`, `yourDesignSection` in `stack-home.ts`: every feature underneath and your design
on top, the look being code changed with Claude Code and the editor how clients and teammates run
the pages after; `/features` has it too, under the tour, and both pages' questions end with its
`yourDesignQuestion`), `FeatureRows`
(`feature-rows.tsx`, at `/#features`: every live feature as a row, biggest first by
`stackFeatureRanking` (the newsletter, community, courses and store, then the editor, teams and
billing, down to the headers file), with its line and its group at the row's end, in the
reference's list: the copy on the left, hairline rows on the right. Ten show, and a button
shows the rest. Hovering a row with a mouse, or focusing its link, shows that feature under the
copy, held in view while the rows scroll: its clip once published, what it does and a link to
its page. Narrower than 1120px the rows are links alone), a `CardGroup` of the shop's products
(`/#shop`), `FilmSplit` (the free lesson), `PlanRates` (the plans as plan tokens),
`AgentBand`, `LaunchBand`, three more `CardGroup`s (why, solutions, notes), `ScreenMosaic` and
`QuestionStack`. `BadgeMarquee`, `PathCards` and the groups' card bands are no longer on it
(they stay in the Insert tab). Its sizes and spacing are measured from ideogram.ai: headings
32/36, card and use headings 24/28, list headings 16/20, body 18/26 and 16/24 at weight 400,
sections padded 112, 80 or 40px. Headings from h1 to the 24px ones, the counters and a
feature's title in the uses picker are in Tanker (`.os :is(h1, h2, h3)`); the 16px headings
of lists and cards stay Geist 500. Every video on it is square, with a hairline where the
screen is white: `.site .lp-embed` has no radius, so no `ClipPlayer` or video embed on any site
page is rounded (the user, 2026-12-06). Its photos are in `public/site/home/` (Unsplash,
credited in `stack-home.ts`), with a 1200px copy of each hero photo for narrow screens. The
earlier home page's sections lead `home.ts`'s `library`, with the other home blocks, which
`homeProps` reads for inner pages that reuse them and `templateProps` reads for the Insert
tab. That earlier page is also `formerHomePage`, which the site patch's tests use as an
installed home with a band per group and a `HomeHero`. An installed site whose home is still
that page and was edited keeps it: the patch adds no sections to it, so `site-patch --replace
home` is how it takes the new home (its old copy stays in page history).

The selling pages are in the same look (PRD 133, part A, template point 76): `/features`, every
feature page and `/demos` (see [Feature pages and demos](feature-pages)). They open with
`PhotoHero` at `size: "page"` (a shorter fold, 720px at most, with a deeper shade, and an
optional breadcrumb, `crumbs`, over the title: each step a white link with "/" between, the
last the page itself when it has no address, else the title for a screen reader), use one
photograph rather than slides, and end with `PhotoBand` (`sections.tsx`: a rounded photograph
with a heading, a line and two buttons on it in white; on a phone the title's own line break
gives way). Between them: `FeatureSplit` (`catalogue.tsx`: a heading, numbered points and
optional buttons on the left, the clip on the right once it's published, else the words take
the width), `FeatureGroup` (a group's photograph with its title, its words and an index of its
features, then each feature with its clip peeking on hover, its icon, name, pitch, up to five
points, and a page and docs link) and `ClipLibrary` (the clips by group with a filter, as
`DemoLibrary` does), with `LaunchBand`, which without pictures puts its steps on the right with
an optional note under its buttons (`note`) and links under the steps (`docsTitle`, `docs`),
and `CardGroup` for related features. The new blocks' rules are in `catalogue.css`, which
`catalogue.tsx`, `hero.tsx` and `sections.tsx` import, so a page with any of them links it. Every
clip there sits on white with a hairline, square, as the home page's do. Inner pages not yet
ported (part B: pricing, the comparisons and the changelog; part C: docs, legal and the sign-in
screens) keep the older blocks below.

Inner pages open with `PageHero`: a white band with a soft yellow and blue glow, the title
in ink (its old `variant`s are kept but draw the same thing), with an optional kicker and an
image behind it under a dark shade (the words then turn white), so every page sets
`nav: "transparent"` (an imported page gets it from `importNav` too). `buildContent` (`build.ts`) runs each through `expand`
and turns the result into a node tree, so converted sections are stored as primitives. `sitemap.ts` lists every address
so links point at real pages. Two ways to load it:

- `POST /api/admin/pages/template` (the Install site template button) creates published pages
  for missing slugs only and never overwrites. With them come the answers library, glossary,
  sample course and showcase forms (one transaction), then, as extras whose failure is logged
  and doesn't undo the install, the sample products and `installTemplateCommunity`
  (`modules/pages/template-samples.ts`): the community's sample spaces, posts and events, by the
  installing admin, the sample community poll, then the newsletter's first issue and its poll,
  each only where that part is still empty, as the site patch adds them below, and the sample
  support conversation, once;
- `pnpm --filter @repo/server site:reset` (`apps/server/scripts/site-reset.ts`) deletes and
  reinstalls every template slug in the `DATABASE_URL` database. Edits to template pages are
  lost; other pages are kept. For development only.

To bring a live site up to a newer template without overwriting anyone's work, there is the site
patch (PRD 91, `modules/pages/template-patch.ts`, `apps/server/src/site-patch.ts`). It reads every
template page against the stored one and, per page:

- **Missing**: adds it, published, unless the site took it off: a `page_redirects` row from its
  address means it was renamed, and, on a site the template was installed on, a page the site's
  own template had means it was deleted. Both are left alone. Which template a site has is the
  newest point in the template's history it's known to have reached (below): a missing page
  that came in after that point was never there, so it's added, and the report says it's new
  since the site's template, unless the audit log has a `page.deleted` entry for its address.
  When nothing tells the point, any slug in `template-versions.json`'s `earlier` (every slug a
  released template had: the commits on main) counts as deleted, and the report says why;
  `--replace <slug>` adds one. On a site the template was never installed on (a new, empty
  database) nothing was deleted, so every page is added, and the template's answers library
  with them, as the Install site template button does.
- **Matches the template**: up to date.
- **Published copy is exactly an older template's** (known by fingerprint): replaced, keeping its
  head code, with the old copy saved as a version. Unless a person published the live copy, and
  it isn't the page's first version (its latest `page_versions` row has `number > 1` and
  `published_by` set): someone chose that copy, say by restoring it, so it's left alone. Only the
  latest version counts, so a page the patch has replaced since (with `--replace`, say) follows
  the template again, whoever published it before.
- **Edited**: the template's new sections (`FeatureClip`, `FeatureBand`, `FeatureSections`,
  `FeatureGroup`) go
  into its draft for the owner to publish, each after the section that precedes it in the
  template. Which page section is which template section is matched strongest first (the same
  clip or anchor, the same props, the same layer name, then the same id, as the template's ids
  count blocks of a kind and drift between releases), and a section just added counts, so the
  home bands land build, grow, run. A section the patch put on or offered a page before isn't
  offered again, so one the owner removed stays gone. A feature that moved group (the store,
  from Run to Sell) arrives in its new group's `FeatureBand`, `FeatureSections` or `FeatureGroup`
  (a group the page has in the other of those two looks isn't offered again), and its card
  leaves the old group's section in the same draft, so it's listed, and its anchor used, once.
  A card a person edited (its name or words aren't the template's) stays, and the report says
  the feature is listed twice until someone removes one (`moveCards` in `template-patch.ts`).
  The home page's hero (`refreshedSectionBlocks`, PRD 115) gets the template's new words in the
  same draft, but only where it's still a copy a released template wrote: `site:versions`
  records the fingerprint of every copy of its props in `template-versions.json`'s `sections`
  (`sectionFingerprint`), and a hero a person rewrote is left as it is, with the reason
  (`withRefreshedSections`). Only its words count (`refreshedSectionWords`: `title`, `accent`,
  `titleEnd`, `text`): its counters and badges change with nearly every release, so new counts
  alone don't make a draft. Its audit key is `HomeHero:words:<fingerprint of those words>`
  (`sectionWordsKey`), so new words the owner turned down aren't offered again, however the
  counts change in later releases. An unedited home is replaced as a whole, as before.
  An edited footer gets the links a release adds to the template's footer that are listed in
  `patchedFooterLinks` (template point 50: `/status`; PRD 106 part B: `/newsletter`; template
  point 76: Get the code, the public repository, `starterCode`) in the same draft (`withNewLinks`). Each
  link goes into the column with the template's column's title (whatever the case), else the
  last column, after the link it follows in the template, else at the end. A column that already
  has 16 links gets none, and a footer that links to the address anywhere already has it. Its
  audit key is `SiteFooter:link:<href>` (`footerLinkKey`), so a link the owner took out isn't
  offered again. The report says "links to Status (/status)", and the run's audit entry lists it
  under `linked`. Other links a person may have removed on purpose aren't offered. An unedited
  footer is replaced as a whole.
  Only the template's own page is drafted into (PRD 106): a showcase by its fixed id, any other
  by the template having had its address when it came to this site. A page at an address the
  site's template didn't have yet (their own `/get-started`, made before the template brought
  one), or on a site the template was never installed on, is the site's own and left alone,
  unless one of its `page_versions` has a template fingerprint (`templateHistory`).
- **Anything else**: left alone with the reason: unpublished changes, a test running, paused,
  set up or scheduled to start, audience rules, translations, an agent's waiting edits, a
  scheduled change, no published copy, or `--skip <slug>` (repeatable, a slug or an address).

Whether the template was installed, and how far (`templateReach`), is read from what the
install leaves behind, not from whether template pages are there now, since an owner can delete
every one of them: a `page.template_installed` entry in the audit log (the Install site template
button; the log is append-only and never pruned), any entry by the site patch, or a page at a
template address that is, or first was, a copy of the template's page (its draft, published copy
or first version matches a fingerprint on record), which covers `site:reset` and installs from
before the audit log. A page a person made at a template address isn't a copy, so it doesn't
count. The report says when the template was never installed.

How far a site has got is a point in the template's history. `site:versions` numbers the states
main's template went through, in order (`--first-parent`, so a merged branch's own commits don't
count; a commit that leaves the pages as they were isn't a new point, so a squash merge or a
change elsewhere in contracts renumbers nothing). `template-versions.json` keeps `point` (this
template's: the last released one's, or the next if the branch changes the pages), `since` (the
point each slug first appeared at) and `points` (the point each fingerprint first appeared at,
by slug). Since 2026-12-01 the install route and every site-patch audit entry record
`details.templatePoint`. A site's reached point is the highest of those and of the points its
pages' copies (draft, published, first version) first appeared at: a lower bound, so a page
that came in after it is added only when the audit log doesn't show its address deleted (only
single deletes are labelled with an address; bulk deletes list page ids). A page left out of a
run with `--skip` while missing counts as declined once that run records a later point.

Every add, replacement and draft is in the audit log in the same transaction, by the actor
`site-patch` ("Site patch", `sitePatchActor`): `page.published` for adds and replacements,
`page.updated` for drafts, each with `details.change`,
`details.sections`, the keys of the sections it put on the page, `details.moved` for a draft
that moved cards, and `details.templatePoint`.
Those keys are how a later run knows what it offered. Each add and replacement also raises the
app event `page.published` in the same transaction (`onPublished`, by `site-patch`), so the
buyer's hooks and the publish notification hear of it (see [Hooks](hooks)). It knows an older template's page by fingerprint (`pageFingerprint`,
a hash of title, description and content with keys sorted): `template-versions.json` holds every
version from git history. Refresh it with `pnpm --filter @repo/server site:versions` whenever
template pages change, and commit it; the patch warns when it's behind. The script imports the
contracts of every commit that touched them, so it runs with tsx's cache off
(`TSX_DISABLE_CACHE=1`): the cache keeps a file open per module, and past about 140 commits that
went over macOS's 10,240 open files and failed with `spawnSync git EBADF`. It also gets
an 8 GB heap (`NODE_OPTIONS`): at 256 commits it ran out of the default 4 GB.
A dry run by default:

```bash
pnpm --filter @repo/server site:patch                 # what it would do, page by page
pnpm --filter @repo/server site:patch --skip pricing  # the same, leaving /pricing out
pnpm --filter @repo/server site:patch --skip glossary # no template glossary terms
pnpm --filter @repo/server site:patch --skip sample-components # no sample components
pnpm --filter @repo/server site:patch --skip content-fixes # leave old words be
pnpm --filter @repo/server site:patch --skip support-samples # no sample conversation
pnpm --filter @repo/server site:patch --apply         # do it, in one transaction
```

On a site the template is on, or is being added to, the patch also adds the template's glossary
terms whose names and addresses are free (see [Glossary](glossary)); `--skip glossary` leaves
them out. It lists any published page at `glossary` or under it as hidden, since the glossary
answers at those addresses. It also adds the community's sample spaces and posts to a community
with no spaces, once (see [Community](community)); `--skip community-samples` leaves them out.
And it adds the newsletter's first issue and two sample issues, published on the web only, to
a newsletter with no issue of its own beyond drafts, each once (`installNewsletterSamples`; see
[Newsletter](newsletter)), with one line in the report. Then the sample polls, once each (`polls/samples.ts`): a post in the sample
Announcements space, and a poll at the end of a first issue nobody has edited;
`--skip poll-samples` leaves them out.
It adds one sample conversation to Admin → Support, once (`installSupportSample`,
`modules/support/samples.ts`; see [Support](support)): Sam Rivera's question from `/pricing`, a
reply and a note by the first admin, labelled **Sample data** and still open, with a
`support.sample_added` audit entry that keeps a second run (or one after the conversation was
deleted) from adding it again. No email goes out; `--skip support-samples` leaves it out.
A store that had the sample products before two of them showed PRD 126 gets the payment plan
and the order bump, each once and only on a product that's still as it was added (`addOffers`;
see [Store](store), Sample products); `--skip store-samples` leaves them out with the rest of
the store's step.
Before the pages, it adds the sample components the template's pages are made of (the about
page's cards, and the Let's talk section and plain hero most pages hold), and never one an admin
changed or deleted (see "Sample components" under Reusable components below);
`--skip sample-components` leaves them out, and those are then plain layers.
With the showcases' pages it adds the forms they use (PRD 106, below), live, each with a
`form.created` audit entry by the site patch: only those whose page the site has or the run adds,
not one the audit log shows a person deleted (`form.deleted`), and not one whose id or address
is taken. The first also brings the launch checklist's download, unless a person deleted it
(`download.deleted`). A template page with a fixed id (the showcase overlays) that's missing at
its address is looked for by id: one a person moved is left where it is, and one the audit log
shows deleted (`page.deleted` with its id) stays deleted, whatever the site's template point.
After the forms come the content fixes (`modules/pages/content-fixes.ts`, PRD 133): words the template
once wrote into rows the installs never touch again, changed to today's only while they still
read the old way. A form's or overlay's draft and live copies are each compared with the old
words; an answer's or glossary term's single copy is compared with today's words with each
renamed phrase put back (`asReleased`), whose hash the unit test pins. Since PRD 144 each
fix also knows the words PRD 133's fix wrote, under the product's former name: `interim` on
a form's or overlay's fix, and for an answer or term today's words under that name
(`asFormerName`, its hash pinned as `formerly`). A copy at either wording gets today's. Each fix made is a
"Site patch" audit entry (`contentFix` in its details), an overlay's old live copy goes into
its history, and a copy a person changed is listed as left alone;
`--skip content-fixes` leaves them all out. Two kinds reach rows outside pages and forms
(the follow-ups of 2026-12-09): `download-text`, a download's description by its slug (the
launch checklist's, `templateDownload`), and `media-alt`, the description shared by a clip's
library files (the montage's four, by `demoMediaId`), each file compared on its own. With them,
the launch checklist overlay's line (`launchChecklistLine`, node `form-1`) and that download say
"built on WithSeismic Starter", and the montage's files "WithSeismic Starter in quick cuts", where
they said "the starter". The montage's pictures still need the clip recorded and published again.

In production it runs in the server's container: see [Deployment](deployment).

**Fields from the page's item (PRD 155, part A).** A page that shows one item, the Event page
(`events/event`) and since PRD 156 the store's Product and Category pages (`store/product`,
`store/category`), can fill any layer from that item's fields. The fields are typed in
code, in `packages/contracts/src/data-fields.ts` (`dataSources`, `eventFields`: title, when,
where, price, places, hosts, the cover, the registration and calendar links, On now or Ended,
and so on, in groups), never in a CMS collection. A field is written into the prop as a token,
`{event.title}`, so copying, translating, components and agents keep it.

- **Words.** Any text prop and an Article's Markdown can hold tokens among other words.
  `resolveFieldTokens` fills them in after the plan tokens (`useFieldWords` in
  `kit/editable.tsx`, used by `EText`, the label roll and `ELink`, and the Article): plain in
  plain text, escaped in formatted text and Markdown, and a rich field (the description) keeps
  its Markdown only in an Article. The Style panel's `{ }` button (Insert field,
  `kit/field-picker.tsx`) opens a searchable list, grouped, with each field's value for the
  event being previewed (or "Empty"), and puts the one chosen where the caret was; the search
  matches labels, tokens and other words for them (`fieldKeywords`: "location" finds Where).
  Typing `{` suggests fields as you type, in the Style panel's words and while editing words
  on the canvas, plain or formatted (`TokenSuggest` in `components/token-suggest.tsx`, mounted
  once by `PageFieldSuggest` inside `PageDataProvider`; a textarea opts in with
  `data-token-suggest="{"`): arrows choose, Enter or Tab put it in, Escape closes. A note under
  the words says they're filled in from each event, or in red that an event has no such field,
  with the one meant (`closestField`: another word for it, a prefix, or a typo within two
  letters) and a **Use Title instead** button, or that this page shows no event (a token
  then shows as typed, on the canvas and the site).
- **Pictures and links.** A prop whose whole value is one token is bound (`boundField`): any
  picture from **More → From the event** (Cover, First host's photo; the alt text follows as
  the field's `alt`, `{event.coverAlt}` or the host's name), any link from **Link to → From the
  event** (Register or tickets, the event's page, Google Calendar, the calendar file, the map,
  the replay). Every site link (`SiteLink`) and picture (`useMediaImage`) fills the token in
  (`useFieldUrl` in `kit/page-data.tsx`), so it works in any block, and `isSafeUrl` runs on the
  value, not the token; the page save lets a whole token through where an address goes
  (`propIssues` in `pages.ts`). A bound picture shows "From the event: Cover" with a lock and
  **Unlink**. The page's item comes from `PageDataProvider`, set beside `SiteContext` by the
  public page, the live editor and the editor, once per event.
- **Empty fields.** A layer that uses a field the item leaves empty (no doors time, no cover) is
  left out on the site, and drawn faded with a dashed outline in the editor, titled "Hidden on
  the site: this event has no doors time." (`emptyFieldsIn`, `hiddenNote`).
- **On the canvas.** A filled-in field is a blue chip, as the email builder's variables are,
  titled "Title, from the event"; one the item can't fill is red, and one it leaves empty is a
  dashed outline with the field's name. The live page has the words alone. The **Previewing**
  bar over the Event page's canvas (`EventPreviewBar` in `features/editor/event-preview.tsx`,
  through `Canvas`'s `banner`) shows the event the page is drawn with (its cover, name, day and
  Draft or Cancelled) and picks another from a search: the sample event (made up, with a
  cover) or any event with a page, upcoming then past. Beside it, links open that event's page
  and its admin page in a new tab. The choice is the address's `?event=<slug>` (`_sample` for
  the sample) and saves nothing; it reads `GET /api/admin/event-pages/preview`, which admins,
  the demo viewer and content editors can read: drafts are listed for an admin only (the
  drafts rule, `seesDrafts` in `lib/request-session.ts`), so a content editor picks from the
  published events and the demo viewer gets the sample. With no events, the sample is used.
- **Several designs (PRD 155, part C).** Every event design is a page like this one: the
  Event page and the system pages under it (`events/event/<name>`, `isEventDesignSlug`), made
  in Admin → Events → Designs, with the fields and the Previewing bar on each. Having no
  address of their own, Admin → Pages lists them after its folders with the header, footer and
  other system pages, under an **Event design** badge; the inspector says "Each event that
  uses it, at /events/…" for the address and has **Manage in Events → Designs** in place of
  Delete (the pages API refuses to delete or duplicate one: Designs says which events move,
  and its copy is a design too). The editor's bar shows `/events/…` for the address and no
  View live: the Previewing bar opens the event it's drawn with. A design's live preview (`PagePreview`, `DraftPreview`) is filled in
  with an event: the one given (the next event in Designs, the event itself in its Page
  design card), else the sample. See [Events](events#several-designs-prd-155-part-c).
  Products and categories have designs the same way (PRD 156, part A2): `store/product/<name>`
  and `store/category/<name>`, made in Admin → Store → Designs, under a **Product design** or
  **Category design** badge (the Product and Category pages too, as each kind's first), with
  `/products/…` or `/shop/…` for the address and the store's Previewing bar; their previews
  are filled in with the product or category given, else the sample. `designSourceOf` in
  `packages/contracts/src/designs.ts` says which source's design a page is. See
  [Store](store#several-designs-prd-156-part-a2). Courses too (part C2): `courses/course/<name>`,
  made in Admin → Courses → Designs, under a **Course design** badge, with the course's
  Previewing bar and previews filled in with the course given, else the sample. See
  [Courses](courses#several-designs-prd-156-part-c2).

**Blocks that show one event (PRD 155, part B).** The event blocks (Register, Add to calendar,
Hosts, Agenda, Venue, Questions, Event text, Event countdown, in
`features/events/blocks/pieces.tsx` and listed in `eventPieceBlockNames` in
`packages/contracts/src/site.ts`) are Event details in pieces, each looking as its piece does
there. They're in Insert under **Event**, not Sections, so Insert places one like any loose
block: in the selected column, else in the page's last section when that's a layout section,
else on the page itself. A block whose parent is the page draws its own white band; in a
column it's a box (`Placed` in `piece.tsx`).

- **Which event.** `usePieceEvent` takes the block's `event` prop (an event's address) if set,
  else the page's item from `PageDataProvider`, else in the editor the sample with a note to
  pick one. The panel's **Event** field is a field kind of its own (`{ type: "event" }` in
  `kit/fields.tsx`, drawn by `EventPickSelect` in `pick-field.tsx`): "This page's event", then
  every event with a page from the Previewing list, upcoming then past, drafts and cancelled
  ones marked; a slug that's no longer there stays listed as gone. On the site a picked event
  is fetched as visitors see it (`GET /api/events/<slug>`, prefetched for the server render
  by `prefetchEvents`); in the editor it's read through the Previewing endpoint so drafts show,
  events, with a note that it's a draft; the demo viewer (whose Previewing answer lists real
  events without showing them, and marks a hidden or draft pick `hidden: true`) and a content
  editor on a block pinned to a draft event get "Can't show this event here" (and `: hidden` in
  the picker) rather than being told it's gone. Picking the page's own event draws
  as not picking does, but on a page with its own event (a design) any pick gets the note
  "Always shows <event>, on every event's page", since it pins that event there. The
  prop is read as Event card reads its own (`eventCardSlug`): a slug, `/events/<slug>` or a
  link. Only the Register block for the page's own event carries the `register` id that
  `{event.register}` jumps to (`RegisterBox`'s `anchor`), so a picked one never takes it.
  Registering in one that isn't keeps the visitor on the page and adds `?registration=<token>`
  to its address, so it confirms in place; the token only fills in the box for its event.
- **Its event's fields.** `Piece` sets `PageDataProvider` to the block's event around what it
  draws, so the block's own words (`{event.title}` in its heading or register text) and bound
  links fill in from the event it shows, picked or the page's.
- **Hidden when empty.** A block whose event has nothing for it isn't drawn on the site; in the
  editor it's faded with the same dashed outline and "Hidden on the site: this event has no
  hosts." title as a layer bound to an empty field (`Piece`, with `hiddenNote`, which takes
  a block's own reason as well as empty fields).
- **Headings.** A block's heading is its `heading` prop, edited on the canvas (`EText`), listed
  in the generated content fields so translation and agents see it; cleared, the site shows no
  heading. The countdown's style prop is `look` (tiles or line) because `style` is the layout
  styles every block has.
- **Template.** The template's Event page and the two starting designs are written with the
  site kit's builders in `packages/contracts/src/site-template/pages/event-designs.ts`. The
  designs (`eventStartingDesigns`) are content, not pages: nothing installs them, and
  Admin → Events → Designs → New design offers them (`eventDesignStarters`).

**Product and category fields, and the product blocks (PRD 156, part A1).** The store's pages
work as the Event page does, with the same tokens, pickers, chips and hidden-when-empty rules.

- **Fields.** `productFields` and `categoryFields` in `data-fields.ts`, sources `product` and
  `category` in `dataSourceIds`, which the `{`-token pattern, `closestField`, the pickers and
  the email side's `{{…}}` pattern all read. A product has its name, summary (its search
  description, else its description's first paragraph), description (rich), price ("From £20"
  over a variant range), was price, saving, On sale ("Sale"), tax, instalments, stock ("In
  stock", "3 left", "Sold out"), Sold out, rating ("4.6 from 12 reviews"), average and count,
  category, tags, first and second pictures with their alt text, and links to its page, its
  category, the Buy box (`#buy`), Add to cart (`#add-to-cart`) and Buy now (`#buy-now`); a
  category has its name, description, product count, parent, picture and links. They're
  formatted as the product page formats them (`productFieldValue`: the store's currency, the
  tax wording, `productSummary` for ranges and sales), and a buy link is empty while the
  product can't be bought (no checkout and no preview, or nothing in stock), so a button
  bound to one is left out.
  `storePageData` turns the page's `SiteStore` into `PageData`, which `PageDataProvider` takes
  as `store` beside `events` on the public page, the server render, the live editor, the
  editor and a design's preview; a provider inside another keeps the items it doesn't set.
  The rating fields need the page's reviews, which the pages API adds when a layer uses one
  (`usesProductReviewFields`), as it does for a Reviews block.
- **Previewing.** `StorePreviewBar` (`features/editor/store-preview.tsx`) over the Product or
  Category page's canvas, drawn by the shared `PreviewingBar` (`previewing-bar.tsx`, which the
  event bar's shape set): the product shown (picture, name, price, On sale, Draft or
  Archived) with every product that has a page, on sale first then (for an admin) drafts and
  archived, and a
  made-up **Sample product** to design with; or the category, with **Shop** (/shop) and every
  category. The choice is `?product=<slug>` or `?category=<slug>` (`_sample`, `_shop`) and
  saves nothing. It reads `GET /api/admin/store/page-preview?kind=&slug=` (admins, the demo
  viewer and content editors), which answers the items and the one shown as its page shows
  it, reviews included; with no products, or for the demo viewer (whose answer lists real
  products by id, without their names, addresses or pictures, and shows none), the sample
  product is used, in the store's currency. Content editors get the products on sale
  unmasked, and only an admin gets drafts and archived ones, as with events, posts and
  courses (`seesDrafts`). A design's live preview uses the sample product, or /shop.
- **Drafts.** The pages API fills a draft or archived product's page only for an admin
  (`preview: true`); everyone else gets 404, so a draft's words never reach a visitor.
- **Blocks.** Insert → **Product** has Gallery, Buy box, Price, Stock, Product reviews and
  Bundle contents (`ProductGallery`, `ProductBuyBox`, `ProductPrice`, `ProductStock`,
  `ProductReviews`, `ProductBundle` in `features/store/blocks/pieces.tsx`, listed in
  `productPieceBlockNames`; `isPieceBlock` covers both families for Insert's placing). They're
  Product details in pieces, built from the parts it now shares (`parts.tsx`: the gallery,
  price lines, option pickers, quantity, stock note, the product-viewed event). Each shows the
  page's product, or one picked in its panel (**Product**: "This page's product", or a
  product by id, read with `GET /api/store/products/<id>`); in the editor with neither, the
  sample with a note. `ProductPiece` (`piece.tsx`) sets `PageDataProvider` to a picked
  product, so the block's own words ("What people say about {product.title}") fill in from
  it, and leaves a block out on the site when its product lacks the thing (no pictures, no
  price, a download's stock, no reviews, not a bundle); in the editor that block is faded with
  "Hidden on the site: this product isn't a bundle." and the reason in grey in its place
  (Reviews keeps its faded sample). A Reviews block set to another product is read with that
  product's reviews in the first HTML: `reviewsBlocksIn` gives the picked id, and
  `prefetchReviews` reads the product first, as a course sold in the store is reviewed as its
  course (`productReviewTarget`). A block placed
  on the page draws its own white band, in a column a box (`PiecePlaced` in
  `kit/piece-placed.tsx`, which the event blocks' `Placed` now wraps).
- **One product, one choice.** The blocks showing the same product share what's picked
  (`choice.ts`, keyed by product id), Product details too: a colour picked in the Buy box
  changes the Gallery's picture, the Price and the Stock, and Bundle contents' picks are the
  Buy box's. A choice lasts while something on the page shows its product; once the last
  block showing it is gone it's forgotten, so coming back starts at `?variant=` again. The
  Buy box on the product's own page keeps the combination in `?variant=` (`usePickOption`),
  buys through `BuyActions` and `ProductPurchase` with its `useCartPut` (the code Product
  details uses), and answers the page's `{product.addToCart}` and `{product.buyNow}` links
  (`useBuyLinks`): what's picked goes in, or with something still to pick the box scrolls
  into view. Only the page's own product's box answers them, only for a link to this page
  (one to another page ending in `#buy-now` is just a link), and not for a click with Cmd,
  Ctrl, Shift or Alt. Only a block showing the page's own product takes the page's `#buy`,
  `#reviews` or `#included` anchor.
- **Template.** The template's Product page (`site-template/pages/store.ts`) is these blocks
  and bound layers: the breadcrumb row (Home / Shop / category / product, as inline Markdown
  texts, the category's step gone when there's none), then the Gallery beside a sticky column
  with the On sale chip, the name, the rating (linking to `#reviews`), Price, the Summary, Stock,
  Bundle contents and the Buy box; then the description in an Article, Product reviews, and
  more from the category. Product details stays in Insert and keeps working. The site patch replaces an
  unedited Product page (template point 88, see [Deployment](deployment)).

**Post and author fields, and the Post blocks (PRD 156, part B).** The newsletter's Post page
(`newsletter/post`) works as the store's pages do, with the same tokens, pickers, chips and
hidden-when-empty rules.

- **Fields.** `postFields` and `authorFields` in `data-fields.ts`, sources `post` and `author`
  in `dataSourceIds`. A post has its title, subtitle, excerpt (its search description, else
  its body's first words: never the paid part), authors ("Robin Hale and Maya Osei"), Paid
  ("Paid" on a post with a paid part, else empty) and access ("Paid" or "Free"), the date and
  reading time as the page prints them ("24 Nov 2026", "4 min read" or "Episode, 45 min"),
  its topics, first topic and that topic's archive link, its cover with alt text, and its
  link. The author is the post's first: name, role, bio (plain words), photo and their page;
  with no author every author field is empty. `newsletterPageData` turns the page's
  `SiteNewsletter` into `PageData`, which `PageDataProvider` takes as `newsletter` on the
  public page, the server render, the live editor, the editor and a design's preview. No field
  reads `paidBody`, so the paid part can't reach a layer.
- **Previewing.** `PostPreviewBar` (`features/editor/post-preview.tsx`, on the shared
  `PreviewingBar`) over the Post page's canvas: the post shown (cover, title, date, status)
  with every post that has a page on the web, published first, then drafts, scheduled and
  archived, and a made-up **Sample post**. The choice is `?post=<slug>` (`_sample`) and saves
  nothing. It reads `GET /api/admin/newsletter/page-preview?post=` (admins, the demo viewer
  and content editors), which answers the posts and the one shown, by default the newest
  published; drafts, scheduled and archived posts only for an admin. The one shown is always
  sealed, whoever asks: its paid part is left out and the paywall a signed-out reader gets
  (`paywallFor`) is drawn in its place, so the paid words never reach the editor. With no
  posts, or for the demo viewer (whose answer lists published posts by id, without
  their titles, addresses or covers, and shows none), the sample is used. A design's live
  preview uses the sample. When the posts don't load, the bar says so ("Couldn't load your
  posts") with a button to try again, and the canvas keeps the sample.
- **Drafts.** The pages API fills a draft or scheduled post's page only for an admin
  (`preview: true`); the demo viewer gets 404 like a visitor, as it does for a draft product.
- **Blocks.** Insert → **Post** has Authors, Topics, Post body and Comments (`PostAuthors`,
  `PostTopics`, `PostBody`, `PostComments` in `features/newsletter/blocks/pieces.tsx`, listed in
  `postPieceBlockNames`). Authors draws every author as the byline (photos, names linked to
  their pages, the date and reading time) or as cards with their roles and bios; Topics the
  chips, each linked to the archive showing it; Post body the episode's player, the body (or
  its design), then the paid part for a reader who passes the lock or the break line and the
  paywall, the poll and the preview mark on a draft; Comments, on the site, members' comments
  on a published post (loaded with the server render by `prefetchNewsletter`, as Newsletter
  post's are; in the editor, a note where they go). They're Newsletter
  post's parts (`post.tsx`: `PostColumn`, `PostBodyParts`, `TopicChips`, `CommentsOnPost`),
  which it still draws itself with; the byline's date and reading time are `postDay` and
  `postReadingTime`, as `{post.date}` and `{post.readingTime}` are. Only the post's page reads
  its authors' bios. Each shows the page's post, else in the editor the sample with
  a note. Topics with no topics, and Authors as cards with no authors, are left out on the site
  and faded in the editor ("Hidden on the site: this post has no topics."), as the product
  blocks are; the byline keeps the date and reading time without an author.
- **Template.** The template's Post page (`site-template/pages/newsletter.ts`) is these
  blocks and bound layers in one reading column: Topics, the title, the subtitle and the
  byline, the cover, then Post body; then the signup (a Newsletter signup block), then
  Comments, in Newsletter post's order. The page's in-place overlays land after the post's
  section (`articleBlocks` counts Post body), before the signup. A post
  without a subtitle or a cover leaves those layers out. Newsletter post stays in Insert and
  keeps working. The site patch replaces an unedited Post page (template point 89).

**Course fields and the course blocks (PRD 156, part C1).** The Course page (`courses/course`)
works as the Product page does, with the same tokens, pickers, chips and hidden-when-empty rules.

- **Fields.** `courseFields` in `data-fields.ts`, source `course`: the name, summary, about,
  facts ("2 modules · 3 lessons · 34 min"), lessons, modules, length, free previews, access
  ("Included with Pro."), certificate; price ("£49.00", "Free", or empty for a course only a
  plan opens), was price, saving, instalments; the instructor (the first teacher), their role,
  bio and photo, and every teacher's name; the cover and its alt text; and links to the
  course's page, the Enrol box (`#enrol`, empty with no lessons), Buy (`#enrol` while it's on
  sale), the first free lesson and the instructor's author page. `courseFieldValue` formats
  them with the course's fixed words (`course-words.ts`, which the course blocks and
  translations share). Only the course's published outline is read: lesson titles, lengths
  and which are free previews, never a lesson's content. `coursePageData` turns the page's
  `SiteCourse` into `PageData`, which `PageDataProvider` takes as `course`; the course page's
  `SiteCourse` now carries its store sale (`sale`, from `publicCourseSale`) for the price fields,
  which the Enrol box's Buy reads too rather than asking for it again (`useCourseSale`). The
  price and Buy fields are empty while checkout is off and there's no checkout preview. A free
  course carries no sale, even with its product still on sale, so it shows Free and no Buy.
- **Previewing.** `CoursePreviewBar` (`features/editor/course-preview.tsx`), drawn by the shared
  `PreviewingBar`: the course shown (cover, name, price, lessons, Draft) with every course,
  published then drafts, and a made-up **Sample course**. The choice is `?course=<slug>`
  (`_sample`) and saves nothing. It reads `GET /api/admin/course-pages/preview?course=`,
  which answers the courses and the one shown as its page shows it, with its sale; left out,
  the newest published course. Drafts are an admin's: a content editor gets the published
  courses, and the demo viewer the published ones by id, their names masked and without
  covers, and none shown, so the sample is used. A design's live preview uses the sample
  course.
- **Drafts.** The pages API fills a draft course's page, and its lessons' pages, only for an
  admin (`preview: true`); everyone else, the demo viewer and content editors too, gets 404.
- **Blocks.** Insert → **Course** has Lessons, Enrol box, Price and Instructor (`CourseLessons`,
  `CourseEnrol`, `CoursePrice`, `CourseInstructor` in `features/courses/pieces.tsx`, listed in
  `coursePieceBlockNames`). Each shows the page's course, or in the editor with none the sample
  with a note; there's no per-block course pick yet. A block placed on the page draws its own
  white band, in a column a box (`PiecePlaced`). Price is left out for a course that isn't
  sold on its own, Instructor for one that names no teacher, Lessons for one with none; in the
  editor they're faded with the reason. The Enrol box and the older Offer block both carry the
  `enrol` id, so a page with both sends `{course.enrol}` to the first.
- **Template.** The template's Course page (`site-template/pages/courses.ts`) is a breadcrumb,
  the name, summary, facts, teachers and cover bound to the course's fields beside a sticky
  card with the Price and the Enrol box, then What you'll learn, Lessons, What's included,
  Instructor, Reviews, Questions and a closing band whose button goes to `{course.enrol}`. The
  older Course hero, Syllabus, Teacher and Offer blocks stay in Insert and keep working. The
  site patch replaces an unedited Course page (template point 90) and leaves an edited one.

**Booking type fields, and the booking blocks (PRD 156, part D).** A booking type's page at
/book/<slug> works as the Product page does, from the system page `bookings/type` (Booking
type, no address of its own; `bookingPageSlugs` in `bookings.ts`).

- **Fields.** `bookingFields` in `data-fields.ts`, source `booking`: the type's name,
  description, length ("1 hour 30 minutes"), price ("Free", or the store's currency as booking
  charges it), where it happens ("Zoom", "Google Meet", "Microsoft Teams", "Whereby", "Video
  call", read from the meeting link's host by `bookingMeetingWords`; the link itself never
  reaches the page), the host's name, photo and profile link, the link to its times (`#times`)
  and its page. `bookingFieldValue` formats them; a type with no description, meeting link or
  host leaves those fields empty, so a layer using one is left out. `PageDataProvider` takes
  `booking` beside `events` and `store`.
- **The host.** The account whose email is the notify address in Admin → Bookings → Hours,
  else whoever last saved the hours, named and pictured as their member profile shows them to
  anyone (`profiles.cards`); no account, no host.
- **Drawn.** The pages API's `bookings` hook (`bookingPages` in `modules/bookings/routes.ts`)
  answers /book/<slug> with the Booking type page and the type (`SiteBooking`), only once the
  page is published (`pages.isPublished`, asked before any work on the type); a hidden type
  only for an admin (`preview: true`, kept by no one), an unknown one 404. Booking pages are
  never indexed, as before. The web route (`bookRoute`, `loadBookingType`) draws the site
  page when the pages API has one, else the app's own booking page as before; it asks with
  `ensureSiteOrNull`, so a 404 goes straight to the app's page with no not-found page fetched.
  Each type's form is keyed by its slug, so another type's link starts it afresh. The server renders the drawn page (`drawn` in `seoRoutes` checks the
  page is published and the type open); the open times are never in the first HTML and load
  in the browser, so slots, holds and the rate limit are unchanged.
- **Previewing.** `BookingPreviewBar` (`features/editor/booking-preview.tsx`) over the
  page's canvas: the open types, then (for an admin only) the hidden ones, and a made-up
  **Sample booking type** (`_sample`). The choice is `?type=<slug>`. It reads
  `GET /api/admin/bookings/page-preview?type=` (admins; content editors, who get only the open
  types and never a hidden one, even asked for; and the demo viewer, whose answer lists the
  open types by id without their names or addresses and shows the sample). A design's live preview uses the sample.
- **Blocks.** Insert → **Booking** has Times and Host (`BookingTimes`, `BookingHost` in
  `features/bookings/blocks`, listed in `bookingPieceBlockNames`). Times is the booking page's
  own times and form (`TypeTimes` in `book-page.tsx`), the type's length, price and
  description beside them unless switched off in its panel; it takes `#times`. In the editor
  its times are made up and its form books nothing. Host is the host's photo and name, linked
  to their profile when it's public; with no host it's left out on the site and faded in the
  editor with why. Each shows the page's type, or in the editor elsewhere the sample with a
  note.
- **Template.** The template's Booking type page (`site-template/pages/bookings.ts`) is the
  booking page as it was: All sessions, the type's name, and Times. The site patch adds it
  (see [Deployment](deployment)), so visitors see the same page until someone edits it.

**Answer and Glossary term fields and blocks (PRD 159, part A).** Answer pages at `/answers/<slug>`
and Glossary term pages at `/glossary/<slug>` (plus their translations) work the same way through
the system pages `answers/answer` (**Answer**) and `glossary/term` (**Glossary term**), opened
directly from **Design page** in Admin → Answers and Admin → Glossary.

- **Fields.** `answerFields` (`answer`) and `termFields` (`term`) in `data-fields.ts` expose the
  question/name, short answer/definition, aliases, slug, reading time, updated/published dates,
  topics, author name/role/bio/photo and links. No field carries an answer's body or sources, so
  locked answers stay sealed.
- **Drawn.** `answerPages` (`modules/answers/routes.ts`) and `glossaryPages`
  (`modules/glossary/routes.ts`) hook into `/api/pages` once their system page is published,
  preserving JSON-LD, glossary auto-linking, translations and paywall sealing, and falling back
  cleanly to `AnswerView` / `TermView` when unpublished.
- **Previewing.** `AnswerPreviewBar` (`?answer=`) and `TermPreviewBar` (`?term=`) read
  `GET /api/admin/answers/page-preview` and `GET /api/admin/glossary/page-preview` (drafts for
  admins only, published for content editors, masked sample for the demo viewer).
- **Blocks.** **Insert → Answers** (`AnswerBody`, `AnswerSources`, `AnswerTopics`, `AnswerAuthor`,
  `AnswerNextStep`, `AnswerRelated`) and **Insert → Glossary** (`TermBody`, `TermSources`,
  `TermTopics`, `TermAuthor`, `TermRelated`, `TermNextStep`). Template pages live in
  `site-template/pages/answers.ts` and `site-template/pages/glossary.ts` (template point 92).

**Plan prices and limits (live from billing).** Installing copies the template into rows once,
so a figure written into a page's props would stay as it was the day it was installed. Pages
name plan facts instead, and `packages/contracts/src/plan-facts.ts` fills them in from `plans`
in `billing.ts` every time a page renders: the public page, the server render, the editor
canvas, structured data and the llms text. Change a plan's price, seats or trial in
`billing.ts`, deploy, and every page says the new figure with no page edit.

- **Tokens in text.** Any text prop (and an Article's Markdown) can hold
  `{plan.<id>.<field>}`, with `name`, `description`, `price` (the label, "£8 a seat a month"),
  `amount` ("£8"), `unit` ("/seat/month"), `yearly` (the yearly price's label, empty on a plan
  without one), `seats` and `projects` (a number, or "unlimited") and `trialDays`;
  `{plans.count}` is the number of plans. `resolvePlanTokens` fills them in, and
  `shownWords` is the words as `EText` and the Article render them (the Article's trimmed
  first), which the link checks read too; unknown tokens show as typed. `EText` shows them filled in, and as typed once you
  double-click to edit; the Style panel shows the token with a note. The template uses them for
  the FAQ's prices (pricing, features, partners, contact), the trial-day stats, the plan
  counts and the home page's `PlanRates` rows. Translators keep them (`translationInstructions` says so).
- **Pricing cards.** A `PricingPlans` card has a `plan` prop (`free`, `pro`, `team`). The
  card's price, unit, seat and project lines and trial line then come from billing
  (`pricingBindings`): the stored values are ignored, and a trial line on a plan without a
  trial isn't shown. A card with no `plan` is matched to the plan with the same name,
  case-insensitively, so pages installed before plan ids follow billing too. Choose
  "Not linked" (`plan: "none"`) to write a card by hand. Lines are recognised by the wording the
  template writes ("25 seats", "Billed per seat, up to 100", "Up to 25 projects",
  "14-day free trial"); a line reworded by an admin is theirs and stays. In the editor the bound
  text has a dotted underline and doesn't edit in place, and the Style panel shows those fields
  read-only with a lock and "From billing.ts" (`BlockSchema.bound`, read by `SchemaSettings`).
  The card's name, description, button and other lines stay editable. The pricing JSON-LD
  `Offer`s come from `plans` too, with a `UnitPriceSpecification` ("seat per month").
- **Monthly or yearly** (PRD 125). When a card's plan has a `yearlyPrice` and checkout sells it
  yearly (`pricingYearlyPlans(props, sold)`, with `sold` from the public `GET /api/billing/plans`,
  which the page loader fetches for a page with a PricingPlans block), the block shows Monthly
  and Yearly above the cards, monthly to start with. A label without its Stripe price shows no
  switch. Yearly binds each such card to its yearly label (`pricingBindings(props, yearlyPlans)`:
  "£80" and "/seat/year") with "Save N%" beside it; a plan not sold yearly, or a card not
  linked, keeps what it shows. The choice is the visitor's and isn't stored; the editor and the
  server render show monthly.
- **Pricing layout.** Right under a page hero (the `PageHero` block, or its primitives: the
  section holding the page's `h1`, unless it's a photo band) the block drops its top padding,
  since the hero's own bottom padding already parts them (`--pages-price-top` in `pages.css`);
  and on a phone that hero keeps its two buttons on one row. Below 992, where the cards stack,
  a card's price comes up under its name, before its line, so a 390×664 phone shows the first
  plan's price on its first screen (`tests/e2e/pricing-page.spec.ts`). Both are styles, so a
  stored /pricing page gets them without a site patch.
- **Stored copy.** Migration `0037_live-plan-prices.sql` swapped the home FAQ's old answer
  ("Team at $49 a month") for the token version, only where a stored string was exactly a
  template wording, so an admin's own answer was left alone. Don't write a plan's price, limit
  or trial into template text; use a token, so stored pages never need such a migration again.
- **Hero badges.** The home hero lists the features as badges (`badges: { label, href, icon }[]`,
  edited in the Style panel's Badges list), each linking to its feature page or doc; the template's
  list is `homeHeroBadges` in `home.ts`, twenty of the feature catalogue's features
  (`heroFeatures`, below), and a unit test checks every link is a template page or a file in
  `docs/public`. They wrap in centred rows, and on phones in three rows that scroll
  sideways. The hero used to hold a search box for the answers library; migration
  `0054_hero-badges.sql` swapped it for the badges only where the placeholder was still the
  template's "Search the answers...", so a reworded or translated hero keeps its words (and draws
  no search box now).

**Features and their clips (PRD 91, PRD 104).** `packages/contracts/src/feature-index.ts` and
`feature-catalogue.ts` list every feature a visitor or owner can see, in five groups, Build, Grow, Sell, Teach and
community, and Run (`featureGroupInfo` holds each band's heading and line): its `key` (its
anchor, `/features#<key>`), name, a line (`pitch`), a few words for the menu (`short`), three or
four points, three steps for its page, where to try it (`tryIt`: a page on the site, or with
`demo` a screen in the read-only demo account, reached through sign-in), three `related`
features, its public docs page, its clip's key, its page's address when that isn't its key
(`slug`), the template pages that sell it (`pages`), its `icon` (its own: no two features share
one; the names are `featureIcons` in `kit/glyph.tsx`) and `lead` for the few shown big. The
index holds the names, `short` lines, groups, slugs, icons, docs and clips, which the menu, the
footer and every page read; the catalogue adds the page copy (`pitch`, points, steps, `tryIt`,
`related`, `pages`), which only the template reads; the site's own code reaches it only through
`template-props.ts` (a test in `feature-catalogue.test.ts` holds it to that; contracts is
`sideEffects: false`, so an unused import drops out of the bundle). Add a
feature there when it ships, with a docs page that plays its clip and a recipe (see
[Testing](testing)). A feature still being built gets `status: "building"`: `liveFeatures`,
`liveGroups` and `featuresIn` leave it out, so it has no page, menu entry, band card or
`/features` card, and the catalogue test asks nothing of it until it ships. A new public docs page, or a new guide, use-case,
integration or comparison page, fails the catalogue test until a feature claims it (or it goes
on that test's short list of pages that sell nothing). `montageClip` is the whole product in one clip, for the hero and the
pages about the product as a whole. The template builds from the list (`site-template/features.ts`):

- **Feature cards on the home page** (`CardGroup`, `blocks/stack/shared.tsx`): a card or entry
  with a `demo` (the clip's key, the Demo clip field) and a `docs` link. A lead feature's card
  plays its published clip in place of its picture, with Watch for the full-screen player; an
  entry shows the clip's poster, which plays on hover. Until a clip is published visitors see the
  picture, or nothing; the editor shows a "No clip yet" chip. The feature's name is the card's
  link, stretched over it, so Watch and the docs link aren't inside another link.
- **`FeatureBand`** (`blocks/features.tsx`): a band per live group (the earlier home page's,
  now in the block library), each at its group's anchor, light and dark in turn. Leads are big cards with their clip playing; the rest are tiles
  whose published clip peeks in and opens in a dialog with sound ("Watch", `kit/clip-dialog.tsx`).
  The dialog's video is made and started in the Watch press itself (`useClipDialog` in
  `kit/feature-clip.tsx`), as iOS refuses `play()` with sound anywhere else, such as an effect
  after the dialog's lazy chunk loads; the dialog only puts it on screen. The card's own clip
  rests (`LibraryVideo`'s `paused`) while the dialog is open.
  Every card links to its page and its docs.
- **`FeatureGroup`** (`blocks/stack/catalogue.tsx`, PRD 133): the Operator Stack `/features`,
  one per group under a `PhotoHero` (`allFeatureGroups`): the group's photograph, title, words
  and an index of its features, then a row per feature (its clip peeking on hover and opening
  with sound, its icon, name, pitch, up to five points, its page and docs). Each feature's
  anchor (`#forms`) sits under the header. Its items come from the catalogue, so a feature
  moved to another group moves with it; the block's own text is the group's title and words.
  `FeatureSections`, `FeatureHero`, `FeaturePoints` and `DemoLibrary` below are the older look,
  still registered for pages that haven't taken template point 76.
- **`FeatureSections`**: `/features`, a card per feature (its points, docs and page links, its
  clip) under an index of chips. Each card's anchor sits `--nav-space` below the top
  (`scroll-margin-top`), and cards fade in rather than rise, so `/features#forms` lands where the
  card stays.
- **A page per feature** (`featurePage`, PRD 104), at `/features/<slug>` (`featurePageSlug`):
  `FeatureHero` (`blocks/feature-page.tsx`: the breadcrumb to `/features` and the group's cards
  there, ending in the page's name for a screen reader (`aria-current="page"`), the name, the
  pitch, Try it to the same place as the steps' button or, for a feature with nothing to open,
  See how it works down to the steps, Read the docs, and the clip under them once it's
  published), `FeaturePoints` (the points as numbered cards; at tablet width an odd last card
  takes the row),
  `DemoSteps` (how it works, with Try it, the demo account's note when it's the demo, and the
  docs), `SolutionCards` (the related features) and `LetsTalk`. They're ordinary template pages:
  editing one changes that page only, and the site patch adds a new feature's page. `DemoSteps`
  has an optional second button (`cta2`), which a feature's `tryHere` fills: PRD 106's "Try it
  here" goes there. Since template point 76 (PRD 133) a feature's page is `PhotoHero` (the
  group's photograph, a breadcrumb to `/features` and its group, Try it and Read the docs, and
  a film card bottom right once the clip is published), `FeatureSplit` (what it is: the points
  beside the clip), `LaunchBand` (how it works, with Try it, `tryHere` as its `secondary`
  button, the demo account's note and the docs; a feature with nothing to open has no buttons),
  `CardGroup` (related features) and a closing `PhotoBand`.
- **`ClipLibrary`** (`blocks/stack/catalogue.tsx`, PRD 133): the Operator Stack `/demos`, the
  same list, filter and address as `DemoLibrary` below, as square white clips on a hairline in
  the Operator Stack type.
- **`DemoLibrary`** (`/demos`): every live feature's clip, by group, each card linking to its
  feature's page and opening its clip full screen. A filter of group chips keeps its choice in
  the address by the group's key (`?group=sell`, from each item's `groupKey`, replaced, not
  pushed; an older link by the label's slug, `?group=teach-and-community`, opens the same group);
  in the editor it's the block's own state.
  Only published clips are listed, read from the page's media manifest so the list hydrates as
  the server drew it, and a group with none has no chip; with none published the page says the
  clips are being recorded.
- **`FeatureClip`**: one clip with a heading, on the pages in a feature's `pages` (use cases,
  integrations, guides, comparisons). `withFeatureClips` (`site-template/index.ts`)
  puts it under each page's hero unless the page already names that clip, so the catalogue is
  the one place that says which page shows which clip.
- **The hero** has a line under the title (`text`) and a clip under the counters (`demo`, the
  montage in the template).
- **The Video block** has a third source, **Demo clip** (`demo`, a clip key from
  `clipOptions`), which sets it to play as a clip in its own shape.

A clip is found by key, not by upload: `demoClipId(key)` (`demo-clip.ts`) is the media id
`pnpm demos:publish` gives it, and the page's media manifest carries the clips a page names
(`demoClipIdsIn`). `useDemoClip` reads it. A clip that isn't published has no row, so visitors
see nothing there: no frame, no gap, no layout shift. The editor shows a hint in its place
naming the clip, "Visitors see nothing here until it's published" (or that the section is
hidden, for `FeatureClip`), and the commands, `pnpm demos:record <key>` then
`pnpm demos:publish`. The pricing cards' lines that name a feature (`planLineHref`) link to its
`/features` card at render, so stored pages get the links without an edit. A feature's page, a
`FeatureClip` and `/demos` describe their published clips to search engines as `VideoObject`s
(`pageVideos` in `seo.ts`); the home bands and `/features` cards don't, as there the clips sell
the page rather than being what it's about.

**The site shows itself off (PRD 106).** The template's own site runs its features, set up the
way a good customer would, from `site-template/showcases.ts`. They're template content, so
Install site template, `site:reset` and the site patch bring them, and a person's changes win.

- **Overlays**, pages under `overlays/` with fixed `template_overlay_` ids (`showcaseOverlayIds`),
  so links and forms can name them and the patch knows one a person moved or deleted. Not
  `sample_`: the server keeps the demo seed's rows out of what changes the live site
  (`isSampleData`), and these are live:
  - *What's new*: a dark banner across the top as a page opens (not on `/changelog`), with a
    link to the changelog. It makes room (`banner.push`) and scrolls away with the page
    (`banner.scroll: "away"`), and once closed it's gone for good. Change its line as features
    ship.
  - *The launch checklist*: In place after the article on each guide (`/guides/*`, not the index
    or the members' guide), a content upgrade whose form's download step emails the launch
    checklist (see [Audience](audience)).
  - *Was this helpful?*: In place at the end of the docs and the answers, through
    `/api/site/in-place` (above).
  - *Welcome back*: the site's one slide-in, a bottom-right corner for returning visitors who
    aren't signed in, six seconds in, hidden on phones, at most once a session and gone once
    closed or followed. Its Open the tour opens the demo tour at the step the visitor reached
    (`tourResume`).
  - *Try it*: two modals with no triggers, opened only by a link (`#overlay-try-it`, and
    `#overlay-try-a-form` with the sandbox form), for the feature pages' Try it here. A sheet
    on phones.

  `tests/unit/showcases.test.ts` holds them to the hard limits: every overlay's settings save,
  and at most one modal or slide-in opens by itself.
- **Get started** (`/get-started`, the header's button until template point 76): the two-step
  "What are you building?" form, whose title is the page's h1 (the Form block's `heading: "h1"`, "Heading level" in
  the Style panel), with Create your account beside it. The starter is free and its code is
  on GitHub (DECISIONS, 2026-12-07), so the code (`starterCode`) is the usual end: building it
  now or already selling goes there (the form's `redirectUrl`). Its routes (`getStartedRoutes`)
  take the rest first: an idea for a course or a membership signs up (plain `/sign-up`, so
  onboarding ends on the new account's dashboard rather than "Back to where you were"), to try
  the community and courses as a member, and any
  other idea opens the read-only demo (`/sign-in?demo=1`) to look around. A site installed
  before this keeps its form as it was (`installShowcaseForms` only adds missing ones), but
  the site patch's content fixes (`modules/pages/content-fixes.ts`, template point 76) give
  it these ends and the step 2 paragraph's new words where its copy is still the old one
  (each of draft and live on its own). A copy a person changed is left alone and listed:
  update its routes and redirect in Admin → Forms.
- **The members' guide** (`/guides/know-your-numbers`, chapter 2 of Fit for Business): its
  opening Article is open; the second, with `hero` off, is free with an email or as one of the
  month's free reads (`access`: `{ email: true }`, `visible: 1`, `meter: true`).
- **The forms** they use (`showcaseForms`, fixed `template_form_` ids), installed live beside
  the page that shows each (`installShowcaseForms` in `modules/forms/showcases.ts`): the launch
  checklist's email form, Was this helpful?, Get started's qualifier, and the Try it here form, a
  sandbox that asks nothing personal. A page counts as there by its address or, moved, by its
  fixed id. Install site template, `site:reset` and the site patch each install them (each
  page added through one `publishedTemplateRow` in `template-patch.ts`, with a showcase's fixed
  id and the members' guide's access, as the staged demos add them too), and each form, its steps and the launch checklist download are in the audit log (`form.created`,
  `form.destination_added`, `download.created`) as whoever ran it: the admin, or "Site patch"
  with the template's point. A form that can't be added holds its page back
  (`showcasePagesHeld`): when a person deleted it (`form.deleted`), another form has its address,
  or a person deleted the download it sends (`download.deleted`), the installs leave that page
  out (the patch says why), so no overlay shows an empty form. An update to a template page
  that links to a held page waits with it (`waiting` in `planSitePatch`): on a site whose
  get-started page is held, the header stays as it was, Get started still going to sign-up,
  rather than publish a link to a missing page, and both come once the page can. A template
  page the site doesn't have is still added: a header with one dead link beats none. Each run
  of the patch lists the pages it held back in its audit entries' details (`held`), and
  Install site template in its own entry's, so a later run knows one was never here
  (`heldBack`, `gone.heldBefore`): it's added once it can be, even after the site has reached
  the point it came in at, where a missing page would otherwise count as deleted. Only the
  audit log showing a person deleted it keeps it out then.
- **The home page**: under the Sell band a `ProductGrid` of the shop's four newest products
  (`source: "all"`: the sample products on a site that took them, its own on one that has some),
  and under Teach the sample course with its free lesson one click away, then the community
  (`communityShowcase`, PRD 106 part B): "Ask, share and hear from the team", **Join with a free
  account** (sign-up with `redirect=/community`), How it works and "Built with Community"
  (`homeShowcases`, which `home.ts` puts after each group's band; `freeLessonPath`). The course's
  "Start the free lesson" comes before the home page's "Let's talk", but the experiments' button
  template (`findPrimaryCta`) skips a section a "Built with" band sits under, so it still tests
  "Let's talk". So the community's mark is a band under its section, never inside it: inside, its
  **Join with a free account** would become the page's main button.
- **The header**: Shop, Courses, then Community once it's live (`whenLive`). The changelog's
  top-level link gives way to them; it's still in the Resources menu, the footer and the What's
  new bar. WithSeismic Starter is free and its code is the public template (docs/DECISIONS.md,
  2026-12-07), so from template point 76 (PRD 133) the header's button is **Get the code**, the
  public repository (`starterCode` in `sitemap.ts`), on the bar at every width, with **Open the
  demo** (`sitemap.demo`, `/sign-in?demo=1`, which signs into the read-only demo without a
  click) as the last link on a wide screen. Get the code is in the footer's About column too,
  and the footer's GitHub mark points at the same repository.
  From 1280 to 1440 the links sit closer, in the room between the brand and the buttons rather
  than centred on the bar (`nav.css`), so the longer row never runs over the brand; up to 1320
  they sit 2px closer still on each side, so the last link stays on one line beside the longer
  wordmark (PRD 144). On a phone up to 393px wide the wordmark is cut short ("WithSeismic St…"
  at 375), as the name gives way before the button. The Resources menu and the footer's
  Resources column link the newsletter after the blog (PRD 106 part B), and the newsletter
  archive's page has "Built with Newsletter" under it.
- **Built with** (`BuiltWith`, `blocks/built-with.tsx`; props `feature`, a catalogue key, and
  `align`): a quiet "Built with Overlays →" that links to the feature's page, in the type and
  colour around it. Between sections it sits in the page's column like a footnote; in an overlay
  or a layout it's just the line, except in a bar across the top of a phone (under 480px), which
  leaves it out (`built-with.css`) so the bar doesn't take a line more of the first screen. A
  feature that isn't live draws nothing (the editor says why).
  Every showcase carries one. A section that shows visitors nothing (a shop's grid with no
  products) draws `NothingShown`, a hidden marker, and a band right under it is hidden too, so
  no mark (or Feature spotting outline) names a feature over empty space.
- **Feature spotting** (`features/site/spotting/`). `?spot=1` turns it on (`useSpotting` in
  `state.ts`; turning it on or off replaces the history entry and keeps the scroll and the other
  params), as do the footer's "What's built in?" switch and the Features menu's (`SpotSwitch` in
  `switch.tsx`; the drawer's closes the drawer). Whether the site has it at all is the footer's
  `spotting` setting: `footerSpotting` reads it from the published footer, and the page provides
  it (`SpottingContext`) to the Features menu's switches (`MenuSpotSwitch`) and to `SpotHost`, so
  with it off there's no switch anywhere and `?spot=1` does nothing. `SpotHost` sits beside the
  page's parts, outside their editors, and loads `layer.tsx` only once it's on (never while
  editing); its links are `PageLink`, the editor-free `SiteLink`. The layer outlines each element with
  `data-spot="<feature>"`: a block's section gets it from `spotOf` (`blocks.ts`, which block
  shows which feature; members' home's welcome and a member's page are `members-home`), and parts that aren't blocks carry it themselves (an overlay's box, the
  search button, the cookie banner, the languages, the lock, the cart button, the course
  player). Each outline's name links to the feature's page; a key that isn't live is ignored.
  Outlines are drawn on layers over the page, a page layer and a screen layer for fixed parts,
  so nothing moves; a fixed part out of sight still counts but isn't outlined, and with a dialog
  open only what's in it is marked. The outlines are measured again on a scroll or a resize, a
  size change (`ResizeObserver`), a change to the page's markup or a part's look
  (`MutationObserver`, ignoring the layer's own) and the end of a transition, at most once a
  frame, and re-render only when one moved. A bar at the foot (a region, "Feature spotting")
  counts them, lists them under the page editor, with Show to scroll to each, and turns it off.
  The count is a live region that's there, empty, before it speaks, so spotting starting is
  heard; the list is in the page, hidden, while it's folded, so the button's `aria-controls`
  names it. Escape closes the list, then turns spotting off; a menu's Escape goes first. Ending
  it sends focus back to the switch that turned it on (`focusOpener`), or the footer's. On a
  phone the names would cover what they mark, so the outlines show alone and the list is a sheet
  that closes on Show; at 360px the bar is one row. The footer leaves room under itself for the
  bar. Below 1300px the cookie banner's card would sit on it, so while the banner asks it sets
  `--site-consent-room` (its height and gap, measured) and the bar rises above the card.

**Languages (PRD 54).** The site's languages are a site setting (Admin → Site settings →
Languages): a default language, which keeps today's addresses, and up to 20 others from
`siteLanguages` (`packages/contracts/src/languages.ts`, every one a Stripe Checkout locale). They
live on the `site_settings` row (`default_language`, `languages`, migration
`0029_localised-pages.sql`). A translation is a row in `page_translations`, keyed by page and
language and deleted with its page, holding its own title, description, draft `content` and
`published` copy, exactly like a page. It starts as a copy of the page's draft and is edited in the
same full editor (`/admin/pages/{id}/edit?language=fr`), which saves and publishes the
translation instead of the page; its address follows the page's slug. Translations are made and
published from the page's inspector (Admin → Pages → Languages) or the editor's language menu in
the top bar. An overlay translates the same way (PRD 88, part C): its editor has the language
menu too, and a translation is drawn on the stage with the original's settings and edits only its
words and layers (the teaser's too, through the canvas's Overlay/Teaser switcher); the Overlay
tab isn't offered, since settings belong to the overlay. A French page carries the French
overlay (see *Paused, teasers and languages* above). A reusable component's instance is
translated in the translation's copy (PRD 78): its text props as its values and the main's other
words as its overrides, in the instance panel or by an agent, so the main stays shared and each
language keeps its own words (see "Reusable components" below).

**Opening at a block.** `?node=<Craft node id>` on `/admin/pages/{id}/edit` (with `?language=` or
without) opens the editor at that block: once the canvas has drawn it, the editor selects it,
switches to the first breakpoint (Desktop, Tablet, Phone) where neither it nor a parent is
`display: none`, and scrolls it to the middle when its box has held still for a few frames (two
seconds at most). An id that isn't on the page does nothing. The site audit's "Open in editor"
links use it (see [Automations](automations)); it's one effect in `EditorChrome` and the `node`
field in `features/editor/search.ts`.

Public addresses: `GET /api/pages?path=/fr/pricing` splits off an enabled language
(`splitLanguage`) and answers the published French copy, with the header and footer in French
when they are translated (otherwise the default ones). The answer carries `language`, `path` and,
when the page is published in more than one language, `alternates`. A missing or draft
translation is a 404; there is no fallback to the default language. Translations never run
experiments or audience content, and on-page editing is off on them (use the full editor).
`SiteView` sets `<html lang>` (and puts the template's own `lang` back when it unmounts; the
server keeps it as `data-template-lang`), remembers the language for checkout only on a
translated page (a default-language page clears it, so Checkout picks the visitor's own), and the
footer's `LanguageSwitcher` (`features/site/kit/languages.tsx`) lists the page's languages when
there are two or more. Removing a language hides its translations but keeps them; adding it back
brings them back. A page's slug can't start with an enabled language code, and a language can't
be added while a page, or an old address that redirects, lives at its code (all 409).

**Translate with an agent.** The server calls no model. A connected agent (Claude Code, a
desktop assistant) translates through two admin agent tools (handbook 32): `get_page_text` reads a
page's words field by field (`textFields` in `packages/contracts/src/text-fields.ts`: text props
keyed `<node id>:<prop path>`, never links, images, names, prices or settings, plus `@title` and
`@description`), with the translation's current text, its status, `baseUpdatedAt` and short
instructions; `save_page_translation` puts the answers back at the same keys in the draft
(`translations.saveText`). A formatted Text (PRD 97 part B) is read with `format: "markdown"`,
and its translation takes the page's format with the words: saving a field sets the block's
`format` to the page's, so a Text formatted after the translation started is shown formatted
there too, and its links are read and checked as the page reads them. It refuses keys that
aren't in the page, a field whose Markdown link or image addresses differ from the original
(naming the fields), a link the site refuses (400), a field going into a component instance
that already has `componentLimits.overrides` overrides (400 naming the fields, rather than
keeping the main's words unseen), and answers 409 `CONFLICT` when the translation changed since
`baseUpdatedAt`. A person's save of a translation (`PATCH .../translations/{language}`) takes
`baseUpdatedAt` too, checked under the row lock as a page's, and so does its publish
(`POST .../publish`, `pageTranslationPublishSchema`). The translation editor sends the draft its
canvas came from (`heldDraft` in `translation-save.ts`) with every write: the canvas's autosave,
the title and description, and Publish. That base moves only with the tab's own saves, which
the server checked (`knowDraft`, only ever forward), and with a draft the canvas loads, first or
on a reload (`loadDraft`, set as it is, so an older draft after a restore or a clock that went
back doesn't leave every save refused): never with a publish's answer or a draft someone else
saved. So a tab
opened before an agent's translation can't save over it, change its title over it or publish it
unseen: the write gets a 409, the editor fetches the newer draft and offers it (or loads it,
with no unsaved edits). The tab's writes go one at a time, each checked against the draft the
one before made. Requests without a base save and publish as before. A translation's publish
locks its row, settles deleted components' instances and writes the draft back (moving its
`updatedAt`) only when that changed it, in one transaction. The agent tool never publishes, and it's off until an admin turns
it on (or to Approval) in Admin → Agents. On a translation, the Style panel (nothing selected)
shows "Translate with an agent": the tool's mode, a prompt to copy and the `claude mcp add`
command. The editor reloads to pick up an agent's draft when it has no unsaved edits of its own
(it checks every 30 seconds and on focus). Translating by hand always works.

**Beyond pages (PRD 60).** The same languages translate answers and the public docs. An answer's
translation is made in its editor's Languages panel and served at `/<code>/answers/<slug>` (see
[Answers library](answers), agent tools `get_answer_text` and `save_answer_translation`). A doc's
translation is a file in the repo, `docs/public/<code>/NN-slug.md`, served at
`/<code>/docs/<slug>` (see [Search engines](seo-and-crawlers)). Both use the same `<html lang>`,
hreflang, `og:locale`, sitemap and footer switcher as translated pages, and both are a 404 where
there's no translation. Comparison, alternative and case-study pages are site pages, so they
translate like any page here.

**Coming soon and maintenance mode (PRD 92)** (`modules/site-status/`, tables `site_status` and
`site_preview_links` plus `pages.keep_open`, migration `0066_site-status.sql`; contracts in
`packages/contracts/src/site-status.ts`). One switch in Admin → Site settings → Site status puts
the public site in `live`, `coming-soon` or `maintenance` (`siteModes`). No row means live.

- **The status** (`service.ts`, `createSiteStatus`) is one row (`id = "site"`), read through a
  2-second cache (`ttl`) so a page request costs nothing. `set` drops a launch time unless the mode
  is coming soon and a back-by time unless it's maintenance, forgets the cache and calls the
  `onChange` listeners (`app.ts` clears the rendered pages), so the next request on that server
  gets the new answer; another server's within 2 seconds. `siteStatusInputSchema` checks the
  times: in the future, within `siteStatusLimits.aheadDays`, and only on their own mode.
- **The launch** (`launchDue`, every minute from `index.ts`): a coming soon site past its
  `launchAt` goes live with a compare-and-swap on the mode and the time it read, so one server
  does it however many check. It's audited as `site.status_changed` with `scheduled: true` and
  `launchAt`, as the admin who set the time, or `siteLaunchActor` ("Scheduled launch") when
  they're gone. Maintenance never ends by itself.
- **Who sees what** (`gate.ts`, `siteGate`). `viewOf(c, slug)` answers `live`; `open` (a legal
  page by its slug, `isLegalSlug`: `/legal/*`, `/privacy`, `/terms`, `/cookies` and their usual
  longer names, or a page with `keepOpen`); `real` (a live whole-site preview cookie, or a Better
  Auth session whose role is admin, `roleSeesRealSite`, unless the address has `?view=visitor`); or
  `closed` with the state and the site's time zone (Site settings → General,
  `site_settings.time_zone`, UTC when it can't be read). Viewers, such as the read-only demo that
  anyone can sign in as, are visitors: they see the real site only with a preview link. A request
  without a session cookie never looks the session up.
- **The two system pages** `site-status/coming-soon` and `site-status/maintenance`
  (`comingSoonSlug`, `maintenanceSlug`, `modePageSlugs`) come from the template
  (`site-template/pages/site-status.ts`), each one block filling the screen (`ComingSoon`,
  `Maintenance` in `features/site/blocks/site-status.tsx` and `.css`). `site-status` is in
  `reservedPaths`, like `overlays`, so no page can be made under it and a site's own pages at
  `/coming-soon` or `/maintenance` stay theirs. The system pages have no address of their own
  (`pageHasAddress`), never show in the sitemap, search or llms files, can't be deleted (400) and
  get the "Site status" badge and "Every address, in … mode" in Admin → Pages. The site patch adds
  them to a site installed before PRD 92 (see the deployment page).
- **The pages API** while closed: `/api/pages?path=` answers every address, known or not, with
  `modePageAnswer`: the published mode page (the template's copy when it's unpublished or gone,
  never an error), with no header, footer, tests, audiences, overlays, alternates or path, and
  `siteStatus` (`shownSiteStatusSchema`: mode, launch or back-by time, time zone) for the block.
  Only coming soon's `/` in the default language is listable; everything else is `noindex`. The
  address stays as typed (`head.ts` uses the path asked for and no hreflang). Its share image is
  the mode page's own, else the site's (Site settings), else the home card (`shareCardPath("/")`),
  so a shared link never shows the closed page's card. `page.tsx` runs no overlays and shows no
  editing tools on it.
- **Cards, feeds and lists** while closed (`modules/seo/routes.ts`, `gate.feed` in `app.ts`):
  `/og/<path>.png` answers 404 for every page but the home card and the open pages, and the home
  card is drawn from the site's name and summary (`card(path, { siteOnly: true })`), never the
  home page's words; none is kept (`no-store`). `/answers/rss.xml`, `/changelog/rss.xml` and
  `/status/rss.xml` answer like a page: 503 with `Retry-After` in maintenance, 404 in coming soon, `no-store` and
  `noindex`; admins and preview links get the feed with `private, no-store`. The sitemap and llms
  files are `no-store` until the site is live, so no cache keeps a list from before the switch.
  The live pages API keeps `public, max-age=60`, so a page cached just before a switch can show
  for up to a minute.
- **The renderer** (`renderer.ts`) keys a closed render by mode and address, and keeps it only
  when the render drew the mode the server decided (`page(url, { mode })` against the bundle's
  `siteMode`): a switch landing mid-render sends that render once and never caches it.
- **Server rendering is needed** for the 503, `Retry-After` and `noindex` that search engines see.
  Without `WEB_TEMPLATE_URL` the browser still shows the mode page, but crawlers get the app's
  HTML shell. `GET /api/admin/site/status` says so (`rendering`), and Site status shows "Search
  engines won't see the switch" (`NotRendering`).
- **The app's other site routes** (docs, tools, answers) check `publicSiteStatusOptions`
  (`GET /api/site/status`: `{ mode, closed }`, `no-store`) in `beforeLoad: closedGuard`
  (`features/site-status/closed.tsx`), which loads the mode page and returns `{ siteClosed }` as
  route context. Their loaders skip their own data when it's set, and `closedOr(Page, SiteView)`
  renders the mode page in place. Nothing is thrown.
- **The blocks.** `ComingSoon` has the site's name, kicker, heading, text, a waitlist
  (`EmailForm` with `signup` from `blocks/audience.tsx`: the audience subscribe path, with
  `source: "waitlist"` and the block's consent line), a countdown to the launch time (`role="timer"`, in the site's time zone) and social
  links. `Maintenance` has the name, heading, text, the back-by time and a contact link. In the
  editor the times come from Site status (`siteStatusOptions`); live, from the page. Both ask
  `siteBackOptions` every minute (every 10 seconds once the launch time has passed, never in a
  background tab) and reload when the site is back; a failed check never reloads.
- **Keep open** (`PageKeepOpen` in `features/editor/page-settings.tsx`, `PUT
  /api/admin/pages/{pageId}/keep-open`, `requireAdmin`, audited as `page.keep_open_changed`): a
  page setting, not part of the draft, so it applies at once. The system pages and pages without
  an address can't take it (400).
- **Whole-site preview links** (`sitePreviewPath`: `/api/site/preview/<token>`): 32 random bytes,
  only the sha256 stored, shown once, 7 days, at most 20 live (`siteStatusLimits`). Opening one
  sets the `site_preview` cookie (HttpOnly, `SameSite=Lax`, `Secure` in production, expiring with
  the link) and redirects to `/`; an unknown, revoked, expired or banned maker's link redirects
  without one. Each request checks the cookie's link (kept for the 2-second `ttl`; revoking forgets it), so
  revoking works at once. `prunePreviewLinks` deletes them 30 days after they close, with the page links.
  Making and revoking are audited (`site.preview_link_created` with the id and expiry, never the
  address; `site.preview_link_revoked`).
- **Admin** (`features/admin/site-status.tsx`, `/admin/site/status`, in the Site settings group):
  three cards (`siteModeCopy`), the launch or back-by time in the site's time zone (with "That's …
  where you are" when the browser's differs), Save, a confirmation before a live site goes to
  coming soon or maintenance (going live asks nothing), the open pages, the preview links and
  links to edit the two pages. Viewers see it all with the controls disabled. When the server
  doesn't render pages, a warning above the cards says search engines won't see the switch.
  `SiteStatusBar`
  (`features/site-status/admin-bar.tsx`, in `shell.tsx`) sits across every admin screen while the
  site isn't live, with See what visitors see (`/?view=visitor`) and Change status. On the site,
  `SiteStatusPill` (`site-pill.tsx`, lazy, admins only, not the read-only demo) says what visitors
  see, or that this is the visitor view with the way back.
- **Health checks** never reach the gate: Caddy answers Railway's checker
  (`healthcheck.railway.app`) and `/healthz` itself (`deploy/Caddyfile`), so a deploy goes through
  in maintenance. `healthz` is reserved for that reason.

**The store's pages (PRD 93, part A)** ([Store](store) has the whole flow). Two system pages,
`store/product` and `store/category` (`storePageSlugs` in `packages/contracts/src/store.ts`), come
from the template (`site-template/pages/store.ts`): the Product page holds the product's blocks
and fields since PRD 156 (Product details before it) and a "You might also like" grid, the
Category page one grid with its intro, filters and Load more.
`store`, `products` and `shop` are in `reservedPaths`, so no page is made at or moved to those
addresses. A page made there before the store reserved them keeps its address: `address()`
resolves any existing page row (`anyPageSlugSchema`), and the page shows there in front of the
store, which Admin → Store lists with a link to its settings. Like
the coming soon and maintenance pages, they have no address of their own (`pageHasAddress`),
never show in the sitemap, search or llms files themselves, can't be deleted (400) and get a
"Store" badge and "Every product, at /products/…" or "Every category, at /shop/…" in Admin →
Pages. The pages API serves the Product page at every active product's address and the Category
page at `/shop` and every active category's, with `store` (the product or category) and `path`
beside the page; `SiteContext` carries `store` to the blocks. In the editor, the Previewing bar
picks the product or category the page is drawn with (PRD 156, above), and the grids show every
product, each with a note
saying what a real address shows, so the design can be checked. The
four blocks, ProductDetails, ProductGrid, ProductCard and CategoryList, are in the editor's
"Store" group (`features/editor/blocks.tsx`) and work on any page, where their panels pick a
product, products or a category (the `store` field type, `features/store/pick-field.tsx`). A
field can now show only while another prop has one of some values (`when` in `kit/fields.tsx`).
The site patch adds both pages to a site installed before PRD 93 (template point 26).


**Site styles (PRD 77, part B).** The site's look is one set of styles in the `site_styles`
table: a `draft` the editor's Styles tab saves (debounced, 400 ms) and a `published` copy
visitors get, like a page's content. The template is the starting point: its tokens in
`kit/site.css` are the built-in colour styles (`builtInColors`: Primary is `--primary`, Page is
the new `--page` behind `.site`, and so on), its type presets are the built-in text styles
(`templateType` measures each at the 1440, 810 and 390 frames) and "Text links" is the one
built-in link style. A built-in can be renamed and changed, never removed; the site's own
styles get ids like `c-k3x9a2` (colour, `--c-k3x9a2`), `x-…` (text, class `.t-x-…`) and `l-…`
(link, class `.ls-l-…`). `resolveSiteStyles` lays stored styles over the template's, so a
built-in added later appears, and anything unreadable renders as the template.
`siteStylesCss` turns a set into CSS that holds only what differs from the template: a site
that never touched its styles gets no stylesheet at all (`stylesEdited`). Every rule is
`:where(…)` and unlayered, so it beats the template's layered CSS while any layer's own class
(`lp-…`) still beats it, wherever the sheets sit. Colours are variables on `.site`, so every
layer, block and picker value that says `var(--primary)` follows an edit; a text style's sizes
go in `@container page` queries at the editor's breakpoints, a built-in's desktop size only
above tablet so the template's smaller sizes stay; a link style colours `a:not([class])` in
written text (`p`, `li`, `blockquote`…) or inside a section that picked it. Dark mode is a
`prefers-color-scheme` block with each colour's dark value, and `[data-scheme]` overrides
after it: the canvas frame always carries `data-scheme` (the Styles tab's Light and Dark
buttons, `editorScheme` in the UI store), so the canvas shows what it's told, not the admin's
own setting. Fonts are media files only (`/media/<id>/<file>?v=…`, checked by
`siteFontSchema`); the Headings and Body roles set `--font-display` and `--font-body`. Adding a
Google family (`POST /api/admin/site/fonts/google`, 20 in 10 minutes) asks Google's css2 API
once with a browser's user agent, keeps the latin and latin-ext faces, downloads each WOFF2
(2 MB at most) from `fonts.gstatic.com` only and uploads it to the library's Fonts folder; the
editor then adds the returned font to the draft. Neither the canvas nor the live site ever
requests a file from Google. An uploaded WOFF2, WOFF, TTF or OTF (see [Media library](media))
is used as a variable font (`100 900`).

The editor wraps the canvas in `DraftSiteStyles`, which renders `SiteStylesSheet` with the
draft; the live site (`SiteView`) renders it with `site.styles` from `GET /api/pages`, which
`siteInfo` fills from `siteStyles.published()` (cached 10 s in-process, reset on every write)
and leaves out when nothing differs. Editing a page in place swaps that for the draft
(`siteStylesOptions`, fetched only while editing), and a page's preview link
(`GET /api/preview/:token`) carries `styles`, the draft from `siteStyles.draft()` (left out while
it's the template's), which `PreviewView` renders: what an admin sends round is what the
editor shows. A server render puts the sheet in the head as
`<style data-site-styles="server">` before the layer styles; the browser's own copy replaces
it, so the full editor shows the draft over a published render. Publishing is an admin write,
so the rendered cache clears and the next request gets the new styles.

The draft's `updated_at` is its version, in `SiteStylesState.updatedAt`. A save
(`PUT /api/admin/site/styles`) sends the version it was made on as `baseUpdatedAt`
(`siteStylesSaveSchema`; null before the first save) and is written only when the row, locked
in the transaction, is still that version; otherwise it's a 409 `CONFLICT` and the stored
draft stays. A save without `baseUpdatedAt` is written as before. Each write sets a time after
the stored one, so the version only moves forward. A discard is a new version; a publish isn't
(the draft doesn't change), so an admin still editing carries on. `useSiteStylesDraft` sends
one save at a time per tab and builds each on the last one's answer, so its own debounced saves
never refuse each other; a version fetched from the server is taken up only while nothing is
waiting. After a 409 it stops saving and the Styles tab says someone else changed the styles
(`ChangedElsewhere`, as the other editors say it), hides Publish and Discard, and offers Reload,
which fetches the stored draft (their version) to carry on from; the canvas keeps showing the
refused change until then. Every editor of the draft in the tab shows the conflict as its
`saveError`, whichever one's save was refused, and the message is `siteStylesConflictMessage`.

Removing one of the site's own colours asks `GET /api/admin/site/styles/usage` first
(`createStyleUsage` in `modules/site-styles/usage.ts`, admins only like the other styles
routes, content editors refused): every place whose stored JSON names a `var(--c-…)`, by colour
id. It looks through pages (header, footer and overlays by those names; the draft, the
published copy and head code), their translations, split test variants and audiences' content
(named as their page), components (draft and published; deleted ones left out), forms (draft,
published, screens and layout) and saved page templates. Old page versions aren't included,
so restoring one can bring a removed colour's reference back, as it does for a removed block.
A colour something uses opens "Remove <name>?" with the count and each place as a link to its
editor (the media library's `UsageList`), and Keep it or Remove anyway; a colour nothing uses goes at once. Link styles that use
it still block the removal outright. The editor's colour
pickers list the site's colour styles (`useSitePalette`), Text and Heading layers list its text
styles by name in Preset, and a section's Style panel gains "Layout on <breakpoint>": Show or
Hide, padding and margin top and bottom for the breakpoint in view (stored in the block's
`style` prop like a primitive's, checked by `sectionLayoutIssue`), and a link style when the
site has its own. Hiding then showing again at a smaller breakpoint stores `revert-layer`, so
the block's own display comes back. `Block` in `kit/ui.tsx` applies both to every section.

**Reusable components (PRD 78, part A).** A component is a row in `site_components` with a
`draft` the editor writes and a `published` copy only a publish sets, like a page. Each holds a
`ComponentData`: `tree` (page content with one layer, the main, at ROOT; `ROOT.custom.width`
keeps the width it was made at, `componentWidth`), `props` and `variants`. The main can't hold
the header or footer, a split test, a Locked block or an overlay's spot
(`componentRefusedBlocks`, checked by `componentTreeIssue`), and the main itself can't be an
instance; layers inside it can (part B2, below). A page holds an instance
by reference: a `ComponentInstance` block, always a leaf, whose props are `{ component, variant,
values, overrides }` (`variant` is optional and null means Default; Craft drops a null prop, so
readers use `variant ?? null`). What an instance shows is built in one order everywhere,
`resolveInstance`: the main, then its variant's overrides (`variantFor` gives Default for a
missing variant, and for a draft variant outside the editor), then its prop values (each
`ComponentProp` fills one layer's setting, `layer` + `prop` path), then its own overrides. An
override is `{ layer, prop, value }` keyed by the main's layer id, so it survives edits to the
main; `null` unsets a setting, a path never reaches a prototype (`readPath`), an override whose
layer is gone is dropped and reported (`dropped`), and one that would break the page's checks
is refused. Where the main's setting is unset or null, an override may set any value (a list, a
set of settings), as a page's own layer can hold it, and the layer is then checked as a saved
page's is; a style set on a variant's canvas where the main's is null saves key by key
(`diffOverrides`), as it does where the main has none. Limits are `componentLimits` (200 components, 20 variants, 30 props, 300
overrides). Variant names follow one rule, `variantNameIssue`, in the editor and the schema.

Visitors never get an instance. `expandInstances` swaps each for the main's layers (the main
takes the instance's id and place; the others get `instanceLayerId` ids), so the HTML is the
same as for layers placed by hand and nothing is fetched in the browser. `withLiveComponents`
wraps the pages service the routes and the renderer use: `site`, `publishedPages` (search, the
llms files, the sitemap) and `alternateContents` (audiences) come back expanded with the
published components (`components.live()`, cached 10 s in the process and dropped on publish),
and a page's `updatedAt` there is the later of its own and its components' publishes, so the
sitemap's dates move. A split test's variant and a sealed page go through `expandLive`;
previews (`/api/preview/*`) through `expandDrafts`, with only the drafts of the components they
show and the variants they show made ready. Admin → Design's page drafts and Compare's draft side
go through `expandDrafts` too, and Compare's live and version sides through `expandLive`, since
the site renderer draws nothing for an instance. A component that was never published is left
out of a live page until it is.

Routes are `/api/admin/components…` (`modules/components/routes.ts`, `requireAdmin` on all):
list (with each one's usage, by page and by variant, and `elsewhere`: the started and draft split
tests, audiences and templates holding it; the scan is kept like `live()`, ten seconds, and
forgotten after every admin write, so the counts follow a page's save), create, get, patch (the
draft, with the `updatedAt` it started from as `baseUpdatedAt`; a stale one is a 409, so
nobody's edit is overwritten; `variant`, `componentVariantPatchSchema`, changes one variant by id
(its name, overrides, draft flag or place, or removes it) and leaves the others as they are now,
so the canvas of one variant never writes another's back, and part of a variant deleted
elsewhere is a 409 rather than a variant brought back half-made),
publish (with `variants`, the draft variants to go live, and `forms`, draft forms inside it to
publish with it), versions and restore (the newest 100, in `site_component_versions`), the
presence beat (`site_component_presence`, the page presence helpers in `pages/presence.ts`; 404
once the component is deleted), and delete. Names are unique among components not deleted
(a partial unique index on `lower(name)`; two creates racing for one name get 201 and 409).
A read-only account (PRD 114) reads every one of these with who edited, published or has it open
to initials (`maskedJson` with `privacy.who`), and `list_components` and `get_component` are
`demo: "content"` tools for the same reason.

- **Draft saves keep what an undo needs.** A patch never drops props or variant overrides
  whose layer is gone from the main: an undo, or a cut and paste on the main's own canvas (which
  keeps the layers' ids), brings them back. `activeProps` lists the ones that apply; the panel
  and the editor show only those. A publish tidies the rest (`tidyComponent`), and the publish
  dialog says how many settings it drops.
- **Publishing** checks the data as a save does (`checked`). A page's publish (and a scheduled
  one) passes the components it publishes to `pages.publish` (`components`), and `settleDeleted`
  locks every component the page holds or publishes in one pass, in id order: `FOR UPDATE` the
  ones it publishes, `FOR SHARE` the ones it only shows, one statement per run of the same mode.
  So it never holds a component `FOR SHARE` and then asks for `FOR UPDATE` (two publishes of one
  component would wait on each other for good), and every transaction takes components in the
  same order. `publishWithin` then finds them already locked. A component's own Publish locks
  the component before the forms it publishes, the order a page's publish takes them in. When a
  page's publish changes a draft (variants it shows made ready, settings for removed layers dropped),
  the draft's `updatedAt` and `updatedBy` move, so the component's canvas open from before gets
  the 409 instead of saving the old draft back. A scheduled publish doesn't tidy (nobody sees it
  happen, and an undo on the canvas can still bring them back); one clicked does, and the page's
  Publish prompt says how many settings it drops, as the component's own Publish does. The live
  cache is forgotten after the transaction commits.
- **Restore** writes the version into the draft and keeps draft variants made since; one named
  like a restored variant is renamed ("Dark 2", `freeName`), and a restore that would pass the
  variant limit is refused (400) rather than drop any. The version's library files go through
  the media library, as a page's do and in the restore's own transaction (the routes hand
  `components.restore` the media service): a file replaced everywhere since becomes the
  file its uses went to, one in the bin comes back, and the answer carries `media`
  (`restoredComponentSchema`) for the notice. A restore has no base date to be refused by,
  so it waits for a replace under way before it reads the replacements.
- **Delete is Detach all and delete, and keeps the row.** In one transaction it locks the pages
  and translations that hold an instance, then the component (`FOR UPDATE`), then templates,
  split-test variants and audiences, each in id order: one lock order for every write that
  meets components (pages by id, translations, `site_components` by id, then the rest). Overlay
  rename, page and scheduled publish, translation publish and a split test's variants save take
  their locks in that order, and none strengthens a lock it already holds (a split test's save
  settles its variants, locking the components, before it deletes the old variant rows). A
  page's delete locks the page, its translations, its split tests, their variants and its
  audiences in that order before the `DELETE` (`lockForDelete` in `pages/service.ts`): the
  cascade on its own takes the variants before the translations, so it could wait in a circle
  with a component delete or an overlay rename that holds the translations. A
  deadlock Postgres finds anyway isn't retried: the request fails with a 500 and can be sent
  again. Holders that appear between the scan and the locks make the delete start again (three
  tries, then a 409 "Try again"). A save racing it locks the component in `settleDeleted`, so it
  waits for the delete and then sees it, or the delete waits for the save and then detaches what
  it saved. It turns
  every instance in their drafts and published copies into plain layers (the draft's look in
  drafts, the published one's on live copies) and moves their `updatedAt` and `updatedBy` when
  the draft changed, so an editor opened before the delete gets the conflict prompt instead of
  saving the instance back. Templates, split-test variants (`content` and `base`; a draft test's
  with the component's draft) and audiences' content (a draft page's with the draft) are
  detached too. The row stays with `deleted_at` and `deleted_by` set, with its versions: it's
  left out of the list, get, Insert and usage, and its last published copy stays in `live()`
  for any copy still holding an instance. The answer and the `component.deleted` audit row
  list the pages, the instance count and `elsewhere`. A week after the delete, once no page or
  translation (draft or published), page version, template, split-test variant or audience holds
  an instance of it, and no save has met one of its instances for a week, the hourly prune in
  `index.ts` deletes the row for good with its versions and presence (`components.purge`),
  audited as `component.purged` by "Component cleanup" as soon as each delete commits. A run
  takes an advisory lock (`pg_try_advisory_xact_lock(78, …)`), so one runs at a time across
  replicas and another skips (`null`). It looks at ten at most, those never looked at first,
  oldest deleted first. It scans each kind of row that can hold an instance once for all ten
  (`heldAmong`: one `regexp_matches` over each row's JSON listing the ids it names, so each row
  is read once), outside any transaction: once a deleted component's instances are gone from
  every row none comes back, since every write settles them. Then each is locked, its presence
  checked and deleted in its own transaction. One still held gets `purge_checked_at` and is left
  a day before it's looked at again, so the same ones aren't scanned every hour and the rest get
  their turn. One whose transaction fails (a statement timeout, say) is logged and marked the
  same way, and the run goes on, so it can't stop the run or sit at the head of the queue; a
  failed scan logs and marks all ten.
- **Anything that meets an instance of a deleted component later expands it.** `settleDeleted`
  (`components/settle.ts`) turns those instances into plain layers from the last published copy
  (the draft, if it was never published), so nothing renders blank and the instance never comes
  back: a page's create (from a template or a copy), save (an old version restored, a stale
  tab's autosave without `baseUpdatedAt`) and publish (a scheduled one too), a translation's
  save, agent save and publish, and a split test's variant save. A page version read for the
  history preview is settled too (`versions.get`), so the preview shows what restoring it gives.
  A save that meets one (`savedBy`) notes its user in `site_component_presence` (tab `save`);
  those rows stay until the purge, which waits a week after the last, since an editor tab may
  still hold the instance. A save holding an instance of a component with no row at all (purged
  since, from an editor tab left open over a week, or never there, from an agent's mistyped id)
  is refused with a 409 `CONFLICT` naming the ids ("There's no component …: it was deleted for
  good, or never existed"), rather than dropping the instance and the layers the server had
  kept for it; the editor shows its "changed elsewhere" prompt. A publish or a version preview drops such an
  instance (stored content can't hold one: the purge waits for every holder).

Every write is audited (`component.created`, `.updated`, `.published`, `.version_restored`,
`.deleted` with the instance count, the pages' titles and `elsewhere`, and `.purged` for the
cleanup); a presence beat isn't. A
page's publish takes `components` too (`pagePublishSchema`): they're published in the page's
transaction (`publishWithin`), each with its own `component.published` row. A scheduled publish
does the same when it runs: Schedule asks the same question as Publish, and the answer is kept in
`page_schedules.components` (only components on the page; saving the schedule without
`components` clears them). The runner publishes the ones still on the page and not deleted, with
the draft variants their instances show, in the page's transaction, audited as
`component.published` with `{ with: <pageId>, scheduled: true }`.

A page translation translates the words its instances show (PRD 54's `get_page_text` and
`save_page_translation`, via `pageTextFields` and `setInstanceText`): a text prop's words are the
instance's value (`<instance>:values.<key>`) and the main's other words become the instance's
overrides in the translation's copy (`<instance>--<layer>:<path>`), so each language has its
own words and the main stays shared. In the editor, a translation's instance panel edits the
same values and overrides.

Previews show what "Publish page and …", the default answer, would put live: preview links
(`expandDrafts`) and the overlay preview use the components' drafts with the draft variants the
page shows made ready (`readyVariants`, as that publish does), and any other draft variant as
Default. The editor, the component's canvas and PRD 108's workshop show draft variants too. A
page's Publish offers to publish the components it uses with their draft variants (that's how a
draft variant goes live); "Page only" shows the live copies, as the page's live view does.

A restored page version holds instances, not copies: they show as each component is now, and a
deleted component's come back as plain layers. The History dialog's Restore tooltip and toast
say so.

In the editor, `PageComponents` (`features/editor/components/page-components.tsx`) makes a
component from the selection (⌥⌘K: `componentTreeFrom` keeps the layers' ids, and the
selection is swapped for an instance in one undo step), detaches an instance (⌥⌘B: the same
layers with fresh ids, one undo step) and opens a main (`?component=<id>&variant=<id>`,
double-click or Edit component). The components list is a TanStack query (`componentsOptions`)
and every write puts its answer in the cache (`keepComponent`); the canvas's instances and
Layers read it from there (`known.ts`), so an instance redraws only when its own component
changes. A page that holds instances waits for the list before its canvas draws, so none shows
as missing for a moment; a page without any doesn't wait. `ComponentInstance` (`features/site/component-instance.tsx`) draws the resolved main
read-only, as one layer. `InstancePanel` (`components/panel.tsx`) sets the variant, the props
as plain fields and the overrides, each one undo step. Insert → Components (`insert-group.tsx`)
lists them with live thumbnails drawn by the canvas's own blocks. `ComponentEditor`
(`component-editor.tsx`) is the page editor over the main's tree: Default edits the main; on a
variant the canvas is the main with the variant applied and `diffOverrides` turns what changed
into its overrides (adding, moving or removing a layer there is undone with a note, as is
anything `structureChanged` finds the main can't hold; renaming or locking a layer there is
refused with a toast saying to do it on Default, `fixed` in `useLayerToolsFor`). Its writes go
through one queue with the draft's `updatedAt`; a variant's canvas and the variants bar send that
variant's change alone (`variant`), so they never rewrite another variant's overrides or draft
flag. At 30 props, exposing another says when some of them belong to layers that were removed,
and that publishing drops them (the limit counts them until then). Its Publish lists the live pages it changes,
where else it is (`elsewhereWords`), the draft variants to take live and the draft forms in it
to publish too; the page's Publish and Schedule ask about components with unpublished changes
or draft variants the page shows (`usePublishWithComponents`: "Publish page and …" or "Page
only", counting distinct pages, and, for a publish now, how many settings for removed layers
each would drop), and the publish checks include forms inside them. A split
test's variant editor opens a component the same way (`variantEditorSearch`), and Back returns
to the variant. Making a component that then fails to save ungroups the selection again; if an
undo takes a made component's last instance off the page, a toast offers Delete component
(`MadeWatch`). Insert → Components draws a thumbnail only once it's near the viewport. It
leads the Insert tab and changes height when the list arrives or fails, so the tab shows only
"Loading components…" until then (`useComponentsListed`): blocks shown earlier would slide
under the pointer, and the browser takes what a drag carries from what's under the press when
the pointer starts moving. A form's Insert tab has no Components and doesn't wait.
Copying layers that hold instances also writes a `plain` copy, expanded with the drafts
(`withPlain`); pasting where the component is unknown, or onto the canvas of a component it
would hold (`canHold`), uses it (`layersForSite`); a paste into the same main keeps the layers'
ids (`remapLayers`).

**States, Swap component and usage (PRD 78, part B1).** A component's ROOT `custom.states`
says how its Hover and Pressed play on a page (`componentStates`): `"whole"` plays every
layer's at once while any part of the instance is hovered, focused or pressed; absent, each
layer plays its own, as before part B, so older components don't change. A component whose
main isn't a primitive (a site block) always plays by layer (`canPlayWhole`). `instanceLayers`
groups a whole component's instance: its main gets `style.group` (`stateGroupOf`, "c" plus the
component id's FNV-1a in base 36, the same on the server and in the editor) and each layer
inside with a state gets `style.within`, so the live page needs no script; any group or
`within` a layer kept from an instance it was detached from is stripped first, and a detached
instance keeps the ones it was given, so its states still play together. Layers made a
component start `"whole"` unless a layer inside has states of its own (`initialStates`, in
`componentTreeFrom`, which also strips old groups). The component's settings have **States →
Play** (Whole component or Each layer, on Default only, `wholeStates` in `style-state.tsx`). On
a whole component's canvas `StyleStateProvider` (with `component`) keeps one state across
selections, previews it on every layer (`everyLayer`), and the variants bar's **Rest / Hover /
Pressed** switch (`StatesSwitch`) changes it; going back to Rest plays the transition back once
(`backMs`). A variant's canvas saves its state styles as overrides like any setting
(`diffOverrides` reaches `style.hover.*`), so each variant can hover differently.
**Swap component** is the instance's name in `InstancePanel`: a menu of the site's other
components that sit where it does (a section's for a section's, `swapsFor`), applied as one
`setProp` undo step by `swap` in `useComponentsFor`. `swapInstance` keeps the variant of the
same name (case and spaces aside), the values of props with the same key and kind that still
fit (`valueFits`), and the overrides of layers the new main has; the toast says what didn't fit
and has Undo. A locked instance refuses. The **usage view** (`UsageDialog`, `usage.tsx`) opens
from the instance's "N instances on M pages", from the variants bar's "Shown by …" (filtered to
that variant) and from the settings' Used on → See all. The components list's usage carries
`instancesAt` per page (`instancesIn`: the page draft's instances in its order, layers then
slots, up to `componentUsageLimits.instances`, 100) with each one's variant; the dialog filters
by variant with counts, marks the page you're on, says Live or Draft only, and notes a page
whose draft no longer has it but whose live copy does. Show selects the instance on the page
you're on, or saves and opens the other page at it (`?node=`); from the component's canvas it
saves the component first.

**Components inside components (PRD 78, part B2).** A main's layers may hold instances of
other components; the main itself may not be one (`componentTreeIssue`). What holds what is a
graph over the components' trees, the draft's and the published copy's together (`nestingOf`):
a component never holds itself or one that holds it through any chain, and no chain goes more
than `componentLimits.depth` (5) deep (`nestingIssue`, which works the longest chain above and
below once per component). The server checks it on every create, save and restore of a draft
(`checkNesting` in `service.ts`), reading the edges with a jsonpath over `site_components` and
taking `pg_advisory_xact_lock(78, hashtext('component-nesting'))` after the row locks, so two
saves that would close a cycle between them can't both pass. A save that holds nothing its draft
or published copy didn't already hold skips the lock and the read: losing edges can't loop. A save also settles the tree's
instances first (`settleDeleted`: a deleted component's become layers, one with no row is
refused). `expandInstances` expands instances inside instances, breadth first, each layer's id
the outer instance's plus `--` plus its own (`inst--in0--title`); one inside its own component,
deeper than the limit, or past `componentLimits.expanded` (5,000) layers in all is left out,
so data written some other way never loops. Visitors get it all plain (`live.ts`:
`liveFor`, `datedBy` and `expandDrafts` read the nested components level by level, the drafts
through `nestedDrafts`). An
instance's `component` can't be changed by an override or a prop value (`applyOverrides`
refuses it), and an instance layer offers only Visible as a prop (`layerSettings`). A page's
publish with its components (`usedOn`, also used by schedules that pick components) counts
the ones inside its components as on it, hands back their drafts for the form check, and readies
the draft variants any of those instances show (`variantsShownIn`); the editor's
ask lists them too (`withKnownNested`), and Ship's publish counts the trees of the components
going as it does the pages' (`variantsShown` in `ship/service.ts`). A component's own Publish
names the components inside it that aren't published yet (left out live until they are) or
have unpublished changes. Detach all and delete detaches its instances inside the
components that hold it, in their drafts and published copies, under the same locks
(`removeWithin`, `inside` in `ComponentDeleted`); the list carries each component's `inside`
(the components whose draft or published copy hold it, with counts and whether live), shown
in the usage view, Used on, the delete confirm and the component's Publish. In the editor an
instance draws inside a `DrawnInside` chain and draws a note instead of itself when it would
draw inside itself or too deep; only the outermost instance opens on double-click. A
component's canvas (`components: { within, variant }` on `VariantMode`) has the instance tools:
Insert → Components leaves out itself and what holds it (`placeIssue`, `holdIssue` over
`knownNesting`: the cached drafts' instances, plus what each published copy holds from the
`inside` lists) and says how many it left out (on a variant, it says why none can go), Swap lists only what fits,
`TreeGuard` and the save refuse an instance that would close a cycle (dragged or pasted), the
main can't be made a component, and on a variant making, detaching and swapping are refused
("a variant changes settings only").

**Other canvases: emails (PRD 146).** `VariantMode` also lets a feature put its own blocks on
the editor's canvas, which is how emails open in it (`features/email-editor/`, in
[Email](email)): `resolver` swaps the site's blocks for the feature's (registered only in its
lazy chunk, so the site never loads them); `canvas` sets the frame (`viewport`: a width and an
icon per view, plus a `toolbar` of the feature's own view buttons and a `note`) and leaves out
the site's breakpoints and image drops; `pageLevel` names the blocks that sit on the root (an
email's sections) and `noGroup` says why layers can't be grouped there; `kept(id)` names a
layer that is never deleted, cut, moved or duplicated, with the reason said when it's tried (an
email's footer, a linked node of its root); `rootLabel` names the root in Layers; `center` replaces
the title in the top bar (an email's subject line and preview text); `tabs` add tabs to the
left panel and `tab` opens on one; `styles` replaces the Styles tab; `insert` replaces Insert;
`panels.page` is the Style panel with nothing chosen; `inside` renders inside the editor, where
it can read the canvas; `components: false` leaves out reusable components. `readOnly` shuts
the canvas (a sent email, the demo login) and keeps the panels open to read, with the Style
panel's controls and Undo and Redo disabled; its keys only move the selection or copy a style
(`shutKeys` in `editor.tsx`), and Preview then only hides the panels and never opens the canvas.

**Sample components (PRD 78, part A2).** The site template ships two components, so Insert →
Components has something to show on a new site and on the read-only demo, and Edit component
opens a canvas with something on it: the Feature card (Default and Highlighted; icon, icon
colour, title, text and link props) and the Stat card (Default, Mint, Rose, Lemon and Dark;
value and text). `packages/contracts/src/site-template/components.ts` defines them
(`templateComponents`), each under a fixed `sample_` id (`sampleComponentIds` in
`sample-data.ts`). Each main is its preset's own card (`featureItem` in
`presets/feature-grid.ts`, `statCard` in `presets/stats-row.ts`). The Feature card's main is also
filled with the dark grid's colour (`--neutral`): it doesn't show on the about page, but it keeps
the light text readable on the card's own canvas and in Insert's white thumbnail. The fill
doesn't follow the section it's placed in: an instance added to a light section shows a dark card
(set its fill, or pick Highlighted). Inheriting the section's colour would leave the main
unreadable on its own canvas and in the thumbnail, where there's no section. The about page's
feature grid and stats are their instances: a section spec with `instances: true` (kept out of
`props`, so a section added from Insert is still plain layers) has its preset build each card as
an instance (`featureCardInstance`, `statCardInstance`). Each instance sets what made its card
different (its words, icon and colour as prop values, its fill as a variant, its place in the
slide-in order as a `motion` override), so the live HTML is what the plain preset gives. Only the
about page holds the cards' instances, not the shared feature-page template.

**Let's talk and Page hero (part B3).** Two more samples make the template's repeated sections
components, so changing the closing section once changes it on every page. **Let's talk** is
the home page's `LetsTalk` block as `homeProps("LetsTalk")` gives it (props Heading, Button,
Button link and Join the section above; variant Sky for the pale card). **Page hero** is
`pageHero({ title, text })` (props Title and Intro; the main's mark after the title is hidden,
variant Mark shows it, and No mark, kept for instances that chose it, hides it as the main
does). Their mains have no width (ROOT's `custom` is empty), so they take the page's, on
their canvas and in Insert's thumbnail. `withSampleSections` in `site-template/components.ts`
turns a page's sections into instances: a top-level `LetsTalk` whose props are the main's exactly
(no other words, not `joined`), and a `PageHero` with only a non-empty `title` and `text` (those
as the instance's values). A hero with crumbs, buttons or other props, or a Let's talk with other
words, stays plain: the samples' props can't say what makes it differ, and so does a section
with a layer name or layers of its own. On this template that's 88 Let's talk sections and 9
heroes, on 89 pages. Most of their titles have a line break, so an instance's text prop or
override whose value (or the component's) holds one is a box, not a one-line field (`ValueRow`
in `editor/components/panel.tsx`); a one-line field would drop the break on blur.

Only the writers ask for it: `templateContent(page, { sampleSections: true })` is what
`templateRows` (the site patch and Install site template), `templatePageRows` (`site:reset` and
the demo stage) and `site:versions` use. Plain `templateContent(page)` leaves those sections as
they are (the about page's cards are instances either way), for previews and tests that draw a
page with no components to read: the live renderer draws nothing for an instance the server
hasn't expanded. The closed site's fallback page (`modePageAnswer` in
`modules/site-status/gate.ts`) reads no components either, so it draws any sample as plain
layers (`withSampleComponents(…, new Set())`). The demo stage pins its pricing comment on the
hero's instance, as there's no plain heading there now (`heading` in `scripts/demos-stage-site.ts`).

A release with B3 changes every page that holds them, so the site patch replaces each untouched
one with its instances and leaves an edited one alone, as for any template change; deleting the
Let's talk sample later (Detach all and delete) turns its instances on every page back into the
layers they drew, so the pages look the same. The report groups samples left out for the same
reason in one clause ("Left Feature card, Stat card, Let's talk and Page hero out, because the
site has 200 components, …, so the template's pages draw them as plain layers").

`installSampleComponents` (`modules/components/samples.ts`) writes them. The site patch
(`components`, with `sitePatchComponents`), Install site template (full installs only),
`site:reset` and the demo stage (both through `resetTemplatePages` in
`modules/pages/template-reset.ts`) call it before the pages are written. For each sample:

- **Missing**, and the audit log has no entry for its id: added, published, with version 1. Its
  `component.created` entry is written in the same transaction, so every add is on record even
  though the audit middleware's own entries are written after the commit and can fail. Missing
  with an entry (that add, its delete or its purge) means an admin deleted it: it stays deleted.
- **Deleted** (`deleted_at` set, kept a week): left alone.
- **The template's** (draft and published copy both equal to it): nothing to do.
- **An older template's copy**: its draft's and published copy's fingerprints
  (`componentFingerprint`, the sha256 of the canonical JSON) are both on record in
  `template-versions.json` under `components`, and its `published_at` is the time of one of these
  runs' own `component.created` or `component.published` entries (`sample: true`), so one of them
  put it live. It becomes the template's, draft and published, with a version, as an untouched
  page is replaced, and every instance of it shows the template's copy at once. An admin who
  restored and published an older template's copy chose it: their publish is later than any run's
  entry, so it counts as theirs (as `publishedByPerson` keeps a page's restore).
- **An older template's copy used on the site's own pages**: before an update, the run looks for
  instances outside the pages it owns (`usedElsewhere`: pages by address, or title, draft or
  live; every language of any page; split tests' variants; audiences; saved page templates). The
  pages it owns are the template pages the site patch replaces or finds up to date (`owned`, from
  its first plan), Install's template pages that are the template's now (`templatePagesNow`), and
  `site:reset`'s template pages. If any are found and the template's copy drops something the
  older one had (`componentDrops` in contracts: a prop's key, its kind or one of its choices, a
  variant or a layer), those instances' overrides would stop applying, so it's left alone as
  `used` ("…it's used on your pages (/services and /services (fr)), and the template's copy drops
  its variant legacy…"), and the template's pages draw it as plain layers. A compatible
  update goes ahead and the report names the places too ("…Stat card now shows the template's
  copy on /services too"). `site:versions` fails when a sample drops anything a released copy had,
  so `used` is only for a template that got past it.
- **Anything else** was changed by a person or an agent (an unsaved draft, a published change,
  an agent's draft variant from PRD 109, an Apply), whatever the audit log says: left alone. The
  audit log alone never makes a copy untouched, since a save through the component service writes
  no entry of its own; it only says who published last.

It records each add and update in the transaction as `component.created` or
`component.published`, with `sample: true` and `templatePoint`: by `site-patch` for the patch,
`site:reset` and the demo stage, and by the admin for Install site template, whose id is also
the rows' and version's `createdBy`/`publishedBy`. Install's own `page.template_installed` entry
lists the names it added (`details.components`), brought up (`details.componentsUpdated`) and
kept for the site's own pages, with those pages (`details.componentsUsed`). The sample rows are
locked `FOR UPDATE`, in id order. The site patch and `site:reset` lock the template pages they
write first, in the global lock order (pages, then translations, then components). Install only
inserts pages, so it locks none first; every other writer that meets both locks a page row
before the component, so none waits on it in a circle. An add inserts with `ON CONFLICT DO
NOTHING`: when an admin takes the name while it runs, that sample is left out with a reason ("a
component took its name while the patch ran") rather than failing the whole patch. A site at the
200-component limit gets none ("the site has 200 components").

`ready` is the samples whose published copy is the template's, after the run. Template pages are
written by `withSampleComponents(content, ready)`: an instance of any other sample (missing,
deleted, left out, or changed by an admin, whose props, variants or layers may no longer fit the
template's instances) becomes the plain layers the template's copy draws. So a template page
never shows an admin's changed component in place of the template's cards, and never depends on
a missing one; the report says which and why ("…left Feature card alone, because an admin changed
it, so the template's pages draw it as plain layers instead"). An admin's unpublished
change doesn't count: the live copy is still the template's, so pages keep their instances. An
about page an admin's published change already shows on stays as it is until a release changes
about, as any page using a component shows its publishes.

Every set of samples gives the about page a different fingerprint, so `withEachSampleSet` lists
about's content for each (all instances first, then each smaller set drawn as layers). The site
patch counts any of them as up to date (`alike` on `TemplatePageRow`), and `site:versions`
records each at the template's point, so an about page written while a sample was missing, left
out or changed isn't taken for an edit, at this point or the next: the next release that changes
about replaces it, with instances of the samples the site then has. The patch runs the hook only
where the template is or is about to be (`installed` or a page to add); otherwise it just reads
which samples are ready (`readySampleComponents`). The report gets one line ("Components: Added
the sample Feature card, Stat card, Let's talk and Page hero…", "…left Stat card alone, because an
admin deleted it").
Removing the demo's sample data (`demo:sample-data --remove`, `removeSampleData`) leaves the
sample components alone, though `isSampleData` is true for their `sample_` ids: they're part of
the site template, not the demo organisation's data.

The site patch runs beside the server, in its own process, so the server's kept copies of the
published components (ten seconds) can be from before the patch when it reads the new about. So
a page just read is checked against them (`live(tx, need, since)` in the component service,
through `liveFor` in `components/live.ts`):

- **An id they don't have** (an added sample): they're read again, so `/about` never draws
  without its cards. Ids a read made after the page was read still doesn't find don't exist. The
  kept copies remember every such id met, and each later read (a re-read, or the ten-second
  refresh) looks for them all again, so two pages (or a page and an overlay, a split test's
  variant or a translation) holding different dangling ids don't make every visitor read the
  components; one published since is still found.
- **A page published after they were read**, or up to a minute before (`grace`: the patch dates
  its writes when it starts and commits them later): they're read again once for that publish
  time, so a sample the patch brought up to the template in the transaction that replaced about
  draws as the new copy, not the old one. `site` checks the page's, header's and footer's
  `publishedAt`; `publishedPages` the latest of all of them.

A visitor sees the old about, whole, until the renderer's page cache (60 seconds) lets it go,
then the new one, which looks the same.

## Where it lives

- `packages/contracts/src/pages.ts`: `basicBlockNames`, `experimentBlockNames`, `pageComponentNames`, `pageLimits`, `isSafeUrl`, `pageContentSchema`, `starterPageContent`, slug and page DTOs.
- `packages/contracts/src/layout.ts`: `layoutBlockNames`, `primitiveNames`, `breakpoints`, `Styles`, `styleKeys`, `isSafeStyleValue`, `primitiveTags`, `typePresets`, `buttonVariants`, `motionTypes`, `textEffects`, `layoutLimits`, `compileStyles`, `StyleView`, `layoutIssues`; PRD 79's `styleStates`, `stateStyleKeys`, `transitionEasings`, `defaultTransition`, `transitionLimits`, `scrollRanges`, `scrollLimits`, `defaultParallaxSpeed`, `scrollPreviewSeconds`; the shared number checks `numberIn` and `isNumberIn` (embeds.ts uses them too).
- `packages/contracts/src/site.ts`: `siteBlockNames`, `homeSlug`, `notFoundSlug`, `siteParts`, `reservedPaths`, `pagePath`, `slugFromPath`.
- `packages/contracts/src/changelog.ts`: `changelogSchema`, `parseChangelog`, `latestChangelogDate`.
- `apps/server/src/modules/changelog/`: `GET /api/changelog` and `createChangelog`, which finds and reads `CHANGELOG.md`.
- `apps/web/src/features/changelog/queries.ts`: `changelogOptions`, `useChangelogNews`, `useMarkChangelogSeen`.
- `packages/contracts/src/site-template/`: the template pages, `build.ts` (`BlockSpec`, `Preset`, `expand`, `buildContent`), `sitemap`.
- `packages/contracts/src/plan-facts.ts`: `resolvePlanTokens`, `shownWords`, `hasPlanTokens`, `planLines`, `pricingCardPlan`, `pricingBindings`, `livePlanProps` (plan facts filled in from `billing.ts`).
- `packages/contracts/src/site-template/presets/`: one file per converted section, `kit.ts` and `info-kit.ts` (tree builders; `info-kit.ts` holds the about, legal and 404 presets' shared heading, pastels and icon tiles), `group-home.ts`, `group-pages.ts` and `index.ts` (`presets`).
- `packages/db/src/schema/pages.ts`: the `pages`, `page_folder_passwords`, `page_templates` and `page_versions` tables.
- `apps/server/src/modules/pages/routes.ts`: `GET /api/pages` (public), `/api/admin/pages/*` and `/api/admin/page-folders/password` (admin).
- `apps/server/src/modules/pages/service.ts`: the pages service coordinator and public re-export barrel (`createPages`, `Pages`, `draftState`, `assertStoriesApproved`, `publishedCopy`, `PublishAlongside`, `ScheduleCleared`), composing focused sub-modules inside `apps/server/src/modules/pages/`: `service-shared.ts` (types, mappers, content-editor guards, validation, folder-password cache, `gate`, `gateFor` and shared runtime helpers), `service-access.ts` (`setPassword`, `setFolderPassword`, `unlock`, `lockOf`, `closedLocks`, folder-password cleanup/rename), `service-admin.ts` (`list`, `get`, `create`, `update`, `remove`, `duplicate`, `pageUnder`), `service-publish.ts` (`publish`, `unpublish`, `bulk`, `move`, schedule clearing), `service-redirects.ts` (`redirects`, `redirectMap`, `redirectImport`, `removeRedirect`), `service-public.ts` (`publishedPages`, `site`, `alternateContents`, `address`, `isPublished`), and `service-template.ts` (`installTemplate`, keeping `template-patch.ts` and `designs.ts` separate).
- `apps/server/src/modules/pages/gate.ts`: the password check, `locks` (shared by `site` and personalisation), the page and folder cookies and `pageAccess` (`allows`, `mayAllow`, `admit`).
- `apps/server/src/modules/pages/templates.ts` (`createPageTemplates`) and `template-routes.ts` (`/api/admin/page-templates/*`); `apps/web/src/features/admin/page-templates.tsx` (`SaveTemplateDialog`, `TemplatePicker`, `ManageTemplatesDialog`).
- `packages/contracts/src/page-versions.ts`: `pageVersionLimits`, `versionFields`, `versionFieldValue`, `pageVersionDiff`, `versionChanges`, `versionSummary` and the version DTOs; `apps/server/src/modules/pages/versions.ts` (`recordVersion`, `recordFirstVersions`, `prunePageVersions`, `createPageVersions`) and `version-routes.ts` (`/api/admin/pages/{pageId}/versions/*`); `apps/web/src/features/admin/page-history.tsx` (`PageHistoryDialog`, `PageHistorySection`) and `page-history-preview.tsx` (the lazy previews); `pageHistorySearch` in `features/admin/search.ts`.
- Preview links and scheduling (PRD 81, part B): `packages/contracts/src/page-preview.ts` (`previewLinkLimits`, `previewPath`, `previewTokenSchema`, `previewTokenOf`, `previewExpiryCopy`, `isPreviewablePage`, `pageScheduleLimits`, `scheduleProblem` and the DTOs); `packages/db/src/schema/pages.ts` (`page_preview_links`, `page_schedules`); `apps/server/src/modules/pages/preview-links.ts` (`createPreviewLinks`, `previewTokenHash`), `preview-routes.ts` (`previewHeaders`), `schedules.ts` (`createPageSchedules`) and `schedule-routes.ts`; the runner in `apps/server/src/index.ts`; `apps/web/src/features/site/preview.tsx` and `preview-query.ts`; `apps/web/src/features/admin/page-share.tsx` and `page-schedule.tsx`; `apps/web/src/features/editor/publish-menu.tsx`.
- Comments and presence (PRD 83, part A): `packages/contracts/src/page-comments.ts` (`commentLimits`, `presenceLimits`, `mentionOf`, `mentionedIds`, `commentParts`, `commentText`, `encodeMentions`, `decodeMentions`, the anchor, thread, people and presence DTOs); `packages/db/src/schema/page-comments.ts`; `apps/server/src/modules/pages/comments.ts` (`createPageComments`), `presence.ts` (`createPagePresence`) and `comment-routes.ts` (`pageCommentRoutes`, `commentPaths`); `apps/web/src/features/editor/comments/` (`state.ts`, `layer.tsx`, `thread.tsx`, `composer.tsx`, `panel.tsx`, `queries.ts`, `presence.tsx`); the editor's `?comment=` in `features/editor/search.ts`.
- Content editors (PRD 83, part B): `packages/contracts/src/content-editor.ts` (`primitiveContent`, `primitivePictures`, `contentPathsOf`, `picturePathsOf`, `contentPaths`, `picturePaths`, `isContentPath`, `holdsContent`, `appBlockContentPaths`, `possibleLinkTargets`, `keepsLinkTargets`, `contentChanges`, `applyContentChanges`, `contentEditorSave`, `contentEditorPublish`, the messages and `contentEditorCode`), `libraryPictureId` in `media.ts`, and `content-fields.generated.ts` (`siteBlockContent`, `siteBlockPictures`); `refuseBeyondContent`, `refuseOutsidePictures` and `refuseBeyondContentPublish` in `apps/server/src/modules/pages/service-shared.ts` (wired through `service.ts`) and the publish check in `routes.ts`; `apps/web/src/features/site/kit/content-only.ts` (`ContentOnlyContext`, `useContentOnly`, `contentText`), `apps/web/src/features/editor/content-mode.ts` (`structuralShortcuts`, `sharedComponentNote`), `content-save.ts` (`contentSave`), `content-panel.tsx` (`ContentPanel`), `contentEditorHandlers` in `canvas-tools.tsx`, `PrimitiveContent` in `layout-panel.tsx`, `ContentPathsContext`, `contentShown`, `NoContentNote` and the content editor's `ImageField` in `features/site/kit/fields.tsx`, `EText` in `editable.tsx`, the `contentOnly` save and the `refused` state in `autosave.tsx`, and `ContentEditorBar` in `editor.tsx`.
- `apps/web/src/features/site/password-gate.tsx` (`PasswordGate`) and `PagePassword` in `features/editor/page-settings.tsx`.
- `apps/server/scripts/site-reset.ts`: the reset script.
- `apps/web/src/features/editor/`: `editor.tsx` (full editor, `EditorShell`), `editor-types.ts` (shared props, view and overlay types), `editor-bars.tsx` (top bar, content-editor bar and variant chrome), `editor-canvas.tsx` (canvas viewport, zoom/breakpoint bar and frame chrome), `editor-panels.tsx` (left Pages/Layers/Insert/Styles panel and right Inspector panel), `blocks.tsx` (`insertables`, `insertGroups`), `spec-element.tsx` (`specElement`, a spec as Craft elements from the components given, also used by `items.tsx`), `panels.tsx` (attaches Style panels, re-exports `resolver`), `layout-panel.tsx` (`PrimitivePanel`, `BreakpointContext`, the state switch and `StateSection`), `effects-panel.tsx` (`TransitionSection`, `ScrollSection`, `NumberInput`), `style-state.tsx` (`StyleStateProvider`, `useStyleState`), `layers.tsx` (`LayersTab`, `Breadcrumb`), `settings.tsx` (`PageSettingsPanel`), `autosave.tsx`, `overlay.tsx`, `icons.tsx`.
- Inspector (PRD 130, part A): `apps/web/src/features/editor/style-fields.tsx` (`useStyles`, `BreakpointContext`, `Override`, `parseValue`), `style-controls.tsx` (`ValueInput`, `Scrub`, `Slider`, `PresetMenu`, `SidesRow`, `CornersRow`, `SizeRow`, `alignOptions`, `distributeOptions`), `box-sides.ts` (padding, margin and corners read and written across breakpoints) and `measure.tsx` (the `measure` store, `Measures`, `Measurements`, `useMeasured`, `zoomOf`); tests in `apps/web/tests/box-sides.test.ts` and `apps/web/tests/e2e/inspector.spec.ts`. Part B: `layer-marks.ts` (`stackFlow`, `layerMarks`, `searchLayers`) and the rows in `layers.tsx`; tests in `apps/web/tests/layer-marks.test.ts` and the same spec. Part C: `shorthand.ts` (`readBorder`, `writeBorder`, `readShadow`, `writeShadow`) and `BorderRows`, `ShadowRows`, `FontRow` and `useOptional` in `layout-panel.tsx`; tests in `apps/web/tests/shorthand.test.ts` and the same spec.
- Editor speed (PRD 77, part A): `apps/web/src/features/editor/layer-ops.ts` (the pure tree work: `treeOf`, `lockedAt`, `layerName`, `dragSet`, `dropsInto`, `tidySelection`, `pasteTargets`, `groupInto`, `ungroupFrom`, `moveAmongSiblings`, `marqueePick`, `edgeScroll`, `stepZoom`, `wheelZoom`), `clipboard.ts` (`layersType`, `clipLimit`, `pickLayers`, `parseLayers`, `absoluteMedia`, `remapLayers`, `pasteIssue`, `textLayers`, `readClip`, the readers and writers), `shortcuts.ts` (`shortcutGroups`, `shortcutFor`, `shortcutText`, `keyLabels`), `layer-actions.tsx` (`useLayerToolsFor`, `useLayerTools`, `useLayerClipboard`, `LayerToolsContext`, and the shared `layerRow`, `controls`, `keepTextMenu`, `scrollingParent` and lock messages), `canvas-tools.tsx` (`editorHandlers`, `CanvasTools`: pan, area, locks, the locked drag and drop checks), `layer-menu.tsx` (`LayerMenuContent`, `LayerMenuButton`, `SelectionPanel`), `layers.tsx` (`renameLayer`, `RenameDialog`), `overlay.tsx` (`layerAt`), `command-palette.tsx` (`CommandPalette`), `shortcuts-sheet.tsx` (`ShortcutsSheet`) and `insert.ts` (`useInsertBlock`, `blockLabel`, `pageLevel`); `ContextMenu` in `packages/ui/src/components/menu.tsx`; `editorZoom` and `shortcutsSeen` in `apps/web/src/stores/ui-store.ts`.
- `apps/web/src/features/site/resolver.ts`: `resolver`, every block by the name pages store.
- `apps/web/src/features/site/visitor-resolver.tsx` (`visitorResolver`) and `block-files.ts` (`blockFiles`, `preloadBlocks`): the same blocks for visitors' pages, each file loaded when a page holds one of its blocks.
- `apps/web/src/features/site/primitives/`: `index.tsx` (`Page` and the ten primitives, `upgradeContent`), `layer.tsx` (`useMotion`, `EmptyHint`), `embeds.tsx` (`VideoEmbed`, `MapEmbed`, `HtmlEmbed`), `interactive.tsx` (`Tabs`, `Accordion`, `Slideshow`, `Item`), `lightbox.tsx` (`LightboxTrigger`, `InsideLink`) and `lightbox-dialog.tsx`, `style.ts` (`useStyleClass`, `createStylePreview`, `StylePreviewContext`), `primitives.css`, `interactive.css`.
- `packages/contracts/src/embeds.ts`: `parseVideoUrl`, `videoEmbedSrc`, `videoPoster`, `videoInput`, `parseMapPlace`, `mapEmbedSrc`, `mapOpenHref`, `mapInput`, `htmlEmbedSandbox`, `embedLimits`, `embedRatios`, `embedErrors`, `itemContainerNames`, `isItemContainer`, `embedIssue` (its numbers use `numberIn` from layout.ts).
- `apps/web/src/features/editor/items.tsx`: `ItemsSection` and `itemSpec`, the tabs, questions and slides in a container's Style panel.
- `apps/web/src/features/site/registry.ts`: `siteResolver`, fonts and CSS.
- `apps/web/src/features/site/template-props.ts`: `templateProps`, a block's content from its first use in the template, for Insert.
- `apps/web/src/features/site/blocks/nav.tsx` and `nav.css`: the header and its mega menu (`SiteNav`).
- `apps/web/src/features/site/blocks/global.tsx` and `footer.css`: the footer (`SiteFooter`).
- The site's showcases (PRD 106): `packages/contracts/src/site-template/showcases.ts`
  (`showcasePages`, `showcaseOverlayIds`, `showcaseOverlayNames`, `showcaseForms`,
  `showcaseFormIds`, `homeShowcases`, `freeLessonPath` and `membersGuideSlug`, which the
  catalogue's Try it here links use); `liveSummary` and the header's `whenLive` in
  `feature-index.ts` and `blocks/nav.tsx`; `apps/server/src/modules/forms/showcases.ts`
  (`installShowcaseForms`, `installShowcaseFormsFor`, `showcasePagesHeld`); `inPlaceAt` and `GET /api/site/in-place` in
  `modules/overlays/`; `apps/web/src/features/site/overlays/in-place-at.tsx` and
  `in-place-queries.ts`; `blocks/built-with.tsx` and `.css`; `spotting/` (`state.ts`,
  `blocks.ts`, `switch.tsx`, `layer.tsx` and their CSS); `apps/server/tests/unit/showcases.test.ts`,
  `apps/web/tests/e2e/feature-spotting.spec.ts`.
- `apps/web/src/features/site/blocks/global.tsx`, `blocks/home/*`, `blocks/pages/*`: the section blocks; `home/index.ts` and `pages/index.ts` register them.
- `apps/web/src/features/site/kit/`: `editable.tsx`, `fields.tsx`, `ui.tsx`, `motion.tsx`, `brand.tsx`, `glyph.tsx`, `social.tsx`, `site.css`, `fonts/`.
- `apps/web/src/features/site/page.tsx`, `queries.ts`, `live-editor.tsx`: rendering and on-page editing.
- `apps/web/src/features/admin/pages.tsx`: Admin → Pages list (with avatars of who has a page open, `PageOpenBy`), ticks and the bar for many pages, new page dialog, inspector (with Duplicate), template install; `PagesList` is shared with Admin → Design. `pages-grid.tsx`: its Grid view.
- `apps/web/src/features/admin/page-folders.tsx`: the folder tree (`pageRows`, `pageFolders`), the Move and Rename folder dialogs (`passwordChanges`) and `FolderPasswordDialog`.
- `packages/contracts/src/languages.ts`: `siteLanguages`, `languageTag`, `stripeLocale`, `localisedPath`, `splitLanguage`, `ogLocale`, `pageAlternates`, `hreflangLinks`, the languages and translation DTOs, `translationLimits`, `translationInstructions`.
- `packages/contracts/src/text-fields.ts`: `textFields`, `setTextAt`, `isText`, `linkTargets`, `sameLinks`, shared by translations and section tests.
- `packages/contracts/src/section-tests.ts`: `sectionFields`, `pageSections`, `wrapInSplitTest`, `splitTestFor`, the `propose_section_test` input.
- `apps/web/src/features/experiments/test-with-agent.tsx` (Test with an agent) and `features/agent-tools/agent-handoff.tsx` (the mode, prompt and connect pieces the agent panels share).
- `apps/web/src/features/editor/page-edits.tsx`: an agent's suggested edits over the canvas (`PageEditsReview`, with `useOverlayBox` from `overlay.tsx` for the outlines) and "Edit copy with an agent"; `packages/contracts/src/page-edits.ts` has `wordDiff`; `apps/server/src/modules/pages/edits.ts` and `edit-routes.ts` store and decide them (PRD 58).
- `packages/db/src/schema/pages.ts`: `pageTranslations` and the site settings' language columns.
- `apps/server/src/modules/pages/translations.ts` (`createPageTranslations`), and `translation-routes.ts` (`/api/admin/pages/{id}/translations/*`); the agent tools are `get_page_text` and `save_page_translation` in `modules/agent-tools/tools.ts`.
- `apps/web/src/features/admin/page-translations.tsx` (the inspector's Languages section), `site-languages.tsx` (the Languages card), `features/editor/translate.tsx` (Translate with an agent), `features/editor/translation-save.ts` (`useTranslationSave`) and `features/editor/search.ts` (the editor's `?language=` and `?node=`).
- `apps/web/public/site/`: the template's images (`.webp`), listed in `siteImages` in `kit/fields.tsx`.
- Overlays (PRD 79, part C; PRD 88, part A): `packages/contracts/src/overlays.ts` (`overlayFolder`, `isOverlaySlug`, `overlayHref`, `overlayNameFromHref`, `overlayCloseHref`, `overlayNamesIn`, `overlaySettingsSchema`, `overlayKinds`, `overlayPositions`, `overlayPhoneOptions`, `overlayBehaviour`, `overlayHasBackdrop`, `overlayHasOutside`, `overlaySections`, `overlayLimits`, `overlayIssue`, `overlayShowsOn`, `overlayDue`, `isExitIntent`, `scrolledPercent`, `overlayTitleFor`, `overlayChecksSchema`, `overlayPublishProblems`, the summary, create and country DTOs) and `overlay-starters.ts` (`overlayStarterList`, `overlayStarterContent`, `overlayStarterForm`); `siteOverlaySchema` in `pages.ts`; `apps/server/src/modules/overlays/` (`service.ts`: list, create, preview, checks; `site.ts`: `overlayPages`, `publishedOverlays`, `carriedOverlays`, `assertOverlayTargets`; `routes.ts`); `apps/web/src/features/admin/overlays.tsx`, `overlay-new.tsx` (the gallery), `publish-checks.tsx` (`usePublishChecks`, for pages too) and `phone-measure.tsx`; `features/editor/overlay-stage.tsx` (`OverlayStage`, `behindDefault`, `stageHeights`), `overlay-panel.tsx` (`OverlayTab`, `overlayPreviewPath`) and `form-place.tsx` (`FormPlace`, `newFormName`); `FrameStyleSections` in `layout-panel.tsx`; `features/forms/admin/fields-sheet.tsx` and `form-fields.tsx` (`useFormFields`); `forms.publishWithin` and the publish route's `{ forms }` in `modules/pages/routes.ts`; `features/site/kit/form-screen.ts` (`showFormScreen`, `useShownFormScreen`); `features/site/overlays/` (`shell.tsx` with `OverlayShell` and `replayOverlayEntrance`, `runtime.tsx`, `room.tsx` (`BannerRoom`), `seen.ts`, `preview-bar.tsx`, `overlays.css`, `context.ts` with `OverlayFormContext` and the held clicks); `HrefField` in `kit/fields.tsx`.
- Overlay starters, In place and Countdown (PRD 95, part A): `packages/contracts/src/overlay-starters.ts` (`overlayStarterList`, `overlayStarterInfo`, `overlayStarterForm`, `overlayStarterSettings`, `overlayStarterContent`) and `overlay-starters/` (`kit.ts` with `overlayFits` and `overlayFitLabels`, one module per goal, `placeholders.ts` with `overlayPlaceholdersIn`, `overlaySamples`, `overlayLiveTokens` and `withOverlaySamples`, `overlayUnlinkedButtons` and `overlayUntimedCountdowns`); `overlayInPlaceSpots`, `overlayInPlacePerPage`, `withInPlaceOverlays`, `inPlaceBlockName` and the `placeholder`, `link-missing` and `countdown-unset` problems in `overlays.ts`; `overlayReach` and `whenCountdownEnds` in `features/site/overlays/facts.ts`; the site page answer's `inPlace` (a list of `siteOverlaySchema`) in `pages.ts`; `packages/contracts/src/countdown.ts`; `inPlaceOverlays` in `modules/overlays/site.ts`; `apps/web/src/features/site/overlays/in-place.tsx` and `in-place.css`; `apps/web/src/features/site/blocks/countdown.tsx` and `countdown.css`; `apps/web/src/features/editor/countdown-block.tsx`; `overlayGallerySearch` in `features/admin/search.ts`.
- Growth blocks (PRD 95, part B): `packages/contracts/src/social-proof.ts` (`socialProofSchema`, `socialProofFloors`, `socialProofRound`, `socialProofShown`, `socialProofLine`, `socialProofReady`, `hasSocialProof`, `socialProofSample`), `plan-quiz.ts` (`planQuizQuestions`, `recommendPlan`) and `latestChange`, `isRecentChange`, `overlayNewsWindow`, `changelogDayHref` and `latestChangeSample` in `changelog.ts`; the `socialProof`, `latestNews` and `planQuiz` helpers in `overlay-starters/kit.ts`; `apps/server/src/modules/proof/` (`service.ts`: `createSocialProof`; `routes.ts`); `withoutStaleFacts` and `SiteFacts` in `modules/overlays/site.ts` and the pages service's `siteFacts`; `apps/web/src/features/site/blocks/growth.tsx` and `growth.css`; `apps/web/src/features/social-proof/queries.ts`; `samples` in `SiteContext` (`kit/editable.tsx`) and `OverlayPreview`.
- Store starters (PRD 95, part C): `overlay-starters/shop.ts`; the store rules, blocks and back in stock are listed in [Store](store)'s Where it lives.
- Members-only content (PRD 94, part A): `packages/contracts/src/paywalls.ts` (`accessRuleSchema`, `accessRuleKinds`, `passes`, `plansFor`, `ruleSentence`, `whyLockedText`, `viewingAsValues`, `viewerFor`, `pageAccessSchema`, `effectiveAccess`, `lockContent`, `lockedPageNode`, `paywallWords`, the checkout, check, results and list DTOs) and the paywall starters in `overlay-starters.ts`; `sitePaywallSchema`, `paywalled` and `paywalls` in `pages.ts`; `pages.access`, `page_folder_access` and `site_settings.default_paywall` in `packages/db/src/schema/pages.ts`; `apps/server/src/modules/paywalls/` (`access.ts`: `createFolderAccess`, `plansOf`, `createViewers`; `site.ts`: `lockOf`, `sealTrees`, `paywallsFor`; `service.ts`: `createPaywalls` with `seal`, `sealVariant`, `sealPreview`, `accessCheck`, `lockCheck`, `checkout`, `locked`, `setPageAccess`, `setFolderAccess`, `setDefault`; `results.ts`; `attribution.ts`; `routes.ts`); `apps/web/src/features/site/paywall/` (`locked.tsx`, `view.tsx`, `blocks.tsx`, `context.ts`, `actions.ts`, `return.tsx`, `code.tsx`, `paywall.css`); `apps/web/src/features/editor/locked-block.tsx`, `viewing-as.tsx` and `paywall-panel.tsx`; `apps/web/src/features/paywalls/` (`access.tsx`, `queries.ts`, `results.tsx`).
- Coming soon and maintenance mode (PRD 92): `packages/contracts/src/site-status.ts` (`siteModes`, `siteStatusFolder`, `comingSoonSlug`, `maintenanceSlug`, `modePageSlugs`, `isModePageSlug`, `roleSeesRealSite`, `isLegalSlug`, `siteStatusLimits`, `retryAfterSeconds`, `zonedPickerValue`, `zonedPickerMoment`, `siteTimeLabel`, `siteModeCopy`, `siteStatusInputSchema`, `shownSiteStatusSchema` and the DTOs) and `site-template/pages/site-status.ts`; `packages/db/src/schema/site-status.ts` and `pages.keepOpen`; `apps/server/src/modules/site-status/` (`service.ts`: `createSiteStatus`, `launchDue`, the preview links; `gate.ts`: `siteGate` with its `feed` middleware, `modePageAnswer`, `sitePreviewCookie`; `routes.ts`); `shareCardPath` in `contracts/seo.ts`; the closed branch of the catch-all, `/og/*` and the list headers in `modules/seo/routes.ts`, `card`'s `siteOnly` in `og.ts`, and the renderer's `key` and `mode` (with `siteMode` from `entry-server.tsx`); the health check in `deploy/Caddyfile`; `apps/web/src/features/site-status/` (`queries.ts`, `closed.tsx`, `admin-bar.tsx`, `site-pill.tsx`); `features/admin/site-status.tsx`; `features/site/blocks/site-status.tsx` and `.css`; `PageKeepOpen` in `features/editor/page-settings.tsx`.
- The store's pages (PRD 93): `storePageSlugs`, `isStorePageSlug` (the two pages and the designs under them, PRD 156 part A2) and `SiteStore` in `packages/contracts/src/store.ts`, `designSourceOf` and `designSources` in `designs.ts`; `site-template/pages/store.ts`; the `store` hook in `modules/pages/routes.ts` and the delete guard in `pages/service.ts`; `apps/web/src/features/store/blocks/` and `pick-field.tsx`; `store` in `features/site/kit/editable.tsx`, `page.tsx` and `live-editor.tsx`; the `store` field and `when` in `kit/fields.tsx`; the Store group in `features/editor/blocks.tsx`; the badge in `features/admin/pages.tsx`.
- Site styles (PRD 77, part B): `packages/contracts/src/site-styles.ts` (`siteStylesSchema`, `defaultSiteStyles`, `builtInColors`, `templateType`, `textStyleNames`, `resolveSiteStyles`, `stylesEdited`, `siteStylesCss`, `colorRef`, `colorStyleOf`, `textStyleClass`, `linkStyleClass`, `fontStack`, `siteStyleLimits`, `googleFontFamilies`, the state, save (`siteStylesSaveSchema`), usage (`siteStylesUsageSchema`) and Google font DTOs); `styles` in `pagePreviewSchema` (`page-preview.ts`); `sectionStyleKeys`, `sectionLayoutIssue` and the `x-`/`l-` id patterns in `layout.ts`; `styles` in `publicSiteSchema` (`seo.ts`); the `site_styles` table in `packages/db/src/schema/pages.ts`; `apps/server/src/modules/site-styles/` (`service.ts`: `createSiteStyles`, `sameDraftVersion`, `staleStyles`; `usage.ts`: `createStyleUsage`, `colorRefsIn`; `google-fonts.ts`: `createGoogleFonts`, `googleCssUrl`, `parseGoogleCss`; `routes.ts`); the `styles` option of `previewRoutes` in `modules/pages/preview-routes.ts`; `siteInfo` in `modules/seo/sources.ts` and `siteCss` in `modules/seo/renderer.ts` and `apps/web/src/entry-server.tsx`; `apps/web/src/features/site-styles/` (`sheet.tsx`: `SiteStylesSheet`, `SiteStylesContext`, `useSiteStyles`; `draft.tsx`: `DraftSiteStyles`; `queries.ts`: `useSiteStylesDraft` (with `conflict` and `reload`), `siteStylesUsageOptions`, `addGoogleFont`; `styles-tab.tsx`: `StylesTab`, `RemoveUsedColor`); the draft styles in `PreviewView` (`features/site/preview.tsx`) and in `SiteView` while editing in place; `useSitePalette`, `useTextStyleOptions` and `SectionLayoutPanel` in `features/editor/layout-panel.tsx`; `editorScheme` in `stores/ui-store.ts`; `Block` in `features/site/kit/ui.tsx`.
- Reusable components (PRD 78, part A): `packages/contracts/src/components.ts` (the DTOs,
  `componentTreeIssue`, `variantNameIssue`, `mainLayerOf`, `componentWidth`, `applyOverrides`,
  `variantFor`, `variantTree`, `resolveInstance`, `instanceIssue`, `instanceLayers`,
  `expandInstances`, `componentIdsIn`, `countInstances`, `instancesByVariant`,
  `structureChanged`, `diffOverrides`, `tidyComponent`, `activeProps`, `valueFits`,
  `readyVariants`, `publishedCopy`, `layerSettings`, `componentTreeFrom`, `newInstanceProps`,
  `componentRefusedBlocks`, `pageTextFields`, `setInstanceText`, `unsafeComponentLink`,
  `unsafeInstanceLink`) and
  `component-instance.ts` (`componentInstanceBlock`, `componentLimits`, the instance's props and
  overrides);
  `packages/db/src/schema/components.ts` (`site_components`, `site_component_versions`,
  `site_component_presence`, `page_schedules.components`, migration `0092_components`);
  `apps/server/src/modules/components/` (`service.ts`: `createComponents`; `live.ts`:
  `withLiveComponents`, `expandTrees`, `expandLive`, `expandDrafts`, `componentIdsInTrees`;
  `settle.ts`: `settleDeleted`; `links.ts`: `refuseUnsafeInstanceLinks`; `presence.ts`;
  `routes.ts`); the scheduled components in
  `modules/pages/schedules.ts`; instance text in `modules/pages/translations.ts`; the `components` publish in
  `modules/pages/routes.ts`; `apps/web/src/features/editor/components/` (`queries.ts`,
  `known.ts`, `page-components.tsx`, `panel.tsx`, `insert-group.tsx`, `component-editor.tsx`,
  `tools.ts`); `withPlain` and `layersForSite` in `features/editor/clipboard.ts`;
  `ComponentInstance` in `features/site/component-instance.tsx`.
- States, Swap component and usage (PRD 78, part B1): `componentStates`, `canPlayWhole`,
  `stateGroupOf`, `initialStates`, `swapInstance`, `instancesIn` and `componentUsageLimits` in
  `packages/contracts/src/components.ts`; `stateGroupPattern`, `stateGroupClass` and
  `liveTargets` in `layout.ts`; `instancesAt` in the usage scan
  (`apps/server/src/modules/components/service.ts`); `StatesSwitch`, `ComponentUsage` and the
  States section in `features/editor/components/component-editor.tsx`; `UsageDialog` and
  `usageWords` in `components/usage.tsx`; the swap menu and usage link in `components/panel.tsx`;
  `swap`, `swapsFor`, `show` and `pageId` in `components/tools.ts` and `page-components.tsx`;
  `wholeStates` and `component` in `features/editor/style-state.tsx`; `everyLayer` and the group
  class in `features/site/primitives/style.ts`.
- Components inside components (PRD 78, part B2): `nestingOf`, `withNested`,
  `nestingIssue`, `variantsShownIn`, `componentLimits.depth` and `.expanded`, `componentInsideSchema` and the
  nested `expandInstances` in `packages/contracts/src/components.ts` and
  `component-instance.ts`; `checkNesting`, `nesting`, `settled`, `usedOn`, `inside` in `list`
  and `removeWithin` in `apps/server/src/modules/components/service.ts`; `andInside`,
  `nestedDrafts` and the nested reads in `live.ts`; `usedOn` in `modules/pages/routes.ts` and `schedules.ts`;
  `knownNesting`, `withKnownNested`, `holdIssue` and `newComponentIssue` in
  `features/editor/components/known.ts`; `ComponentCanvas`, `placeIssue` and `within` in
  `page-components.tsx` and `tools.ts`; `DrawnInside` in `features/site/component-instance.tsx`;
  `canHold` in `features/editor/layer-actions.tsx`.
- Sample components (PRD 78, parts A2 and B3): `sampleComponentIds` in `packages/contracts/src/sample-data.ts`;
  `packages/contracts/src/site-template/components.ts` (`templateComponents`,
  `withSampleComponents`, `withEachSampleSet`, `withSampleSections`, `letsTalkLayer`,
  `pageHeroLayers`, `featureCardIcons`); `sampleSections` on `templateContent` in
  `site-template/index.ts`; `instances` on `BlockSpec` and `PresetOptions` in
  `site-template/build.ts`; `featureItem`, `featureCardInstance` and `featureCardLayers` in
  `presets/feature-grid.ts`, and `statCard`, `statCardInstance`, `statCardLayers` and
  `statCardFills` in `presets/stats-row.ts`; `apps/server/src/modules/components/samples.ts`
  (`installSampleComponents`, `readySampleComponents`, `sitePatchComponents`,
  `skippedSampleComponents`, `describeSampleComponents`, `usedElsewhere`); `componentDrops` in
  `packages/contracts/src/components.ts`; the `components` hook (with `owned`), `alike`,
  `templatePagesNow` and `componentFingerprint` in `modules/pages/template-patch.ts`; the kept
  copies' `missing`, `after` and `grace` in `modules/components/service.ts`; `components` in
  `template-versions.json` (written by `scripts/template-versions.ts`); `installTemplate` in
  `modules/pages/service.ts`; `resetTemplatePages` in `modules/pages/template-reset.ts`, which
  `scripts/site-reset.ts` and `scripts/demos-stage.ts` call; `live(tx, need)` in
  `modules/components/service.ts` and `liveFor` in `modules/components/live.ts`.

## Change it

### Add a new block type

First check whether it can be a section preset instead (next recipe). Write a block only when
the section has behaviour the primitives can't express: a timer, tabs, an accordion, a form, a
carousel, or a hover that changes a child.

A buyer's own block goes in their code instead, without touching the starter's lists (PRD 105,
part C2): `defineAppBlock` in `packages/contracts/src/app/blocks.ts` and a view under the same
`app_` name in `apps/web/src/app/blocks.tsx`. It's one `AppBlock` layer on the page, in Insert
under **Your blocks**, with a Style panel made from its zod schema; see
[Hooks, guards, jobs, app routes, agent tools and page-editor blocks](hooks). The steps below
are for the starter's own blocks.

1. Add the name to `siteBlockNames` in `packages/contracts/src/site.ts`, which feeds
   `pageComponentNames`. Without it the server refuses any save that uses the block.
2. Write the component in `apps/web/src/features/site/blocks/pages/<file>.tsx` (or `home/`).
   Use `Section` from `blocks/pages/shared.tsx` (or `Block` from `kit/ui.tsx`) as the root so
   it can be selected and dragged. Use `EText`, `ELink` and `EImage` with prop paths for
   editable content. Use container queries (`@max-[810px]/page:`) for responsive rules.
3. Export it as `defineBlock(View, { label, fields })`, listing every editable prop in `fields`.
   Don't import a settings panel into the block; `features/editor/panels.tsx` builds one from
   `fields`.
4. Register it in `pageBlocks` in `blocks/pages/index.ts` (or `homeBlocks` in
   `blocks/home/index.ts`). `siteResolver` spreads both, so it reaches `resolver` in
   `features/site/resolver.ts` and appears under Sections in Insert. Add its name to the same
   file's entry in `blockFiles` (`features/site/block-files.ts`), or a new entry for a new file,
   so visitors' pages can load it; `tests/visitor-resolver.test.tsx` fails until you do.
5. Give it default content by using it in a template page in
   `packages/contracts/src/site-template/`. `templateProps` copies the first use. Otherwise it
   inserts with empty props.
6. Run `pnpm --filter @repo/server exec tsx --test tests/unit/pages.test.ts`. It checks that
   every template page is valid and uses only site blocks and primitives.

A new primitive is a bigger change: add it to `primitiveNames` and the right name list in
`packages/contracts/src/layout.ts` or `pages.ts`, its tags to `primitiveTags`, the component to
`primitives` in `features/site/primitives/index.tsx`, an Insert entry in
`features/editor/blocks.tsx`, and tests in `pages.test.ts`.

### Add a section preset

Use this when a section is plain layout, so editors can select and restyle its parts.

1. Write `packages/contracts/src/site-template/presets/<name>.ts` exporting a `Preset`: a
   function from the section's props to a `BlockSpec` tree. Build it with `section`, `stack`,
   `grid`, `text`, `button` and `sx` from `presets/kit.ts` (and `presets/info-kit.ts` for inner
   pages). `sx(desktop, tablet, phone, hover)` writes the style buckets; tablet and phone list
   only what changes. Give each layer a `name` so Layers reads well. Use site tokens
   (`var(--neutral)`, type presets, `paddingInline: "wrap"`, `padY`/`padT`/`padB` for the
   section gap) where the block used them.
2. Register it under the block's name in `presets/group-home.ts` or `presets/group-pages.ts`
   (or directly in `presets/index.ts`).
3. Keep the old block registered in `siteBlockNames` and its `blocks/` index. Saved pages that
   hold the whole block still render with it.
4. Run `pnpm --filter @repo/server exec tsx --test tests/unit/pages.test.ts`. Every template
   page must still validate, with styles and tags inside the whitelists.
5. Compare the template page that uses the section, before and after, at 1440, 1024 and 390
   with reduced motion, then once with motion on. It should look the same. Insert it from the
   editor's Insert tab and check it arrives as a tree in Layers.
6. Existing sites keep the old whole block until the page is reinstalled
   (`pnpm --filter @repo/server site:reset` locally) or the section is inserted again.

### Add a page

1. In the browser: Admin → Pages → New page. Enter a title and address. It starts as a draft
   with `starterPageContent`: a `Section` holding an `h1` `Text`, a paragraph and a "Get
   started" `Button`.
2. Build it in the editor that opens, then Publish. It is live at `/<slug>`.
3. Add it to the header or footer by editing `site-header` or `site-footer`.
4. To ship it with the template instead: add a `TemplatePage` in
   `packages/contracts/src/site-template/pages/`, list it in `inner.ts`, add its address to
   `sitemap.ts`, then click Install site template (missing pages only) or run
   `pnpm --filter @repo/server site:reset` locally.

### Change the theme

1. On a running site, use the editor's Styles tab first (see "Change the site's styles"
   below): it changes colours, type and fonts without a deploy. To change the template every
   new install starts from, edit the variables on `.site` (and its tiers) in
   `apps/web/src/features/site/kit/site.css`, and keep `builtInColors` and `templateType` in
   `packages/contracts/src/site-styles.ts` matching it, since they're what the Styles tab
   compares against.
2. Fonts: self-host the files in `features/site/kit/fonts/` with their licence and an
   `@font-face` in `site.css`, or add a Fontsource package with
   `pnpm --filter @repo/web add <pkg>@latest` and import it in `features/site/registry.ts`;
   then set `--font-body` or `--font-display`. The footer's `Wordmark` measures Tanker, so
   update its metrics table if you change the display face.
3. A page's fill and text colour: select nothing, then use the Page settings (`PageSettingsPanel`
   in `features/editor/settings.tsx`).
4. Brand name, navigation and footer links: `packages/contracts/src/site-template/global.ts`
   for new installs, or edit `site-header` and `site-footer` in the editor for an existing site.
   To give a header link a mega menu, add menu items to it under Links in the Navigation's
   Style panel; removing every item makes it a plain link again. A site installed before the
   mega menu keeps its plain links until you add items or reinstall the header.
5. Images: upload them in Admin → Media or from an image field's Upload (see
   [Media library](media)). Images every new install should ship with go in
   `apps/web/public/site/`, with their names in `siteImages` in `kit/fields.tsx`.

### Change the site's styles

1. Open any page in the editor and pick the Styles tab. Changes show on the canvas at once and
   save to the draft; visitors see nothing until you press Publish styles (Discard goes back to
   what's live).
2. Colours: open one to change its value; the template's pastel tints fold under Tints. Add a
   colour with +; it shows in every colour picker by name. With dark mode on, give each colour
   a dark value (start with Page and Text) and use the Light and Dark buttons to check the
   canvas. Removing a colour a page, component, form or saved template uses lists where first;
   layers that use it lose the colour if you remove it anyway.
3. Fonts: Add Google font copies a family into Media → Fonts and can set it for Headings or
   Body at once. Use uploaded takes a font file already in the library.
4. Text: open a style to change its font, sizes per breakpoint, weight, line height, letter
   spacing or case; a blank field keeps the template's value. A new text style appears in
   every Text and Heading layer's Preset list.
5. A section's look on one screen size: select it, switch the canvas to Tablet or Phone, and use
   "Layout on Phone" in its Style panel.
6. If the tab says someone else changed the styles, your last change wasn't saved: press
   Reload to see their version, then make it again. A preview link shows the draft
   styles, so you can send one round before publishing.
7. To add a property a style can set: add it to the schema in `site-styles.ts`, emit it in
   `siteStylesCss`, give it a field in `styles-tab.tsx`, and a case to
   `apps/server/tests/unit/site-styles.test.ts`.

### Edit a page inline

1. Sign in as an admin and open the page on the site, for example `/pricing`.
2. Click "Edit page" in the toolbar at the bottom.
3. Double-click text to edit it. In a Text block, select words to make them bold, italic, code
   or a link from the menu over them (or ⌘B, ⌘I, ⌘E, ⌘K); double-click an Article's body to write
   in it in place. Select a block to change its links, images and other props in the floating
   card. Drafts save themselves.
4. Click Publish. Every part (header, page, footer) with changes is published.
5. For layout changes (inserting blocks, moving layers, per-breakpoint styles), use the full
   editor from the toolbar's "Open in the full editor" button.

### Translate a page

1. Admin → Site settings → Languages: add a language, for example French. It's served at `/fr/…`.
2. Admin → Pages, select a published page, and click Translate next to French in Languages. The
   editor opens on a French copy of the page's draft (the top bar shows `/fr/<slug>` and a
   language menu).
3. Double-click text to translate it, or let an agent do it: turn on `save_page_translation` in
   Admin → Agents, connect the agent with the command in the Style panel's "Translate with an
   agent", and paste the prompt. Change the title and description in Details; they set the
   French head.
4. Click Publish. `/fr/<slug>` now serves it, the footer shows the language switcher, both
   languages carry hreflang tags, and the sitemap lists it. Unpublish or delete it from the
   inspector's "More" menu.

To translate the header and footer, translate the `site-header` and `site-footer` pages the same
way; until then translated pages use the default ones. The home page is served at `/fr`.

### Test a section with an agent

The server calls no model. A connected agent (Claude Code, a desktop assistant, a browser agent
over WebMCP) writes the variants and drafts the test through two admin agent tools (handbook 32).

1. Connect the agent once: create a token in Account → Tokens and add the MCP server with the
   command in the panel's "Connect Claude Code". Turn on `propose_section_test` in Admin →
   Agents (or set it to Approval). Setup shows "Connect an agent" as done once an admin has a
   token or an agent has called a tool over MCP.
2. Open a page in the full editor and select a section: a block that sits directly on the page,
   not inside another one, and not already a split test. The header and footer parts don't offer
   it.
3. "Test with an agent" in the Style panel takes an optional instruction ("lead with the price")
   and folds it into a prompt naming the page's address and the section's name and id. Copy it
   into the agent.
4. The agent reads the page's sections with `get_page_text` and calls `propose_section_test`
   with up to 4 named variants. The server creates a draft one-section test (the PRD 52 create
   path: a block test with one named arm per variant, counting new accounts by default) and
   wraps the section in the page's draft in a split test, the original as the control. While the
   panel is open it checks this page's experiments every 5 seconds; when the draft for this
   section lands, the canvas loads the page's new draft and selects the test, whose panel offers
   "Review and start". Publish the page, then start the test.

What the agent gets and can change: only text props, keyed by node id and prop path
(`sectionFields` and `pageSections` in `packages/contracts/src/section-tests.ts`, the
`textFields` walker without alt text, roles or placeholders); links, images, icons, names,
prices and styles stay out. The tool refuses keys that aren't text in that section and fields
whose link addresses moved, and never starts the test. `wrapInSplitTest` (same file) builds the
arms on the server and records the section's id on the split test (`custom.section`), which is
how the editor finds it.

### Review an agent's copy edits

An agent can suggest new text for a page without touching it (PRD 58, `propose_page_edit` in
handbook 32).

1. Turn on `propose_page_edit` in Admin → Agents and connect the agent as above. With the page
   itself selected (nothing on the canvas), "Edit copy with an agent" in the Style panel takes an
   optional instruction and folds it into a prompt naming the page's address. The header and
   footer parts don't offer it.
2. The agent reads the page with `get_page_text` and calls `propose_page_edit` with the
   `baseUpdatedAt` it read, the fields it changes and a note. Nothing on the page changes. An
   alert and a row under Admin → Agents → Proposals link to the editor.
3. In the editor, a "Suggested edits" card floats over the canvas's top right (a bottom sheet on
   phones), checking every 15 seconds and on focus. It shows the agent, the note and each field
   grouped by section: the old text above the new, with the words that go struck through and the
   words that come in highlighted (`wordDiff`, a word-level LCS; a text rewritten from scratch
   shows plain). The blocks it changes have a dashed outline on the canvas, solid while the field
   is hovered; a field's name scrolls to its block and selects it. The card folds to a pill and
   hides in preview. It shows only on the page's own draft, not on a variant or translation.
4. Accept a field, Accept all, decline a field or Decline all. Accepting saves the person's own
   pending edits first, then writes only the accepted fields into the draft through the same
   concurrency check as autosave, and puts the saved draft on the canvas (`adopt`). Decided fields
   fold into a list; after the last decision a line says how many changes went into the draft.
   Publish as usual.
5. When the draft changed since the agent read it, the card says so (the changed-elsewhere notice)
   and the buttons read "Accept anyway": that applies only fields whose text still reads as the
   agent saw it. A field someone rewrote since shows its current text and can only be declined.
   If the page moves between the card's last check and a click, the server refuses with 409, the
   card reloads the edit and the canvas stays as it was.

### Lock a page, a folder or a section to members

1. A page: open it in the editor with nothing selected, then Page settings → Access → "Make it
   members-only". A folder: its menu in Admin → Pages → "Make it members-only". A section: Insert
   → Members → Locked, then drag blocks into it and set "Who can see it" in its settings.
2. Choose who gets in, the paywall (or the site's default) and, for a page, how many sections show
   above it. It's live at once.
3. Publish a paywall first if there's none: Admin → Overlays → New overlay → Shows as: Paywall.
   Without one, locks show a plain "Keep reading with a membership" card. A "Free with your email"
   lock without a paywall of its own always shows a plain email card; make one from the "Free
   with your email" starter to style it.
4. Check both sides with Viewing as under the canvas, then on the live site with
   `?viewing=everyone` while signed in as an admin.
5. An agent does the same with `set_page_access` (off by default) and checks with
   `list_locked_pages` (see [Agent tools](agent-tools)).

### Add a lead-in to a lock

1. In the Access dialog (or an answer's Access section), tick Free reads, Early access or both
   under Lead-ins, or choose the rule Free with your email. Early access takes a date and time in
   the site's time zone.
2. Set the free reads a month in Admin → Paywalls (0 turns them off everywhere).
3. Check it signed out in a private window: the note counts down on each new page, a page read
   again doesn't count, and past the last the page is sealed. `curl` the page's HTML with a
   crawler's user agent: the members' part isn't there and no `site_reader` cookie is set.

### Let a component hold a new kind of block

A block a component's main can't hold goes in `refusedBlocks` in
`packages/contracts/src/components.ts`, with the words for what it is ("a split test"):
`componentRefusedBlocks` and `componentTreeIssue` follow, so the server refuses it, Insert leaves
it out on a component's canvas, and the editor says why when Create component is tried on it. A setting an instance can set as a
prop comes from `layerSettings`: add the block's setting there with its `ComponentPropKind`, and
a case to `tests/unit/components.test.ts`.

### Add a rule kind

1. Add its shape to `accessRuleSchema`, a label to `accessRuleKindLabels`, and a branch to
   `passes`, `plansFor`, `ruleSentence`, `whyLockedText` and `rulePlanWords` in
   `packages/contracts/src/paywalls.ts`.
2. If it needs a fact about the visitor beyond their plans, add it to `AccessViewer` and fill it
   in `createViewers` (`modules/paywalls/access.ts`), never in the browser.
3. Offer it in `AccessDialog` (`features/paywalls/access.tsx`) and `LockedSettings`
   (`features/editor/locked-block.tsx`), and add a case to `tests/unit/paywalls.test.ts`.

## Rules

- Visitors only ever get `published`. Never serve `content` from a public route.
- A protected page's answer to someone without access carries nothing of the page: not its
  content, description, id or experiments. Answers that depend on the cookie or session are
  `private, no-store`. Password checks go through `better-auth/crypto`, never a hash of our own.
  Anything that decides whether a page is protected asks `gateFor`, `asksForPassword` or
  `pageProtection` (which count folder passwords), never `password_hash` alone. A folder's cookie opens only pages
  that ask for that folder's password.
- A content editor's save is held to the content paths on the server, always against the draft
  it replaces. A new block gets its words and pictures by its fields (rewrite
  `content-fields.generated.ts` with `WRITE_CONTENT_FIELDS=1`); never widen the paths to a
  style, layout, link address, `format`, id, slug, download or setting, never let a content
  editor's save add, remove or move a layer, add a key or a link target, or set a picture
  outside the media library, and never let them publish what an admin hasn't published before.
- A template never holds a page's address, password or share image, and the header, footer and
  not-found page are in no folder and can't be templates.
- Only publishing (and installing the template) stores a version. Restoring writes the draft
  only, never the live copy or the address, through `pages.update` so it gets the same checks.
  Versions are admin only and never served to visitors. Keep versions out of agent tools until
  agents can publish.
- A preview link's token is never stored, logged, audited or listed: only its sha256. Every
  answer under `/preview/*` and `/api/preview/*` carries `previewHeaders`, and nothing on a
  preview writes data (no events, assignments, goals, consent, overlays or form answers).
  The token opens the draft only, never an admin route.
- A scheduled publish goes through `pages.publish`, never its own writes, and runs as the
  admin who scheduled it, checked when it runs. Claim each due row with `skip locked` inside
  the transaction that publishes, so it runs once however many servers check.
- Every admin page route goes through `requireAdmin`. On-page editing appears only after the
  server answers an admin request; the client role alone is not enough.
- A block name must be in `pageComponentNames` (`packages/contracts/src/pages.ts`), in
  `resolver` (`apps/web/src/features/site/resolver.ts`) and in `blockFiles`
  (`block-files.ts`) unless it loads with every page. Removing a name breaks every saved page
  that uses it, including a section block that now has a preset.
- Text is plain text, never HTML, or inline Markdown when its `format` is `"markdown"`, rendered
  only through `InlineMarkdown`. An Article's `markdown` is Markdown, rendered only through
  `AnswerMarkdown`, which drops raw HTML. Links and images must pass `isSafeUrl`, and the server
  refuses a write with a `javascript:` link or the like in either.
- **Unsafe links** (PRD 97 part B). One check, `unsafeContentLink` in
  `packages/contracts/src/pages.ts`, reads every Article's Markdown and formatted Text in a tree
  the way the page reads it, as stored and as shown (`shownWords`: plan tokens filled in, the
  Article's trimmed), and every write of a page tree calls it, answering 400 with the
  link and what to use instead: a page's create, save and duplicate, saving one as a template,
  starting a translation and saving its words (`save_page_translation` too, with the page's
  format), the agent tools that write a page (`import_page`, `draft_article`, proposals,
  section tests, the overlay tools), overlays and their tests, split tests and experiments (a
  variant from a template included), the site patch (an edited page with such a link is left,
  to fix first), form screens and layouts. Request schemas use `pageContentInputSchema` and
  `checkContentLinks`; writes that don't go through one call `refuseUnsafeLinks` or, for
  rewritten fields, `unsafeFieldLink` (`apps/server/src/modules/pages/links.ts`). The rewrite
  guard (`sameLinks`/`linkTargets`) sees addresses split over a quote's lines, reference
  definitions and autolinks too. A component's tree is a page tree (PRD 78): every save of its
  draft (create, change, restore, publish) refuses a link in the main, with its props'
  defaults, or in any variant (`unsafeComponentLink`). An instance's words are its values and
  overrides, so each of those writes also calls `refuseUnsafeInstanceLinks`
  (`apps/server/src/modules/components/links.ts`): it reads the layers an instance sets words
  or a format on, as the component's layer reads them (`unsafeInstanceLink`), with the
  component's draft (a deleted one's last published copy). A translation's agent save checks
  only the instances its fields touch.
- An HTML embed's code goes only into a sandboxed iframe's `srcdoc`: never `allow-same-origin`
  in `htmlEmbedSandbox`, never `dangerouslySetInnerHTML`, never run on the canvas. Embed
  providers are added to the allowlist in `embeds.ts` with their exact hosts and id shapes, and
  the frame's address is always built from the parsed id. An embed that loads another site's
  code waits for `useConsent().allowed` or its own button, and the server never renders it.
- Styles go through the `style` buckets and `compileStyles`, never inline style props. New style
  properties go in `styleKeys`; new tags in `primitiveTags`. Values must pass
  `isSafeStyleValue`.
- States and scroll effects stay CSS: no per-element script, no scroll listener. Anything that
  moves a layer sits inside `prefers-reduced-motion: no-preference`; scroll effects also inside
  `@supports (animation-timeline: view())`. The canvas never runs states or scroll effects
  except the selected layer's preview.
- Blocks never import their Style panels. Panels are attached in `features/editor/panels.tsx`,
  which only the editors import, so visitors never download them.
- Old saved content must keep rendering: change `upgradeContent` with any change to a
  primitive's props.
- Don't take a first path segment the app routes. Add new app routes to `reservedPaths`.
- Overlays never render on the server and never load on a page whose answer carries none (a
  paywall is the exception: a sealed lock draws it in the page, server-rendered).
  Their frequency is kept only in the visitor's browser storage, never a cookie or a request;
  their events go through `analytics`. A modal or drawer keeps focus inside, closes on Escape
  when set to and gives focus back; a banner never locks scroll. An overlay's settings are
  checked by `overlaySettingsSchema` on every save and its targets on publish; a form's
  `overlay` is kept only when it names a published overlay.
- Members-only content is decided on the server only. Every answer that carries a page's
  content (the page, a variant, an audience's copy, a preview, a translation, search, the
  sitemap readers and llms files) goes through `lockContent` with the visitor
  `createViewers` builds; never send locked blocks and hide them in the browser. A signed-in
  visitor's answer for a page with a lock is `private, no-store` and never kept; `viewing=` is
  read only for admins. Subscription state is only read here (the webhook writes it), access
  changes are audited as `page.access_changed`, and Locked blocks and paywalls stay plain Craft
  nodes. Overlays and paywalls go to every visitor whole, so `pageContentSchema` refuses a
  Locked block in any tree whose root has overlay settings; keep that check. A coded page's
  `<Locked>` ships its children in the bundle: never put secrets in it.
- Free reads are counted on the server only (`readers.meter`), against the account when there is
  one; never trust a count or a reader id from the browser, and never meter a bot, an admin or a
  shared render. The meter is soft (a browser, capped per source): never sell it as a hard
  limit. Lasting signed-out access by email goes only to a reader a signed link bound. A page
  opened on a free read, or by an email, is `private, no-store`. An
  early-access date is compared with the server's clock, and anything that keeps a copy of a
  locked page (the published list, the renderer, site search) must end it at the lift.
  "Free with your email" subscribes through the audience (its consent, double opt-in and limits);
  don't write `subscribers` rows here, and grant a signed-in account only once its address is
  verified.
- The header and footer blocks (`sitePartBlockNames`) live only in `site-header` and
  `site-footer`. The Insert tab doesn't offer them, and public rendering drops any saved into a
  page body (`withoutSitePartBlocks`).
- Installing the template never overwrites. `site:reset` does; never run it against production.
- Plan prices, limits and trials on site pages come from `billing.ts` at render. Template text
  names them with `{plan.…}` tokens and pricing cards with their `plan`; never write the figure
  itself into a page.
- Translations follow the page rules: visitors only get a translation's `published` copy, and
  only for languages the site currently offers. Translation routes go through `requireAdmin`
  and each write has an audit rule. Agents only ever write a translation's draft, at keys the page
  already has, with its link addresses unchanged; never add a server-side model call for it.
- Keep site tokens in `site.css` and admin tokens in `packages/ui/src/tokens.css`. Blocks hold
  content and layout, not data fetching or auth. A block that shows live data (`ChangelogFeed`)
  reads it through its feature's query options, never a fetch of its own.
- The changelog page has no copy of its own: add the entry to `CHANGELOG.md` in the same commit
  as the change.
- While the site isn't live, the server decides who sees what (`siteGate`); the browser only
  shows what the pages API answered. Never put the check in the browser alone, never send a
  closed site's pages with a cache header other than `no-store`, and never add an address to
  the always-open list without a test in `tests/integration/site-status.test.ts`. The mode pages
  run no overlays, tests or audiences. A whole-site preview token is stored only as its sha256.
  Only admins see the real site from their session; anything public that shows the site's
  content (cards, feeds, lists) answers through the gate too.
- Site styles emit nothing for a value the template already has, and every rule they emit is
  `:where(…)` and outside any cascade layer; keep both, or a layer's own size or colour stops
  winning and untouched sites change. A font's file comes from the media library only (the
  schema refuses anything else), and only `fonts.googleapis.com` and `fonts.gstatic.com` are
  ever fetched to copy one. Visitors get `published` styles only; the draft reaches the canvas
  through `DraftSiteStyles` (and the in-place editor and preview links), never the pages API.
  A styles save from the editor always sends `baseUpdatedAt`, so it can't write over another
  admin's draft; anything that moves the draft (a save, a discard, media's Replace everywhere)
  must move `updated_at` forward too.
- A page holds a component's instances by reference, never a copy. Visitors only ever get them
  expanded with the published component (a draft variant shows Default); anything public that
  hands out a page tree goes through `withLiveComponents` or `expandLive`, and only a preview
  uses `expandDrafts`. Build what an instance shows with `resolveInstance` (or
  `instanceLayers`), never a second order.
- A component is only deleted by Detach all and delete, in one transaction with its detaches,
  and audited. Only a publish sets `published`; a restore writes the draft.

## Check it

```sh
pnpm verify
pnpm --filter @repo/server exec tsx --test tests/unit/pages.test.ts
pnpm --filter @repo/server exec tsx --test tests/unit/changelog.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/admin.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/page-passwords.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/page-folder-passwords.test.ts tests/integration/page-templates.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/page-versions.test.ts
pnpm --filter @repo/server exec tsx --test tests/unit/page-versions.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/page-versions.spec.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/page-preview-links.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/paywalls.test.ts
pnpm --filter @repo/server exec tsx --test tests/unit/paywalls.test.ts
pnpm --filter @repo/web exec vitest run tests/ssr-paywalls.test.tsx
pnpm --filter @repo/web test:e2e tests/e2e/paywalls.spec.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/paywall-meter.test.ts
pnpm --filter @repo/server exec tsx --test tests/unit/paywall-meter.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/paywall-lead-ins.spec.ts
pnpm --filter @repo/server exec tsx --test tests/unit/page-preview.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/page-preview-links.spec.ts
pnpm --filter @repo/web test:e2e tests/e2e/page-passwords.spec.ts
pnpm --filter @repo/web test:e2e tests/e2e/page-folders.spec.ts
pnpm --filter @repo/web exec vitest run tests/page-folders.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/admin.spec.ts
pnpm --filter @repo/web test:e2e tests/e2e/site-nav.spec.ts
pnpm --filter @repo/server exec tsx --test tests/unit/site-styles.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/site-styles.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/site-styles.spec.ts
pnpm --filter @repo/server exec tsx --test tests/unit/components.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/components.test.ts
pnpm --filter @repo/web exec vitest run tests/editor-speed.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/components.spec.ts
pnpm --filter @repo/web test:e2e tests/e2e/article.spec.ts
pnpm --filter @repo/web exec vitest run tests/article.test.tsx
pnpm --filter @repo/server exec tsx --test tests/unit/embeds.test.ts
pnpm --filter @repo/web exec vitest run tests/ssr-embeds.test.tsx
pnpm --filter @repo/server exec tsx --test tests/unit/demo-video.test.ts
pnpm --filter @repo/web exec vitest run tests/ssr-video.test.tsx
pnpm --filter @repo/web test:e2e tests/e2e/video.spec.ts
pnpm --filter @repo/server exec tsx --test tests/unit/overlays.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/overlays.test.ts
pnpm --filter @repo/web exec vitest run tests/ssr-overlays.test.tsx
pnpm --filter @repo/web test:e2e tests/e2e/overlays.spec.ts
pnpm --filter @repo/web test:e2e tests/e2e/embeds.spec.ts
pnpm --filter @repo/web exec vitest run tests/ssr-states.test.tsx
pnpm --filter @repo/web test:e2e tests/e2e/states-scroll.spec.ts
pnpm --filter @repo/server exec tsx --test tests/unit/languages.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/translations.test.ts
pnpm --filter @repo/web exec vitest run tests/ssr-languages.test.tsx
pnpm --filter @repo/web test:e2e tests/e2e/languages.spec.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/section-tests.test.ts
pnpm --filter @repo/web exec vitest run tests/section-tests.test.ts
pnpm --filter @repo/server exec tsx --test tests/unit/plan-facts.test.ts
pnpm --filter @repo/web exec vitest run tests/ssr-plan-prices.test.tsx
pnpm --filter @repo/web test:e2e tests/e2e/plan-prices.spec.ts
pnpm --filter @repo/web exec vitest run tests/editor-speed.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/editor-speed.spec.ts
pnpm --filter @repo/server site:reset
```

- Editor speed (PRD 77, part A): `apps/web/tests/editor-speed.test.ts` (copied layers picked,
  checked, given fresh ids and read back from HTML and text; a clipboard from anywhere: `custom`
  kept to a short string name, nothing parsed past 2 MB, its origin read, its media paths made
  full; what a paste reads first; pasted text as one Text layer, blank or too long; the paste
  refusals; paste targets, the last paste's copy counted as an original; locks found walking
  up, names trimmed; what a drag in Layers carries and where it may drop; tidy selections;
  moving among siblings; grouping and ungrouping; the area pick and its edge scroll; zoom steps
  and the wheel; the keys by the letter typed (German, Dvorak, Cyrillic) and their labels on a
  Mac and elsewhere, Ctrl + and Ctrl − included); `apps/server/tests/unit/draft-state.test.ts`
  (a lock or a Layers name leaves nothing to publish, and both save) and `apps/web/tests/e2e/editor-speed.spec.ts` (copy on one page and paste on
  another after a reload, through the system clipboard; text pasted as a Text layer with its
  lines, and "Nothing to paste"; ⌘D on two layers and one undo; an area from the empty canvas
  and Escape; an area drawn to the canvas's side scrolling it; the arrows, Enter and Escape
  walking the layers and ⌥↓ moving one; group and ungroup; rename and lock in Layers; the zoom
  keys and Ctrl-wheel without page zoom; every edge in reach from fit to 400%, fit centring
  and 100% keeping the middle; ⌘K adding a block; `?`; the labels off a Mac in the zoom menu,
  the sheet, quick actions, the layer menu and a tooltip; the canvas's layer menu from the
  keyboard; no shortcut while typing in a field or inline text; several Layers rows dragged as
  one, undone in one step, never into themselves, a locked one left behind; a lock refusing a
  canvas drag of the selection, a drop inside it, a paste, an insert and a duplicate inside it,
  and the settings panel's delete; ⌘V twice making siblings; layers pasted from another site
  with full media addresses and a bad name dropped; Space pressing a focused button and Layers
  row; a right-click in the rename field and inline text keeping the browser's menu; the
  keyboard's layer menu acting on the focused row and handing focus back; a layer loose on the
  page refused a group; desktop; and on a phone the editor loads and edits, and the toolbar's
  Layer button renames a layer, the toolbar still fitting).

- Plan prices: `apps/server/tests/unit/plan-facts.test.ts` (tokens, matching a card by name or
  id, a stored pre-per-seat Team card, a dropped trial line, the template's plan ids and tokens),
  `apps/web/tests/ssr-plan-prices.test.tsx` (the render bundle on `/pricing` and `/`, for the
  template and for a page saved with "$49" and no plan ids, the `Offer` and `FAQPage` JSON-LD,
  and no unfilled token on any template page) and `apps/web/tests/e2e/plan-prices.spec.ts` (the
  same pages in the browser, and the editor's read-only billing fields; desktop and mobile).

- Section tests: `apps/web/tests/section-tests.test.ts` (the fields a test may rewrite, the
  page's sections, the arms `wrapInSplitTest` builds), `apps/server/tests/unit/agent-tools.test.ts`
  (`get_page_text` sections and `propose_section_test` with fake services: the arms, unknown
  keys, moved links, never started, cleaned up when the page can't be saved),
  `tests/integration/section-tests.test.ts` (off by default, the draft and the page's split test,
  Approval queuing then running on approval) and the "Test with an agent" case in
  `apps/web/tests/e2e/experiments.spec.ts` (the prompt, the copy buttons, and the draft landing
  with "Review and start").
- Agents' page edits: `apps/server/tests/unit/page-edits.test.ts` (`wordDiff`, `textAt`, the
  tool), `tests/integration/page-edits.test.ts` (modes, refusals, the draft unchanged until an
  accept, partial accepts, 409 on a stale page) and `apps/web/tests/e2e/page-edits.spec.ts` (the
  diff, a one-field accept, the stale notice and "Accept anyway", the handoff prompt; desktop and
  mobile).

- Page folders: `apps/server/tests/integration/page-folders.test.ts` (moves into folders with
  redirects for published pages only, a swap, an all-or-nothing refusal, bad and missing moves,
  bulk publish, unpublish and delete with one failure, duplicate addresses and what's copied,
  401 without a session) and `apps/web/tests/e2e/page-folders.spec.ts` (the tree and its order,
  closing a folder, Rename folder, shift-click ticks, a failed publish, Move to a new folder,
  bulk delete, Duplicate, New page here; desktop and mobile).
- Embeds and interactive primitives: `apps/server/tests/unit/embeds.test.ts` (the allowlist:
  every accepted link shape and lookalike hosts, http, logins, ports and stray characters
  refused; the player, poster and map addresses, a map's always rebuilt from its `pb` or place;
  the editor's fields; a poster image's `src` checked; titles and labels that aren't text, and
  saves over 20,000 characters or out of range, refused), `apps/web/tests/ssr-embeds.test.tsx`
  (nothing from another site in the HTML, the video's card and "Plays from", the map and HTML
  placeholders with their buttons and links, the named tab list, the accordion's states, no
  lightbox button inside a linked box) and `apps/web/tests/e2e/embeds.spec.ts` (poster then
  player, tabs by keyboard, the accordion, slideshow arrows, dots, loop and a mouse drag past
  half a slide, the lightbox's keys, focus and close; with the banner asking first, the
  placeholders, Cookie settings, "Show map" and "Load content" loading one embed each, a fitted
  embed shrinking, and Accept loading the rest; desktop and 375px; inserting tabs and a video in
  the editor and the refused link).
- Library videos (PRD 89): `apps/server/tests/unit/demo-video.test.ts` (a Video block's `src`,
  `clip` and `auto` shape accepted and anything else refused; `pageVideos` and the VideoObject),
  `apps/web/tests/ssr-video.test.tsx` (the poster, play button and a `<video preload="none">`
  with no sources in the HTML; a clip muted and looping; a missing video left out; VideoObject)
  and `apps/web/tests/e2e/video.spec.ts` (nothing loads off screen; sources and captions near it;
  press to play with controls; a clip playing on screen, pausing off it and staying paused once
  paused; reduced motion waiting on the poster; a doc's `::video`; desktop and mobile, with
  `play()` and `pause()` recorded instead of run). `apps/web/tests/e2e/media.spec.ts` covers the
  inspector: choosing a library video (the picker lists videos only), the canvas showing its
  poster and no `<video>`, setting its captions, As a clip, and back to a link.
- Features and their clips (PRD 91): `apps/web/tests/feature-catalogue.test.ts` (every feature has
  a docs page that plays its clip and a recipe, every recipe is a feature's, every page in a
  feature's `pages` carries its clip, the home page and `/features` carry them all, every feature
  has its anchor, every feature has its own icon, and no internal names or American spellings
  in the copy; and the other way, every `docs/public` page is a feature's or on
  `docsSellingNone`, and every guide, use-case, integration and comparison page is in a
  feature's `pages` or on `pagesSellingNone`),
  `apps/web/tests/e2e/feature-clips.spec.ts` (the three bands name every feature; nothing in
  place of an unpublished clip; a published clip playing in its card and Watch opening it with
  sound, its video started inside the click, the card's clip resting while it's open;
  `/features#webhooks` landing below the header; desktop and mobile),
  `apps/server/tests/unit/demo-video.test.ts` (a clip's ids the same in the browser as when
  published, the clips a page names, a Video block's `demo` key, and a doc's clip that isn't
  published yet left out rather than failing the docs check).
- The site patch: `apps/server/tests/unit/site-patch.test.ts` (fingerprints ignore key order;
  add, current, replace from an older version, new sections in an edited page's draft in the
  template's order (the home bands build, grow, run; /features' clip and groups; pages whose ids
  aren't the template's, or that have none of the sections before them) with fresh ids and the
  owner's words kept, nothing added twice, nothing offered again, a person's restored copy left,
  renamed, deleted and skipped pages left, the reasons, the report, a site the template was
  never installed on getting every page, renamed and skipped ones still left out, a site at an
  older point getting the pages later releases added but not one its template had, an address
  the audit log shows deleted kept out, no point keeping the old rule, every slug and
  fingerprint on record having its point, and an edited home's hero given new words only where
  a release wrote it, once) and
  `apps/server/tests/integration/site-patch.test.ts` (all of it against a database: the old copy
  kept as a version, head code kept, the audit entries and the publish notification's items, a
  redirect, an earlier slug, `--skip` and a scheduled draft test leaving pages alone, a second
  run with nothing to do, then a person's restore and an owner's removed clip both kept; and, on
  throwaway databases it creates and drops, a new empty one getting every page and the answers
  library with a person's own page at a template address kept, then keeping them deleted once the
  owner deletes them all, a site installed with the button whose pages were all deleted
  keeping them deleted, and a site installed at an older point (read from its pages' first
  versions) getting the pages two later releases added, a page its template had and a page at an
  address the audit log shows deleted both kept out, and the page it added staying deleted once
  the owner deletes it, and template point 48 bringing the comparison pages, the footer's
  Compare column and the home hero's new words, drafted into an edited home once);
  `apps/server/tests/unit/status.test.ts` covers the footer's `/status` link (PRD 72): an older
  footer replaced, an edited one given the link after Changelog with the person's edits kept,
  not offered again once offered, not added twice, the last column when there's no Resources
  column, none in a full column, and titles matched whatever the case;
  `tests/integration/admin.test.ts` checks the install records
  `templatePoint`. The throwaway databases need a `TEST_DATABASE_URL` user that can create
  databases; without one that test is skipped.
- States and scroll effects: `apps/server/tests/unit/pages.test.ts` (states, transitions and
  scroll effects accepted, and refused out of range or with unknown keys; the compiled hover,
  focus and press rules, the moves behind reduced motion, the spring's fallback, the canvas and
  preview views, the scroll keyframes, range and overflow clip, parallax), `apps/web/tests/ssr-states.test.tsx`
  (the server's head carries them under the class the browser computes, nothing for a plain
  layer), the `/states` page in `apps/web/tests/e2e/hydration.spec.ts`, and
  `apps/web/tests/e2e/states-scroll.spec.ts` (live: keyboard focus and a mouse show Hover after
  the transition, pressing scales, a touch screen never sticks in Hover, the card waits at its
  start below the fold and arrives as it enters, no sideways overflow; reduced motion keeps the
  colour but no scale or scroll animation; editor: no hover on the canvas, the Hover tab
  previews and saves a fill and duration, Move and Parallax save and play, Pressed inherits
  Hover's fill and its dot resets; desktop and iPhone).
- Overlays (PRD 79, part C): `apps/server/tests/unit/overlays.test.ts` (slugs and addresses,
  links and `overlayNamesIn`, settings defaults and refusals, the content schema, which pages
  show one, frequency caps, exit intent and scroll, starters, overlay goal steps, and
  `carriedOverlays` bringing what a carried overlay links),
  `tests/integration/overlays.test.ts` (admin only, the starters and a twin title, separate
  lists, a refused setting, publish refused for a missing page, a page's answer with targeted
  and linked overlays, no address, the preview, a form's overlay in the webhook, inbox and CSV
  and never for an unpublished overlay, unpublishing, the audit row, the country route),
  `apps/web/tests/ssr-overlays.test.tsx` (nothing of the overlay in the server's HTML, the
  button's `#overlay-` link with `aria-haspopup`) and `apps/web/tests/e2e/overlays.spec.ts`
  (live: a button opens the dialog, focus inside and wrapping, scroll locked, Escape, focus
  back, the form sends its overlay; a timed banner that takes no focus, keeps no cookie and stays
  hidden after a reload under "once per visit"; exit intent on a computer and never on touch;
  admin: the empty list, New overlay's inline error and starters, a delay set, changed and
  refused in the editor, and a page's button linked to the overlay; desktop and iPhone).

- Folder passwords and templates (PRD 80, part H):
  `apps/server/tests/integration/page-folder-passwords.test.ts` (admin only, hashed and audited
  without the password, the lock, sitemap, llms, search and personalisation, the folder cookie
  opening the folder's pages only, a forged cookie, own and deepest password first, rename
  carrying passwords and refusing a partial one, moving out, an emptied folder, duplicates in
  and out of the folder, a "home" folder renamed without the home page),
  `tests/integration/page-templates.test.ts` (admin only, default name and sections, what's kept
  and dropped, a snapshot, new pages from one, rename, the 50 limit, delete),
  `tests/unit/pages.test.ts` (`foldersOver`, `passwordFolderOf`, `pageProtection`,
  `folderPasswordsAfter`, `pageOutline`, `templateNameFor`, the template schemas),
  `tests/unit/experiments.test.ts` (`withoutSplitTests`), `apps/web/tests/page-folders.test.ts`
  (`passwordChanges`, `deleteWarning`) and two cases in
  `apps/web/tests/e2e/page-folders.spec.ts` (a folder password set, shown and removed; save as
  template, start a page from one, rename and delete; desktop and mobile).

- Versions (PRD 81, part A): `apps/server/tests/integration/page-versions.test.ts` (admin only,
  first publish, no version for a no-op republish, summaries, one version's content, another
  page's version refused, a stale restore refused, restore into the draft with the address and
  live copy unchanged and an audit row, publishing it as the next version, a pre-history
  baseline, the header, pruning to 100 and running once a week, deleting with the page),
  `tests/unit/page-versions.test.ts` (the diff: key order, changed, added, removed, hidden,
  renamed, reordered, moved into a container, a new section counted once; field defaults and the
  summary wording) and `apps/web/tests/e2e/page-versions.spec.ts` (the editor's history, a
  version against the draft with its blocks marked and settings listed, against live, restore
  and Undo; Admin → Pages' recent versions, the dialog in the URL and arrow keys; desktop and
  mobile).

- Preview links and scheduling (PRD 81, part B):
  `apps/server/tests/integration/page-preview-links.test.ts` (roles: signed out, member,
  viewer; making a link, the stored hash and the default expiry; opening it signed out with
  the headers and the current draft while the public route stays 404; no token in the list
  or audit; revoke twice, then 410; expired 410 and gone from the list; unknown 404; deleted
  with the page; schedule validation and the list badge; a run publishing once as the
  scheduler with a version and an audit row, nothing on a second run, two runners at once
  publishing once; unpublish; cancel, and cancelling nothing as a 404 with no audit row; a
  demoted scheduler failing without retry, cleared by scheduling again; deleted with the page;
  400 for the header, footer and an overlay; their drafts in the preview; 409 at 20 live links;
  pruning closed links; a banned scheduler failing and a banned maker's link closed until the
  ban ends; a refused publish undone by its savepoint and a case study's 409; one schedule's
  errors not holding up the next, retried then failed after `errorAttempts`; publishing,
  unpublishing and bulk by hand clearing schedules with `schedulesCleared`),
  `tests/unit/page-preview.test.ts` (tokens in addresses, previewable pages, `scheduleProblem`,
  `previewExpiryCopy`, the request log's `/preview/:token`, headers on a 429),
  `tests/unit/seo.test.ts` (no redirect or file answers `/preview/*`) and
  `apps/web/tests/e2e/page-preview-links.spec.ts` (making, copying and revoking a link from
  the editor; the preview with its pill, title, robots meta and no tracking requests or speed
  beacon when the page is hidden; the
  expired, revoked and unknown screens; scheduling from the editor with a refused time, a
  quick time and cancel from the chip; Admin → Pages' failed schedule, Try again and an
  unpublish; a viewer's read-only view; desktop and mobile).
- Comments and presence (PRD 83, part A): `apps/server/tests/integration/page-comments.test.ts`
  (signed out, members and viewers refused, viewers reading; the people list; mention emails to
  admins only, never the author, an edit emailing only who it adds; unread and read; editing and
  deleting only your own; resolve and reopen; every write 403 for viewers; deleting the first
  comment takes the thread; the audit rows; presence merging tabs, editing going to viewing and
  people going stale, the goodbye, no step-up or audit for beats; cascade with the page; email
  not set up logs the skip), `tests/unit/page-comments.test.ts` (mention tokens both ways,
  safe links, the anchor's ranges), `tests/unit/audit.test.ts` (step-up and rules for the new
  routes) and `apps/web/tests/e2e/page-comments.spec.ts` (a pin with a mention from the autocomplete and
  a reply; read, resolve out of the list and reopen; a deep link and a deleted one; presence
  avatars, the soft lock and Edit anyway, the Admin → Pages row; a viewer reading only; desktop
  and mobile).
- Content editors (PRD 83, part B): `apps/server/tests/unit/content-editor.test.ts` (text,
  library picture and list-item changes pass; adding, removing, swapping, moving, hiding,
  renaming, styles, layout, `format`, link targets in fields and in words, absent props, new
  keys, other JSON types, pictures from outside the library, tags, settings and page settings
  are refused, block by block; the publish rules; changes applied onto a newer draft, and only
  where the words are), `tests/integration/content-editor.test.ts` (see
  [Auth and organisations](auth-and-organisations); each review fix has a case that fails
  without it), `apps/web/tests/content-fields.test.ts` (the generated tables match the
  registry, and no path is an id, slug, address or download),
  `apps/web/tests/content-panel.test.ts` (which fields the panel shows),
  `apps/web/tests/content-save.test.ts` (a change that isn't theirs left out and the rest
  saved; canvas text that's a layer's words) and `apps/web/tests/e2e/content-editor.spec.ts`
  (Admin's two sections and the note, a section outside the role, the editor's draft-only
  badge, writing on the canvas saving that text alone, Delete and duplicate doing nothing, an
  address in their words left out with the reason under the top bar and the rest saved, a
  server refusal with Reload, the Content panel and Layers without drag; desktop and a
  375px phone).

- `apps/server/tests/unit/changelog.test.ts`: parsing (days newest first, kinds, run-on bullets,
  "Try it:", PRD tags dropped), the repo's own `CHANGELOG.md`, and the route's caching.
- `apps/server/tests/unit/pages.test.ts`: safe links, the content schema, slugs, reserved
  paths, deep prop checks, every template page, primitive tags, presets, variants, motion and
  effects, the style whitelist and unsafe values, layer count and nesting depth, shared nodes,
  and `compileStyles` output.
- `apps/server/tests/integration/admin.test.ts` (needs `TEST_DATABASE_URL`): slug clashes,
  publish, draft hidden until republish, unsafe links and unknown blocks refused, template
  install (admin only, idempotent), shared parts hidden at their own address.
- `apps/web/tests/e2e/admin.spec.ts`: inline editing with autosave (and its stop and Reload when
  the page changed elsewhere), layers and the style panel,
  building a layout (a stack, a text dropped into it, edited and published), public pages, not-found with `noindex`, the `/p/` redirect, on-page editing, and no
  tools when the server refuses. Stub `/api/admin/pages` and `/api/admin/pages/{id}` for the
  editors and on-page editing. Stub public pages with
  `page.route((url) => url.pathname === "/api/pages", ...)`.
- `apps/server/tests/unit/languages.test.ts`: the text-field walker and `setTextAt`, the link
  guard, hreflang in the head and sitemap, `og:locale`, `<html lang>`, and Checkout's locale with
  a fake Stripe client. `agent-tools.test.ts` covers the two translation tools' shape.
- `apps/server/tests/integration/translations.test.ts` (needs `TEST_DATABASE_URL`): languages
  and translations are admin only, slug and language clashes, create, edit, publish, unpublish
  and delete, the public `/fr/…` answer and its alternates, the sitemap, the redirect clash,
  the agent flow (unknown keys, moved links, a stale `baseUpdatedAt`, draft only, Approval mode)
  and the audit rows.
- `apps/web/tests/ssr-languages.test.tsx`: the real render bundle on `/fr/pricing` gives
  `lang`, canonical, hreflang with x-default and the switcher.
- `apps/web/tests/e2e/languages.spec.ts`: adding a language, translating a page by hand in the
  editor and publishing it, the "Translate with an agent" panel and its copy buttons, a public
  `/fr/` page's `lang` and hreflang, the switcher, the checkout language only from a translated
  page, and no switcher with one language.
- `apps/web/tests/e2e/site-nav.spec.ts`: the template's header opens a mega menu on hover,
  switches menus, closes on Escape and opens from the keyboard on desktop; on phones the
  drawer folds a menu open.
- Coming soon and maintenance mode (PRD 92): `apps/server/tests/unit/site-status.test.ts` (legal
  and system slugs, Retry-After, the input's times, picking and reading times on the site's clock
  across a clock change, the mode page answer and its template fallback, the publish alert's
  sentence, the reserved slugs, who sees the real site, the mode page's share image) and
  `tests/integration/site-status.test.ts` (needs `TEST_DATABASE_URL`: roles, 503 with
  Retry-After and `no-store` at known and unknown addresses, every always-open address answering
  as it does live, legal and Keep open pages, the admin's real site and `?view=visitor`, the
  read-only demo and members as visitors, the preview link's hash, cookie and revoke, a page of
  the site's own at `/coming-soon` left alone, the feeds, share cards and list headers, coming
  soon's 200 at `/`, noindex elsewhere and the sitemap, the waitlist with and without consent,
  the agent tools' roles, the launch with a shifted clock and its audit, and going live);
  `tests/unit/seo.test.ts` (a render that drew another mode isn't kept; closed cards and list
  headers). `apps/web/tests/e2e/site-status.spec.ts`: the confirmation and the admin bar, the
  launch time in another time zone, Go live, a preview link made and revoked, the read-only demo
  seeing coming soon, the warning when the server doesn't render, the coming soon countdown and
  waitlist, and maintenance at pages, docs and tools with no overlay requests.
- Site styles (PRD 77, part B): `apps/server/tests/unit/site-styles.test.ts` (no CSS for the
  template's own styles, Primary's variable, dark mode and the forced schemes, text sizes per
  breakpoint, link styles, fonts from the library only, stored styles over the template's, the
  section props, font sniffing, reading Google's stylesheet and copying a family with Google
  stubbed, colour references read from stored JSON, the version check and save body, and a
  preview link's answer carrying the draft styles) and `tests/integration/site-styles.test.ts`
  (needs `TEST_DATABASE_URL`: admins only, the draft kept off `/api/pages` until published,
  publish, discard, the audit rows, an off-site font refused, a Google family's file landing in
  the library's Fonts folder; a save on an older version refused with 409 and the draft kept, a
  first save racing another, publish keeping the version and discard moving it; a colour's uses
  in page drafts, live pages and components, a deleted component and an unused colour left out;
  and a preview link carrying the draft styles while visitors get none).
  `apps/web/tests/e2e/site-styles.spec.ts`: Primary changed in the Styles tab repaints the
  canvas and publishes, dark mode on the canvas, removing a used colour listing where and
  asking first (an unused one going at once), a save after someone else's refused with Reload
  carrying on from theirs, a section hidden on Phone and shown on Desktop, and the live site
  loading a picked font from `/media/` with no request to Google.
- Formatting on the canvas (PRD 97 part B): `apps/server/tests/unit/rich-text-formats.test.ts`
  (inline Markdown and nothing that makes a block, `sameLinks` with a format, text fields saying
  which are formatted, unsafe links refused however they're written, a page refused for an
  Article's or a formatted Text's link, one tree for the canvas, page and guard),
  `apps/server/tests/integration/rich-text-formats.test.ts` (a page refused, a page saved before
  the check still opening, plain text with the same words saved),
  `apps/web/tests/rich-text-part-b.test.ts` (plain stays plain, escapes, touching emphasis,
  videos, writing checks), `apps/web/tests/live-markdown.test.tsx` (glossary terms linked at
  their first mention across sections, and the page's cap), `apps/web/tests/ssr-rich-text.test.tsx`
  (a formatted Text and an Article's video in the server render; plain text as typed; unsafe
  links as words) and `apps/web/tests/e2e/canvas-text.spec.ts` (a Text made bold from the
  keyboard with no layout shift, Alt+F10, Escape back and the saved props; the textbox's name;
  an article typed in place with one undo step per pause; Backspace and Delete on the article's
  menu and Done leaving the block; a bio with no menu over its selection, Alt+F10 to its
  toolbar; desktop and mobile), and `apps/server/tests/integration/unsafe-links.test.ts` (every
  write of a page tree refusing an unsafe link, a translation taking the page's format, and a
  short field's format change checked).
- Reusable components (PRD 78, part A): `apps/server/tests/unit/components.test.ts` (the
  override order, Default, draft variants kept off live pages, orphaned overrides dropped and
  reported, overrides that would break a page refused, null and prototype paths, expanding a
  page's instances, detach's fresh ids, the instance block and the main's checks, a layer made
  a component with its ids, a variant's canvas edits saved as overrides, tidying, the published
  copy, the props a layer offers, and an agent's instance) and
  `tests/integration/components.test.ts` (needs `TEST_DATABASE_URL`: visitors 401 and members
  403, create, an instance by reference, nothing live before a publish, the draft not leaking,
  a draft variant showing Default live, publishing with the page and its audit rows, usage,
  the agent tools, versions and restore, presence, a preview showing the draft, and Detach all
  and delete with its audit). `tests/integration/component-safety.test.ts` covers a stale
  editor after a delete, old versions, schedules, split tests, audiences and templates, undo,
  translated instances, and links the site refuses in a component's main, its variants and an
  instance's values and overrides. `apps/web/tests/editor-speed.test.ts` covers copying instances
  with their plain copy. `apps/web/tests/e2e/components.spec.ts`: a selection made a component,
  a variant added, an instance's prop set, and the live page changing only after the publish;
  an instance saved without a variant showing Default.
- States, Swap component and usage (PRD 78, part B1): in
  `apps/server/tests/unit/components.test.ts`, a group's selectors (mouse, keyboard, press, and
  an odd name ignored), group names checked on a page, a whole instance grouped and a stale
  group stripped by layer, layers made a component starting whole or by layer (and a site
  block's never whole), a swap keeping the variant by name, fitting values and existing layers'
  overrides, and a page's instances in order up to the limit; `instancesAt` in
  `tests/integration/components.test.ts`; in `apps/web/tests/e2e/components.spec.ts`, a whole
  component's words changing colour when its padding is hovered on the live page, the usage
  view's rows, filter and Show, a swap keeping the value and the variant by name with Undo, and
  the canvas's Hover switch previewing every layer.
- Components inside components (PRD 78, part B2): in `apps/server/tests/unit/components.test.ts`,
  a main that's an instance refused and an instance inside allowed, nested expansion's ids, a
  cycle and a chain past the limit left out, the layer cap, a `component` override refused, an
  instance layer offering only Visible, holders and nested sets, and `nestingIssue`'s messages;
  `tests/integration/component-nesting.test.ts` (made and listed inside, itself, a holder and a
  main instance refused, a published copy's edge counting, five deep and no more, a variant's
  swap ignored, a page published with only the outer component, the nested one drawn once
  published, and delete detaching it inside the holder's draft and published copy with the live
  page unchanged); in `apps/web/tests/e2e/components.spec.ts`, the nested card on the live page
  and the page's canvas, the card's own Insert leaving out itself and its holder, and a badge
  placed inside it.
- Sample components (PRD 78, parts A2 and B3): `apps/server/tests/unit/sample-components.test.ts` (the
  definitions valid and published whole under sample ids, the about page's cards their
  instances, every page's stock Let's talk and plain hero instances only with `sampleSections`,
  every page expanded the plain sections' layers, what `withSampleSections` leaves plain, a
  deleted one's instances drawn as layers, the report lines with same-reason clauses grouped,
  and `componentDrops` passing additions and naming each drop); in
  `tests/unit/site-patch.test.ts`, about with any set of its four samples
  is up to date, each set and each sample's fingerprint is on record, and a newer template
  replaces any of them. `tests/integration/sample-components.test.ts` runs the real writes on
  new databases: the patch adds them, audited in the transaction, and a second run does
  nothing; an unsaved, unaudited draft and an agent's draft variant are kept; a published change
  is kept and the next release's about draws that sample's cards as layers; pricing's Let's talk
  and hero are instances drawn whole for visitors; a delete through the route (Let's talk's
  across every page at once, pricing unchanged) and a purge stay deleted for the patch and Install; Install adds them as the admin,
  and the read-only viewer reads but can't change them; only an older copy on record is brought
  up, with the admin's entry, keeping the notes pinned on it (PRD 111), and not once the admin
  publishes that copy back; an older copy used on the site's own page, its translation and a
  saved page template is kept when the template's drops a variant, and brought up with those
  places named when it only adds one, whether about is up to date or replaced; no room, a name taken
  mid-run and `--skip sample-components` (the script itself) each leave samples out with about
  still whole; `site:reset` and `demos:stage` (the scripts) build about from them, and an admin
  on the demo can pin notes on both; and a server that read the components before the patch
  still draws the new about's cards, reads them once for two dangling ids met in turn, and once
  (not per visitor) for an about replaced with an updated sample. `tests/integration/admin.test.ts` checks Install leaves
  all four current and `/about` drawing them on the shared database;
  `apps/web/tests/e2e/sample-components.spec.ts` (the read-only demo viewer sees about's hero and
  Let's talk drawn from them, all four in Insert → Components with thumbnails, and opens one,
  writing nothing).
- By hand: install the template, edit a heading on `/`, publish, and reload signed out. In the
  editor, switch to Phone, change a stack's direction, and check Desktop is unchanged.
