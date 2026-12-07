# PRD 83: Comments, presence and a content-editor role

## Goal

Framer teams leave comments on the canvas, see who's in the project, and give content editors a
role that can change copy and CMS items but not the design.

## Locked decisions

- Pinned comments on the canvas and on CMS items, threads, @mentions (email via the adapter),
  resolve; presence avatars in the editor top bar; a soft lock when two people edit the same page.
- A `content-editor` platform role: edit text, images and CMS items, publish if allowed; no
  layout, styles, code or settings. Checked on the server.

## Parts

Split 2026-11-30 so each ships on its own:

- **Part A: comments, mentions, presence and a soft lock** in the page editor. Pins on the
  canvas with threads, @mentions that email the admin mentioned, avatars of who else has the
  page open, and a calm banner when someone else is editing it.
- **Part B: a content-editor role.** Edit text, images and CMS items, publish if allowed; no
  layout, styles, code or settings, checked on the server. Comments on CMS items wait for the
  CMS (PRD 76).

### Part A, locked

- Comments belong to a page's own draft in the full editor: not a translation, an experiment's
  variant or the on-page editor. Deleting a page deletes its comments, reads and presence
  (cascade).
- **Comment mode** is a tool in the canvas toolbar beside Select, and the C key; Escape leaves
  it. In it, a click on the canvas drops a pin instead of selecting, dragging or editing, and the
  right panel lists the page's comments. A pin is anchored to the Craft node under the click,
  its x and y as fractions of that node's box, and the breakpoint it was made at (Desktop,
  Tablet or Phone); its position in the page frame at that width is kept too. A pin shows at its
  own breakpoint; one whose node is gone sits at that kept position, marked "on a removed
  block". Pins of open threads also show, smaller, outside comment mode; none in Preview.
- **Threads**: a first comment and replies, newest activity first in the panel. Authors edit and
  delete their own (deleting the first comment deletes the thread, after a confirm). Any admin
  resolves and reopens; resolved threads are hidden unless "Show resolved" is on. Each person has
  their own unread state per thread (a dot on the pin and in the panel), cleared by opening it or
  replying in it.
- **Text**: plain text up to 2,000 characters, line breaks kept, web addresses turned into links
  (`isSafeUrl`), and @mentions of admins picked from an autocomplete. A mention is stored as
  `<@userId>` and shown with the person's current name; no rich text, never HTML.
- **Mentions**: when a comment is posted, or edited to add a mention, each newly mentioned admin
  who isn't banned gets one email through the existing adapter (Loops' notice template), with
  who wrote it, the page, the comment's text and a link that opens the editor at that thread
  (`/admin/pages/{id}/edit?comment={threadId}`). Never the author; mentions of anyone who isn't
  an admin, or is banned, are kept as text and send nothing. With email not set up, the send is
  skipped and the reason logged. Sending happens after the response, so Loops never slows a post.
- **The open thread is in the URL** (`?comment=<threadId>`), so the email's link, a shared link
  and Back all open it: the canvas switches to the pin's breakpoint, scrolls it into view and
  selects its block.
- **Presence** is a heartbeat, not a socket: the editor posts every 20 seconds while the tab is
  visible (and at once when its first edit starts), with a random id per tab and whether the
  person is editing (an unsaved change, or a change in the last minute). Someone is shown while
  their last beat is under 60 seconds old, as "editing" when a beat said so in the last minute,
  else "viewing". Leaving the editor sends a goodbye (`keepalive`), so avatars go at once. Rows
  are in `page_presence`, so it works across servers; beats are not audited, need no passkey
  step-up and don't clear the rendered-page cache. Admin → Pages shows a small avatar on rows
  someone has open.
- **Soft lock**: when another admin is editing the page and this person has no edits of their own
  in the last minute, the editor opens in view mode (the canvas can't be changed, panels hidden;
  comments and breakpoints still work) under a calm banner, "Grace is editing this page — your
  changes may clash", with Edit anyway. View mode loads their newer draft as it's saved, and
  ends by itself when they stop. Someone already editing when another starts gets the same
  banner with a dismiss instead, and keeps editing. Edit anyway loads the latest draft first;
  `baseUpdatedAt` stays the hard guard.
- **Permissions**: admins read and write comments; viewers read comments and see presence and
  write nothing (every write is refused with 403 on the server, heartbeats and reads included, so
  viewers neither appear in presence nor keep unread state). Comment writes are audited:
  `page.comment_added`, `page.comment_replied`, `page.comment_edited`, `page.comment_deleted`,
  `page.comment_resolved`, `page.comment_reopened`, each on the page.
- Agents get no comment tools in this part.

## Acceptance criteria

- WHEN a comment mentions a teammate THEN they SHALL get an email with a link to the pin.
- WHEN another admin is editing a page THEN opening it SHALL show who, and editing SHALL need
  "Edit anyway".
- WHEN a viewer tries to comment THEN the server SHALL refuse it with 403.
- WHEN a content editor tries to change a layer's layout THEN the server SHALL refuse it.

## Implementation Notes

### Part A (2026-11-30)

- Server: `apps/server/src/modules/pages/comments.ts` (`createPageComments`), `presence.ts`
  (`createPagePresence`) and `comment-routes.ts`; tables in
  `packages/db/src/schema/page-comments.ts` (migration `0060_page-comments.sql`, self-contained,
  renumbered at merge if needed); contracts in `packages/contracts/src/page-comments.ts`.
- The mention email is a `notice` through the existing sender (`LOOPS_NOTICE_TEMPLATE_ID`, else
  the affiliate template), sent after the response; unconfigured, it logs "Mention emails
  skipped" with the reason. Recipients are admins who aren't banned, minus the author and, on
  an edit, anyone already mentioned.
- Comment and presence routes skip the rendered-page cache clear (`commentPaths` in `app.ts`);
  beats, goodbyes and reads skip the audit and the passkey step-up. Comment writes are audited
  and do need the step-up, like other admin changes.
- Editor: `apps/web/src/features/editor/comments/`. Comment mode and the soft lock's view mode
  stop Craft with a capture-phase guard on the canvas scroller rather than switching Craft's
  `enabled`, so Preview stays as it was. The soft lock is decided once, on the first presence
  answer, so nobody is locked mid-edit. Sheets on phones are portalled to the body so they sit
  over the canvas toolbar, a thread's card stays clear of that toolbar, and ⌫ deletes nothing
  in comment mode (opening a thread selects its block).
- After review: the 500-thread cap counts open threads only, and any admin may delete a whole
  thread once it's resolved or its author is gone or no longer an admin, so a full page can
  always be cleared. Reads carry the newest `createdAt` shown per thread (stored as the earlier
  of that and now), and viewers get no unread state. A goodbye leaves a marker row that late
  beats can't overwrite, rather than deleting the row, so the client needn't wait for a beat
  in flight on `pagehide`. View mode also refuses image drops and holds Publish and Restore.
- Not done here: comment tools for agents, and comments on translations and variants.
- Production (2026-11-30, d7399fd, demo viewer): `GET …/comments`, `/page-comment-people` and presence answer 200; the viewer's `POST …/comments` and presence beat are 403; the editor shows Comment beside Select and the panel's viewer copy. Not fixed: a pin can sit under the floating toolbar (jumping to it scrolls it clear).

**Polish (2026-11-30):** live as 6bed502 (PR #92, no migration). Pins are placed whole inside the
canvas, clear of the toolbar, the narrow-window comments button and any panel over the canvas
(`comments/pins.ts`); the card measures the real chrome; opening a thread pushes a history entry and
Back/Forward onto `?comment=` open it as its link does (`comments/history.ts`). Verified in
production as the demo viewer: the editor bundle carries the new placement and the comments layer
sits above the canvas panels; an unknown `?comment=` clears itself.

### Part B (2026-12-07)

- **What counts as content**, after Framer's content editor seat: the words and pictures on pages
  (blog posts, the header and footer and every other page in Admin → Pages are the "CMS items"
  here). That is a text's words (formatted words included, not whether they're formatted),
  button, tab, question and slide labels, an image's address and alt text, a container's
  background picture, and in site blocks and blocks from code their text, Markdown, link label
  and image fields, list items' included. Everything else is the owner's: adding, removing,
  moving, renaming, hiding or locking layers, styles and layout at every breakpoint, a text's
  `format`, link addresses (in fields and inside words), ids, slugs, addresses and downloads,
  a list's length and order, a prop that isn't there, choices, numbers, toggles, icons, forms,
  code and embeds, component instances, split tests, page settings, translations, variants,
  components, site styles and settings.
- **The role**: `content-editor` in `userRoles`, with a per-user `canPublish` switch (migration
  `0143_content-editors`, default off), set together in Admin → Users by admins only and audited
  as `user.role_changed` with the switch's before and after. Any other role resets the switch.
- **Server**: an allow-list (`apps/server/src/middleware/content-editor.ts`), run as a global
  guard on `/api/*` and again by `requireAdmin` (with the same `CONTENT_EDITOR` code): pages
  (list, read, save, publish), presence, reading comments, the media library (list, read,
  upload) and the reads the canvas needs (components, forms, site styles and settings), plus
  `POST /api/auth/admin/stop-impersonating` in an impersonated session. Every other admin
  route, including any added later, is 403 `CONTENT_EDITOR`. A page save runs
  `contentEditorSave` against the locked draft it replaces, after the stale-draft check (409
  first): the same layers in the same places, and every changed prop a string on that block's
  content paths where there was one, words keeping their link targets (those after a subset of
  those before, as the site's Markdown parsers and a loose reading find them) and pictures a
  public, unbinned image in the media library; else 403 with a plain message naming what was
  refused. The paths are `primitiveContent` and `primitivePictures` by hand,
  `siteBlockContent` and `siteBlockPictures` generated from the block registry (a web test
  fails when they drift, and when a path is an id, slug, address or download) and a code
  block's from its props, with the same names left out. The media library's reads show them
  only public files outside the bin. Publishing needs `canPublish`, publishes the
  page alone, and is 403 "This page has changes only an admin can publish" unless the page was
  published before, no agent drafted it, and the draft differs from the live page only in
  words and pictures (title, description, head code, share image, noindex, search and
  structure the same).
- **Web**: a content editor's Admin is Pages and Media with a "Content editor" badge and a note
  of what the role allows; the page editor runs in content mode (no Insert, Styles, History,
  Compare, language menu, canvas or layer menus, drag, create, structural shortcuts or image
  drops; Layers selects only), with a Content panel in place of Style that shows only the
  selected layer's content fields (a picture from the library or an upload, no address, art or
  Remove), canvas text typed in only where it's a layer's words and keeping its format, and an
  autosave that applies just their changes onto the stored draft. A change that isn't theirs
  is left out and the rest saved, with the reason under the top bar at every width and Reload;
  the badge then reads "Not saved". Without the switch the top bar says "Saved as a draft".
- **Decisions** (the product calls of 2026-12-07 included):
  - "CMS items" are pages: blog posts, the header and footer and every other page in Admin →
    Pages.
  - Component instances stay locked to a content editor for now, and the editor says so:
    selecting one shows "This is a shared component, the same wherever it's used, so only an
    admin can change it." under the top bar (a phone sees it there) and in the Content panel,
    and a double-click doesn't open the component.
  - Media is browse and upload only.
  - An optional picture can't be added or removed, only changed where there is one.
  - Content editors see the public site as visitors, without the in-place editor.
  - The passkey step-up stays an admin's (a content editor's saves are held to the allow-list
    instead).
  - A content editor reads comments but doesn't write them, and beats in presence.
  - (Security review.) Links: a content editor changes a link's words, never where it goes.
    Every address in their words after a save must be among those before, and a text's `format`
    isn't theirs, so plain text can't become Markdown. (Re-review.) What's a link is decided by
    parsing, not patterns: every changed string is read by the site's own parsers (GFM for
    Markdown fields, which links an address after a digit or `_`, a `www.` one and a
    reference defined on the next line or in a quote; inline Markdown for formatted text),
    collecting every link's, image's and definition's address, and loosely besides for HTML and
    directive attributes and bare addresses in plain words. (Second re-review.) Each reading is
    made of the words as stored and as shown (`shownWords`, the one function the Article and
    `EText` render with): plan tokens filled in and an Article's Markdown trimmed, so a token
    that fills in empty or an indent trimmed away can't make a link. `unsafeContentLink`
    reads both forms too.
  - Absent props stay absent: a content path changes only where the key is, with the same JSON
    type, and an object can't stand in for a list.
  - Pictures come from this site's media library (public images, not in the bin) or stay as
    they are. (Re-review.) The library shows a content editor only its public files outside the
    bin: not members' private profile photos or signed links to them.
  - GatedDownload's `download`, and any field named or ending id, slug, href, url or download,
    isn't content; (re-review) the same names in a block from code aren't either.
  - Publishing: only pages an admin published before, with only words and pictures changed;
    never-published pages and agent drafts stay an admin's.
  - A media file's original (`GET /api/admin/media/:id/original`) was taken off the allow-list:
    it keeps the file's metadata, and the media details already hid it from content editors.
  - Better Auth's `set-role` is refused for everyone, admins included, so role changes go
    through Admin → Users and its audit entry; an admin impersonating a content editor can stop.
  - A change the editor or the server refuses is dropped from the save and the rest saved,
    with the reason under the top bar at every width.
- **Not done here**: comments on CMS items (waiting on PRD 76), letting a content editor change a
  component's words, adding or removing an optional picture from the panel, and translations.
