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

(Filled in as each part ships.)
