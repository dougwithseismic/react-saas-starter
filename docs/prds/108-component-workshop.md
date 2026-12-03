# PRD 108: The workshop — any component isolated, at three widths, in all its states

## Goal

The user, 2026-12-02 (see PRD 107 for the full ask): "We have the baseline and then lots of
different components … so we can design all we want and visually tweak just like the pages."

Before anyone can tweak a component or compare variants of it, they need to see it alone: at a
phone, tablet and desktop width, in every state it can be in (default, hover, focus, disabled,
loading, empty, error), with its props and the site's tokens to hand. That is the workshop. Every
later PRD in the batch builds on it. Explore (109) adds variants next to the baseline, compare
(110) puts two renders side by side, and annotate (111) pins notes onto a render.

## Market gaps this aims at

- Developers isolate components today with a separate workshop tool such as Storybook. It runs as
  its own app with its own stories and config, and designers rarely open it.
- Hexby's Component View isolates a component at Desktop, Tablet and Mobile, with its source in a
  code dock, and reaches states by asking the agent to "Show all states". It documents no prop
  editing (teardown in `docs/MARKET.md`).
- Here, states are typed files next to the component, and they're part of the test suite. The
  workshop sits in the admin beside the page editor. Site blocks get it for free from the
  catalogue examples they already have.

## Locked decisions

### Workshop files

- A component opts in with a colocated `<name>.workshop.tsx` that exports
  `workshop(Component, { states, widths? })` from `@repo/ui/workshop`:
  - `states` is a record of named prop sets, typed against the component's props: `default`
    always, plus any of `hover`, `focus`, `disabled`, `loading`, `empty`, `error` and custom names;
  - forced pseudo-states (hover, focus) apply through a wrapper that sets data attributes the
    styles already honour, or `:hover` emulation where they don't;
  - a state can wrap the component in providers (a query client with fixed data, a router at a
    path) through a `frame` option.
- **Site blocks** need no file. Their workshop entries come from the block catalogue's examples,
  plus `empty` from the schema's defaults.
- **UI kit:** every component in `packages/ui/src/components` has a workshop file. A coverage test
  fails when one is missing, the way the feature catalogue's test fails for a feature without docs.
- **Feature components** opt in. The design map (PRD 107) shows the ones that haven't.

### Component view

- Opened from the map, from Components, or by URL: `/admin/design/c/<id>?state=…&width=…`. All
  view state is in the URL.
- The component renders in an isolated frame (an iframe on the app's own origin, so its real CSS
  applies) at **390**, **768** and **1280** px. It shows one width or all three side by side, plus
  a custom width with a drag handle.
- A **states grid** shows every state at the chosen width, and clicking one focuses it.
- A **theme** control switches light and dark where the app has both. Site blocks render with the
  site's styles (PRD 77B) and the chosen page background.

### Live props and tokens

- **Props panel:**
  - site blocks get the same fields the page editor shows, generated from the block's schema;
  - code components get a typed form for the state's props: text, numbers, booleans, enums from
    the props' literal unions, and JSON for anything else.
  - Edits are live in the frame and kept in the URL until reset. Nothing is saved: saving a set of
    props as a named alternative is a variant (PRD 109).
- **Tokens panel:** every CSS custom property in `packages/ui/src/tokens.css` and the site's
  styles, with live editing.
  - Site style tokens save through the existing site-styles flow and its permissions.
  - App tokens are code. **Copy as CSS** gives the changed lines, and **Ask your agent** creates a
    design task (PRD 109) with the diff. The browser never writes files.
- **Code dock** (local only): the component's source, read-only, from a dev-only route that's off
  in production.

### Visual checks

- `pnpm test:visual` renders every workshop state at each width in Playwright and compares
  screenshots against committed baselines. Updating them is `pnpm test:visual --update`.
- CI runs it for `packages/ui` and the site blocks. Feature components join when they add a
  workshop file.

## Acceptance criteria

- WHEN an admin opens the Button's component view THEN it SHALL render at 390, 768 and 1280 px in
  each of its states, with hover and focus shown forced.
- WHEN a UI kit component has no workshop file THEN `pnpm verify` SHALL fail and name it.
- WHEN an admin edits the Hero block's title in the props panel THEN the frame SHALL update live,
  the URL SHALL hold the edit, and no page SHALL change.
- WHEN an admin changes `--color-accent` in the tokens panel THEN every rendered component SHALL
  update at once. For a site style token, Save SHALL store it through site styles. For an app
  token, Save SHALL NOT exist; Copy as CSS and Ask your agent SHALL.
- WHEN the production build runs THEN the code dock's route SHALL not exist.
- WHEN a workshop state changes how a component looks and its baseline isn't updated THEN
  `pnpm test:visual` SHALL fail with a diff image.

## Parts

- **Part A:**
  - the workshop format and `@repo/ui/workshop`;
  - workshop files for the whole UI kit, with the coverage test;
  - site blocks from catalogue examples;
  - the component view with widths, the states grid and theme;
  - docs and the changelog.
- **Part B:** the props panel, the tokens panel and the code dock.
- **Part C**, in two:
  - **C1:** workshop files for the most-used feature components (from the map's usage counts),
    shown live in Design → Components, the component view, the page map and `get_design_map`;
  - **C2:** `pnpm test:visual` with baselines in CI, and a public **Components** page on the
    marketing site that shows the starter's UI kit live, part of PRD 106's "the site shows itself
    off".

## Implementation Notes

### Part A (2026-12-02)

Where things live:

- **UI kit**:
  - `packages/ui/src/workshop.tsx` (`@repo/ui/workshop`): `workshop()`, `WorkshopState`,
    `forcePseudoStates` and `workshopWidths`;
  - `packages/ui/src/workshops.ts` (`@repo/ui/workshops`): `uiWorkshopFiles` and `uiWorkshopFor`;
  - 19 workshop files: one beside each of the 18 files in `packages/ui/src/components`, plus
    `index.workshop.tsx` for the components `index.tsx` declares itself.
- **Web**: in `apps/web/src/features/design/`, `workshop.ts` (entries, a block's states, frame
  messages), `component-view.tsx`, `live-frame.tsx`, `frame.tsx` and `block-frame.tsx`. `card.tsx`
  now draws `LiveRender` and links the whole card, and `canvas.tsx` sets `LiveCards` and swallows
  the click that ends a pan. The router gains `adminDesignComponent` (`design/c/$id`) and the
  root-level `designFrame` (`/admin/design/frame`, behind `AdminGate` and `requireSession`), and
  allows `:` in path params.
- **Tests**: `apps/web/tests/workshop.test.tsx` (coverage, every state drawn, forced selectors,
  block states) and `apps/web/tests/e2e/workshop.spec.ts`.
- **Docs**: handbook page 45.
- No server change, no migration, no new dependency.

Decisions made while building:

- **Forced states rewrite the CSS, not the components.** `forcePseudoStates` copies every rule
  that uses `:hover`, `:focus(-visible/-within)` or `:active`, with the pseudo-class swapped for
  `:is([data-workshop-force~="…"] *)` (same specificity), inside the same `@layer` and `@media`.
  `@media (hover: hover)` is unwrapped so forced hover shows on touch devices. A MutationObserver
  on `<head>` writes the copies again when styles change. No component carries a workshop
  attribute. The "data attributes the styles already honour" route was dropped: the kit's styles
  honour none.
- **Coverage by export, not just by file.** The test fails when a component file has no
  `.workshop.tsx` beside it or no entry in `uiWorkshopFiles`, and when any PascalCase export of
  `@repo/ui` is neither an entry nor a listed `part`. Either way it names what's missing. Parts
  (a menu's items, a table's cells) draw inside their owner's states. A part's id opens the
  owner's view, headed "in Card's workshop" for `ui:CardHeader`. The 69 entries cover all 130
  exports.
- **Site blocks' states.** `default` is the Insert tab's content (`templateProps`), `example` the
  catalogue's example, and `empty` the schema's defaults. Basic blocks (Heading, Text, Image…)
  have no catalogue entry and no template, so their default would equal their empty: they get
  `default` only.
- **Blocks draw as a shared part.** The Page primitive's `min-height: calc(100dvh - 98px)` fed
  back through the iframe's reported height and grew every frame to its cap. `SiteContext.part`
  (which only the Page primitive reads) turns it off, so a frame is as tall as its block.
- **One frame per width, not per state.** A frame draws every state stacked under its name, so
  three widths cost three iframes. Overlays (a workshop with `minHeight`) are the exception. Each
  state gets its own frame there, since a dialog is centred in the viewport. Kept loaded at three
  widths, that was 18 app instances for SelectTrigger (review of #144). So an overlay opens at its
  first width (`width=all` shows three), and its frames unload off screen and draw under the live
  cards' limit of 12.
- **The view doesn't wait for the manifest.** It only reads it for the file and line, so a dev
  server without one (503) still shows the workshop.
- **The view talks to frames by `postMessage`.** Theme and background go over as a `view` message
  so switching doesn't reload the frame. The frame's address only carries them for the first
  draw. Messages are checked by origin and source window both ways.
- **The frame holds focus.** Radix focuses a dialog's first field (`focus()` and `select()`) on
  mount, which pulled the view's focus into the frame and scrolled the page. The frame patches
  `focus`, `select` and `scrollIntoView` to wait until its document has focus.
- **Live cards: 75% zoom, 12 at once, 2 loading.** Thresholds were picked by eye and by memory on
  the starter's 130 UI kit records. Cards unload off screen, keep their slot when not live, and
  the live render is `inert`. The whole card is now a link, and a pan or pinch swallows the click
  it ends with. The flag clears right after the pointer is let go, so a pan that ends without a
  click (middle button, touch) doesn't swallow the next one.
- **Theme where there are two.** UI kit components always get the Light/Dark control. A site
  block gets it only when the site's draft styles have dark mode on (PRD 77B). The frame then sets
  `data-scheme` as the editor's canvas does. A block starts light, whatever the admin's own theme.
- **Ids keep their colon in the address** (`pathParamsAllowedCharacters: [":"]`), so
  `/admin/design/c/ui:Button` reads as written. `%3A` still works.

Seams for parts B and C:

- `WorkshopState` takes a `props` override: the props panel's live edits go there. `workshopSearch`
  is where its URL state goes.
- `ViewMessage` is where live token edits will travel to frames without a reload.
- The component view's toolbar and stage are separate, so a panel can sit beside the stage.
- `pnpm test:visual` can load `/admin/design/frame?id=…&state=…` at each of a workshop's `widths`.
  Each frame reports its height when drawn (`data-ready` on the iframe).

Open items:

- Each live card is a full app instance in an iframe. Twelve at once was smooth on a laptop, but
  low-memory phones may struggle. The cap is one constant (`drawTurn` in `live-frame.tsx`), shared
  by live cards and a view's frames per state.
- Known: forced copies come after the rules they copy, at the same specificity, so where an
  element in a forced state is also disabled, forced hover beats its `disabled:` styles. Left as
  is (review of #144).
- If the session expires while a view is open, a frame's next 401 redirects that frame to sign-in.
  The view itself handles it the same way on its next query.
- WebKit reports a fetch cut short by a removed iframe as an "access control checks" page error.
  The e2e specs ignore that message, as other specs do for navigations.
- Feature components, the props panel, the tokens panel, the code dock, `pnpm test:visual` and the
  public Components page are parts B and C.

### Part A in production

Merged as 57193148 (#144) and deployed 2026-12-02, with no migration and no site patch. A review
before merge found no blockers. Two should-fix items were fixed first:

- `ui:constructor` and similar names resolved off the object prototype and crashed the view.
- Overlay entries loaded one frame per state per width, uncapped (18 app instances for
  SelectTrigger). They now open at one width and share the cards' limit of 12.

Four nits were fixed too: a guarded `@import` read, the pan flag swallowing the next click, `inert`
thumbnails, and the view no longer waiting on the manifest.

Read-only checks as the demo viewer:

- `/admin/design/c/ui:Button` shows Button (UI kit, `packages/ui/src/components/button.tsx:49`)
  with 17 states at 390, 768 (93%) and 1280 (56%) px. Hover, focus and active are shown forced.
  All three frames rendered, with no page-level overflow.
- `/admin/design/c/ui:constructor` says there's no such component.

Known: the 300 px `rootMargin` has no effect inside the canvas or the view's scroll container,
because the container clips first, so frames load as they come on screen.

### Part B (2026-12-02)

Where things live:

- **Web**, in `apps/web/src/features/design/`:
  - `live-view.tsx`: the view's part B (toolbar buttons, the inspector, the dock, and edits kept
    in the URL);
  - `live-edits.ts`: the URL encoding, `propsPatch`, `readLiveMessage` and `liveTokensCss`;
  - the inspector and its panels: `inspector.tsx`, `props-panel.tsx`, `block-props.tsx`,
    `tokens.ts` and `tokens-panel.tsx`;
  - `code-dock.tsx`.
  - The shared files changed only additively:
    - `workshop.ts` gains the `LiveMessage` type;
    - `frame.tsx` takes `live` messages;
    - `live-frame.tsx` sends them;
    - `block-frame.tsx` takes a patch and styles;
    - `search.ts` gains `panel`, `code`, `props` and `tokens`;
    - `component-view.tsx` lays out as a grid with the inspector and dock.
- **Server**:
  - `modules/design/source.ts` is the dev-only `GET /api/admin/design/source`, mounted in
    `app.ts` outside production;
  - `tsdown.config.ts` defines `SERVER_BUILD`, which drops the mount, and fails the build if the
    route is still bundled;
  - the manifest generator records literal unions as `values`.
- **Contracts**: `designPropSchema.values`, `designSourcePath`, `designSourceLimits` and
  `designSourceSchema`.
- **UI kit**: exports `./tokens.css`, which the tokens panel imports `?raw`.
- **Tests**:
  - `apps/server/tests/unit/design-source.test.ts` covers the refusal, roles and traversal;
  - the manifest test covers literal unions;
  - `apps/web/tests/workshop-live.test.tsx`;
  - `apps/web/tests/e2e/workshop-live.spec.ts`, a sibling of the part A spec so it rebases
    cleanly beside PRD 107B.
- No migration, no new dependency.

Decisions made while building:

- **Block props.** A site block's props come from a hidden Craft editor holding only that block.
  Its `related.settings` is the page editor's own panel, so the fields aren't forked. The editor
  loads in `useEffect`, after the panel subscribes. In `useLayoutEffect` the panel never saw the
  block arrive. An editor reporting the patch it was given changes nothing, so it can't loop.
- **The URL.** An edit is base64url JSON of only the differences, capped at 4000 characters a
  param. Over the cap it still shows, with a note, but isn't kept. Picking another state resets
  props.
- **Tokens.** `@theme inline` aliases aren't emitted by Tailwind v4, so editing `--color-accent`
  edits `--accent`. Live CSS outweighs `tokens.css` by selector weight (`:root:root`, and
  `:not(...)` for light), not by order, since a lazy chunk can add its sheet later.
- **Values reaching a frame are validated:**
  - a token's name must be a custom property, and its value has no `; { } < > \` and calls no
    `url()` or other function that loads a file;
  - props must be plain JSON, and only what the panel could have made: a UI kit state's own data
    props and its declared simple props, or a block's schema fields. Never a handler, `ref`, `key`,
    `style`, an address, `srcDoc` or `dangerouslySetInnerHTML`, and at any depth no
    `dangerouslySetInnerHTML` or `javascript:` address (`livePatch`, applied in the frame);
  - site styles go through `siteStylesSchema`.
- **Review fixes.** Review found that a link's `props` could set `dangerouslySetInnerHTML` on a UI
  kit component and run script as the admin. The frame now filters as above, and a unit test and
  an e2e test cover that payload. Also from review:
  - token edits in the URL are read one by one, so one bad value no longer drops them all;
  - a typed value loses a trailing `;`, and a value that breaks out or loads a file shows an
    inline error instead;
  - the code dock is for the `admin` role only, not the demo viewer;
  - the build guard's marker is checked against the route's message by a test.
- **Saving site colours** goes through `useSiteStylesDraft().update`, the Styles tab's flow. Its
  PUT is refused for the demo viewer by the read-only middleware, and the panel hides Save for it.
- **The local-only check** reads the socket address the entry point sets. It also needs a loopback
  host name and origin, and refuses forwarding headers that name another machine. That way a
  phone on the LAN, or a DNS rebind to 127.0.0.1, is refused even though it reaches the dev
  server.
- **Ask your agent is left out.** No design-task mechanism exists yet (PRD 109). The acceptance
  criterion "Copy as CSS and Ask your agent SHALL" exist for an app token is **still open**: Copy
  as CSS is done, and Ask your agent waits for PRD 109's design tasks. *Done in PRD 109 part A:*
  the tokens panel's Ask your agent opens Explore with the changed lines ready to send.
- **Polish:**
  - token names wrap at hyphens instead of being cut;
  - the inspector reuses `SidePanel`, `PanelSection` and `PropertyRow`, as the page editor's
    settings do;
  - on a phone it's a bottom sheet, up to 62dvh, with no page-level overflow.

Known:

- A block field that uploads an image or creates a form writes to the media library or the forms
  list, as it does in the page editor. The block itself is never saved.
- Locally, `workshop.spec.ts`'s "Components cards … from the keyboard after a middle-button pan"
  fails on desktop Chrome. It fails on a clean checkout of the base commit too, so it isn't part B.

### Part B in production (2026-12-02)

Merged as eede138c (#148), deployed 19:46Z (server and web SUCCESS). No migration, no site patch.
Gated locally because GitHub Actions is off: `pnpm verify` green on 007c982c; the whole e2e suite
had 1165 passed and 1 failure, a WebKit console message in `page-folders.spec.ts` from requests
cancelled mid-navigation. That spec isn't touched here and passed 3 of 3 on its own.

Checked read-only in production as the demo viewer:
- `/admin/design/c/ui:Button?state=default&panel=props&props=…` with a link carrying
  `children: "Prod check"` and a `dangerouslySetInnerHTML` image whose onerror sets a flag on the
  parent. All three frames (390, 768, 1280) show the button as "Prod check", the props panel reads
  `children=Prod check`, and no `img[src=x]` is in any frame. The flag stays unset.
- `panel=tokens` lists the app tokens from the UI kit's `tokens.css` in 13 groups (Surfaces 13,
  Text 8, Controls 13, Accent and status 12, …, Tailwind theme 47), with search and Copy as CSS.
- The Source button doesn't show for the demo viewer. `GET /api/admin/design/source` answers 404
  in production: the dock serves files only on a local checkout.
- While the browser pane is hidden, a background tab in it can stay on the boot screen. That's
  the pane, not the app: fronting the tab loads the page normally.

Open: "Ask your agent" waits for PRD 109 (since shipped in PRD 109 part A); part C (visual
checks, feature components, the public Components page).

### Part C1 (2026-12-02)

Feature components in the workshop: the app's own pieces from `apps/web/src/features`, drawn live
from `.workshop.tsx` files like the UI kit's, as the kind `feature`.

**The selection rule.** An exported component under `apps/web/src/features/` is in scope when five
or more of the web app's files import it (tests and workshop files don't count), outside four
folders:

- `site/`: site blocks already draw from the block catalogue;
- `editor/` and `design-system/`: their pieces need the page editor's or the design system's
  whole context to draw;
- `design/`: the workspace itself.

That gives 29. Twenty-five have workshops (uses in brackets):

- Admin lists, `admin/list.tsx`: EmptyRow (27), ListToolbar (25), Tile (15, `admin.Tile`),
  SelectableRow (13), Fact (12), Inspector (12), Pager (12), ClickableRow (8);
- Media: MediaPicker (11), FileButton (7);
- Agent tools, `agent-tools/agent-handoff.tsx`: DraftedByAgent (10), AgentToolMode (8),
  ConnectClaudeCode (8), AgentPrompt (7);
- Answers: AnswerMarkdown (9), AnswersHero (7), HeroCrumbs (6);
- Affiliates: CopyButton (7, `affiliates.CopyButton`);
- Store: MoneyInput (7), GroupField (6), StoreTabs (6), CartLink (5), PreviewLabel (5);
- Audience: Spinner (6), EmailForm (5).

Four are left out, each with its reason in `featureWorkshopsLeftOut`:

- `AnswersFrame` is public page chrome that reads the published site and sets the document's
  language;
- `GlossaryTerms` and `EditorMedia` are providers (EditorMedia fetches the media manifest);
- `MarkdownEditor`'s link search, link checks, pickers and uploads all read the server.

Where things live:

- **Web:**
  - twelve workshop files beside their components (`admin/list`, `affiliates/links`,
    `agent-tools/agent-handoff`, `answers/markdown`, `answers/ui`, `audience/email-form`,
    `audience/fields`, `media/picker`, `media/tiles`, `store/admin/shared`, `store/cart/link`,
    `store/cart/preview-label`);
  - `features/design/feature-workshops.ts`: the registry, the threshold, the folders skipped,
    the exclusions, and `featureWorkshopFor`;
  - `features/design/feature-frames.tsx`: `inTable`, `onSite`, `onSiteInset`, `pinnedIn` and
    `SeededQueries`;
  - `features/design/entry.ts`: `entryFor`, any record's workshop entry, feature components'
    included;
  - small hook-ins: `card.tsx`, `component-view.tsx` and `page-map.tsx` take entries from
    `entryFor`, and share the badge; `frame.tsx` loads `entry.ts` only for a feature's id, and
    keeps files chosen or dropped from going anywhere; `live-view.tsx` (a part's owner keeps its
    kind); `layout.ts` (the use count); `page.tsx` (the column title).
- **Contracts:** `feature` in `designKinds`, labelled "Feature", and `isDesignComponent` for the
  kinds the app's files import (UI kit and feature).
- **Server:**
  - the manifest generator lists feature components and fills routes' `renders` with the feature
    components their page imports;
  - `get_design_map` takes `kind: "feature"` and gives a feature component's uses and screens.
- **Tests:** `apps/web/tests/feature-workshops.test.tsx` (coverage, registry, lookups, and every
  state drawn with any request failing the test), a feature test in the manifest test, the
  integration test's fixture and a `kind: "feature"` search, and
  `apps/web/tests/e2e/workshop-features.spec.ts`.
- No migration, no new dependency, and no existing component file changed.

Decisions made while building:

- **Only components with a workshop are listed.** The generator found 514 exported components
  under `features/`. Listing them all would put about 490 name-only cards on the canvas, which is
  what the workshop exists to replace. A feature component is in the manifest when its sibling
  `.workshop.tsx` has an entry with its name, so the 25 above are the kind.
- **Ids.** `feature:<Name>`, or with the fewest leading folders (then the file name) that tell a
  duplicated name apart, joined with dots: `feature:admin.Tile`. Every component counts towards
  that, with a workshop or not, so an id doesn't change when another component gets one. Dots,
  not slashes, because the router encodes `/` in `$id`.
- **No server in a frame.** States take typed fixtures through props. The media picker reads
  TanStack Query, so its frame gets a client of its own, seeded for the picker's exact first-page
  key (`mediaListOptions`) with every fetch, retry and refetch off. The frame stops a file chosen
  in any file input or dropped anywhere, as it already held links and forms, so nothing uploads. The email form's send is a no-op that resolves after
  600 ms. The smoke test replaces `fetch` and XHR with functions that fail the test.
- **Live edits go through the existing path.** A feature's frame takes props from the link only
  through `livePatch` and `stateAllowed`, the same as a UI kit component. Nothing new reads the
  URL.
- **Site pieces** (the answers hero, markdown, cart link) draw inside `.site` with the site's CSS,
  imported by `feature-frames.tsx`. That CSS is scoped to `.site`, and the feature workshops load
  only with Admin → Design's lazy chunks, never with the public site.
- **Feature code loads only where it's drawn.** The feature workshops pull in app code (the
  markdown renderer, the media picker, site CSS). `workshop.ts`, which every frame and Admin →
  Pages' previews import, doesn't import them: `entry.ts` does, for the design page and the
  component view, and the frame loads it only for a `feature:` id.
- **Fixed things** such as the admin inspector are held in a box with a transform
  (`pinnedIn(240)`), so `position: fixed` stays inside the frame.

Open for C2: visual baselines for these states, the public Components page, and the Map graph.

### Part C1 in production (2026-12-02)

Merged as 310768d5 (#152), deployed 22:34Z (server and web SUCCESS). No migration, no site patch.
Gated locally: `pnpm verify` had one web vitest timeout under load (`ssr-store.test.tsx`), and
each step re-run alone passed (web 951/951 with a 30 s timeout, server 886/886, build, site
styles). The whole e2e suite had 1182 passed and 2 failures that fail the same way on main at
d52d6329: `design-compare.spec.ts:313` (Difference lights pixels on an unchanged page) and
`workshop.spec.ts:354` (Enter on a card doesn't open it). Those are being fixed separately.

Checked read-only in production as the demo viewer:
- `/admin/design?view=components&kind=feature` lists 25 feature components in 8 groups (Admin 8,
  Affiliates 1, Agent tools 4, Answers 3, Audience 2, Media 2, Store 5), with usage counts from
  EmptyRow's 27 files down to EmailForm's 5, drawn live once zoomed in.
- `/admin/design/c/feature:MediaPicker` draws its default, empty and loading states. The default
  frame shows the six sample images from its own query cache, and the frame's resource timing
  lists no `/api/` request.

Open: part C2 (`pnpm test:visual` baselines, the public Components page, the Map graph).

### Part C2 (2026-12-03)

Visual checks for every workshop state, and the UI kit live on the site at `/ui-kit`.

**`pnpm test:visual`.** It screenshots every workshop state at each of its widths in the
workshop's own frame, and compares each shot with a committed baseline.
`pnpm test:visual --update` writes the baselines that changed and deletes the ones no state
draws any more.

- **Web:**
  - `apps/web/tests/visual/`:
    - `run.ts`: the two steps;
    - `index.test.ts`: lists the entries under vitest, because they live in code only Vite can
      load, and checks the skip list;
    - `visual-index.ts`: the list's shape, where it's written and the baselines' names;
    - `workshop.spec.ts`: the shots;
    - `skips.ts`: what's left out and why;
    - `baselines/darwin/`: 1,563 PNGs, 14.3 MB in all (site blocks 10.6 MB, the UI kit 2.4 MB,
      feature components 1.3 MB).
  - `apps/web/playwright.visual.config.ts`: Chromium only, no retries, zero pixels of difference,
    and the baselines under a folder per platform.
  - `frame.tsx` sets `data-drawn` on `<main>` once its states have committed. A `Drawn` marker
    inside the same Suspense boundary commits with them, so a lazy block or feature chunk is in
    before the shot. A state's name button carries `data-workshop-label`, which the run hides.
  - `packages/ui`: the Tooltip takes `open`, and its workshop's open state uses it. The context
    menu's open state still sends `contextmenu`.
- **Root:** `pnpm test:visual` passes its arguments to the web app's script.
- Every UI kit entry, site block and feature component is in the run: 205 entries (69 UI kit,
  111 blocks and 25 feature components) and 1,563 shots, about six minutes with four workers.
  One entry is skipped: `block:UiKit`, whose gallery loads after the frame has drawn and whose
  components are each checked as a `ui:` entry.

**`/ui-kit`.** A template page, a `PageHero`, the `UiKit` block and `LetsTalk`. Each UI kit
workshop gets a card, in eight groups (Basics, Forms, Menus and overlays, Navigation, Data,
Feedback, App chrome, Patterns). A card draws one state in a `LiveFrame` at least 390 px wide,
scaled to the card. Its state buttons draw another state, and Light and Dark switch every frame's
theme without loading it again.

- **Web:**
  - `features/design/kit-frame.tsx` at `/ui-kit-frame`: the workshop's frame
    (`WorkshopFrame`, split out of the route component in `frame.tsx`) with no admin gate. Its
    search (`uiKitFrameSearch`) takes only `id`, `state` and `theme`, and drops any id that
    isn't `ui:`, which then draws "no workshop";
  - `live-frame.tsx` and `frameSrc` take the frame's path; the root route treats
    `/ui-kit-frame` as a frame (bare and untracked);
  - `site/blocks/pages/ui-kit.tsx` (the block, with labels as its only props) and
    `ui-kit-gallery.tsx` (a lazy chunk, loaded once the page has hydrated);
  - `lib/frame-session.ts` lends a visitor's `null` session too, and `sessionOptions` takes it,
    so a frame on the public page never asks for the session.
- **Contracts:** `uiKitPage` in the template (after the changelog), `uiKit` in `sitemap` (the
  template's paths), `UiKit` in `siteBlockNames`, and `ui-kit-frame` in `appPaths` and
  `reservedPaths`.
- **Server:** `template-versions.json` regenerated. The template is point 43 (main had 42); the
  lead renumbers it at merge. Besides adding `ui-kit`, it refreshes `/` and
  `/customers/this-site`, which count the site blocks (`siteBlockNames.length`). No migration,
  no new dependency.
- **Tests:** `apps/web/tests/e2e/ui-kit.spec.ts` (desktop and mobile), and a `null` session case
  in `tests/design-frames.test.tsx`.

Decisions made while building:

- **No CI job.** GitHub Actions are off, so the baselines are drawn by Chromium on macOS and
  checked locally before merge. Another platform gets its own folder.
- **The page is `/ui-kit`, not `/components`.** PRD 78 part A's feature page took
  `features/reusable-components` (the editor's reusable components), and "components" alone
  would read as that.
- **A public frame of its own.** The admin frame stays behind the admin gate. The public one
  draws the same component, but only for a `ui:` id, from the workshop files alone, so it reads
  nothing private. A visitor's frames borrow the page's `null` session rather than each asking
  the auth endpoint, whose rate limit the page shares.
- **The Tooltip takes `open`.** Its workshop used to open it with a synthetic `pointermove`, and
  React's StrictMode cleanup cleared Radix's open timer, so the open state sometimes drew shut.
  A controlled `open` draws it open every time.
- **Masks.** Images, video, canvas and nested frames are masked grey: their contents aren't the
  component's look, and photos would make the baselines heavy.
- Each frame still asks for the cookie banner's mode once as it loads, as every copy of the app
  does when its page doesn't carry the mode, which the dev server's never does. In production the
  shell carries it, so a frame asks only on a regional banner the visitor hasn't answered.

Open:

- 67 site block states draw nothing in the workshop (a 1 px cell): 42 defaults and 25 empties.
  They're the blocks that read the server (courses, members' pages, the store, the newsletter,
  answers, the glossary) and containers or embeds with nothing in them until content is added
  (Grid, Item, Tabs, Slideshow, the split test, image, video, map and HTML embeds). Their
  baselines hold that, so a block that starts drawing shows as a change. Giving them fixtures is
  workshop work, not the visual run's.
- Each frame asks for the cookie banner's mode once as it loads (above). The fix would be for a
  frame that borrows its page's session to skip that too (`askServer` in `lib/consent.ts`), but
  that also changes Admin → Design's page previews (no banner or custom code there on a regional
  banner), so it's left for a decision.
- No link to `/ui-kit` in the site's header or footer yet.
- The Map graph shipped with PRD 107 part C.

### Part C2 in production (2026-12-03)

Merged as e829a48a (#159) and deployed. There is no migration. The site patch (template point 43)
added `/ui-kit` and replaced `/` and `/customers/this-site`, neither of which had been edited. It
left `/store/product` alone because that page has unpublished changes, and a second dry run found
nothing left to do.

What was checked in production:
- `/ui-kit` shows 69 component cards in 8 groups, with a light and dark switch. Frames load as they
  near the screen, and the first three drew (`main[data-drawn]`).
- `/ui-kit-frame` carries `<meta name="robots" content="noindex">`. Asked for a non-UI-kit id
  (`route:/admin/users`), it draws "This has no workshop."

With C2 live, every part of this PRD is done. The open items above stay as follow-ups.

