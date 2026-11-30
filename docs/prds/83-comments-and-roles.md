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
