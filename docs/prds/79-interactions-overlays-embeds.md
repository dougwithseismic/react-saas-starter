# PRD 79: Interactions, overlays and embeds

## Goal

Framer's effects panel (hover, press, appear, scroll, loop), overlays, lightboxes, slideshows and
embeds are what make its sites feel alive. We have appear/scroll motion presets but no editable
hover/press, no overlays and no embeds.

## Locked decisions

- **States**: Hover and Pressed style buckets editable in the Style panel with a transition
  (duration, easing, spring); the model's `hover` bucket already exists.
- **Overlays**: a modal, drawer or banner made of primitives, opened by a click on any layer, on
  exit intent, after N seconds, after scrolling X%, or by PRD 61's country triggers; frequency caps
  per visitor; can hold a Form (PRD 73) — popups that capture leads, measured by the analytics
  registry and testable.
- **Lightbox** on images and galleries; a generic **Slideshow/Carousel** primitive (autoplay,
  arrows, dots, drag, loop); **Tabs** and **Accordion** primitives.
- **Embeds**: YouTube and Vimeo (privacy-enhanced, poster first), Loom, Google Maps, and an HTML
  embed in a sandboxed iframe (admins only, allowed in `isSafeUrl` by a strict per-provider list).
- **Scroll effects**: transform on scroll (move, scale, rotate, opacity) and parallax on any
  primitive, honouring reduced motion.

## Parts

Split 2026-11-30 so each ships on its own:

- **Part A: content primitives.** Embeds (YouTube and Vimeo privacy-enhanced with a poster first,
  Loom, Google Maps, and an admin-only HTML embed in a sandboxed iframe), Tabs, Accordion, a
  Slideshow/Carousel, and a lightbox on images.
- **Part B: states and scroll.** Hover and Pressed styles with transitions, and transform on
  scroll and parallax.
- **Part C: overlays.** Modals, drawers and banners with triggers, frequency caps and forms.

## Acceptance criteria

- WHEN a button has a Hover state THEN the live site SHALL animate to it on hover.
- WHEN an exit-intent overlay with a form is published THEN a desktop visitor moving to leave SHALL
  see it once per the frequency cap, and submissions SHALL carry the overlay as their source.
- WHEN a YouTube URL is pasted in a Video embed THEN the page SHALL show a poster that loads the
  player on click.

## Implementation Notes

### Part A: content primitives (built 2026-11-30)

Branch `autopilot/79a-embeds`. No migration: everything is page content.

**What was built**

- Seven primitives (`primitiveNames`, `layoutBlockNames`): `VideoEmbed`, `MapEmbed`, `HtmlEmbed`
  (`primitives/embeds.tsx`), `Tabs`, `Accordion`, `Slideshow` and their `Item`
  (`primitives/interactive.tsx`), plus a `lightbox` switch on `Image` (`primitives/lightbox.tsx`).
  Styles in `primitives/interactive.css`, from site tokens, in the `components` layer.
- `packages/contracts/src/embeds.ts`: the per-provider allowlist (`parseVideoUrl`,
  `parseMapPlace`), the addresses built from it (`videoEmbedSrc` on `youtube-nocookie.com` and
  Vimeo with `dnt=1`, `videoPoster` from `i.ytimg.com`, `mapEmbedSrc`), the editor's field parsers
  (`videoInput`, `mapInput`), `htmlEmbedSandbox` and `embedIssue`, which `pageContentSchema` runs
  on every node, so a save is refused with the same words the field shows.
- Video: poster first (the layer's own poster, YouTube's frame once consent allows, or a dark
  card with "Plays from YouTube" until then), a labelled play button, the player only on press,
  focused; `ratio` 16:9 by default. Map: a lazy iframe titled "Map of <place>", its address
  rebuilt from a place or a checked `pb`, in a sandbox with `strict-origin-when-cross-origin`.
  HTML embed: `srcdoc` in `sandbox="allow-scripts allow-popups"`, a height or fit-to-content
  (the body's height posted from the frame, which also answers a "measure" request; accepted only
  from that frame's window), up to 20,000 characters.
- Consent (with PRD 80 part D's banner): maps and HTML embeds load once `useConsent().allowed`
  or after their own "Show map" / "Load content" button; until then, and always in the server's
  HTML, a placeholder the same size with one line on where it loads from, "Open in Google Maps"
  for a place and "Cookie settings" (`reopen()`).
- Tabs (WAI-ARIA tabs with a roving tabindex and automatic activation, pills or line), Accordion
  (buttons in `h3`s with `aria-expanded`, one or several open, first open, cards or lines) and
  Slideshow (scroll-snap track, arrows, dots, mouse drag, loop, 1–4 per view, autoplay off by
  default and paused on hover, focus, off screen and in a hidden browser tab, still under reduced
  motion, with a pause button). Every panel and answer is in the server's HTML.
- Lightbox: the image becomes a button opening a modal `<dialog>` (loaded on first use) with
  Escape, Close (focused first), a focus loop over its buttons, arrows and swipe through the
  section's lightbox images, and focus back on the image shown. Inside a linked box the image
  stays part of the link.
- Editor: Insert groups Interactive (with three items each) and Embeds; a container's Style panel
  lists its items to select, reorder, remove or add (`features/editor/items.tsx`); clicking a tab,
  question or slide on the canvas selects it and shows it; nothing plays, autoplays or drags on
  the canvas. New field types: `code` (counted, refused over the limit) and `text` with `parse`
  (the video and map fields' inline errors). Clicking an Insert block adds it into the selected
  container only when that container takes it.
- Public docs: `/docs/embeds-tabs-and-slideshows`.

**Decisions**

- The allowlist is its own module rather than part of `isSafeUrl`: embed links need host and id
  shapes per provider, and the frame's address is rebuilt from the parsed id, so nothing pasted
  reaches an iframe `src`. Only https; no logins, ports, whitespace or backslashes.
- Maps use Google's keyless `?q=…&output=embed` for places, and accept Google's own embed links
  (`/maps/embed`), keeping only a `pb` of Google's characters; an old `output=embed` link becomes
  its place. Short `maps.app.goo.gl` links are refused with their own message, since following
  them would need a server request.
- Consent gates maps and HTML embeds but not the video's press of play, which is already a
  per-video choice; the server never knows consent, so it always renders the placeholder and
  the swap happens after hydration.
- Admin-only HTML needs no extra check: every page write already goes through `requireAdmin`,
  and agent tools are admin-audience. The code never touches the page's DOM; the canvas shows it
  as text.
- Items are ordinary layers (in Layers, any blocks inside) rather than a list prop, so tabs and
  slides hold real content and reuse the editor's selection, undo and drag.
- The slideshow scrolls natively (scroll-snap) instead of transforming a track, so touch,
  trackpads and keyboard scrolling work without code; `loop` rewinds to the start rather than
  cloning slides.

**Known limits**

- No Vimeo or Loom thumbnails (their APIs need a request); they show a neutral poster unless the
  layer has its own.
- Popups opened from an HTML embed inherit its sandbox, so a "pay now" widget that needs its own
  origin in a new window may not work; `allow-popups-to-escape-sandbox` was left out on purpose.
- On a site whose banner asks first, a YouTube video's own picture only shows after consent,
  and on sites that don't ask it appears just after hydration (the server's HTML has the plain
  card).
- `import_page` and `list_blocks` build pages from section blocks only, so they don't offer the
  new primitives; that needs a nested-layout import format.
- A Google Maps embed link (`pb`) has no place name, so its placeholder says "Map" (or its title)
  and offers no "Open in Google Maps".
- The slideshow's gap is fixed (16px, 12px on phones).

**Production** (live 0ee4b80, PR #70, deployed 05:45Z, verified 2026-11-30): no migration. The
editor's Insert tab lists Interactive (Tabs, Accordion, Slideshow) and Embeds (Video, Map, HTML
embed); /docs/embeds-tabs-and-slideshows answers 200; /about hydrates with no failed requests.
Checked from the read-only demo account, so no production page holds an embed yet and the
consent placeholders were checked only in local e2e. Before merging, a simplify pass folded in:
one code limit (`embedLimits.html` = `siteCodeLimits.code`) with the shared `CodeCount`, the
lightbox on `useScrollLock` and a shared `wrapTab`, closed accordion panels `inert` (the gallery
skips `[inert]`), one `specElement`, `isItemContainer` and `numberIn`, and fewer slideshow
re-renders. Gates: server 387/387, web 135/135, full e2e 431 passed and 17 skipped.

Left from that pass: the interactive and embed code still loads on every public page (lazy
loading needs a pre-hydration wait); per-primitive prop schemas and server-checked nesting
rules; the accordion's look shared with the home FAQ; `ratio` versus the style `aspectRatio`.

### Part B, locked: states and scroll (built 2026-11-30)

Branch `autopilot/79b-states-scroll`. No migration: everything is page content, in a layer's
`style`.

**What was built**

- `packages/contracts/src/layout.ts`: a `pressed` bucket beside `hover` (`styleStates`), the
  keys a state is offered (`stateStyleKeys`: fill, overlay, text and border colour, radius,
  shadow, opacity, `scale`, `rotate`, `translate`; `borderColor`, `scale` and `rotate` are new
  style keys, `rotate` in degrees), `style.transition` (`duration`, `easing`, `delay`;
  `transitionEasings` with `spring` and `bouncy` as `linear()` curves after a cubic-bezier
  fallback) and `style.scroll` (`transform` with `from`, `to` and a `range`, or `parallax` with
  a `speed`). `layoutIssues` refuses unknown keys, easings and ranges and numbers outside
  `transitionLimits` and `scrollLimits`, so pages, the API and agents' writes all get the same
  check.
- `compileStyles(styles, selector, view)`: Hover on `:hover` for fine pointers and on
  `:focus-visible`, Pressed on `:active` on top of it, moves only without reduced motion; the
  transition on every property a state sets (left out of the editor's resting canvas, so edits
  there show at once); the scroll effect as keyframes on `animation-timeline: view()` behind
  reduced motion and `@supports`, clipping sideways overflow on the page while it runs. The
  server's head carries it like any layer style.
- Style panel: Default / Hover / Pressed above the sections (`layout-panel.tsx`), a state's
  rows with inherited placeholders and reset dots, Reset, and Transition with Preview
  (`effects-panel.tsx`); "While scrolling" in Default with None / Move / Parallax, a range,
  start and end per value, parallax speeds and Preview. The canvas draws the selected layer in
  the state it's editing, replays transitions and plays a scroll effect once
  (`style-state.tsx`, `StylePreviewContext`), and never runs states or scroll effects otherwise.
  Shadow is also a Default row now, Overflow's Clip writes `overflow: clip`, and "While
  scrolling" names a layer around the selected one whose overflow is hidden or scrolls.
- Public docs: `/docs/hover-press-and-scroll-effects`.

**Decisions**

- Transition and scroll live inside `style`, so every primitive with styles (all but Spacer in
  the panel, which has no use for them) gets them without new props, and `merge` in the kit
  presets passes them through.
- States are not per breakpoint: a state's selector outranks the breakpoint rules, so one
  Hover holds at every width, and it inherits the Default value at the width on screen. Hover is
  for fine pointers only, since a tap would leave it stuck; keyboard focus shows it everywhere.
- A state moves the layer with the individual `scale`, `rotate` and `translate` properties, so
  it composes with a layer's own `transform` and with a scroll effect, which animates
  `transform` with `animation-composition: add`. The scroll fade animates `filter: opacity()`,
  also added, so it multiplies the layer's own opacity and a state's opacity still shows.
- A view timeline follows the nearest scroll container, and `overflow: hidden` makes one that
  never scrolls, which leaves a scroll effect inside it stuck. Clip therefore writes `clip`;
  stored `hidden` values (and template layers that use it) are left alone, and the panel warns.
- Reduced motion drops a state's moves (its colours still change, over the transition) and
  every scroll effect. The editor's Hover and Pressed tabs still draw a state's moves, since the
  admin asked to see them; scroll previews stay behind reduced motion, as they play on every
  change.
- CSS scroll-driven animations only, with no JavaScript fallback: Baseline since Safari 26 and
  Firefox 159 (Chrome and Edge since 115), and a fallback would add a scroll listener for a
  shrinking share of visitors, who see the layer at rest instead. Pages without an effect carry
  none of it. See [web.dev, October 2026](https://web.dev/blog/web-platform-10-2026),
  [WebKit, Safari 26.0](https://webkit.org/?p=17333),
  [WebKit's guide](https://www.webkit.org/blog/17101/a-guide-to-scroll-driven-animations-with-just-css/)
  and [caniuse](https://caniuse.com/mdn-css_properties_animation-timeline_view).
- A scroll effect takes over from the layer's Motion while it runs (it shows a reveal at once
  and replaces an on-load animation); the panel says so.
- Agent tools: none edit styles (`import_page` and `list_blocks` use section blocks), so none
  changed; any content an agent writes still passes `layoutIssues`, so the new keys are valid
  and checked there too.

**Known limits**

- No per-breakpoint states or scroll effects, and no "loop" or "appear" effect editors beyond
  the existing Motion presets.
- A hover can't change a child (a card whose hover recolours its heading); that needs
  parent-state selectors.
- Pressed on a touch screen shows without Hover's values, since Hover never applies there.
- A scroll effect inside an Accordion's answer or a Slideshow's slide stays put, since those
  clip or scroll their items; "While scrolling" says so.
- Parallax moves a layer by up to half its pass; a background image's own Scroll motion is
  separate.

**Part B production** (live ab5a34c, PR #71, deployed 07:00Z, verified 2026-11-30): no
migration. Selecting a layer in the production editor shows the Default / Hover / Pressed switch
and the "While scrolling" section; /docs/hover-press-and-scroll-effects answers 200; /about and
/pricing render. Checked from the read-only demo account, so no production layer has a state or
scroll effect yet. Gates: server 391/391, web 138/138, full e2e 438 passed and 18 skipped.

### Part C, locked: overlays (built 2026-11-30)

Branch `autopilot/79c-overlays`. No migration: an overlay is a page row under `overlays/`, its
settings in the root layer's `overlay` prop.

**What was built**

- `packages/contracts/src/overlays.ts`: `overlaySettingsSchema` (kind, position, width, the
  three ways to close, triggers, pages, frequency, after-submit) with `overlayLimits`, checked on
  every save through `overlayIssue` in `pageContentSchema`; the `#overlay-<name>` and `#close`
  links; `overlayShowsOn`, `overlayDue`, `isExitIntent`, `scrolledPercent`; the summary, create
  and country DTOs. `overlay-starters.ts` builds the newsletter (with a Form block), promotion
  and blank starters. `overlays` is a reserved path and `pageHasAddress` is false for overlays.
- Server, `modules/overlays/`: list, create from a starter (a new published newsletter form
  unless one is chosen; audited `overlay.created`) and the draft preview, all admin-only, plus the
  public `GET /api/site/country` (`private, no-store`). `pages.site` carries the published
  overlays a page targets or links to, only when there are any; `pages.publish` refuses targets
  that no longer cover a page; `pages.list` leaves overlays out. Media manifests and running
  experiments include overlay content.
- Live site (`features/site/overlays/`): a lazy runtime mounted after hydration, only on pages
  whose answer has overlays; click, exit intent (fine pointers only), delay, scroll and country
  triggers; one at a time; modal and drawer as an `aria-modal` dialog with focus inside, Tab
  wrapping, scroll lock, Escape and focus back to the opener; a banner as a labelled region that
  doesn't lock scroll or take focus when it opens by itself; enter and leave animations behind
  reduced motion. Clicks on an overlay link before the runtime lands are held and replayed.
- Forms: a form in an overlay posts its id; the server stores `context.overlay` for published
  overlays only, shown in the inbox list and detail, the CSV, Slack, email and webhooks. Close
  after sending is an option.
- Analytics: `overlay_shown`, `overlay_closed` and `overlay_converted`, the first and last as
  goals narrowed to one overlay (`goalFilter: "overlay"`, the goal builder's "Which overlay").
- Admin: Admin → Overlays (list, empty state, copy link, unpublish, delete), New overlay with
  starters and inline errors, the editor's canvas at the overlay's size, the Overlay settings
  panel (closing, triggers, countries, pages and folders with missing-page warnings, frequency,
  after-submit; refused values kept with their reason, unsaved), the link badge, "Preview on
  page", and the link field's "Open an overlay" / "Close the overlay" kinds.
- Public docs: `/docs/overlays`.

**Decisions**

- Reusing pages (like the header and footer) gives overlays the editor, drafts, publishing,
  undo, autosave, media and split tests for free, with no table or migration. Settings on the
  root layer save, undo and publish with the content.
- Frequency is counted in the visitor's browser (`localStorage`, `sessionStorage` for the
  visit, memory when refused), never a cookie or a server record. That's functional storage
  that keeps an overlay from nagging, not tracking, so it doesn't wait for the cookie banner;
  the overlay's analytics events do. A sent form marks it done for good on that browser.
- Automatic triggers run only on the overlay's pages; a link opens it anywhere. Country is a
  filter on the other triggers ("as the page opens" when alone), and an unknown country never
  matches. Triggers wait while the cookie banner asks, so two layers never stack.
- No overlay markup in the server's HTML: crawlers and no-JS visitors get the page as
  published, and the button keeps an `#overlay-` link with `aria-haspopup="dialog"`.
- A form's overlay is a page id checked against published overlays, so a visitor can't label
  answers with any title.
- Split-testing: a SplitTest inside an overlay works (its id is in the page's running tests),
  and overlay goals compare variants on "Saw" or "Acted on" one overlay. Visitors are assigned
  as the page loads, whether or not the overlay opens, like a section far down a page: both arms
  alike, so the comparison holds but needs more traffic.
- A page carries an overlay a link opens wherever the link is: the page, header, footer, its
  tests' variants, its audiences' content, or another carried overlay.
- Everyone can close an overlay: the close button, or for a modal or drawer both Escape and a
  click outside. Escape alone would strand mouse and touch visitors, and a banner has no
  outside to click.

**Known limits**

- A link from another page (`/pricing#overlay-newsletter`) opens the overlay only when that
  page carries it (targets or links it); the server never sees the hash.
- Overlays aren't translated: a translated page shows the overlay as written.
- Touch screens have no exit intent; use a delay or scrolling there.
- An existing page whose slug starts with `overlays/` stops having an address.
- A click on an overlay link before hydration still follows the hash, and the overlay then
  opens without a link to give focus back to.
- No per-overlay results page; overlay events are in Admin → Analytics and in experiment goals.

**Production (part C, 2026-11-30):** live as aefc2bb (PR #78, no migration). Admin → Overlays shows
the empty state and New overlay offers the three starters and three kinds; `/docs/overlays` is
published; `/api/admin/overlays` answers 401 signed out; `/overlays/<name>` has no address (404).
No overlay is published yet, so page answers carry none. `/api/site/country` answers
`{"country":null}`: no country header is saved in Site settings (PRD 61), so overlays limited to
countries don't show in production until the proxy sends one and it's set. The PR also scoped the
affiliate admin e2e's Overview tab check to its own navigation (the grouped sidebar added a second
Overview link, so it failed on main too).
