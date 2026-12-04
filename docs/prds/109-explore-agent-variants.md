# PRD 109: Explore — your agent generates variants of any component, next to the baseline

## Goal

The user, 2026-12-02: "Our coding agent, like Claude, should be able to generate variants of
components so that you can show different ones. We have the baseline and then lots of different
components."

From any component in the workshop (PRD 108), an admin asks for alternatives. The buyer's own
agent makes them, and they appear beside the current version as numbered variants: three takes on
the pricing card, a polished empty state, a version that matches a screenshot, every missing
state. Nothing changes until someone picks one.

## Market gaps this aims at

- Hexby's Explore takes a component (or none, for a new feature) and a prompt: generate
  alternatives, polish, match a Figma frame or a screenshot, show all states, try a new feature.
  It shows **Current** beside numbered alternatives and drives the user's own agent (teardown in
  `docs/MARKET.md`).
- AI visual editors in testing tools write copy variants, not component variants.
- Here, variants of site blocks are data. They're saved, published and A/B-testable with the
  experiments the starter already has (PRD 84). Variants of code components are files the agent
  writes in the buyer's repo, on a branch.

## Locked decisions

### No model key on the server

- This follows the standing decision in `docs/DECISIONS.md`: AI work comes from the buyer's own
  agent, never a model key on our server.
- Explore creates a **design task**. The connected agent picks it up over MCP (Claude Code, Cursor
  and others) or WebMCP (the browser's own agent), and saves results as drafts.
- With no agent connected, the panel shows the task as a copyable prompt and the
  `claude mcp add` connect command, the existing pattern for agent features.

### Asking

- An **Explore** panel on a component view. Presets:
  - Generate alternatives (3 by default, up to 6);
  - Polish;
  - Match a screenshot (image upload);
  - Match a Figma frame (image upload);
  - Show all states (adds missing workshop states);
  - Try a new feature.
- Free text and an image can be added to any preset. With no component picked, Explore asks for a
  new component.
- A design task holds the component id, the preset, the text, any image, who asked, and the widths
  and state in view. It's listed under Admin → Design → Explore and in the Inbox count (PRD 111).

### Agent tools (MCP and WebMCP)

- `list_design_tasks` (admin): open tasks, oldest first.
- `get_component_context` (admin): everything an agent needs, in one call:
  - the component's file path, props summary or block schema;
  - its workshop states;
  - the tokens and site styles;
  - where it's used (from the manifest, PRD 107);
  - rendered screenshots at the task's widths.
- `save_component_variants` (admin; writes are off until turned on, with approval available, like
  every tool that writes):
  - **site blocks:** each variant is a named set of prop and style overrides, saved as a draft
    variant;
  - **code components:** the agent writes the files itself, then calls the tool with their paths
    to attach them to the task.
- `update_design_task`: in progress, needs input, done, with a note.

### Variants of site blocks are data

- Saved as variants of a reusable component (PRD 78): named override sets on the main. If PRD 78
  hasn't landed, they're saved as alternative prop sets on the block's workshop entry, preview
  only, and become PRD 78 variants when it lands.
- A variant can be used on a page like any PRD 78 variant, or put into an experiment as a test
  variant (PRD 84).

### Variants of code components are files

- The agent writes them next to the component, in `<name>.variants/<slug>.tsx`, each exporting a
  component with the same props. They're never written over the baseline.
- In dev, the workshop picks them up through hot reload and shows them beside the baseline.
- In production there's no repo, so code variants can only be asked for (the task is queued for
  the agent to pick up locally). Shipped variants show once merged.

### Seeing them

- The component view gains a **variants row**: Current, then 1, 2, 3 …, at the chosen width and
  state, each labelled with the agent's one-line rationale.
- Each variant opens in the full component view and compare (PRD 110).
- **Apply** (admin):
  - **site block:** the variant becomes the draft main. Publishing works as usual, and versions
    (PRD 81) keep the old one.
  - **code:** Apply creates a follow-up task: "replace the baseline with variant 2 and remove the
    rest". The agent does it on its branch, and Ship (PRD 112) takes it from there.
- **Discard** removes a draft variant. For code, the agent deletes the files when it next picks up
  the task.

## Acceptance criteria

- WHEN an admin asks for three alternatives of the Pricing card and an agent is connected THEN the
  task SHALL reach the agent through `list_design_tasks`, and `get_component_context` SHALL return
  the schema, states, tokens, usages and screenshots.
- WHEN the agent saves three site-block variants THEN the component view SHALL show Current, 1, 2
  and 3 side by side, each with its rationale, and no page SHALL change until one is applied and
  published.
- WHEN a code variant file is added under `<name>.variants/` in dev THEN the variants row SHALL
  show it without a restart.
- WHEN no agent is connected THEN Explore SHALL show the copyable prompt and the connect command,
  and the task SHALL stay open.
- WHEN a member, viewer or signed-out caller calls any design-task tool THEN it SHALL be refused.
  WHEN `save_component_variants` is off THEN it SHALL return the tool-off error.
- WHEN an applied site-block variant is published THEN every page using the component SHALL show
  it, and restoring the previous version SHALL bring the old one back.

## Parts

- **Part A:**
  - design tasks;
  - the Explore panel with presets and images;
  - the four agent tools;
  - site-block variants (as PRD 78 variants, or preview-only before 78);
  - the variants row and Apply for blocks;
  - docs and the changelog.
- **Part B:**
  - code variants in `<name>.variants/` with hot reload;
  - Apply as a follow-up task for code;
  - "Try a new feature" producing a new component with its own workshop file.

Part A needs PRD 108 part A. Block variants are full PRD 78 variants once PRD 78 is live.

## Implementation Notes

### Part A (2026-12-03)

Where things live:

- **Contracts**:
  - `packages/contracts/src/design-tasks.ts`: presets, statuses, limits, targets, the task, the
    create and update bodies, the two writers' inputs, `designTaskPrompt` and the code variants
    folder (`codeVariantsFolder`, `codeVariantPathIssue`);
  - `components.ts` gains `applyVariant` and `componentApplySchema`; `audit.ts` gains the four
    actions and the `design_task` target.
- **Database**: `packages/db/src/schema/design-tasks.ts`, migration `0095_design-tasks`
  (generated with drizzle-kit; renumbered at merge).
- **Server**:
  - `apps/server/src/modules/design-tasks/` (`service.ts`, `images.ts`, `routes.ts`);
  - the Apply route and `applyVariant` in `modules/components/`;
  - `modules/agent-tools/design-task-tools.ts` (the four tools) and `tool-images.ts`, with
    `mcp.ts`'s `callResult` adding image content;
  - `media/storage.ts`'s key check takes `design/`;
  - `app.ts` spares the task upload the 1 MB body limit.
- **Web**:
  - `apps/web/src/features/design/explore/`: `explore-panel.tsx`, `variants-view.tsx`,
    `explore-view.tsx`, `component-frame.tsx`, `capture.ts` and `queries.ts`;
  - `inspector.tsx` takes its tabs as a map; `live-view.tsx` adds the Explore tab; the tokens
    panel's Ask your agent; Design → Explore in `shell.tsx` and `page.tsx`; Open in Explore in
    `page-map.tsx`;
  - `frame.tsx` draws a reusable component and takes screenshots; `api.ts` gains `postForm`.
- **New dependency**: `modern-screenshot` (web), loaded only when a screenshot is taken.
- **Tests**:
  - `apps/server/tests/integration/design-tasks.test.ts`;
  - `tests/unit/design-tasks.test.ts`, plus cases in `components.test.ts` and
    `agent-tools.test.ts`;
  - `apps/web/tests/e2e/design-explore.spec.ts`, desktop and mobile.
- **Docs**: handbook pages 45, 32, 22 and 00, and the PRD 108 note on Ask your agent.

Decisions made while building:

- **Screenshots come from the browser.** The server has no browser to draw with, so Explore asks
  each frame in view to draw itself (`modern-screenshot`, as WebP at the frame's width) and sends
  the images with the task. A frame that fails or doesn't answer within 12 seconds is left out,
  and the task goes without it. The admin can untick screenshots.
- **One multipart request per task.** The task's JSON, the reference and the screenshots go
  together, so a task is never kept half made. Images are sniffed, only raster images are taken
  (never an SVG), and each is re-encoded as WebP up to 1600 px wide with no metadata before
  anything is kept. A refusal removes what was already kept.
- **Images stay private.** They're stored under `design/` in media storage, which no public route
  serves. They're read at `/api/admin/design/tasks/{id}/files/…` with `no-store`, `nosniff` and a
  sandboxing CSP. Over MCP, `get_component_context` sends them inline as image content blocks (up
  to 4 MB), so the agent sees them without fetching.
- **Variants go through the components module.** `save_component_variants` checks each override
  with `applyOverrides` first, which gives a clear per-variant message. It then saves through
  `components.update`, so `componentDataSchema` and `unsafeComponentLink` run as for any save.
  The variants are drafts with the rationale in `note`, which PRD 78 already had.
- **Apply is a route of its own.** `POST /api/admin/components/{id}/variants/{variantId}/apply`
  writes the variant into the draft main with the contracts' `applyVariant`. A draft variant
  leaves the list; a published one stays, since live pages may show it. It takes `baseUpdatedAt`
  (409 when stale). Versions keep the main it had, so Restore brings it back.
- **The variants row wraps.** The cards are laid out in as many columns as fit, rather than in a
  row that scrolls sideways, so every variant is in view beside Current at once.
- **Publish from the row publishes the main only.** Draft variants and draft forms stay drafts;
  the editor's Publish takes those live. The dialog names the live pages it updates.
- **Discard has Undo**, which puts the variant back where it was.
- **Edit opens the component editor over a page that uses the component**, or over any page when
  none does yet.
- **Design → Explore** draws every reusable component live, each opening its row, beside every
  task and the ask for a new component. A UI kit, block or feature component is asked about from
  its own view's Explore tab.
- **Code components' slot for part B.** A task for a UI kit, block or feature component is kept,
  and `save_component_variants` takes `files`. These are `<slug>.tsx` paths inside
  `<name>.variants/`, which get attached to the task and listed on it. Drawing them is part B.
- **Tasks poll.** A list with an open task asks again every 4 seconds. When a task's saved
  variant ids change, the view reloads the component, so the agent's variants and notes show
  without a reload. Each frame is keyed by what it draws, so only the new ones load.

Acceptance criteria:

- Asking for three alternatives reaches the agent through `list_design_tasks`, and
  `get_component_context` returns the schema, states, tokens, usages and images: integration
  test.
- Three saved variants show as Current, 1, 2 and 3 side by side with their rationale, and no page
  changes until one is applied and published: integration test and e2e.
- With no agent connected, Explore shows the prompt and the connect command, and the task stays
  open: e2e.
- Members, viewers and signed-out callers are refused by every tool, and
  `save_component_variants` answers the tool-off error when off: integration test.
- An applied variant, once published, shows on every page that uses the component, and restoring
  the previous version brings the old main back: integration test.
- The code variant hot-reload criterion is part B's.

Open items:

- The cap of 50 open tasks is read, then written, without a lock. Two requests at the same
  moment can pass it by one.
- PRD 111's Inbox count isn't wired in yet; Explore lists the tasks.
- ~~Opening a variant in Compare (PRD 110) waits for Compare to take a component pair; the row
  draws them side by side and one large.~~ Done: PRD 111 part A's pair, opened from each
  variant's **Compare** since PRD 110 part C.
- Part B: code variants drawn with hot reload, Apply as a follow-up task for code, and Try a new
  feature making a component with its workshop file.

### Part A in production (2026-12-03)

Merged as 88d7fca4 (#161) and deployed. Migration 0095_design-tasks added the empty
`design_tasks` table, and there was no site patch.

What was checked in production, as the read-only demo viewer:
- `GET /api/admin/design/tasks` answers `{"tasks":[]}` to the viewer and 401 signed out. The new
  Apply route answers 401 signed out.
- Design → Explore draws, says there are no reusable components yet (the demo account has none
  until PRD 78 part A2), and says "The demo account can look around but not ask."
- `/admin/design/c/block:Button?panel=explore` draws its three width frames (all `data-drawn`) and
  the Explore panel with Generate alternatives, How many (3) and the screenshots option. At 375 px
  nothing overflows.


### Part B (2026-12-03)

Where things live:

- **Contracts** (`packages/contracts/src/design-tasks.ts`): `codeVariantPathPattern` (a slug in a
  `<name>.variants/` folder, repo-relative), `codeVariantSlug`, `isVariantFile`, the `apply`
  preset with `designTaskApplySchema`, `designTaskFileChangeSchema`, and `newComponentRoots` with
  `newComponentPathIssue` for Try a new feature. A task gains `discarded` and `applyFrom`, and
  `designTaskPrompt` says what to delete first, what to make the baseline, and where a new
  component and its workshop go.
- **Database**: migration `0102_design-task-variants` adds `discarded` (jsonb, `[]`) and
  `apply_from` to `design_tasks`.
- **Server**: `POST /api/admin/design/tasks/apply` makes an `apply` task from a code component's
  target and one of its variant files (404 for a component the manifest hasn't got, 400 for a
  path outside its folder). `PATCH /api/admin/design/tasks/{taskId}/files` discards or keeps an
  attached file without touching its status; the agent's queue lists a closed task with
  discarded files only to delete them, and its done drops them and leaves the task closed. Both are audited. `save_component_variants` takes a new component's file for a task
  with no target and refuses an `apply` task.
- **Web**: `code-variants.ts` globs the UI kit's and the features' `*.variants/*.tsx` lazily, with
  a hot-update store so a file added or deleted reaches the view without a reload;
  `vite.config.ts` watches the UI kit's folder, which Vite didn't. `CodeVariantsRow` draws
  Current and each file on the component's view; `frame.tsx` draws a file in place of the
  component (`withComponent` for a workshop, `resolverWith` for a block). Task cards link files
  to their view or workshop.

Decisions:

- **Apply and Discard are tasks, never file writes.** The server has no repo in production and
  keeps no code; the agent changes files on its branch, and Ship (PRD 112) takes it from there.
- **A variant file names the component's export, or default-exports it.** The frame swaps the
  workshop's component and keeps its states, so a variant is drawn in every state with no
  workshop of its own.
- **Variant files are left out of the design manifest**, so they never shift a component's id
  or ask the coverage test for a workshop.
- **The row joins the bundle's files with the tasks' attached files.** One that's attached but
  not built (production, before a merge) is listed with its path; one discarded and already
  deleted isn't listed.
- **The cap is locked.** Counting the open tasks and writing the new one happen under
  `pg_advisory_xact_lock`, and Ask again takes a place the same way.
- **Discard leaves the status alone.** A done task reopened by Discard would have handed the
  agent its original ask again once Keep took the discard back, so a closed task stays closed
  and comes back to the agent only to delete files.
- **One folder per file.** A file declaring several components (Card, CardHeader, ListRow) has
  one variants folder: a view lists the files its own tasks attached and any other file that
  exports its component. A part's variant is swapped in where its owner's states place the part
  (`withPart`), since a part has no workshop of its own.
- **Publish from the reusable row** lists draft variants (unticked) and the draft forms the
  component shows (ticked), as the editor's Publish does, and stays enabled while a draft
  variant waits; with Current already live and nothing ticked, the dialog's Publish is off, so
  it never writes a version the same as the last.

Acceptance criteria:

- A code variant file added under `<name>.variants/` in dev shows in the variants row without a
  restart: e2e (it writes a file into the UI kit with the view open, on desktop and a phone).
- Apply on a code variant creates a follow-up task for the agent: integration test and e2e.
- Try a new feature producing a new component with its own workshop file: the prompt, the tool's
  path checks and the task's workshop link; integration test.

Open items:

- ~~Opening a code variant in Compare (PRD 110) still waits for Compare to take a component
  pair.~~ Done in PRD 110 part C (`?component=<id>&file=<slug>`).
- A code variant attached to a task older than the component's newest 100 shows without its
  task (no rationale, Discard or Keep).
- A part's variant replaces the part's elements in its owner's states and frame, not what a
  render prop returns.
- Fix with agent's batch of notes checks the room for all of them before creating them one by
  one, so a concurrent ask can still fail a batch partway; each create is atomic and the cap is
  never passed.
- A note pinned while a code variant is drawn is pinned on the component, not the variant.
