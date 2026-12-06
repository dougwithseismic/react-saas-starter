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
- Open: page history isn't rewritten, so restoring an old version can bring the first file's
  address back. A demo clip named by key and an episode's audio are for the admin to change.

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
- Still open: the row under UX in the backlog (an answer open elsewhere saving the old address
  back after a replace, the lock-timeout path untested, bucket-form addresses becoming the
  largest size, page history not rewritten).
