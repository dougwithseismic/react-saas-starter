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

Built 2026-11-29 by the lead.

- Block: `Article` (`apps/web/src/features/site/blocks/article.tsx`), in `siteBlockNames` and
  `siteResolver`. Props `kicker`, `title` (h1), `lead`, `markdown`, `contents`, `readingTime`.
  Renders with `AnswerMarkdown` (`skipHtml`), so it is server-rendered with the page; "On this
  page" (`features/answers/outline.tsx`, moved out of the answer view) beside the text from 1280px,
  a `<details>` fold above it below that.
- Editor: a `markdown` field type (`MarkdownField` in `kit/fields.tsx`) in its own panel section,
  committing 250 ms after each pause and on blur (a throttled `setProp` would re-render the
  Markdown on every keystroke), with words, minutes and sections under it. Double-clicking the
  body on the canvas focuses the box; links in the body don't navigate inside the editor.
- Limit: `markdown` props may hold `pageLimits.markdown` (60,000) characters; other strings keep
  10,000.
- Template: `guides/write-an-article` and `guides/get-found` (`site-template/pages/articles.ts`),
  added to the guides index (six cards). Blog posts and the three CaseStudy guides stay as they
  are: their cover images, steps and figures read better in their own blocks.
- Tests: `apps/web/tests/article.test.tsx` (server render: h1, heading ids, contents links, table,
  no script), `e2e/article.spec.ts` (contents beside or folded, raw HTML ignored, typing shows on
  the canvas and autosaves), `apps/server/tests/unit/pages.test.ts` (the Markdown limit).

Production (2026-11-29, 1657c38): web and server deployed; a guarded script inserted
`guides/write-an-article` and `guides/get-found` and added their cards to the untouched `guides`
page. Both serve the h1, heading ids, "On this page" and the table in the first response; the
sitemap lists both and `llms-full.txt` carries the article text.
