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

### Part B (2026-12-03)

Experiments, agent proposals, signed share links and the dev-only branch against `main`.
Component pairs stay with PRD 109.

Where things live:

- **Contracts**:
  - `packages/contracts/src/compare.ts`: the new sides `e.<editId>` (a suggested edit) and
    `x.<experimentId>.<key>` (a test's variant), with `editSide`, `editIdOf`, `variantSide`,
    `variantOf` and `compareSideKind`;
  - the share link's body and answer, `compareSharePath` and `compareShareTokenOf`;
  - `designMainBuildSchema` in `design.ts`;
  - a preview link's `compare` pair in `page-preview.ts`.
- **Server**:
  - `modules/compare/service.ts` resolves the new sides and the shared pair.
  - `modules/compare/routes.ts` adds `POST /api/admin/compare/pages/{pageId}/links` and the public
    `GET /api/preview/compare/{token}` and `/{token}/{before|after}`.
  - `modules/pages/preview-links.ts` keeps one link table and one token scheme for both kinds:
    - `create` takes an optional pair;
    - `open` refuses a compare token;
    - `openCompare` refuses a draft token.
  - `modules/design/main-build.ts` serves main's build, and `app.ts` mounts it only in its
    development branch.
  - `scripts/design-main.ts` is `pnpm design:main [ref]`.
- **Web**, in `features/design/compare/`:
  - `stage.tsx` holds the stage and the width controls, shared by the admin view, the shared view
    and Compare variants;
  - `shared.tsx` is the signed-out view, and `frame.tsx` gains `SharedCompareFramePage` and main's
    frame;
  - the router gains `sharedCompare` (`/preview/compare/$token`) and `sharedCompareFrame`, which
    are public, untracked, `noindex` and bare for the frame.
- **Web entry points**:
  - the experiment's **More actions → Compare with control**;
  - Compare variants' link to Compare;
  - the suggested edit card's compare button in `editor/page-edits.tsx`;
  - **Share** in the view, through `admin/page-share.tsx`;
  - a component view's **Compare with main** in `design/live-view.tsx`.
- **Migration**: `0094_compare-share-links` adds `compare_before` and `compare_after` to
  `page_preview_links`, with a check that both are set or both are null. It follows main's
  latest, MCP analytics' `0093_mcp-analytics`.
- **Tests**:
  - `apps/server/tests/integration/compare-sources.test.ts`;
  - `apps/server/tests/unit/design-main.test.ts`;
  - `apps/server/tests/integration/components.test.ts` (a share link's sides, extended);
  - `apps/web/tests/design-compare.test.ts` (extended);
  - `apps/web/tests/e2e/design-compare-sources.spec.ts`;
  - `apps/web/tests/e2e/experiments.spec.ts` (extended).
- **Docs**: handbook 45. No new dependency.

Decisions made while building:

- **Share links are preview links with two more columns, not a new table or token.** A compare
  link has the same:
  - token, hashed at rest;
  - expiry choices;
  - revoke;
  - list in the editor's Share dialog;
  - rate limit;
  - `private, no-store`, `noindex` and `no-referrer` headers.

  The sides are stored on the row when the link is made, and each is checked to resolve first.
  The public routes read them from the row and nothing else, so editing the address can't widen
  a link. The only side a request names is `before` or `after`, and only the slot. The request
  log leaves the token out (`/api/preview/compare/:token/before`), as it does a preview link's.
- **A link to a draft can't open a compare, and the reverse.** `open` and `openCompare` each
  answer 404 for the other kind, so a draft preview's token can't be replayed against compare's
  routes to reach a version or a variant it didn't name.
- **A side that stops resolving shows "No longer available"** (a decided edit, a deleted version)
  rather than failing the link. Expired or revoked links answer 410, as preview links do.
- **A shared side is sealed by `sealPreview`**, the members-only cut a preview link applies, using
  the page's slug as it is now.
- **Creating a link is admin only and a write**: the demo account sees no Share, and the global
  read-only middleware refuses it anyway. It's audited as `page.compare_link_created` with the
  link's id, expiry and sides; revoking goes through the preview link route and its audit.
- **A suggested edit's side is the draft with that edit's pending fields applied**, each only
  where the draft still reads what the agent read (the same rule as Apply). An edit that's
  decided, another page's or missing is 404.
- **A variant's side is its content, or live** for the control and a page test's empty arm. A
  header or footer section test applies its arm over live. The page must be published, and the
  test must be this page's or a header or footer test.
- **Variants need admin**, as the PRD says, via `requireAdmin` like every other side. The demo
  account can look.
- **Compare with main builds main locally, not from production's assets.** The PRD pictured
  main drawn from the last production build. Production never ships the workshop's frame route
  or the dev-only module, and its assets sit on another origin, so a frame from there couldn't
  speak the compare protocol on this origin. Instead:
  - `pnpm design:main` checks `origin/main` (or any ref) out into its own git worktree under
    `node_modules/.cache/design-main`, installs and builds the web app for the base the server
    serves it from, and writes `build.json` with the sha;
  - the route serves it on the app's own origin, with a `boot.js` that moves main's router onto
    the workshop's frame path;
  - main's frame then speaks the workshop's `size` message, which the stage takes as ready.

  It's behind the code dock's gate, now shared as `localAdmin` in `design/source.ts`:
  - mounted only in development, and a request from this machine only;
  - an admin only, not the demo account;
  - the gate's refusal is the dock's `notLocalMessage`, so the server build fails if it's ever
    bundled.

  Main's hashed assets are cached; its frame, `boot.js` and status are not.
- **Compare with main shows only once main is built.** Shown always, the extra button wrapped
  the component view's toolbar at 1280 and pushed a stacked frame offscreen, so it never loaded.
  Before main is built, the direct address explains how to build it.
- **Compare variants shares Compare's width controls, `clampWidth` and scroll link.** Its address
  moves from `device` to `width` and still reads an older `device=mobile`. A frame no longer
  reloads when the width changes, since it's keyed by its address.
- **The shared view keeps only how the sides are shown in its address** (mode, width, slider,
  opacity, Difference and scheme). Which page and sides it shows come from the link, so a pasted
  `before=` or `page=` is dropped.
- **Component instances (PRD 78, which landed while this was built) draw as plain layers on the
  new sides too**: a suggested edit with the components' drafts, like the draft side, and a
  variant with what's published, like the live side. On a share link they're expanded after the
  seal, as a preview link does.

Open items:

- A header or footer section test is compared on the test's own page, the header's or footer's
  site part, so the middle of the page is empty. Picking a page to draw it on is left for later,
  as is a test on a course page.
- A test of one product's page (PRD 93, part D2, which landed while this was built) compares the
  store's Product page as Compare draws that page, not as it shows for that product.
- The workshop's `component-view.tsx` still has its own width controls and `clampWidth`. PRD 107
  part C was changing that area while this was built, so sharing them is left for a follow-up.
- `pnpm design:main` registers a git worktree at `node_modules/.cache/design-main/checkout`.
  `git worktree list` shows it, and deleting `node_modules` leaves it to `git worktree prune`.
- A component view's frame test, "--color-accent changes every frame at once"
  (`workshop-live.spec.ts`), failed once when run beside other specs at two workers. It passes
  alone and repeated, and it passed on main in the same combination. The stacked layout only
  loads frames near the screen, which races under load.

### Part B in production (2026-12-03)

Merged as 5c4164cb (#160) and deployed. Migration `0094_compare-share-links` added two nullable
columns, with a check that both or neither are set, to `page_preview_links`. No site patch.

What was checked in production, read-only:

- **The demo viewer:**
  - the Features page's draft and live sides answer 200;
  - variants a and b of the sample headline test answer 200 as `x.sample_tour_headline_test.a`
    and `.b`, drawn on the home page.
- **Share links:** a made-up share token answers 404 at `/api/preview/compare/<token>` and at its
  slot, with `cache-control: private, no-store` and `x-robots-tag: noindex, nofollow`.
- **Compare with main:** `GET /api/admin/design/main` answers 404 for the viewer, because the
  route isn't in the production build.

Still open:
- ~~A component's variants against its baseline waits for PRD 109 part A.~~ Done in PRD 111
  part A (below).
- ~~A header or footer test is compared on the header's or footer's own page.~~ Done in part C.
- ~~A test on one product's page is compared on the general Product page.~~ Done in part C.
- The workshop's component view keeps its own width controls.

### A component's variants (PRD 111, part A, 2026-12-03)

A reusable component's variant against Current, or against another variant, is now a compare.
PRD 111's Ready to review links to it.

- `GET /api/admin/compare/components/{componentId}/{side}` (`compare/routes.ts`, the service's
  `componentSide`) returns `main` (the draft main) or `c.<variantId>` as a page side: the
  component's `variantTree` with no header or footer, in the draft site styles, with its images.
  Behind `requireAdmin`, `private, no-store`. A side `compareComponentSideSchema` refuses is 400,
  a missing component or variant 404.
- `/admin/design/compare?component=component:<id>&variant=<id>&base=<id>` draws it
  (`VariantCompare` in `compare/view.tsx`), with menus for each side. The frames
  (`/admin/design/compare/frame?component=…&variant=…`) read the side through that route, so the
  address only names it. There's no share link for these sides; a public link can't name one.

### Part C (2026-12-04)

Compare's open items: variant pairs reached from where variants are listed, header and footer
tests on a real page, and a product test on its product.

- **Variants against their baseline.** A reusable component's variant pair (PRD 111, part A) is
  now one click from its card in the component's view: **Compare** opens it against Current.
  PRD 109's code variant files (part B) are a new pair,
  `/admin/design/compare?component=<workshop id>&file=<slug>&baseFile=<slug>` (`CodeVariantCompare`
  in `compare/view.tsx`), reached from **Compare** on each file in the row and from the
  "Showing …" line once one is open. Both sides are the workshop's own frame drawing the file,
  so a file is comparable wherever it's in the build. An Explore or design task's variant is one
  of the two (PRD 109: a reusable component's variant in part A, a code variant file in part B),
  so either compares against its baseline.
- **Header and footer tests on their own page.** `PageCompare` moves a section test on a site
  part off the part's own page (empty in the middle) to the home page, or the first published
  page with an address of its own (`pageHasAddress`), and a **Page it's drawn on** menu draws it
  on any other.
  The server already accepted any page for such a test.
- **A product test on its product.** The server adds `store` to a product test's sides
  (`store.productStore`): the product's store page as visitors see it. The frame puts it in
  `SiteContext`, so Product details draws that product. A product not on sale, and the page's
  draft, live and version sides, draw the general Product page.

Notes:

- Compare names a code component by its manifest record (`code`) rather than the workshop
  entry, and lists its files with `useCodeVariants` from `explore/code-variants-list.ts`, apart
  from the row's cards, so opening Compare loads neither the feature workshops nor the row.
- "Runs on every page" is one rule, `runsOnEveryPage` (contracts), for the server's check and
  Compare's page menu.
- A share link of a product test carries the visitor view only ('active', listed), so it never
  shows a draft product.
- No migration, no new route.

Open items:

- The experiment's own **Compare variants** (`experiments/compare.tsx`) previews each arm at the
  test's page path, so a header test still opens on the header's page there and a product test
  on the general Product page. Compare itself handles both.
- A product test's arm against the page's live or draft side draws the general Product page on
  that side: only an experiment's side names the product. The pair the test opens with, control
  against a variant, shows the product on both.
- A test on a course page is still compared as Compare draws that page.
- The workshop's component view keeps its own width controls.

### Part C in production (2026-12-04)

Live in #206 (a1768a6e); server and web deployed with the Ghost comparison fix (#208, e524e955).
- No migration and no template point: the site patch's only change was #208's
  `/compare/starter-vs-ghost`.
- The web bundle serves the component view's Compare and the page picker (**Page it's drawn
  on**), and the changelog shows the entry.
- The open items above stay open.
