# PRD 130: An inspector and layers you can read at a glance

## Goal

The user, 2026-12-06, after clicking through Framer beside our editor: "really improve upon this
from the UI point of view, especially on the right-hand side when you're selecting stuff, because
the UX and the UI could be far, far better, more detailed… you can see the layers, drill down into
them, and see all the layouts, all the wraps… we're missing a lot of stuff and a lot of polish…
build all of the style stuff, because we should be able to, for example, see the padding change.
It should know what pixels we're doing."

What Framer's panel does that ours doesn't (looked at on 2026-12-06, a Stack and a Text selected):

- every number is a field that also shows what the layer measures (a Fit height reads 228), with
  a mode beside it (Fixed, Fill, Fit, Relative);
- padding and radius are one value or four, switched by a toggle in the row;
- gap and opacity have a slider beside the field;
- direction, align and distribute are icons that follow the stack's direction;
- the canvas shows the selection's gaps and padding with pixel badges;
- Layers shows each layer's kind of layout by its icon, marks on the right of a row for what it
  carries, and a search box.

Ours has the same model underneath (PRD 23's styles per breakpoint, PRD 79's states) but the
panel is rows of typed CSS values: padding is four separate rows, alignment is the words "Start
Mid End Fill", nothing on the canvas says how many pixels a padding or gap is, and Layers gives a
Stack the same icon whichever way it runs.

## Locked decisions

- **No new style model.** Every control writes the style keys `packages/contracts/src/layout.ts`
  already has, in the bucket for the breakpoint (or state) the panel edits. Pages saved before
  this read the same, and nothing migrates.
- **Tokens stay first-class.** A field still takes a site token (`var(--section-gap)`, "Site
  container") from its presets menu and shows its name; the measured pixels show beside it.
- **Measured, not guessed.** Pixels shown for an unset value are read from the layer on the
  canvas at the breakpoint on screen, in layout pixels (never scaled by the canvas zoom).
- **Measurements are editor chrome.** They draw on the editor's overlay layer in screen space,
  like the selection outline; nothing is added to the page or saved.
- **Labels the tests and agents use stay** (Gap, Fill, Opacity, Width, Height, Padding).

### Part A: spacing and size you can see

- Padding is one field with a "each side" toggle; on, it is four fields (top, right, bottom,
  left). Editing a side rewrites the breakpoint's keys as sides and turning it off rewrites them
  as one value, so the two shapes never disagree. The site container or gutter on a layer's
  left and right is its own row (Container), and holds those two fields while it's on.
- Margin gets the same control, under Size and position.
- Gap has a field and a slider (0 to 200); a Grid's row gap likewise.
- Radius is one field with an "each corner" toggle (four values in `borderRadius`).
- Opacity is a field and a slider (0 to 1).
- Width and Height each have a mode (Auto, Fixed, Fill, Fit, Relative) beside the value; an unset
  or keyword value shows the measured pixels as its placeholder.
- Number fields step with the arrow keys (Shift for ten) and scrub by dragging their label.
- Align and Distribute are icon buttons that turn with the direction; text alignment adds Justify.
- Canvas: the selection shows its size (W × H) under its outline. Pointing at or editing a
  padding, margin or gap row shades that space on the canvas with its pixels on each band, and
  it stays for a moment after an edit.

### Part B: layers that show the structure

- A Stack's icon says vertical, horizontal or wrapping; a Grid's says grid; at the breakpoint on
  screen.
- A row's right edge marks what the layer carries: hidden (on this breakpoint or everywhere),
  locked, a link, a motion or scroll effect, a hover or pressed state, an override at this
  breakpoint. Each has a tooltip.
- Pointing at a row shows eye and lock buttons that toggle without opening the menu.
- A search box filters the tree by name or text, keeping the parents of what matches.
- The selected layer's children are tinted, as Framer does, so its extent reads in the tree.

### Part C: type, fill, border and shadow as controls

- Border: width, style and colour (and which sides) instead of a typed `1px solid …`.
- Shadow: x, y, blur, spread and colour, with the presets kept.
- Type: weight as a menu, size, line height and letter spacing with units, decoration, and the
  font the text style gives shown read-only.
- Rarely used rows (max width, min height, inset, layer order) fold behind a "+" on their
  section and show once set.

### Part D: assets you pick by looking (user, 2026-12-06)

"There's a lot like image selection: ours is a list of names, like who cares about that? We
should have an assets panel probably to choose from."

- Choosing an image (the Image layer, a background, any image field) opens a grid of thumbnails
  from the media library with search, recent first and upload in place, never a list of names.
- The left panel gets an Assets tab, as Framer's: images, the site's colours and text styles, and
  components, each shown as it looks. An image drags onto the canvas as an Image layer or onto a
  layer to fill it.

### Part E: right-click everywhere, kept clean (user, 2026-12-06)

"If you right click, you see lots of context menus on Figma; we could make sure of that for sure
but it needs to be done in a clean fashion."

- One menu definition per kind of thing (a layer, the canvas, an asset, a Style panel row), built
  from the same actions the shortcuts and ⌘K use, so a menu never offers what the keys can't do
  and each item shows its keys.
- Layers and canvas: the existing layer menu, plus copy and paste style, select parent or
  children, wrap in a Stack or Grid, bring forward and send back, hide on this breakpoint.
- A Style panel row: reset, copy value, paste value, reset on this breakpoint only.
- An asset: insert, replace the selection's image, copy link, open in Media.
- Grouped with separators, at most three groups and a "More" submenu past ten items.
- For reference, Framer's layer menu (2026-12-06) opens with a search field, then: Create
  component; Select ›, Align ›; Copy ›, Paste ›, Move ›, Duplicate, Delete; Rename, Auto rename,
  Lock, Hide, Overflow ›; Add frame, Fit content, Remove stack. Each item shows its keys, and
  items that don't apply are dimmed, not removed, so the menu keeps its shape. Its Assets tab
  lists Components, Text styles, Link styles and Colors as folders with a search box.

## Acceptance criteria

Part A

- WHEN a Stack with `padding: 24` is selected and "each side" is turned on, the system SHALL show
  24 in all four fields and save nothing yet.
- WHEN one side is changed to 40, the canvas SHALL show that side at 40px at once, the layer
  SHALL save `paddingTop: 40` and the other three sides at 24 with no `padding`, and one undo
  SHALL put it back.
- WHEN "each side" is turned off, the system SHALL save one `padding` (the top value) and remove
  the four sides and any `paddingBlock`; a site container on the sides stays.
- WHEN the pointer is over the Padding row, the canvas SHALL shade the selected layer's padding
  and show each non-zero side's pixels; over Gap, the space between its children with the gap's
  pixels.
- WHEN a layer's width is unset, the Width field SHALL show its measured pixels as placeholder,
  and choosing Fill SHALL save `width: "100%"`, Fit `fit-content`, Auto nothing.
- WHEN the canvas is zoomed, measured pixels SHALL stay in layout pixels.
- WHEN the panel edits Tablet or Phone, every control SHALL write that breakpoint's bucket and
  show the override dot, as today.
- WHEN the editor is read-only (a viewer), the controls SHALL be inert as today.

Part B

- WHEN a Stack's direction or wrap changes, or the canvas shows another breakpoint, its Layers
  icon SHALL show how it runs there (rows, columns, a wrapping grid).
- WHEN a layer has a link, a motion or scroll effect, a hover or pressed state, is hidden at the
  breakpoint on screen, or has styles of its own there, its row SHALL show a mark for each, with
  a label read out and shown on hover.
- WHEN a row is pointed at in the page editor, the system SHALL offer Hide and Lock for that
  row's layer, each one undo step, without changing the selection.
- WHEN a layer is selected, the rows of the layers inside it SHALL be tinted.
- WHEN text is typed in Search, the tree SHALL show only layers whose name or text has every
  word, and their parents; Escape SHALL clear it.

Part C

- WHEN a layer has no border, the panel SHALL offer "Add…", which saves `1px solid var(--line)`;
  with one, it SHALL show its colour, width and line, each saving the one `border` value.
- WHEN a shadow preset is chosen, the panel SHALL show its X, Y, blur, spread and colour, and
  editing any SHALL save one `boxShadow` and name it Custom.
- WHEN a border or shadow isn't a plain single one (two shadows, a width in words), the panel
  SHALL show it as typed and change nothing until it's edited.
- WHEN a text layer is selected, Type SHALL show the font it's drawn in and offer weight,
  decoration and case.
- WHEN a rarely used size row has no value at the breakpoint on screen, it SHALL be absent until
  added from the section's "+"; with a value, it SHALL show.
- Not in part C: units beside size, line height and letter spacing (they take a typed unit),
  and a border per side (the `borderTop` … keys still render, and read as typed).

Part D1 (the image picker; the Assets tab is D2)

- WHEN a layer has an image field, the panel SHALL show the image as a thumbnail with its name,
  never a list of file names.
- WHEN the thumbnail is clicked, the picker SHALL open with the template's art and the media
  library as tiles; choosing one SHALL set the image in one undo step.
- WHEN "Use an address…" is chosen from the field's menu, the Address field SHALL show; Remove
  SHALL be offered only where the image is optional.

Part E1 (the layer menu and the Style row menu; an asset's menu comes with D2)

- WHEN a layer is right-clicked on the canvas or in Layers, its menu SHALL offer Copy style and
  Paste style, Select parent, Select first layer inside, Move up, Move down and Hide or Show
  beside what it had, each with its keys, and dim what doesn't apply.
- WHEN a style is pasted, every selected layer SHALL take the copied layer's whole style in one
  undo step.
- WHEN a Style panel row's label is right-clicked, a menu SHALL offer Reset (where the panel is
  editing), Copy value and Paste value; a field being typed in SHALL keep the browser's menu.
- What was built instead of submenus: the UI kit has no context submenu, so the items are flat
  in six groups. "Wrap in a Grid" and "Hide on this breakpoint" are not in the menu (the Style
  panel's Visibility row does the second).

Part D2 (images in the Insert tab)

- The left panel has no room for a fifth tab beside Pages, Layers, Insert and Styles, and the
  site's colours and text styles already have the Styles tab, so the assets are images, in
  Insert.
- WHEN the Insert tab is open, it SHALL show the template's images as tiles; a click SHALL add
  an Image layer with that picture where Insert's own Image would go, and a drag SHALL drop one
  on the canvas.
- WHEN a tile is right-clicked, a menu SHALL offer Add to the page, Replace the selected image
  (with one Image selected) and Copy address.
- "Library…" SHALL open the media picker and add the chosen image.
- Not built: the media library's own images as tiles in the panel (they're in the picker), and
  dropping a tile onto a layer to fill it.

## Tasks

Part A

1. `features/editor/box-sides.ts`: read and write a four-sided value (padding, margin, radius)
   across buckets; unit tests.
2. `features/editor/measure.tsx`: the measure store, the canvas overlay (size badge, padding,
   margin, gap) and `useMeasured` for placeholders.
3. `features/editor/style-controls.tsx`: `NumberRow` (scrub, step, slider), `SidesRow`,
   `SizeRow`, icon segments.
4. `layout-panel.tsx`: Layout, Size and Fill sections on the new controls.
5. e2e: `inspector.spec.ts` for the criteria above; handbook, public docs, changelog.

## Implementation Notes

### Part A (live 2026-12-06, 244a315a, #253)

- Built: `style-fields.tsx` (what every control shares, moved out of `layout-panel.tsx`),
  `style-controls.tsx` (`ValueInput`, `Scrub`, `Slider`, `SidesRow`, `CornersRow`, `SizeRow`,
  icon options), `box-sides.ts` (padding, margin and corners read and written across
  breakpoints) and `measure.tsx` (the canvas bands, the size badge, measured placeholders).
- The "each side" toggle only changes the view: the first side edited rewrites the keys, so
  opening it never dirties a page.
- A review before merge found, and the merge includes fixes for: bands staying on the next
  selection (one timer shared by three kinds); "one value" on Tablet or Phone undoing a desktop
  site container; Container → None and Width → Auto doing nothing below desktop over a wider
  value; the Gap field capped at its slider's 200; a second commit on blur after Enter.
- Gates: lint, types, web unit tests, builds, site styles, docs coverage (0 stale), the editor
  specs and `inspector.spec.ts`; full e2e 1680 passed, 3 mobile tests in experiments and store
  specs failed under load and passed on a rerun. Server tests 1410 of 1411: `community-run`'s
  "Dee's is daily" fails on this date with or without the change (a row in the backlog).
- Production: web and server deployed 244a315a at 12:24Z; `/changelog` and
  `/docs/edit-pages-in-place` show it, and the editor's `panels` chunk carries the controls.
  Not checked signed in on production: the demo account is a viewer, whose Style panel is inert.

### Part B (live 2026-12-06, 3650fd24, #254)

- Built: `layer-marks.ts` (`stackFlow`, `layerMarks`, `searchLayers`), the rows in `layers.tsx`,
  `layerIcon(data, breakpoint)` and `stackIcons` in `icons.tsx`; the page editor gives Layers
  the canvas's breakpoint.
- A row's Hide and Lock buttons are mounted only while it's pointed at or reached by keyboard,
  beside the marks, in a `data-row` wrapper that the context menu's row lookup also reads.
- A review before merge found, and the merge includes fixes for: a right-click on a row's
  buttons acting on the selection instead of that row; Enter not pressing them; marks hidden
  while a row was pointed at; a ⇧-click range ignoring the search; rows re-rendering on any
  prop change; the search going stale after a move or undo.
- Gates: lint, types, unit tests, docs coverage, the Layers specs; full e2e 1683 passed, 2
  desktop tests (rich text, workshop) failed under load and passed on a rerun.
- Production: web and server deployed 3650fd24 at 13:01Z; `/changelog` shows it and the
  editor's `layers` chunk carries the search box.

### Part C (live 2026-12-06, 8604c776, #255) and part D1 (live 2026-12-06, 54f9fd81, #256)

- Part C built `shorthand.ts` (a border and a shadow read into parts and written back) and, in
  `layout-panel.tsx`, `BorderRows`, `ShadowRows`, `FontRow` and `useOptional`. A review before
  merge found, and the merge includes fixes for: removing a border or shadow doing nothing below
  desktop over a wider value (it writes `none` there now); widths typed with `px` being dropped;
  an emptied part staying empty on screen; optional rows following to the next layer or
  vanishing when cleared; a colour typed as digits saving as a number.
- Part D1 changed `ImageField` in `kit/fields.tsx`: a thumbnail and name that open the media
  picker with the template's art as tiles. A review found "Use an address…" emptying an address
  already typed; it is off then.
- Gates: one full e2e on C and D1 together, 1687 passed, 1 desktop test (the UI kit page)
  failed under load and passed on a rerun; D1's one-line review fix after it was covered by
  `inspector.spec.ts` and `media.spec.ts`.
- Production: 8604c776 deployed 13:21Z and 54f9fd81 at 13:23Z; `/changelog` shows both, the
  `panels` chunk carries the border controls and the image field's menu is in the bundle.

### Part E1 (live 2026-12-06, af728c93, #257)

- Built: `toggleHidden`, `copyStyle` and `pasteStyle` in `layer-actions.tsx` with their
  abilities; the `hide`, `copyStyle` and `pasteStyle` shortcuts; the new items in
  `layer-menu.tsx` and ⌘K; `StyleMenu` around `PrimitivePanel`.
- A review before merge found, and the merge includes fixes for: a pasted style making a page
  unsaveable on a site section or a component instance (it goes only onto the layout
  primitives but a Spacer, and a layer keeps its own state group); ⌥⌘C and ⌥⌘V doing nothing
  with a button focused; a copied value pasting into a row of another kind; the row menu
  keeping its last row, and opening anywhere on a long press.
- Gates: full e2e 1687 passed; 3 desktop tests in the design workspace specs failed under load
  (other specs were running beside it) and passed on a rerun.
- Production: deployed 13:50Z; `/changelog` shows it and the `editor` and `layers` chunks carry
  Paste style.

### Part D2 (live 2026-12-06, 472633a4, #258)

- Built: `InsertImages` in `features/editor/insert-images.tsx`, shown by `InsertTab`'s `images`
  in the page editor only.
- The full e2e found the one real break of the day: a form editor test that looks for the Image
  block also matched the tiles, which had shown in the form editors' Insert too. They show only
  in the page editor now; 1690 other tests passed, and the form, inspector, admin and overlay
  specs pass on both projects.
- Production: deployed 14:14Z; `/changelog` shows it and the `editor` chunk carries the tiles'
  menu.

### Part F (2026-12-06, after "fix all of it")

- Built what the first pass left out: units beside font size, line height and letter spacing
  (`UnitRow`), a border on chosen sides (`readBorderSides`, the Sides row), and the site's own
  library images before the template's in Insert's Images.
- A review before merge found the Sides control wrong below desktop (it read and wrote one
  bucket's shorthand), rem sizes under 1 rounded up to 1, private files offered as tiles, and
  a test that proved nothing; all fixed before it merged (#266, 574507fa).
- Production: deployed 20:26Z; `/changelog` shows it and the `panels` chunk carries the Sides
  control. By hand on a local build with a real library: Insert lists the uploaded images first.
- Still not built, on purpose: submenus in the layer menu (the UI kit has no context submenu;
  the flat menu has six groups), and dropping a tile onto a layer to fill it (a tile's menu
  has Replace the selected image).

### What's open after PRD 130

- Submenus in the layer menu (the UI kit has no context submenu); dropping a tile onto a layer
  to fill it. Units, a border's sides and the library's own tiles came in part F.
- Not checked signed in on production: the demo account is a viewer, whose panels are inert.
  Each part was checked there by its changelog entry and its code in the served bundle, and
  in a browser against the local build.
- PRD 131 (bulk actions in the media library) came out of the same session.
