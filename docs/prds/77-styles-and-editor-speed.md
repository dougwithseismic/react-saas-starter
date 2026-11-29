# PRD 77: Site styles and editor speed

## Goal

Framer's Assets panel holds colour styles, text styles and fonts the whole site uses, and its
canvas is fast to drive (copy, paste, duplicate, multi-select, zoom, shortcuts). Ours has fixed CSS
presets and only ⌘Z/⌘S. Make the look editable in one place and the editor quick to drive.

## Locked decisions

- **Styles** live in site settings (draft and published, like pages): colour styles (name, light
  value, dark value), text styles (font, size per breakpoint, weight, line height, tracking, case),
  link styles, and fonts (Google Fonts picker, self-hosted on publish, plus uploaded fonts via PRD
  75). The editor's colour and type pickers list them; changing a style updates every use.
- The site template's `--ink`, `--paper`… tokens and type presets become the default styles, so
  nothing changes visually until edited. Optional dark mode follows the visitor's setting.
- **Editor speed**: ⌘C/⌘V/⌘D (copy, paste, duplicate, also across pages), multi-select with ⇧/⌘
  click and a marquee, group into a Stack (⌘G… Framer's ⌥⌘G), arrow-key nudging of order, rename
  and lock in Layers, wheel/pinch zoom and space-drag pan, ⌘K quick actions, a shortcuts sheet (?).
- Per-breakpoint props for section blocks' layout fields, not only primitives.

## Acceptance criteria

- WHEN an admin changes the Primary colour style THEN every layer using it SHALL change on the
  canvas and, after publish, on the live site.
- WHEN an admin picks a Google font for Headings THEN it SHALL load self-hosted on the live site.
- WHEN two layers are selected and ⌘D pressed THEN both SHALL be duplicated in place.

## Implementation Notes

(after shipping)
