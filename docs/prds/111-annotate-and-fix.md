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

(Filled in as each part ships.)
