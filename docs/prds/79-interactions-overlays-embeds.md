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
