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

### Part A (2026-12-02)

Pages only. Components wait for PRD 109's variants; the side type and the view leave room for them
as another kind of pair.

Where things live:

- **Contracts**: `packages/contracts/src/compare.ts`: `comparePageSideSchema` (`draft`, `live` or
  `v.<versionId>`), `versionSide`, `versionIdOf` and `comparePageSideDataSchema`.
- **Server**: `apps/server/src/modules/compare/` (`service.ts`, `routes.ts`), mounted in
  `routes/index.ts`. `GET /api/admin/compare/pages/{pageId}/{side}` behind `requireAdmin`,
  `private, no-store`. Preview links' `draftOf` is now exported and shared, and the routes build
  `createPageVersions` once for both versions and compare.
- **Web**: `apps/web/src/features/design/compare/` (`search.ts`, `state.ts`, `queries.ts`,
  `view.tsx`, `frame.tsx`). The router gains `designCompare` (`/admin/design/compare`) and
  `designCompareFrame` (`/admin/design/compare/frame`), both root-level behind `AdminGate` and
  `requireSession`, and the root draws the frame bare and untracked as it does the workshop's.
  The editor's top bar gains `EditorCompare`, and History gains a Compare link.
- **Tests**: `apps/server/tests/integration/compare.test.ts`, `apps/web/tests/design-compare.test.ts`
  and `apps/web/tests/e2e/design-compare.spec.ts`.
- **Docs**: handbook pages 45 (Compare) and 23 (the editor's button and History).
- No migration, no new dependency.

Decisions made while building:

- **Live renders through the site's own renderer, not the history previews.** Each side is a
  same-origin iframe drawing `Content` between the header and footer, as a preview link does,
  with the site styles, media and glossary terms. So hover, scroll, animation and the page's real
  breakpoints apply. History's inline previews stay as they are.
- **Frames stay mounted.** A frame's address is set once; the mode, width and scheme change its
  box, and the scheme reaches it as a message. Only picking another side reloads that frame. This
  is what keeps the scroll position across modes.
- **Frames fill the stage and scroll inside**, rather than growing to the page's height in an
  outer scroller. Scroll sync then works on the frames' own windows, and the slider and the
  overlay need no shared scroller.
- **No view transitions on compare's URL changes.** The router's `defaultViewTransition` held
  every pointer event while a transition ran (hit-testing saw only `<html>`), which broke the
  slider after a keypress. Compare's navigations pass `viewTransition: false`, as other
  search-only controls do.
- **Keys apply to the URL as it is now.** The router updates the URL before React draws, so two
  quick presses of `]` read a stale view. Every change is a functional `search` update.
- **The slider and opacity write the URL when they settle** (250 ms), since Safari refuses more
  than 100 history writes in 30 seconds.
- **The 768 preset shows the template's phone layout.** The template's tablet breakpoint is
  810 px. The brief fixed 390, 768 and 1280, so they stay; any width can be typed.
- **History passes its own device width** (1440, 810 or 390) to Compare, so the pair opens at the
  width you were looking at.
- **A version draws between today's published header and footer, in today's published styles.**
  A version keeps only its page.
- **Access is `requireAdmin`**, as for the page editor and versions: admins read, the demo
  account (viewer) looks, a member gets 403 and a signed-out caller 401. Signed share links are
  part B.
- **Forms hold in a frame.** A frame stops a form's submit before its handler runs, except the
  Form block, which runs its preview as on a preview link.
- **A failed refetch keeps what's drawn.** The sides aren't refetched on window focus, and the
  view only shows an error when it has nothing to draw.
- **Its frames share PRD 107 part B's turns, not its draft frame.** Each side waits for a
  `frameLoads` turn and lends the admin's session (`lendsSession`), as previews do. `DraftFrame`
  draws only a draft, through the workshop's frame route and its own draft query; the live and
  version sides need the compare route's data, so compare keeps its own frame route. Its frames
  take no place from `useFramePlace` and don't stop at `tooLong`, since the two of them are the
  whole view.

Open items:

- Two frames each boot the app. That's fine on a laptop and in the emulated-phone e2e runs, but
  hasn't been tried on a low-memory phone. Compare doesn't go through the workshop's frame
  limiter, since it always shows exactly two.
- The editor's Compare button and History's link don't preload the view's chunk.
- Every URL change re-checks the session (`requireSession` in `beforeLoad`, as on every admin
  route).
- Swapping before and after reloads both frames, since each frame is keyed by its slot and side.
- The width controls, `clampWidth` and the scroll link have near twins in the workshop's
  `component-view.tsx` and `features/experiments/compare.tsx`. Sharing them means changing those
  features, so it was left for a later pass.
- Components (PRD 109), experiments, agent proposals, signed share links and the dev-only branch
  comparison are part B or later.

### Part A in production (2026-12-02)

Merged as fb5aae4b (#151) and deployed 21:05Z (server and web SUCCESS). No migration and no site
patch.

**Gates.** These ran locally because GitHub Actions is off. Every verify step was green on its own: server
885/885, web 918/918, build, and site styles. Under load, two SSR tests timed out inside the
combined `pnpm verify`; each passed on its own in about 1.5 s. The whole e2e suite passed 1177
with 0 failed.

**Checked read-only in production** as the demo viewer:
- The editor's **Compare** button on About opens
  `/admin/design/compare?page=…&before=live&after=draft&mode=side&width=1280`. Two frames,
  "Before: Live" and "After: Draft", both draw the page with its header.
- The keys change the address:
  - `2`: `mode=slider`, with a slider handle;
  - `3`: `mode=overlay`;
  - `D`: `diff=true`, with the after layer at `mix-blend-mode: difference`;
  - `[`: `width=768`;
  - `1`: `mode=side`, keeping width and Difference.

Open: component pairs (PRD 109) and part B (experiments, agent proposals, share links, dev branch
against main).
