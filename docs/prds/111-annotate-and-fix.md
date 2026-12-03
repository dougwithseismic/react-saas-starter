# PRD 111: Annotate — pin notes on any component, queue them, and let the agent fix them

## Goal

The user shared a screenshot of Hexby's Annotations panel on 2026-12-02
(`docs/parity/hexby/annotations-panel.webp`, kept locally beside the Framer recon and not in git). It shows notes pinned to named components
(PlaylistTile, CategoryChips, PlayerBar). Each is marked "On screen", has a precise design
instruction ("Use Replay orange (#FF9658) for the play button, with a dark icon and a 40 px
circular hit area"), and can be replied to and resolved. A count of resolved notes and an Inbox of
tasks sit alongside.

Today a buyer who spots something wrong with a component writes it down somewhere else, then
explains it again to a developer or an agent. This PRD makes a note on the component the task
itself. Pin it where it's wrong, say what it should be, and send it, or a batch of them, to the
agent. The note links to the result for review.

## Market gaps this aims at

- Hexby pins notes onto elements, lists them in a Comments tab, and offers "Fix with agent" and
  "Fix all with agent", feeding one queue, with notifications in an Inbox (teardown in
  `docs/MARKET.md`).
- The starter's page comments (PRD 83) already pin threads to page blocks, with mentions,
  presence and resolve. They can't be pinned to components, and they can't be handed to an agent.

## Locked decisions

### Notes are PRD 83 comments with new targets

- PRD 83's comment threads gain new target kinds:
  - a **component** (its manifest id, the state and the width it was pinned at);
  - a **variant**;
  - in dev, an **element of an app route**, by component id and a stable path.
- Mentions, replies, resolve and presence all work as they do for pages.
- **Pinning:** an **Annotate** mode (`A`) in the workshop, the map, compare, and on app pages in
  dev. Click an element to pin and type. The pin snaps to the nearest component boundary and names
  it.

### The Annotations panel

- A right-hand panel in Admin → Design, and in the page editor alongside the current comments,
  grouped by component.
- Each group shows the component name, **On screen** when it's visible in the current view, and a
  count.
- Each note shows its number, time, text, a Reply link and a resolve check.
- At the top: the open count, the resolved count, **Clear resolved** (archives them; nothing is
  deleted), and filters (mine, open, waiting for the agent, ready to review).

### From note to fix

- **Fix with agent** on a note, or **Fix all with agent** on a selection or a group, creates
  design tasks (PRD 109) that carry the notes, the component and the state and width.
- The note shows **Waiting for agent**, then **In progress**, then **Ready to review**, with a link
  to the variant or change it produced in compare (PRD 110).
- A human resolves the note. An agent can only mark it **Fixed, needs review**.
- **Inbox** (in the admin header, and on Admin → Design) counts:
  - tasks waiting for an agent;
  - tasks ready to review;
  - mentions.

### Agent tools

- `list_annotations` (admin): open notes, with filters.
- `reply_to_annotation` and `mark_annotation_fixed` (admin; writes off until turned on, with
  approval available).
- Agents can't resolve notes or delete them.

## Acceptance criteria

- WHEN an admin pins a note on the Pricing card's button in the workshop at 390 px THEN the note
  SHALL be listed under that component in the Annotations panel, and reopening it SHALL restore
  that width and state.
- WHEN the component is scrolled into view THEN its group SHALL show **On screen**.
- WHEN an admin selects three notes and chooses **Fix all with agent** THEN three design tasks SHALL
  reach `list_design_tasks`, each carrying its note's text and target.
- WHEN the agent saves a variant for a task THEN the note SHALL show **Ready to review** with a link
  to compare.
- WHEN an agent calls a resolve or delete action THEN it SHALL be refused. WHEN a human resolves the
  note THEN the resolved count SHALL go up by one.
- WHEN annotating on a 390 px phone THEN pins and their actions SHALL be reachable with one thumb,
  and nothing SHALL overflow.

## Parts

- **Part A:**
  - component and variant targets on PRD 83 threads;
  - Annotate mode in the workshop and compare;
  - the Annotations panel;
  - Fix with agent and Fix all with agent;
  - note states;
  - the Inbox count;
  - the agent tools;
  - docs and the changelog.
- **Part B:**
  - pins on app pages in dev;
  - pins in the map;
  - Clear resolved with archive;
  - email digests of mentions and ready-to-review items through the existing notifications.

Part A needs PRD 108 part A and PRD 109 part A.

## Implementation Notes

### Part A (2026-12-03)

Where things live:

- **Contracts**: `packages/contracts/src/annotations.ts` (the pin, statuses and their labels,
  filters, limits, the note, the list, Fix, the inbox, `annotationStatus`, `annotationReview`
  and the tools' inputs); `compare.ts` gains a component's sides; `design-tasks.ts` gains the
  `fix` preset, kept out of Explore's menu (`designTaskAskPresets`); `audit.ts` the actions.
- **Database**: `page_comment_threads` gains `component`, `variant`, `pin`, `design_task_id` and
  `fixed_at`, and `page_id` becomes nullable. Migration `0097_annotations` (generated with
  drizzle-kit, `SET LOCAL lock_timeout = '5s'`).
- **Server**: `modules/annotations/` (`service.ts`, `routes.ts`) over `pages/comments.ts`, which
  now serves threads on pages and on components; `agent-tools/annotation-tools.ts`;
  `compare`'s `componentSide` and `GET /api/admin/compare/components/{componentId}/{side}`.
- **Web**: `apps/web/src/features/design/annotate/` (`use-notes.tsx`, `layer.tsx`, `snap.ts`,
  `panel.tsx`, `inbox.tsx`, `queries.ts`); `LiveFrame` and `SideFrame` take an overlay; the
  inspector's Notes tab; `VariantCompare` in `compare/view.tsx`; the inbox in the admin header
  and the Design toolbar.

Decisions:

- A note is a PRD 83 thread with a component instead of a page, so replies, mentions, their
  emails, unread and resolve are the same code, and authors show through the same helpers.
- The status is worked out from the note and its task, never stored, so the agent's progress
  on the task moves the note with no second writer.
- The panel groups a component's notes by the part they're pinned on (Button, Price card),
  because a component's view shows only that component's notes.
- A pin keeps a path of child indexes from its state's root, skipping `<style>` and the state's
  label, so it finds its part at any width and in compare's frame too. It falls back to its
  place in the frame once the part has gone.
- Pins show in every frame that draws their state, and only for notes that aren't resolved. In
  compare they show on both sides side by side, and on the after side in the slider and the
  overlay.
- Ready to review needed a compare of a reusable component's variant against Current, which
  PRD 110 had left open. This part adds it as a side read through the admin API (see PRD 110's
  notes). A code component's note reviews against main.
- Fix all sends the ticked notes, or every open note shown, up to 20 at once. The queue's room is
  checked for all of them before any task is made, and a note already with the agent makes no
  second task.
- The inbox says where, never who, and the tools give agents notes without names, so PRD 114's
  masking for the demo viewer has no new path to cover.
- On a phone the header's Open app becomes an icon, so the inbox fits beside the site's name.

Open items:

- Part B: done (see below).
- Pins on a compare of two page versions (PRD 110's page sides) aren't drawn; notes are on
  components only.
- A note pinned on a part that's since gone sits where it was in the frame, with no "removed"
  label as a page comment has.
- The read-only demo viewer passes `requireAdmin` for reads, so `GET /api/admin/design/annotations`
  and `/api/admin/design/inbox` show it notes' author names, avatars, bodies and mentions
  unmasked. PRD 114A's viewer masking takes these on (found by its builder on ebe1d7e7).

**In production (2026-12-03)**

Merged as ebe1d7e7 (#164), deployed 06:06Z; migration 0097 ran on deploy. Checked live: the
annotation, inbox and fix routes answer 401 without a session; as the demo viewer the admin header
shows "Inbox: 0 waiting for an agent, 0 ready to review, 0 mentions", `/admin/design/c/block:Section`
draws its three frames, and Notes shows "0 open · 0 resolved" with its filters and "No notes yet".
Production had no comment threads at deploy, so no note was exposed to the viewer.

### Part B (2026-12-03)

Where things live:

- **Contracts** (`annotations.ts`): `annotationViews` gains `page` and `map`, with
  `annotationDrawnIn`; route targets (`appRouteTargetPattern`, `isAppRouteTarget`,
  `appRoutePath`) in `annotationTargetSchema`; `annotationFixable`; `?view=` on the list;
  `annotationClearSchema` and its result; `annotationDigest`; a Map note's `annotationPath`.
  `audit.ts` gains `annotation.cleared`.
- **Database**: `page_comment_threads` gains `archived_at` and `archived_by` (set to null when the
  user goes). Migration `0104_annotation-archive`.
- **Server**: `annotations/service.ts` (route and view checks, `clearResolved`, archived rows out
  of every read, `readyNotes` and `mentionsOf` for the email), `routes.ts`
  (`POST /clear-resolved`), `digest.ts` (`createNotesDigest`), run beside the experiment digest
  from `src/index.ts`.
- **Web**: `screen-view.tsx` (a route's screen and its notes), `annotate/map-notes.tsx` (the Map's
  pins), `annotate/mode.tsx` (annotate mode, shared by both and the component views), Clear
  resolved in `panel.tsx`, `useNotes`'s `pinning`, `previewable` in `layout.ts`, and Screen and
  notes on a route's map.

Decisions:

- A note on an app route is a note like any other with `route:/path` as its target, so the
  panel, replies, mentions, unread, resolve and the inbox are unchanged. Only routes without a
  parameter take notes: a screen needs one address to draw.
- Pins on a route's screen are made only in a development build, as the brief asks; the notes
  list, reply and resolve anywhere, so a note made locally can be answered in production.
- A route's notes aren't sent with Fix with agent, since a design task is made for a component.
  The agent reads them with `list_annotations`, which already takes any target.
- A Map pin sits at a fraction of its card, so it follows the card when it's moved and needs no
  frame. It's drawn as an icon, not a number, because a card's notes are numbered across the
  component's views and the Map only holds its own. A click opens the note in the component's
  view, where the panel already answers and resolves it.
- The Map reads only Map notes (`?view=map`) rather than every note, to stay light.
- Clear resolved archives (two columns) rather than deleting, and the notes `CommentPlace`
  filters archived rows, so every read, reply, reopen and the cap skip them in one place.
- The email is one per admin per day, after 08:00 UTC, only when a mention or a ready note moved
  since the last one; one `job_runs` upsert claims the day so a restart or a second replica
  doesn't send it twice. It goes through the notice email, so it's off without one configured.
- Toggling annotate mode (on the screen view, with its other in-place changes, and in the
  workshop) skips the view transition, which otherwise held the first click after it.
- A route's screen opens whole only if Pages would draw it live (`screenRoutes`): one that acts
  when it's opened (sign-in, onboarding, cart, checkout) or the design workspace shows its notes
  without the frame, takes no pins, and gets no Screen and notes link or Map spot. A Map card
  takes a note only where it opens somewhere it's answered: a screen like that, or a component
  with a workshop entry.

**In production (part B, 2026-12-03)**: merged as 253d806f (#185); server and web deployed. The
database holds 105 migrations, ending at 0104_annotation-archive, with `archived_at` and
`archived_by` on `page_comment_threads` (0 threads yet, none archived). The notes routes and
Clear resolved answer 401 signed out; no site patch.

Open items:

- Pins on a route with a parameter (`/admin/users/$userId`) need a sample address to draw.
- The email has no per-admin opt-out yet; it follows the notice email's setting.
- Archived notes can't be listed or restored from the panel; they stay in the database.
