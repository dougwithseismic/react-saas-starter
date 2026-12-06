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
  left). Switching writes one shape and removes the other, so the two never disagree.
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

## Acceptance criteria

Part A

- WHEN a Stack with `padding: 24` is selected and "each side" is turned on, the system SHALL show
  24 in all four fields and save `paddingTop/Right/Bottom/Left: 24` with no `padding`.
- WHEN one side is changed to 40, the canvas SHALL show that side at 40px at once, and one undo
  SHALL put it back.
- WHEN "each side" is turned off, the system SHALL save one `padding` (the top value) and remove
  the four sides and any `paddingInline`/`paddingBlock`.
- WHEN the pointer is over the Padding row, the canvas SHALL shade the selected layer's padding
  and show each non-zero side's pixels; over Gap, the space between its children with the gap's
  pixels.
- WHEN a layer's width is unset, the Width field SHALL show its measured pixels as placeholder,
  and choosing Fill SHALL save `width: "100%"`, Fit `fit-content`, Auto nothing.
- WHEN the canvas is zoomed, measured pixels SHALL stay in layout pixels.
- WHEN the panel edits Tablet or Phone, every control SHALL write that breakpoint's bucket and
  show the override dot, as today.
- WHEN the editor is read-only (a viewer), the controls SHALL be inert as today.

Part B and C: written in full when reached.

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

(filled in after shipping)
