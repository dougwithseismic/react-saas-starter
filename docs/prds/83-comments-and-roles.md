# PRD 83: Comments, presence and a content-editor role

## Goal

Framer teams leave comments on the canvas, see who's in the project, and give content editors a
role that can change copy and CMS items but not the design.

## Locked decisions

- Pinned comments on the canvas and on CMS items, threads, @mentions (email via the adapter),
  resolve; presence avatars in the editor top bar; a soft lock when two people edit the same page.
- A `content-editor` platform role: edit text, images and CMS items, publish if allowed; no
  layout, styles, code or settings. Checked on the server.

## Acceptance criteria

- WHEN a comment mentions a teammate THEN they SHALL get an email with a link to the pin.
- WHEN a content editor tries to change a layer's layout THEN the server SHALL refuse it.

## Implementation Notes

(after shipping)
