# PRD 77: Site styles and editor speed

## Goal

Framer's Assets panel holds colour styles, text styles and fonts the whole site uses, and its
canvas is fast to drive (copy, paste, duplicate, multi-select, zoom, shortcuts). Ours had fixed
CSS presets and only ⌘Z/⌘S. Make the editor quick to drive, and the look editable in one place.

## Locked decisions

### Part A: editor speed

- **One undo step each.** Every action below is one step of the canvas's undo, and works in the
  page, overlay and variant editors wherever the blocks' own rules allow it.
- **Clipboard.** ⌘C / ⌘X / ⌘V copy, cut and paste through the system clipboard (our own JSON
  type, the same JSON in HTML for browsers that keep only that, and the words as plain text), so
  layers move between pages and tabs. Paste goes after the selection, or inside the selected
  container when it takes them. Pasted layers get fresh ids, linked canvases included; images and
  videos keep their library references. A paste the page can't take is refused with a toast that
  says why. Plain text from anywhere else pastes as a new Text layer in the same place, its line
  breaks kept. ⌘D duplicates in place. Native copy and paste are untouched while typing.
- **Multi-select.** ⇧-click on the canvas adds or removes a layer; in Layers ⌘/Ctrl-click
  toggles and ⇧-click selects a range; dragging from the empty canvas selects an area within one
  parent, scrolling the canvas near its sides. Delete, duplicate, copy, cut, group and lock take the whole selection. The settings
  panel says "N layers selected" with those actions.
- **Group and ungroup.** ⌥⌘G (Ctrl+Alt+G) wraps the selection in a Stack; ⌥⇧⌘G ungroups.
- **Moving around.** ↑/↓ select the previous or next sibling, Enter the first child, Escape the
  parent; ⌥↑/⌥↓ move the selection among its siblings.
- **Layers.** Rename by double-click, F2 or the menu, into `custom.displayName`. Lock
  (`custom.locked`): a locked layer can't be selected, moved or deleted on the canvas, but can in
  Layers. Hide stays.
- **Zoom.** ⌘+ / ⌘- step, ⌘0 fits, ⌘1 is 100%; ⌘ or Ctrl with the wheel, and a pinch, zoom
  around the pointer, and the keys around the canvas's middle; Space-drag and a middle-drag pan.
  At any zoom every edge of the page scrolls into view. The zoom control shows the level. The
  browser's page zoom never happens over the canvas or from the keys; only the canvas listens to
  the wheel, so the panels scroll as usual. The level is a UI preference.
- **⌘K quick actions.** Add a block, jump to a page, publish, preview, viewport, zoom, page
  settings, select a layer by name, and every shortcut, fuzzy-searched and keyboard-first, each
  showing its keys.
- **Shortcuts sheet.** `?` and a toolbar button open it, grouped, with ⌘ on a Mac and Ctrl
  elsewhere (a symbol stands apart: Ctrl +, Ctrl −).
- **Layer menu.** Right-click on the canvas or in Layers: Copy, Cut, Paste, Duplicate, Group,
  Ungroup, Rename, Lock and Delete, each with its keys, keyboard-navigable.
- **Where shortcuts don't fire.** In a field, inline text, a dialog, menu or list box, the
  comments pane, a workspace sheet (a form's fields), or while previewing. The comments keys and
  the soft lock come first.
- **Phones and touch.** Nothing breaks; a long-press in Layers opens the menu.

### Part B: styles, fonts and section breakpoints

- **Styles** live in site settings (draft and published, like pages): colour styles (name, light
  value, dark value), text styles (font, size per breakpoint, weight, line height, tracking, case),
  link styles, and fonts (Google Fonts picker, self-hosted on publish, plus uploaded fonts via PRD
  75). The editor's colour and type pickers list them; changing a style updates every use.
- The site template's `--ink`, `--paper`… tokens and type presets become the default styles, so
  nothing changes visually until edited. Optional dark mode follows the visitor's setting.
- Per-breakpoint props for section blocks' layout fields, not only primitives.

## Parts

- **Part A: editor speed.** Clipboard, multi-select, group, keyboard moves, rename and lock,
  zoom and pan, quick actions, the shortcuts sheet and the layer menu. No migration and no
  template change.
- **Part B: styles.** Colour, text and link styles, fonts, dark mode and per-breakpoint section
  props.

## Acceptance criteria

### Part A

- WHEN an admin copies a layer on one page and pastes it on another (even after a reload) THEN
  it SHALL appear after the selection with a fresh id, selected, and one ⌘Z SHALL remove it.
- WHEN the clipboard holds plain text from another app THEN paste SHALL add one Text layer after
  the selection with the text's line breaks, selected; WHEN it holds nothing THEN a toast SHALL
  say there's nothing to paste.
- WHEN the clipboard holds the site header, a split test of an experiment, a variant on its own,
  a Close link outside an overlay or more layers than the page may hold THEN paste SHALL refuse
  with a toast saying why, and the page SHALL not change.
- WHEN two layers are selected and ⌘D pressed THEN both SHALL be duplicated in place and
  selected, and one ⌘Z SHALL undo both.
- WHEN an admin drags across the empty canvas THEN the layers the area touches, in one parent,
  SHALL be selected; Escape during the drag SHALL put the selection back; dragging to the
  canvas's side SHALL scroll it, and stop when the pointer moves away.
- WHEN siblings are selected and ⌥⌘G pressed THEN they SHALL be wrapped in a Stack named Group
  at their place; ⌥⇧⌘G on it SHALL put them back, selected.
- WHEN an admin double-clicks a row in Layers and types a name THEN Layers and the settings panel
  SHALL show it; clearing it SHALL bring back the block's own name.
- WHEN a layer is locked THEN a click on it on the canvas SHALL select its parent, it SHALL not
  drag or edit there, and delete, cut and move keys pressed on the canvas SHALL refuse with a
  toast; in Layers it SHALL still select and unlock.
- WHEN an admin presses ⌘1, ⌘+, ⌘- or ⌘0, or scrolls over the canvas with ⌘/Ctrl held, THEN the
  canvas SHALL zoom (the control naming the level) and the browser page SHALL not zoom; at every
  zoom each edge of the page SHALL scroll into view, ⌘0 SHALL centre it and ⌘1 SHALL keep the
  canvas's middle.
- WHEN an admin presses ⌘K and types part of a block's name THEN Enter SHALL add that block
  where clicking it in Insert would.
- WHEN an admin presses `?` outside a field THEN the shortcuts sheet SHALL open, with Ctrl in
  place of ⌘ off a Mac; no label anywhere SHALL read "Ctrl++".
- WHEN an admin right-clicks a layer THEN the layer menu SHALL open with each action's keys, and
  the arrow keys and Enter SHALL run one.
- WHEN focus is in a field or inline text THEN ⌫, ⌘D, ⌘K and `?` SHALL do only what they do in
  text.
- WHEN the editor is opened on a phone THEN it SHALL load and a tap SHALL select a layer.
- WHEN an admin drags a selected row in Layers THEN every selected layer SHALL move with it in
  order, in one undo step; a drop into one of them SHALL be refused and a locked one SHALL stay.
- WHEN a layer is locked THEN nothing SHALL drag it, drop into it, paste into it, insert into
  it or delete it from the canvas or the settings panel.
- WHEN an admin on a phone picks Rename from the toolbar's Layer button THEN the layer SHALL
  take the name by the same rules as in Layers.
- WHEN layers copied on another site are pasted THEN only a layer's known fields SHALL come
  across, and its media library paths SHALL point at that site.

### Part B

- WHEN an admin changes the Primary colour style THEN every layer using it SHALL change on the
  canvas and, after publish, on the live site.
- WHEN an admin picks a Google font for Headings THEN it SHALL load self-hosted on the live site.

## Implementation Notes

(Filled in as each part ships.)

**Part B (built 2026-12-01)**

- Migration `0072_site-styles` adds one table, `site_styles` (one row, id `site`: `draft`,
  `published`, who and when), generated with drizzle on top of 0071 store checkout. No template page
  changed (`site:versions` still gives point 30), and no dependency was added.
- The styles are one zod document (`packages/contracts/src/site-styles.ts`): colours (name,
  light, dark), text styles (font, size per breakpoint, weight, line height, letter spacing,
  case), link styles (colour, hover colour, underline, weight), fonts (family, source, faces)
  and the Headings and Body roles, plus `dark`. Limits: 80 colours, 40 text styles, 12 link
  styles, 12 fonts, 48 files a font, sizes 6 to 400 px. The template's tokens and presets are
  the defaults (`builtInColors`, 25 colours from `site.css`; `templateType`, the 17 presets
  measured at each breakpoint), and stored styles are laid over them, so a site that never
  edits its styles gets no stylesheet and looks exactly as before.
- `siteStylesCss` emits only what differs from the template, as unlayered `:where(…)` rules:
  colours as the variables the template already reads (so every `var(--primary)` follows),
  text styles as classes with `@container page` sizes, link styles on written text, `@font-face`
  for media fonts, a `prefers-color-scheme` block and `[data-scheme]` overrides for dark mode.
  The same function makes the canvas's draft sheet, the live page's sheet and the server
  render's `<style data-site-styles="server">`.
- Routes (admin, passkey step-up): `GET`/`PUT /api/admin/site/styles` (the draft, debounced
  400 ms from the tab), `POST …/publish`, `POST …/discard` and `POST /api/admin/site/fonts/google`
  (20 in 10 minutes). Audit actions `site.styles_saved`, `_published`, `_discarded` and
  `site.font_added`. `GET /api/pages` carries `site.styles` only when the published copy
  differs from the template; it's cached 10 s in-process and cleared on every write.
- Google Fonts: the server asks the css2 API once, keeps latin and latin-ext faces, downloads
  each WOFF2 (2 MB each at most) from `fonts.gstatic.com` only and uploads it to the media
  library's Fonts folder. The media library took a `font` kind (WOFF2, WOFF, TTF, OTF, sniffed
  by their first bytes, 5 MB), and a font the styles use shows in Used on, so it can't be
  deleted. The picker lists 53 popular families; any family name can be typed.
- Per-breakpoint section props: `sectionStyleKeys` (display, padding and margin top and bottom)
  in a section block's existing `style` prop, checked by `sectionLayoutIssue` and applied by
  `Block` in `kit/ui.tsx`; the Style panel's "Layout on <breakpoint>" edits the one in view.
- The editor: a Styles tab beside Layers and Insert (colours with the tints folded away, text,
  links, fonts, dark mode with a Light/Dark canvas switch); colour pickers list the colour
  styles, Text and Heading presets list the text styles.
- Tests: 11 unit tests (`tests/unit/site-styles.test.ts`), one integration test that walks the
  whole flow against a database (`tests/integration/site-styles.test.ts`), and three e2e tests
  (`tests/e2e/site-styles.spec.ts`: Primary across the canvas and publish, a section hidden on
  phones, a Google font served from `/media/` with no request to Google). Both acceptance
  criteria were also checked by hand on the dev server.
- Open:
  - styles publish with their own button, not the page's Publish;
  - a Google import that fails partway leaves the files it already copied in the library;
  - only latin and latin-ext are copied, so a site in another script falls back to the stack;
  - removing a custom text style leaves its class on the layers that used it (they fall back
    to the template's type);
  - the template's hover shades (`--primary-hover` and the like) are their own colour styles
    and don't follow Primary;
  - two admins adding the same Google family at once get two copies;
  - an uploaded font is always declared as variable (`100 900`), so a static file's bold
    headings render at its own weight;
  - when Google lacks a chosen weight the import falls back to the regular style without
    saying so, and a family with no latin subset (CJK) copies only its first 48 slices;
  - a published styles copy is cached 10 s per server, so with several instances one may
    render the old styles for that long;
  - a change made less than 400 ms before closing the tab isn't saved;
  - the usage check before removing a colour doesn't look in old page versions, so restoring
    one can bring back a reference to a removed colour; Reload after a conflict drops the
    refused change rather than offering to reapply it.
- Follow-ups (built 2026-12-09, no migration): removing a custom colour that a page (draft or
  published, translations, split test variants and audiences included), component, form or
  saved page template uses lists where and asks first (`GET /api/admin/site/styles/usage`);
  a styles save sends the draft's version (`baseUpdatedAt`) and a stale one is refused with
  409, the Styles tab offering Reload; preview links (`styles` in the preview answer) and the
  in-place live editor show the draft styles. Tests: `tests/unit/site-styles.test.ts`,
  `tests/integration/site-styles.test.ts` and `tests/e2e/site-styles.spec.ts`.

**In production (part A, 2026-12-01)**: merged as 78c5ab7 (#113); server and web deployed at 12:59Z with no migration. Checked as the demo viewer on a live page: the zoom menu offers in, out, fit, 100%, 50% and 200%, and Ctrl+K opens the quick-actions palette with blocks, layers and actions.

**Part A (built 2026-12-01)**

- No migration, no template change and no new dependency. The work is in
  `apps/web/src/features/editor/`: the pure tree work is `layer-ops.ts`, the clipboard format
  `clipboard.ts`, the keys `shortcuts.ts`, the actions `layer-actions.tsx` (provided through
  `LayerToolsContext`), and the canvas's pan, area and locks `canvas-tools.tsx`. The menu and the
  several-selected panel are `layer-menu.tsx`, quick actions `command-palette.tsx`, the sheet
  `shortcuts-sheet.tsx`. `packages/ui` gained `ContextMenu`; the zoom level and the sheet's
  "seen" flag are in the UI store.
- Multi-select on the canvas extends Craft's `DefaultEventHandlers` (`editorHandlers`), keeping
  Craft's own selection and drag.
- The clipboard is written by the copy and cut events and read from the paste event (Safari
  fires those with nothing selected only when its `before…` events are cancelled), with a
  keyboard fallback through the async clipboard and then a copy held in the tab. Browsers that
  keep only HTML across sites get the JSON in a `data-site-layers` attribute.
- `useEditor()`'s `actions` is a new object on every render, so effects and memos that depend on
  it rerun each time. The tools and the canvas listeners use the store's own `actions` and
  `query`, which don't change; before that, a re-render mid-drag dropped the area being drawn.
- The tools answer only in the editor that made them (`owner`), so the forms editor in a sheet
  over the page keeps its own keys.
- A paste reads layers first (our JSON, then the HTML), then plain text, which `textLayers` turns
  into one Text layer and sends through the same checks and placement as layers. An empty or
  unreadable clipboard falls back to the tab's last copy before saying there's nothing to paste.
- Only the canvas's scroller listens to the wheel (non-passive, to stop the browser zooming the
  page there); an earlier window-level listener slowed scrolling in the panels. The zoom keys
  are caught on keydown, which costs scrolling nothing.
- Zooming with the keys keeps the canvas's middle still. Measured from fit to 400%, every edge
  of the page stays within reach (the 40px margin on the sides, 80px at the top), because the
  canvas grows with the page (`w-max`) rather than centring it past its own edges.
- A drag in Layers with several rows selected is one `actions.move` of the tidied selection:
  Craft puts the layers in at the index (counted before any is taken out) and then removes the
  originals, so one undo step takes the whole move back.
- Locks: Craft drags the whole selection, so the canvas's `drag` connector checks every layer
  it is about to carry before Craft's own `dragstart` runs, and its `drop` connector works out
  a drag over a locked layer from that layer's parent, so the drop lands beside it. Paste,
  duplicate and insert share the check on their target (`lockedAt`).
- The clipboard is untrusted input: `parseLayers` rebuilds every layer from its known fields,
  keeping only a short string name in `custom`, and nothing over 2 MB is parsed. A copy notes
  its site; pasted on another one, `/media/` paths become full addresses on the site it came
  from (public library files load from anywhere; private ones won't).
- A layer's lock and Layers name save with the draft and publish, but don't count as
  unpublished changes (`withoutEditorKeys` in `packages/contracts`).
- Keys go by the letter typed; where a key sits counts only with ⌥ held (a Mac's ⌥ changes the
  letter) or on a layout without Latin letters.
- Phones get the layer menu behind the toolbar's Layer button, and Rename there opens a dialog;
  the toolbar sits a little closer under 810px so the button fits a 390px phone.
- Tests: `apps/web/tests/editor-speed.test.ts` (43), `apps/web/tests/e2e/editor-speed.spec.ts`
  (23 on desktop, two on a phone) and a case in `apps/server/tests/unit/draft-state.test.ts`.

### Part B in production (2026-12-02)

- Merged as 6bbe99d (#121) and live on server and web at 23:06Z (2026-12-01 UTC). Migration
  0072_site-styles ran: `site_styles` exists, empty until someone saves a style (73 migrations
  applied). No site patch.
- With nothing published, pages serve no `<style data-site-styles>` tag and look as before.
- Checked with the read-only account:
  - `GET /api/admin/site/styles` answers the template's styles (Primary #ff5600, Primary hover
    #e14c00, Black, Charcoal…), with `changed: false` and `publishedAt: null`. Unsigned, it
    answers 401.
  - The page editor's Styles tab lists:
    - the colours, and 13 tints;
    - the text styles with desktop, tablet and phone sizes (Hero title 130 / 70 / 34, Body
      16 / 16 / 14…);
    - text links;
    - fonts (Headings: Tanker).
- Review before the merge:
  - Every value written into the style tag is parsed on read: hex colours, family names of
    letters, digits and spaces, fixed `/media/` font files, numbers and enums. Nothing an admin
    types can close the tag.
  - Google fonts come only from fonts.googleapis.com and fonts.gstatic.com, with the family
    URL-encoded.
  - The palette's Orange became Primary in labels only; saved pages keep `var(--primary)`.
