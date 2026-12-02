# PRD 110: Compare — before and after, side by side, as a slider or as an overlay

## Goal

The user, 2026-12-02: "… with before-and-afters as well."

Choosing between a baseline and its variants, or checking what a draft changes, needs the two
side by side at the same width, a slider to wipe between them, and an overlay that shows exactly
which pixels moved. This PRD adds one compare view and uses it everywhere the starter already has
two versions of something.

## Market gaps this aims at

- Hexby's preview compares a proposal with the current UI side by side, as a slider or as an
  overlay, and its review board compares against the original (teardown in `docs/MARKET.md`).
- The starter already holds many pairs, but shows no before and after for them:
  - a page draft against its published version;
  - two saved versions (PRD 81);
  - an experiment's variant against its control (PRD 84);
  - an agent's proposal against the current page (agent proposals).

## Locked decisions

### One compare view

- **Modes:**
  - **Side by side** (two live frames, scrolling together);
  - **Slider** (one frame over the other, with a drag handle and arrow keys);
  - **Overlay:** the after frame over the before at adjustable opacity, plus a **Difference**
    switch that blends the two so unchanged pixels go black.
- **Widths:** 390, 768, 1280 or custom. Both sides always render at the same width and state.
- Both sides are live renders, not screenshots, so hover, scroll and animation can be compared.
  Shareable boards (PRD 112) also store screenshots for the record.
- All of it is in the URL: what's compared, the mode, the width, the state and the slider
  position.
- Keyboard: `1`, `2` and `3` switch modes, `[` and `]` change width, `D` toggles Difference.

### Where it appears

- **Components:** baseline against any variant (PRD 109), and any two variants.
- **Pages:**
  - the draft against the published page (a **Compare** button in the page editor's top bar);
  - a version against the current page or another version (from Versions);
  - an agent proposal against the current page (from the proposal review).
- **Experiments:** a variant against its control, page by page (from the experiment's page and
  PRD 84's step-through).
- **Dev only:** a component on the working branch against the same component on `main`, with
  `main` rendered from the last production build's manifest and assets.

### Access

- Compare follows the permissions of what's compared: page drafts need editor rights, and
  experiment variants need admin. The read-only demo account can view.
- A compare link can be shared with someone signed out through the signed, expiring preview links
  of PRD 81.

## Acceptance criteria

- WHEN an admin compares a draft page with the published one THEN both SHALL render live at the
  same width and scroll together, and switching to Slider or Overlay SHALL keep the scroll
  position.
- WHEN Difference is on THEN unchanged areas SHALL render black, and changed areas SHALL show the
  change.
- WHEN a compare URL is opened by someone else with access THEN they SHALL see the same pair,
  mode, width, state and slider position.
- WHEN someone without access to a draft opens a compare link that isn't a signed preview link
  THEN they SHALL be refused.
- WHEN compare is used on a 390 px phone THEN Slider SHALL be the default mode, the handle SHALL be
  reachable with a thumb, and nothing SHALL overflow.

## Parts

- **Part A:**
  - the compare view (all three modes, widths, URL state and keyboard);
  - components (baseline against variant);
  - pages (draft against published, and version against version);
  - docs and the changelog.
- **Part B:**
  - experiments (variant against control);
  - agent proposals;
  - signed share links;
  - dev-only branch against `main`.

Part A needs PRD 108 part A, and PRD 109 part A for variants.

## Implementation Notes

(Filled in as each part ships.)
