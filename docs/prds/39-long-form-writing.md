# PRD 39: Long-form writing in the page editor

## Goal

Someone who isn't a developer can write a guide, blog post or case study as prose: headings,
paragraphs, lists, links, quotes, images and code, typed into the page editor rather than built from
composed blocks. Today Markdown with a preview exists only in the answer editor.

## Locked decisions

- Thin until reached. A new `Article` site block holding Markdown, rendered on the server like every
  other block (PRD 33), with a contents list built from its headings.
- Reuse the answer editor's Markdown renderer and sanitising; no second parser.
- Template guides and blog posts move to the block where it reads better; hand-edited production
  pages are never replaced (the patch rule from PRDs 34–37).
- Articles written with the voice model (the `alex-voice` skill) land through this block.

## Acceptance criteria

- WHEN an admin adds an Article block and types Markdown THEN the editor SHALL show it formatted as
  they type and the published page SHALL serve it as HTML in the first response.
- WHEN an article has two or more headings THEN the page SHALL show a contents list linking to them.
- WHEN the Markdown holds raw HTML or a script THEN the system SHALL not render it.

## Implementation Notes

Filled in after shipping.
