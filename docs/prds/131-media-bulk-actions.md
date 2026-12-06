# PRD 131: Bulk actions in the media library, safe for what's in use

## Goal

The user, 2026-12-06: "We'll want to be able to bulk edit from somewhere like the images because
sometimes you just want to … delete them all, but then they might be used elsewhere. There are
lots to think about there."

Admin → Media handles one file at a time. Each file already knows where it's used (**Used on**,
`usages()` in `modules/media/service.ts`), and deleting one in use is refused with 409
`MEDIA_IN_USE` naming the places. Clearing out a library is still file by file.

## Locked decisions

- **A bulk delete moves files to a bin. It removes nothing.** (2026-12-06, after three reviews
  each found another way for a file in use to be deleted.) A binned file's row and stored files
  stay, and it's still served at every address it had, so a use the search missed keeps
  working. With a bin, a miss costs nothing.
- **Usage still decides what goes to the bin.** Files in use stay in the library. So do files
  uploaded in the last 24 hours, which may be on a page nobody has saved yet. No "delete
  anyway".
- **Say what was kept, and why.** The result lists each kept file with the places it's used,
  each linking to its editor, or that it was uploaded in the last day.
- **Checked on the server, at the time.** The list a browser sent may be stale; the server reads
  usage itself before binning, and again once the files are in the bin.
- **Thirty days, then a purge that checks again.** A job removes files binned over 30 days ago,
  one at a time through the single delete, which reads usage first. A file found in use is put
  back in the library instead, and that's logged and audited.
- **The single Delete in a file's details is unchanged**: immediate, and refused while the file
  is in use.
- **Every place a file can be kept is listed.** A test reads the schema and fails for a column
  that is neither searched nor listed as not searched, with why.

### Part A: select, filter, bin the unused, restore

- Tiles take ⌘/Ctrl-click and ⇧-click, "Select all" selects what the filter shows, and a bar
  says how many are selected with Delete, Move to folder and Clear.
- A **Used** filter: Any use, In use, Unused. Unused is computed on the server.
- Bulk delete asks once ("Move 14 files to the bin? 3 are in use and will be kept"), then
  reports what went to the bin and what was kept, with why.
- A **Bin** view: the binned files, the day each is removed, **Restore** for one or many, and
  what each is used on, if anything. Restoring a file brings back the companions binned with it.
  No "empty the bin now".
- The editor's picker shows the same In use mark, and never shows a binned file.

### Part B: replace everywhere, empty the bin, and the polish

- **Replace everywhere**, from a used file's details: another library file of the same kind
  takes its place in one step, after a preview of every place that will change, the places to
  change by hand and anything that refuses it.
  - The preview is the write itself, run and undone, so what it says will change is what
    changes.
  - Written: in every searched source not listed below, each address of the file
    (`/media/<id>/original.<ext>`, `/media/<id>/<width>.webp`, `media:<id>`) and its place in
    a bucket (`<id>/<revision>/<file>`), in every text and JSON column of the rows that name
    it, pages' drafts and published copies together; and videos' companion links, by id. A
    size keeps its width where the other file has sizes.
  - A place that changes only in part is in both lists.
  - Listed for the admin to change by hand, each with its link: a file kept by id outside the
    library (an episode's audio, the podcast's artwork, a profile photo), a demo clip named
    by its key, the docs, community posts and drafts, members' profiles, orders' items and a
    newsletter being sent.
  - Refused while an agent's page edit, tool call or revision of an answer or term that names
    the file waits for review; for a private file or one in the bin as the replacement; and
    for another kind.
- **Empty the bin**: everything in the bin removed now, each file through the purge's own
  usage check; a file in use goes back to the library.
- Escape clears the selection and ⌘/Ctrl+A selects what the filters show; the report after a
  delete stays readable for one file and for hundreds; the bin and the Unused filter have
  their own empty states.

### Part D: what part B left open

Decided by the lead, 2026-12-06 ("we need autopilot and to fix all of it"):

- **A replace counts as a save.** Every row Replace everywhere writes gets a new `updated_at`,
  so an editor that had it open is refused its save (409) and reloads, rather than saving the
  first file back. Where the row has a published copy and had no unpublished changes, its
  `published_at` moves with it in the same statement, so nothing is flagged that wasn't. A row
  that already had unpublished changes keeps them.
- **History isn't rewritten; replacements are remembered.** Each replace is recorded, and a
  version restored later is taken through the replacements made since it was published,
  following chains and stopping on cycles, only towards files that still exist. A binned file
  the restored content uses comes back with its companions. A file that's gone doesn't stop
  the restore: the answer says which.
- **A bucket address keeps its width** when the other file has that size, else the nearest it
  has.
- **The preview says why it gave up**: a save in the way, or its own time.

## Acceptance criteria (part D)

- WHEN a file is replaced everywhere, the system SHALL refuse (409) the next save from any
  editor that loaded a rewritten page, answer, term, translation or component before it.
- WHEN a rewritten row's published copy matched its draft, the system SHALL NOT report
  unpublished changes for it afterwards.
- WHEN a version from before a replace is restored, the system SHALL put in the draft the
  file its file's uses ended up on, through every replacement since, and SHALL leave the
  version itself as it was.
- WHEN the restored content uses a binned file, the system SHALL return it to the library;
  WHEN it uses a file that no longer exists, the restore SHALL succeed and name it.
- WHEN a bucket address of one width is rewritten, the system SHALL write that width if the
  other file has it, and otherwise the size that answers for it.
- WHEN the preview meets a row being saved, or runs out of time, the system SHALL answer 409
  with a message for that case, and change nothing.

## Acceptance criteria (part B)

- WHEN an admin replaces a file everywhere with another of the same kind, the system SHALL
  show the other file in every rewritable place, in one transaction, and SHALL answer the
  places that still use the first.
- WHEN an agent's edit or call that names the file is waiting for review, the system SHALL
  refuse the replace and change nothing.
- WHEN the bin is emptied, the system SHALL remove each binned file nothing uses and put back
  in the library each one something does.
- WHEN a non-admin calls either route, the system SHALL answer 403.

## Acceptance criteria (part A)

- WHEN several files are selected and Delete is confirmed, the system SHALL move to the bin
  those nothing uses that are over a day old, keep the rest, and list each kept file with why.
- WHEN a file becomes used between the selection and the delete, the system SHALL keep it in
  the library.
- WHILE a file is in the bin, the system SHALL serve it at every address it had (`/media/…`,
  its sizes, and as a video's poster, captions or other format), and SHALL leave it out of the
  library, the pickers, the Unused filter and the agent tools' listings.
- WHEN a binned file is restored, the system SHALL put it and its binned companions back in
  the library.
- WHEN a file has been in the bin 30 days, the purge SHALL remove it if nothing uses it, and
  SHALL put it back in the library, and log and audit that, if something does.
- WHEN the Unused filter is on, the list SHALL hold only files with no use, across pages.
- WHEN a non-admin calls the bulk, bin or restore routes, the system SHALL answer 403.

## Tasks

Written in full when reached.

## Implementation Notes

### Part A (branch `autopilot/131-media-bulk`, migration `0139_media-bin`)

- Migration `0139_media-bin`: `media_assets.deleted_at` (the bin), `media_removals` (stored
  files waiting to be removed after a hard delete) and an index on `member_profiles.avatar_id`.
- Routes: `GET /api/admin/media?used=used|unused`, `?binned=true` (the bin),
  `GET /api/admin/media/ids` (Select all, up to 2,000 ids with `inUse`),
  `POST /api/admin/media/bulk/delete` (to the bin), `/bulk/delete/check`, `/bulk/restore` and
  `/bulk/move` (2,000 ids a request, so a selection is decided as a whole). Details in
  `docs/handbook/37-media.md`, "Every place, in one list" to "The bin".
- Found while building: `usages()` didn't search courses, the community, the glossary,
  newsletter posts' covers and words, welcome emails, automations, email templates, redirects,
  saved page templates, topics, orders or members' profile photos, and never counted a demo
  clip named by its key. Every column of text or JSON is now in a searched table
  (`usage-sources.ts`) or listed there as not searched, with why, and a test reads the schema
  and fails for one in neither. The single delete refuses those files too.
- Usage isn't a column. An index reads every source once (one query per table, four at a time)
  and is kept for 15 seconds for lists, marks and the Unused filter; a bulk delete reads its
  own, and the single delete reads only what could name its file.
- Three reviews (2026-12-06) each found another way a hard delete could take a file in use,
  which is why the bulk path now bins. What the bin made unnecessary was taken out: the read
  after commit with its row restore, and queuing a bulk delete's stored files.
- The purge runs hourly on the jobs runner (`media.purge-bin` in Admin → Developers), 100 files
  a run with a five-minute budget, in production only. A binned video holds its companions:
  they wait for it, and come back with it if it's found in use. A binned file can't be deleted
  one at a time (409) or moved.
- The editor's picker shows the In use mark (it shares `Tile`). The Insert tab's own tiles are
  the template's art, which isn't in the library; its **Library…** opens the picker.
- The list view has tick boxes with ⇧-click; ⌘/Ctrl-click is on tiles only.
- Open: the new Used on entries for the community and profiles link to the area, not the row.
  Page history, sent emails, messages and comments aren't searched (see `unsearched`); a file
  only they name goes to the bin and, 30 days on, for good.

### Part B (branch `autopilot/131b-media-polish`, on part A's head, no migration)

- Routes: `GET` and `POST /api/admin/media/{id}/uses/replace` (the plan, and the replace),
  `POST /api/admin/media/bin/empty` (100 files a request; the browser asks until none are
  left). Audited as `media.uses_replaced` and `media.bin_emptied`.
- Replace everywhere works on the same list of sources as usage (`usage-sources.ts`): a source
  is rewritten unless it's marked `manual` (listed for the admin) or `blocks` (an agent's
  pending change, which refuses the replace). The rewrite is a `regexp_replace` over every
  text and JSON column of the rows naming the file, so a column added to a source is covered.
- A page's published copy is rewritten in place, with its draft. No version is added to the
  page's history, as with Replace file. The admin write clears the rendered site as any does.
- The nits left open after part A's reviews were already in part A as merged: binning holds
  no transaction across an index read, `usagesFrom` and each source's queries are bounded,
  a kept reading's fallback place isn't re-read on every list, and the single delete reads
  only what could name its file and never fails after the row has gone.
- The In use mark is on library tiles and in the picker (they share `Tile`), with where on
  hover; a file's details list the places. The Insert tab's own tiles are template art.
- From the fifth review: two videos that are each other's other format are purged or restored
  as one (each used to hold the other in the bin for ever); the purge stops only when usage
  can't be read at all, and otherwise skips a file it can't handle and reports it; the single
  delete's message for a file that goes with a binned video says so.
- From the review of part B: the preview used to sort places by source while the write was a
  pattern, so the two could disagree ("Replace in 3 places", then 0). The preview now runs the
  write and rolls it back. The write takes real file names only (a sentence's full stop is
  left alone), rewrites bucket addresses, and follows the other-format rule for companions.
  An agent's revision of an answer or term blocks it. `updated_at` is left alone on tables
  with a published date, which was flagging translations as having unpublished changes. A
  private file is refused as the replacement. The plan is admin-only. The kept usage reading
  is dropped after a replace, a delete, a restore and Empty the bin. Empty the bin reports
  what it couldn't remove and stops after about 20 seconds a request.
- Follow-ups (branch `autopilot/131c-media-followups`, on part B's head, no migration):
  - Usage read inside a transaction goes one query at a time. It used to send them together
    on the transaction's one connection, which pg has deprecated and which leaves queries
    running after one fails.
  - A usage reading under way when a write drops the kept one is no longer kept when it
    lands: it began before the change.
  - Empty the bin says a file that keeps failing once, not once a request; the time budget
    has a test.
  - Replace writes only the rows holding a form it rewrites, and sets `updated_by` on those
    wherever the table has it.
  - A size keeps its width when the other file has sizes. A bucket address matches the two
    real file names only, and moves only to a file that has a bucket address (not an SVG or
    a PDF, which are served through `/media`); otherwise it's left and listed.
  - A place that changes in part is in both lists under its own name, and the button is
    there whenever anything changes.
  - The preview gives up after two seconds rather than queue behind a save (409).
  - A file only in a page's own head code is named for the page ("About: custom code") with
    its editor's link, in Used on, the Replace preview and Empty the bin. It used to read
    "A page" and link to the pages list.
  - Checked, nothing to change: the rendered pages and the components kept in memory are
    cleared by the admin-write middleware, as after any save. The stale-save checks compare
    `updated_at`, which a replace leaves alone on published tables, so they don't trip: a
    translation still reads as matching its original, and an editor with the page open is
    told by the dialog to reload. An agent's waiting change refuses the replace outright.
- Open: a demo clip named by key and an episode's audio are for the admin to change. Page
  history, the open editor, bucket widths and the preview's timeouts were closed in part D.

### Production (2026-12-06)

- Part A live in ce1d8c1f (#262, migration 0139) at 17:25Z, part B in 2fade29f (#263) at 18:58Z,
  part C in 32148c6d (#265) at 19:16Z. After each: migrations up to date in the server's log, a
  media file still served, the new routes answering 401 signed out, the changelog showing the
  entry. Not clicked through signed in on production; the demo account is a viewer.
- By hand on a local build with eight uploaded files: Unused → Select all → Delete kept the two
  uploaded that day and binned five, a binned file was still served, the library hid them, and
  Restore brought them back; Replace everywhere previewed one place, rewrote it, and the first
  file became deletable; with one binned file in use and one not, Empty the bin removed the
  unused one (404 afterwards) and restored the used one; a Replace preview left the page byte
  for byte as it was.
- Eight independent reviews across the three parts. The first three each found another way a
  hard delete could remove a file in use, which is why the bulk delete became a bin.
- Open then, closed in part D below: an answer open elsewhere saving the old address back
  after a replace, the lock-timeout path untested, bucket-form addresses becoming the largest
  size, page history not rewritten.

### Part D (branch `autopilot/131d-media-open-items`, migration `0140_media-replacements`)

Not merged or deployed by this branch; the lead reviews it.

- **A written row counts as saved.** `stamps()` in `modules/media/service.ts` sets `updated_at`
  on every row Replace everywhere writes, and `updated_by` where the table has it. Each source
  with both dates says what its published date is (`published` in `usage-sources.ts`); a guard
  test fails for one that doesn't. Source by source, by the rule its own save path implies:

  | Source | Its editor's stale-save check | `updated_at` | `published_at` |
  | --- | --- | --- | --- |
  | Pages (header, footer, overlays) | `baseUpdatedAt`, 409 | moves | a published copy: moves with it when in step |
  | Page translations | `baseUpdatedAt`, 409 | moves | as pages |
  | Answers | `baseUpdatedAt`, 409, on save and on publish | moves | first published: stays |
  | Answer translations | `baseUpdatedAt`, 409 | moves | a published copy, flagged by the dates alone: moves when in step |
  | Glossary terms | `baseUpdatedAt`, 409 | moves | first published: stays |
  | Glossary term translations | `baseUpdatedAt`, 409 | moves | as answer translations |
  | Reusable components | `baseUpdatedAt`, 409 | moves | a published copy (compared by content): moves when in step |
  | Courses | `baseUpdatedAt`, 409, on the course and its outline | moves | first published: stays |
  | Course modules and lessons | saved with their course | none of their own; their course's moves (`parent`) | |
  | Course translations | `baseUpdatedAt`, 409 | moves | a published copy: moves when in step |
  | Newsletter posts | `baseUpdatedAt`, 409 | moves | first published: stays |
  | Newsletter post translations | `baseUpdatedAt`, 409 | moves | a published copy: moves when in step |
  | Store products | `baseUpdatedAt`, 409 | moves | first on sale: stays |
  | Product variants | saved with their product | moves, and their product's (`parent`) | |
  | Store categories | `baseUpdatedAt`, 409 | moves (it did before) | |
  | Forms | `updatedAt` sent with the save, 409 | moves | a published copy (compared by content): moves when in step |
  | Automations | only when an agent sends `baseUpdatedAt`; the admin's editor sends none | moves (it did before) | |
  | Site styles | none (compared by content when shown) | moves | a published copy: moves when in step |
  | Community events | none | moves | first published: stays |
  | Test variants, tests, site settings, downloads, authors, course words, community spaces, event series and settings, newsletter recommendations, welcome emails, referral rewards and settings, form destinations, saved page templates, site files, redirects, status incidents, affiliates' links and groups | none | moves (it did before) | no such column |
  | Audiences' content, email templates, topics, status incidents' updates | none | no such column | |

  Email templates keep every save as a row, and every row is rewritten, so loading an older
  one into the editor shows the other file with no more to do.
- Two waiting changes that don't name the file stay ready, because the date they were read
  against moves with the row: an agent's page edit and an agent's revision of an answer or a
  term. One that names the file still refuses the replace. Without this, moving the dates
  would have made every such change stale.
- A translation marked as matching its original still matches: that's compared by the words,
  and its kept copy of the original is rewritten too. Tested for answers and glossary terms,
  with a translation that had unpublished changes keeping them.
- **Replacements are remembered.** `media_replacements` (`from_id`, `to_id`, `created_at`,
  `created_by`, an index on `from_id`, and an `id`), written in the replace's transaction; a
  preview's is rolled back. The ids are not foreign keys: the first file is usually deleted
  next, and the record has to outlive it. It's listed under `unsearched` (it keeps neither
  file in the library), and the guard test checks that.
- **A restored version goes through them.** `restoredWith()` follows each file the content
  names through the replacements made after the version was published, oldest first, each
  step later than the last (so a chain can't loop; 25 steps at most), and rewrites towards
  the file it ends at if that file still exists. A replacement from before the version isn't
  applied: a file put back afterwards was put there on purpose. Every file is rewritten at
  once, so two files that exchange ends aren't confused. Version restores that bring back
  content holding addresses, and what was done:
  - pages (with the header, footer and overlays, which are pages): done, in
    `modules/pages/versions.ts`;
  - reusable components: done, in `modules/components/service.ts`;
  - answers, glossary terms, translations of any kind, newsletter posts and courses: no
    versions to restore;
  - email templates: every version is rewritten by the replace itself (above);
  - community posts' edit history: a member's own words, which a replace never rewrites.
- The restore's answer has `media`: `replaced`, `unbinned` and `missing`. The browser shows a
  notice after the restore: a warning with the addresses when files are missing, otherwise a
  line about the ones replaced or brought back. The audit entry has the counts.
- **One rewrite.** The patterns moved to `modules/media/rewrite.ts` (`mediaRewrite`). Postgres
  applies them to rows and `rewriteText` applies the same list to a restored version; a test
  runs both on the same text. A bucket address keeps its width through `numberRange`, a
  pattern per size for the widths it answers, by the rule `/media` already serves with
  (`answeringWidth`: the widest size that isn't wider, else the smallest).
- **The preview's two ways of giving up** have their own messages (55P03 and 57014), both
  tested against a row held `FOR UPDATE` by another connection: through the API with the
  real two seconds, and on the service with the statement's time shorter than the lock's.
- **Places.** A page's own head code is now a place of its own (`<page id>:code`) rather than
  sharing the page's, which is what let a page's translation mark "About: custom code" as
  changed. Rows are matched to places by `type:id` (`places` in `usage-sources.ts`), so an
  answer's translation or a test's variant that changes in part is listed as itself. A file
  in both a page's pictures and its head code now shows both under Used on.
- From the review of the pull request (#268), same branch:
  - **The record's date.** A replacement used to be dated when the replace began. A version
    published while the replace waited for that page's row held the first file and was dated
    after it, so restoring it skipped the replacement. The row is now dated when it's
    written, after the replace's other writes.
  - **Deleted components.** A deleted component's kept copy is what an old page version's
    instance of it becomes on restore, and a replace left it alone. It's rewritten now
    (`rewrites: "all"`; it isn't listed as a place, since it's no place a file shows), and a
    restore reads the binned and missing files from the draft as saved, after those layers
    are in it.
  - **The dialog** promised a refused save for everything. It now names what has a check
    (pages, components, forms, answers, glossary terms, courses, newsletter posts, products
    and categories, and their translations) and says to reload any other admin tab. The
    handbook and the public doc say the same. Automations came off the list: only an
    agent's save sends a base.
  - **A restore is one transaction**, the save's own, for pages (through `inside` on
    `pages.update`) and components: wait for a replace under way, read the replacements,
    save, read the bin and the missing files from what was saved, bring the binned files
    back. Chosen over catching a failed `unbin` after the save: the files come back with the
    draft or not at all, and a component's restore, which has no base date to be refused
    by, can't save the first file under a replace. The wait is an advisory lock the replace
    holds alone and restores share, taken before any row by both.
  - **Lock order.** A row saved with another has that row locked first (a product before
    its variants, as the product's own save takes them). A deadlock with a save (40P01)
    answers the same 409 as a save in the preview's way, in the preview and the replace.
  - **An agent's revision** is re-dated on the revision as the write leaves it, in one
    expression with the rewrite of its addresses. No test can fail on the old form: a
    revision that names the file refuses the replace before any row is written, so the
    rewrite of that column never changes anything today. It matters only if that refusal
    is ever relaxed.
  - **Before a restore**, the history's list of changes says when the version names a file
    replaced since ("1 file here was replaced since; restoring keeps the replacement"): the
    preview shows the file as it was and lists it as a difference. `replacedSince` on the
    version's answer.
  - The library's lists are read again in the browser when a restore brings a file back.
- Open:
  - Sources with no stale-save check of their own (the table's "none" rows) get the new date
    but have nothing to refuse a save with: the site's settings and styles, a test's variant,
    an audience's content, an author, a community event or an email template open in
    another tab can still save the first file back. The dialog says to reload those tabs.
    Giving those editors a check is their own work, not the media library's.
  - An agent's tool call waiting for approval that carries the base date of a row the
    replace wrote (an automation's, a newsletter post's, an overlay's) is refused with 409
    when it's approved, since the row counts as saved since the agent read it. One that
    names the file refuses the replace instead; one that doesn't is stale for no change of
    its own. The agent reads the row again and proposes again.
  - Two replaces of the same file within one millisecond aren't followed as a chain (each
    step must be later than the last). The restore then stops at the first.
  - `media_replacements` is never pruned. It grows by a row a replace.
  - From a second review, of the fixes (12e626ee): the replace's own row writes aren't
    locked in id order, only the parents, so a publish or a component delete or restore can
    still meet it in a deadlock. Whichever request Postgres undoes now says to try again
    (the replace 409, any other request 503 `TRY_AGAIN`), where the other side used to
    answer a 500. Left open: a variant saved between the parent lock and the row write has
    its product stamped unlocked; a baseline version is dated by the page's last publish,
    not by when its copy was taken; a file purged between a restore reading the bin and
    bringing it back is reported as neither back nor missing; the version detail's
    `replacedSince` does a restore's whole read for a count; the replacement's date and a
    version's are the server's clock, not the database's (two API instances with skewed
    clocks could misorder them); the wait for a replace under way has no timeout.
  - A demo clip named by key and an episode's audio are still for the admin to change, and
    Used on's entries for the community and profiles still link to the area, not the row.
  - The lead clicked Replace then restore through by hand on f3991173. The fixes from the
    review were checked against a database and with the API stubbed (Playwright), not by
    hand.
