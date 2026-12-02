# PRD 97 — Write formatted text the way it will look, and keep it Markdown

## Goal

The user asked on 2026-12-01: "A few places where we should be able to get Markdown in, but that
should require a WYSIWYG editor as well, like TipTap or something."

Today an admin writes an answer, an article, a product or a category description by typing
Markdown into a monospace box, with at best a preview beside it. A marketer who has never seen
Markdown can't make text bold without a cheat sheet, can't paste from Google Docs without losing
the formatting, and can't add an image without copying an address out of the media library. Framer,
Webflow and Ghost all let you write formatted text as it will look. We should too, and better:

- The text is formatted as you type, in the site's own look.
- Pasting from Google Docs, Notion, Word or a web page keeps the headings, lists, links and tables
  and drops the rest.
- Images come from the media library, and links come from a search of the site.
- Anyone who prefers Markdown can switch to it and back.

The stored format stays Markdown. Agents, the link guard, translations, search, `llms.txt`, the
renderer and the API keep working unchanged, and nothing needs migrating.

## What exists today

Every field below is stored as a Markdown string and rendered through `AnswerMarkdown`
(`apps/web/src/features/answers/markdown.tsx`), which uses GFM and `skipHtml`, demotes `#` to h2,
and gives `##` and `###` ids for the "On this page" outline.

| Field | Input today | Limit | Agents write it |
| --- | --- | --- | --- |
| Answers → editor → The full answer | `answers/admin/editor.tsx`, Textarea plus preview | `answerLimits.body` | `draft_answer` (link guard) |
| Answers → Translations → body | `answers/admin/translation-editor.tsx` | same | `save_answer_translation` (`linkChanges`) |
| Page editor → Article block → Markdown | `MarkdownField`, `site/kit/fields.tsx` (commits 250 ms after a pause) | `pageLimits.markdown` (60,000) | `draft_article`, `import_page`, `propose_page_edit`, `save_page_translation` |
| Store → Product → Description | `store/admin/product.tsx` | store limits | no |
| Store → Category → Description | `store/admin/categories.tsx` | store limits | no |
| Glossary → term → Explanation (PRD 96 part A) | Textarea | glossary limits | `draft_glossary_term` |

`docs/public`, the handbook and `CHANGELOG.md` are files in the repo with no admin editor; they stay
out of scope. No rich-text library is installed. Markdown is parsed with `mdast-util-from-markdown`
and GFM on the server (`agent-tools/links.ts`) and with `react-markdown` and `remark-gfm` on the web.

## Locked decisions

### One editor, Markdown in and out

- The editor is TipTap 3 with its official `@tiptap/markdown` extension, plus StarterKit, Link,
  Image, Table, TaskList and Placeholder. Add each with `pnpm add <pkg>@latest`.
- **Where it lives.** One component, `RichTextEditor`, takes `value` (Markdown), `onChange`
  (Markdown), `limit`, `placeholder`, an `outline` setting (which heading levels it offers), and
  optional `pickImage` and `searchLinks` providers. It has no feature imports, so the media library
  and the site's link search are passed in by each screen. This keeps the primitive apart from
  feature behaviour, as AGENTS.md asks.
- **Loading.** It loads as its own chunk on admin screens only, so the public site never downloads
  it. While the chunk loads, the field shows a placeholder of the same height, so nothing jumps.
- **The dialect** the editor supports is what `AnswerMarkdown` renders:
  - headings `##` and `###` (and `####` in Article);
  - bold, italic, strikethrough and inline code;
  - links and images;
  - bulleted, numbered and task lists;
  - quotes, code blocks with a language, and GFM tables;
  - horizontal rules and hard line breaks.

  It lives in `packages/contracts/src/markdown.ts`. That module holds the list and a
  `sameMarkdown(a, b)` check, which compares the two strings' mdast after normalising, using the
  parser the server already uses.
- **Serialising.** It matches the house style, so saving doesn't rewrite content nobody touched:
  `**bold**`, `*italic*`, `-` bullets, `1.` numbers and fenced code blocks.
- **Never lose content.** When a field opens, the editor parses it and serialises it again, then
  checks the result with `sameMarkdown`. If the field uses Markdown the editor can't show exactly
  (raw HTML, footnotes, reference-style links, an unknown directive, a heading level the field
  doesn't offer), it opens in Markdown mode with one line saying why. It never rewrites the field
  silently.
- **Opening isn't editing.** The editor calls `onChange` only after the admin edits. Opening an
  Article block, an answer or a product never marks it as changed, never adds an undo step to the
  page editor, and never adds a draft.

### Writing

- **Markdown shortcuts as you type**:
  - `## ` and `### ` make headings;
  - `- `, `* `, `1. ` and `[ ] ` make lists;
  - `> ` makes a quote;
  - three backticks make a code block;
  - `**x**`, `*x*`, `~~x~~` and backticked text format as they close;
  - `---` makes a rule.
- **Toolbars**:
  - A slim toolbar sits above larger fields: text style (Paragraph, Heading, Subheading), bold,
    italic, link, lists, quote, code block, table, image, and the Markdown switch.
  - A bubble toolbar appears over a selection: bold, italic, strikethrough, code and link.
  - Both are `role="toolbar"`, with roving focus, accessible names, the shortcut shown in each
    tooltip, and the current state (pressed) announced.
- **Slash menu.** Typing `/` on an empty line opens a filtered list: headings, lists, quote, code,
  table, image, divider. It uses the same look and keys as the editor's quick-actions palette
  (PRD 77).
- **Keyboard**:
  - ⌘B bold, ⌘I italic, ⌘⇧X strikethrough, ⌘E inline code and ⌘K link;
  - ⌘⇧7 numbered list, ⌘⇧8 bulleted list and ⌘⇧9 task list;
  - ⌘⌥2 and ⌘⌥3 for headings, ⌘⌥0 back to a paragraph;
  - Tab and ⇧Tab indent lists and move between table cells;
  - ⌘Z and ⌘⇧Z undo and redo within the field.

  These shortcuts are Ctrl-based on Windows and Linux. They don't clash with the page editor's own
  shortcuts while the field has focus.
- **Tables**: insert 3×3 with a header row. A cell menu adds and removes rows and columns and sets
  column alignment. Rows and columns are never merged, because GFM can't store that.
- **Looks like the page.** Inside the editor, text uses the same type styles as the published
  answer, article or product description (the `.answer-body` styles and the site's fonts on page
  and store screens), within the admin's own colours.

### Pasting

- Pasting HTML (from Google Docs, Notion, Word, Pages or a web page) keeps:
  - headings (h1 becomes h2; anything below the field's lowest level becomes its lowest);
  - bold, italic, strikethrough and code;
  - links and lists, including nested ones;
  - quotes, tables and images (see below).

  It drops styles, fonts, colours, classes, empty paragraphs, comments, and tracking wrappers such
  as Google's `<b style="font-weight:normal">` and Word's `mso-` markup. Pasting with ⌘⇧V pastes
  plain text.
- Pasting plain text that is Markdown turns into formatting.
- Pasting a URL over selected text makes a link. Pasting a URL on its own line keeps it as a link,
  never an embed.
- Pasted or dropped image files upload to the media library through the existing upload API, show
  progress in place, and ask for alt text before the image counts as done. Images pasted as remote
  addresses are kept only if they are `https`.
- Pasting more than the field's limit pastes nothing and says how far over it would go.

### Links and images

- **The link popover** (⌘K or the toolbar) has one box that searches:
  - the site's published pages;
  - Answers, glossary terms (PRD 96) and docs;
  - store products and categories;
  - headings on the current page, as `#anchors`.

  Typing a full address takes it as is. Saved links are site paths (`/pricing`), `#anchors`,
  `https:`, `mailto:` or `tel:` only. Anything else, `javascript:` included, is refused with a
  message.
- The popover shows where an existing link goes, with edit, open and remove. A site path that
  doesn't match a published page is marked "No published page at this address", which is the same
  check the site audit uses.
- **Images** come from the media library picker (the same one the Image block uses), with alt text
  pre-filled from the media item's alt and editable. Image nodes show a small menu: alt text,
  replace, remove. Markdown has no image sizes, so there are none.

### The Markdown switch

- A "Markdown" switch on the toolbar shows the raw Markdown in the existing monospace box, and
  switches back by parsing it. Switching back to visual is refused, with the reason, if the
  Markdown can't be shown exactly.
- Which mode an admin prefers is remembered per field kind as a UI preference (Zustand), not per
  item.

### Each field

- **Answers body.** The editor replaces the Textarea. The side preview goes, since the editor is
  the preview. The "On this page" outline beside it updates live from the `##` and `###` headings.
- **Answer translations.** The translation's body uses the editor. The original shows above it
  rendered, not as raw Markdown. Under the editor, a quiet line says when the translation has a
  different number of links from the original ("The original has 3 links, this has 2"), because
  the agent-side guard (`linkChanges`) holds agents to that.
- **Article block.**
  - The Style panel's Markdown box becomes the editor, in a taller panel layout.
  - Double-clicking the article body on the canvas still focuses it.
  - It keeps the 250 ms commit after a pause, so a sentence is one undo step on the page, not one
    per letter.
  - Agent proposals (`propose_page_edit`) and translations stay Markdown and keep their guards.
- **Product and category descriptions.** The editor replaces the Textareas and the "Markdown
  works" hints. The plain-text copy for search, `llms.txt` and SEO is unchanged.
- **Glossary explanation** (PRD 96 part A): uses the editor once 96A has merged.

### Phones, speed and safety

- On a 390px phone, the toolbar fits without scrolling (the less-used tools fold into a More
  menu) and stays visible above the keyboard. The bubble
  toolbar never covers the selected text. Every control is at least 40px to tap.
- Typing stays smooth in a 60,000-character article: no input delay over 50 ms on a mid-range
  laptop. The Markdown is serialised after a pause, not on every keystroke.
- A character count against the field's limit shows from 80% of it. At the limit, typing stops and
  the field says why. The limit is counted on the serialised Markdown, the same as the server.
- The editor never lets raw HTML into the stored Markdown, and the renderer's `skipHtml` stays as
  it is.

## Acceptance criteria

- WHEN an admin opens an existing answer, article, product or category whose Markdown is in the
  dialect THEN it SHALL show formatted, AND saving without an edit SHALL leave the stored Markdown
  byte-for-byte unchanged, AND the page SHALL not be marked as having unpublished changes.
- WHEN the round-trip test runs over every Markdown field in the site templates, the 20 glossary
  terms, the answers fixtures and `docs/public` THEN `sameMarkdown(original, serialise(parse(original)))`
  SHALL hold for each, or the field SHALL be listed as opening in Markdown mode with its reason.
- WHEN an admin types `## Pricing`, a space and a line THEN a subheading SHALL appear, AND the stored
  Markdown SHALL be `## Pricing`, AND the answer's "On this page" outline SHALL list it.
- WHEN an admin pastes a Google Docs fixture containing a heading, bold text, a nested list, a link
  and a 3×3 table THEN those SHALL survive as Markdown, AND no inline styles, spans or HTML SHALL be
  stored.
- WHEN an admin presses ⌘K and types "pric" THEN the Pricing page SHALL be offered, AND choosing it
  SHALL store `[text](/pricing)`.
- WHEN an admin enters `javascript:alert(1)` as a link THEN it SHALL be refused with a message.
- WHEN an admin inserts an image from the media library THEN the stored Markdown SHALL be
  `![alt](<media address>)` with the media item's alt text.
- WHEN a field contains a footnote or raw HTML THEN it SHALL open in Markdown mode with the reason,
  AND its content SHALL be unchanged after saving.
- WHEN an admin switches to Markdown, edits, and switches back THEN the edit SHALL show formatted.
- WHEN an admin opens the page editor on a phone (390px) THEN the Article editor's toolbar SHALL fit,
  AND every control SHALL have an accessible name.
- WHEN a visitor opens any public page THEN the editor's chunk SHALL not load.

## Parts

- **Part A: the editor where Markdown already is.**
  - The `RichTextEditor` component with its dialect, round-trip check, shortcuts, toolbars, slash
    menu, pasting, link search, media library images, Markdown switch, limits and lazy chunk.
  - Wired into the six fields above.
  - Docs:
    - the handbook pages for Answers, the site editor, the store and the glossary;
    - a public doc, "Writing formatted text";
    - a changelog entry.
  - Tests:
    - unit: the dialect, `sameMarkdown`, pasting fixtures (Google Docs, Notion, Word, a web page)
      and link rules;
    - a round-trip corpus test;
    - e2e on desktop and phone: shortcuts, slash menu, link popover, image, Markdown switch, limit,
      no change on open, and that the chunk doesn't load on a public page.
- **Part B: formatting in more places, and on the canvas.**
  - **Edit Article bodies in place on the canvas** with the same editor, styled exactly as the
    published page.
  - **Inline formatting in Text blocks**: bold, italic, links and inline code from a bubble toolbar
    on the canvas. They're stored as inline Markdown with a `format: "markdown"` flag, so existing
    plain text stays literal. `sameLinks` and the agents' page-text tools learn the flag.
  - **Formatting for short fields** that are plain text today: author bio, topic description, the
    form Paragraph and step intro, and the auto-reply email (rendered to email-safe HTML).
  - **Video** from the media library in answers and articles: the `::video` directive, with the
    renderer extension the docs already use.
  - **Writing checks** in the editor's footer: a skipped heading level, an image without alt text, a
    link to a page that isn't published, a very long paragraph, and reading time.

Part A depends only on what's live, plus PRD 96 part A for the glossary field and the glossary terms
in link search. If 96A hasn't merged, part A ships the other five fields and the glossary follows in
96A's own branch or the next round.

## Implementation Notes

(Filled in as each part ships.)

**Part A (built 2026-12-01)**

- No migration, no server API change and no template change. New dependencies, added with
  `pnpm add …@latest`: TipTap 3.35 (`@tiptap/core`, `react`, `pm`, `starter-kit`, `markdown`,
  `extension-link`, `-image`, `-table`, `-list`, `-heading`, `-paragraph`, `-code-block`,
  `extensions`, `suggestion`) and `@floating-ui/dom` in `apps/web`; `mdast-util-from-markdown`,
  `mdast-util-gfm`, `micromark-extension-gfm` and `@types/mdast` in `packages/contracts`, the same
  parser the server's link guard uses.
- **Where it is.** The generic editor is `apps/web/src/components/rich-text/` (`index.tsx` holds
  only types, the lazy `RichTextEditor` and a same-height placeholder; `editor.tsx`, `dialect.ts`,
  `toolbar.tsx`, `commands.ts`, `slash.tsx`, `link.tsx`, `image.tsx`, `paste.ts`, `rich-text.css`).
  It has no feature imports: instead of separate `pickImage` and `searchLinks` props it takes one
  `providers` object (`searchLinks`, `checkLink`, `ImagePicker`, `uploadImage`). Screens use
  `MarkdownEditor` in `apps/web/src/features/markdown/`, which plugs in `MediaPicker`,
  `uploadMedia` and the link sources. Each field passes a `kind`, the name its Markdown mode is
  remembered under (`markdownKinds` in the UI store).
- **The dialect** is in `packages/contracts/src/markdown.ts`: `markdownTree`,
  `markdownOutlines` (`standard` is `##`/`###`, `article` adds `####`), `dialectIssue`,
  `sameMarkdown` (normalised mdast), `markdownDifference` (the first changed line, for the reason),
  `markdownLinkCounts`, `markdownLinkProblem`, `tidyLinkInput` and `isMarkdownImageSrc`.
- **Opening.** `openMarkdown` opens visually only when `dialectIssue` finds nothing and parsing and
  writing gives the same mdast; otherwise Markdown mode with "It has a footnote." or "The visual
  editor would change line 3, …". The writer drops empty paragraphs, which otherwise wrote extra
  blank lines and marked an untouched field changed. `onChange` runs only after a document change,
  250 ms after a pause, on blur, on ⌘S and on unmount. `sameMarkdown` ignores writing style
  (`*` or `-` bullets, `_` or `*`, fence style, table padding, escapes) and whether a list has
  blank lines between its items, so once a field is edited, a loose list is written tight.
- **Round trip.** `apps/web/tests/rich-text-dialect.test.ts` runs the template's two Article
  pages, the Article starter, the six template answers, the 20 template glossary terms and the
  public docs (their `::video` lines taken out, as no field has them). All but one open visually
  with `sameMarkdown` holding and a second save byte-stable; two docs
  (`20-plans-and-billing`, `39-embeds-tabs-and-slideshows`) differ only in a blank line between
  list items. `03-deploy-to-railway` opens as Markdown: its Railway badge is an image inside a
  link, which the editor can't show.
- **Answers.** The editor replaces the body's Textarea; the hint lists the sections as they're
  written. The side preview stays, unlike the plan: it shows the whole page (question, short
  answer, outline, sources, next step) at desktop or phone width, and an agent's revision, which
  the body field alone can't. Translations: the original's body shows rendered, the editor takes
  the language's tag for spellcheck, and a note counts links and images against the original.
- **Article.** `MarkdownField` is the editor with `outline="article"` and `commitDelay={250}`.
  Double-clicking the body on the canvas retries the focus for a few frames, since the field
  loads on demand. ⌘K inside the field opens the link box and stops there, so the page editor's
  quick actions don't open.
- **Store.** Product and category descriptions use it; the "Markdown works" hints went.
- **Glossary.** A term's explanation is `<MarkdownEditor kind="glossary-explanation" …/>`, and
  published terms join the link box as `termLinks` in `features/markdown/links.ts` (name or
  alias, from the editors' `/api/glossary-links` list), between pages and the site search. PRD
  96's "Link to glossary term" button, which worked on a textarea, went: the link box does it.
- **Links** search the pages list (drafts marked "Not published yet"), the glossary's terms and
  the site search, all existing queries, then the text's own headings. A dotted word ("Node.js")
  is searched and also offered as an address, last; Enter pressed mid-search waits for that
  search's results. `checkSiteLink` checks site paths against the
  pages list and leaves sections (answers, guides, the store) unchecked.
- **The limit** is a ProseMirror `filterTransaction`: a cheap estimate (escapable characters
  counted twice), then the exact serialised length from 85% of the limit. A paste that would go over pastes nothing and says by how much.
- **Uploads** keep their progress outside the document, so progress isn't an edit or an undo
  step. A fresh upload without alt text selects the image, and its menu focuses the alt field.
- **Narrow fields.** Container queries on the field's own width fold the less-used tools into
  a More menu (`.rich-text-fold[data-fold]`): task list, table and image under 450px, the other
  lists under 380px, the style button to its icon under 305px and Italic under 230px, with
  touch screens' 40px buttons folding sooner (590, 450, 355 and 285px). The breakpoints are the
  measured widths each step needs plus about 10px. The menu lists whichever folds are hidden
  when it opens, and the arrow keys skip hidden buttons. The 260px Style panel shows the style
  icon, Bold, Italic, Link, More and Markdown with no scrolling; the sideways scroll with an
  edge fade stays as a fallback under about 195px. The Markdown switch stays pinned at the
  right, icon-only under 560px. Headings scale with the field (`cqi`): 32, 26 and 20px in a
  wide field, 20, 17 and 16px in the Style panel. Quote and Code block are in the text style
  menu. Menus are
  appended to the field's root (`menuHost`), not inside the `.site` surface, whose tokens turned
  pressed buttons white. Grid columns are `minmax(0, 1fr)`, so a wide table scrolls instead of
  widening the panel.
- `biome.json` skips `**/tests/fixtures/paste`: they are raw clipboard captures, and Word's
  conditional comments don't parse. `docs/public/55-writing-formatted-text.md` is listed in the
  feature catalogue test's `docsSellingNone`, as it explains fields of several features.
- **Tests.** Unit: `rich-text-dialect.test.ts` (68, the corpus included), `rich-text-paste.test.ts`
  (13: Google Docs, Notion, Word and web-page fixtures in `apps/web/tests/fixtures/paste/`),
  `apps/server/tests/unit/markdown.test.ts` (8). E2E `rich-text.spec.ts` (13 on each of desktop
  and mobile; the phone test runs on mobile only): no change on open, `## Pricing` and the
  outline, the slash menu, ⌘K with "pric" and `javascript:`, a library image, a Google Docs paste,
  a footnote, the limit, Markdown and back, the phone toolbar and no editor chunk on a public
  page. `answers.spec.ts` and `article.spec.ts` type into the editor.
- **Measured** in the dev build on a 58,500-character article: switching to visual about 240 ms,
  serialising 6 ms, opening 153 ms.
- **Typing in a long article.** A commit used to re-render the whole Article on the canvas, about
  210 ms at 58,000 characters (dev build), so a key pressed during it waited up to 163 ms. The
  canvas now renders the text with `LiveMarkdown` (`features/answers/markdown.tsx`): cut before each
  `#` heading outside code, a memoised section at a time, from a deferred copy of the text, with
  byte-identical markup (`tests/live-markdown.test.tsx` runs the template, answers and docs
  through both). The outline, reading time, the field's summary and the shortcuts sheet no
  longer re-render on every commit. Measured with `PerformanceObserver` event timing while typing
  bursts into section 20 of a 58,066-character article, a commit landing mid-burst (Playwright
  Chromium on an M-series Mac, CPU throttled through CDP): production build, worst input delay
  3–9 ms at 1×, 7–11 ms at 2× and 21–25 ms at 3×, with no long task at 1× or 2×; dev build
  25–27 ms at 1×. The PRD's target is 50 ms on a mid-range laptop, which 2–3× stands in for.
- **Review fixes.** Links to schemes the site doesn't allow (`javascript:`, `data:` images) open
  the field as Markdown with the reason (`refusedScheme` and `dialectIssue` in contracts), and
  pasted ones are dropped. A heading ending in `#`, a delimiter row after a line break and an
  image's alt are escaped so they read back the same. Column alignment applies to the whole
  column. The first edit after a pause is passed on at once, so a screen's leave-the-page check
  sees it, and a hidden page flushes. In a dialog (category descriptions), the slash menu mounts
  in the field and Escape in it or in the alt box closes only that.
- **Open items:**
  - On a phone the page editor has no Style panel, so the Article field can be edited on wide
    screens only, as before. That's the page editor on phones, PRD 77 part B, not this PRD.
  - The server doesn't refuse `javascript:` links in saved Markdown; the editor opens such a field
    as Markdown and the public renderer drops the link, as before PRD 97.
  - The category dialog closes without asking when it has unsaved changes, as it did with the
    textarea.
  - On the canvas, an article that links glossary terms automatically renders whole on each
    commit rather than a section at a time.

**In production (2026-12-01).** Merged as 622f503 (#119); web and server deployed 19:31–19:32Z.
The site patch updated 3 guide pages (template points regenerated), with no pages a person had
edited touched. `/guides/write-an-article` answers 200 with its new heading. Signed in as the
read-only demo viewer, an answer's edit page loads the editor with its toolbar (style menu, bold,
italic, link, lists, image, Markdown switch) over the stored Markdown, and the preview renders
beside it. Open: the server-side `javascript:` refusal above.

**Part B (built 2026-12-02)**

- **Data.** One migration, `0089_short-text-formats.sql`: `authors.bio_format` and
  `topics.description_format`, both nullable text. Everything else is a prop or a JSON field
  beside the text it describes: a Text block's `format`, a form Paragraph's `format`, a step's
  `descriptionFormat` and an auto-reply's `format`. The only value is `"markdown"`; absent means
  plain text, shown as typed, so nothing saved before changed and nothing was migrated. A value
  goes back to plain (no flag) when every mark is taken off, so a no-op edit never changes how a
  text is kept. One new dependency, `@tiptap/extension-code` (inline code in a Text), added with
  `pnpm add …@latest`.
- **Inline Markdown** (`packages/contracts/src/inline-markdown.ts`) is bold, italic, inline code
  and links with escapes and character references, and nothing that makes a block: a line
  starting `#`, `-`, `1.` or `>` is words, and line breaks are kept. `inlineMarkdownTree` is the
  one reader for the page render (`InlineMarkdown`, server-rendered), the canvas editor
  (`inline-convert.ts`), the server's link guard and `sameLinks`, so they agree on what's a link.
  `pageText` (site search, `llms-full.txt` and the glossary's mentions) takes a formatted Text's
  words, not its Markdown, and the weekly site audit checks its links like any other.
- **Text blocks on the canvas** (`components/rich-text/inline.tsx`): ProseMirror mounts on the
  block's own element, so the words stay where they were in the page's styles; the editor's
  box was measured identical before, during and after editing, desktop and phone. A bubble menu
  over a selection has Bold, Italic, Code and Link, each labelled; Alt+F10 moves into it, arrows
  move along it, Escape goes back to the text with the selection kept, and Escape again closes.
  The page editor, the inline editor on the live site and a form's canvas all provide it
  (`CanvasEditorsProvider`). Only the `Text` primitive is `formattable`; a card's title or a
  button stays plain. Effects (typewriter, scramble) run on the words without the marks. The
  glossary's auto-links skip a formatted Text, since its words aren't the text as stored.
- **Articles in place** (`blocks/article.tsx`, with the editor from
  `features/markdown/canvas-editors.tsx`): a double-click on the body (or Enter or Space on an
  empty article's placeholder) swaps the rendered body for the same `RichTextEditor` in the
  `canvas` variant, inside the same `.answer-body`, so it's styled as published and nothing shifts
  (measured the same box before, during and after). It commits 250 ms after each pause (one undo
  step per pause on the page) and on Escape, Done or selecting another layer. Agents' proposals
  and translations stay Markdown with their guards, unchanged.
- **Speed, typing in place.** The part A harness, pointed at the canvas: a 58,066-character
  article, double-clicked in section 20, then six rounds of word bursts with a pause long enough
  to commit (six saves per run), event timing from `PerformanceObserver`, Playwright Chromium on
  an M-series Mac, CPU throttled through CDP, production build, three runs each:

  | CPU | Worst input delay | p95 | Longest key-to-paint | Long tasks per run |
  | --- | --- | --- | --- | --- |
  | 1× | 2, 5, 7 ms | 2 ms | 40–48 ms | none |
  | 2× | 3, 8, 9 ms | 2 ms | 72–80 ms | one, 64–67 ms |
  | 3× | 14, 16, 20 ms | 2–3 ms | 112–120 ms | one to three, 50–102 ms |

  The target was under 50 ms of input delay; the worst at 3× is 20 ms. The dev build at 1× had a
  worst delay of 46 ms, with one 302 ms long task as the editor first mounts.
- **Short fields** (`ShortTextField`, `short-text.ts`, `ShortText`): the compact editor (bold,
  italic, links, bullets, numbers) for an author's bio, a topic's description, a form
  Paragraph, a step intro and the auto-reply. The bio and description PATCH carries
  `bioFormat`/`descriptionFormat`; a value sent without one is saved as plain text, so an API
  client that doesn't know the flag can't make Markdown by accident. The auto-reply sends `body`
  as plain words and, when formatted, `html` as email-safe HTML (inline styles, absolute links,
  merge tags filled as escaped words). `shortTextPlain` gives meta descriptions, the site's
  search and llms files, JSON-LD and a course's teacher card the words without marks.
- **Video** (`components/rich-text/video.tsx`): an atom block that reads and writes the docs'
  `::video{src="media:<id>" title="…" clip}` with `formatDocVideo`, previewed through the
  screen's `VideoPreview` (the docs' `DocVideo` with the library's manifest). Slash menu → Video
  opens the media picker filtered to videos. Answers' API and the page API send the manifest for
  the body's videos (none for a sealed answer), so the server render plays them. Media usage
  matches `media:<id>`.
- **Writing checks** (`checks.ts`, `checks-view.tsx`): computed a pause after each edit, not per
  keystroke. Two show, then "N more"; each selects its place and scrolls it into view. Unpublished
  link targets come from the screen's `checkLink`, so the generic editor has no feature imports.
- **Part A's open items, closed.** The server refuses unsafe links with a 400 that names the
  scheme: answers and translations, store descriptions, glossary explanations (all through
  `checkMarkdownLinks`), formatted short fields (`checkShortText`), a formatted Text (in
  `pageContentSchema`) and an Article's body (save-only, through `pageContentInputSchema`, so a
  page saved before the check still opens in the editor to be fixed). The category dialog asks
  before closing with unsaved changes (Keep editing is focused). An article that links glossary
  terms renders a section at a time on the canvas: each section starts with the linker's state
  where the sections before it left off (`useSectionTerms`), so terms still link at their first
  mention in the whole text and the page's cap holds.
- **Decisions.**
  - The Article link check is save-only while the formatted Text check is in the shared schema:
    no page saved before part B has a formatted Text, but older Articles may hold a bad link,
    and refusing to read them would lock the page out of the editor that fixes it.
  - `legacyText` (the pre-PRD 23 prop shape) keeps `format`, so an imported or old-shape Text
    renders its Markdown.
  - TipTap's bubble menu takes its element off the page a frame after its old plugin goes, which
    under StrictMode removed a menu just shown for a double-clicked word. `useMenuOnPage` puts it
    back. The article's caret is placed a frame after mounting, once its videos have drawn, so
    it lands on the double-clicked word rather than where the shorter text was.
  - A field's label points at its editor (`htmlFor` and `id`) instead of wrapping it. A `<label>`
    around the editor activates its first labelable descendant, the Bold button, on every click
    in the text; ⌘B after a click toggled bold twice and appeared to do nothing. Bio and topic
    description were fixed and an e2e test covers it.
  - The inline editor mounts on the block's element, and TipTap gives its element
    `role="textbox"`. A heading was first given back `role="heading"`; after the review it stays
    a textbox while it's edited, named "Heading 1" (and so on) with `aria-multiline="false"`, so
    a screen reader announces editable text. Tests that edit a heading find it by its tag. On iOS ProseMirror lets Enter through and
    replays it without Shift, which closed a heading on Shift+Enter; the inline editor handles
    Shift+Enter in `handleDOMEvents` first.
  - The migration was generated as 0082, then regenerated as 0084 and again as 0086 as main took
    those numbers during rebases (main's meta kept each time, ours deleted and regenerated with
    `pnpm db:generate`).
- **390px.** In-place editing works at the editor's Phone width breakpoint, where the canvas is
  at full size; at Desktop width on a phone the canvas is zoomed to about a fifth and isn't
  practical to type into, as for any canvas edit. The answers and short fields work at 390px; the
  Article's Style panel field is still wide screens only (PRD 77 part B).
- **Tests.** Unit: `apps/server/tests/unit/rich-text-formats.test.ts`,
  `apps/web/tests/rich-text-part-b.test.ts`, `live-markdown.test.tsx` (term linking across
  sections). Integration: `rich-text-formats.test.ts` (bios, descriptions, bodies and pages
  against a database), `form-destinations.test.ts` (the formatted auto-reply). Server render:
  `apps/web/tests/ssr-rich-text.test.tsx`. E2E, desktop and mobile: `canvas-text.spec.ts` (a
  Text's bold from the keyboard, an article typed in place, a bio formatted after a click) and
  `rich-text.spec.ts` (writing checks, a library video from the slash menu).
- **Review fixes (2026-12-02).** The review found 5 medium and 11 low issues; all are fixed.
  - One unsafe-link check, `unsafeContentLink`, on every write of a page tree: saves and
    copies (duplicate, template, translation start), agent tools, proposals, overlays and their
    tests, split tests (a template's variant included), the site patch, form screens and
    layouts, and translations. It reads an address on a quote's continuation line or on the line
    after a reference's label, and so does the rewrite guard (`linkTargets`). A short field's
    format change alone is checked. `apps/server/tests/integration/unsafe-links.test.ts` proves
    the refusal on each path. Found while testing it: an author or topic update filled the fields
    it wasn't sent with their defaults (zod 4's `.partial()` keeps `.default()`), so a rename
    emptied the bio; update schemas now drop the defaults (`withoutDefaults`). The overlay agent
    tool answered 500 for a refused tree; it's a 400 now.
  - The article's menus on the canvas go above the canvas tools and follow its scroll; no key in
    them or on Done reaches the page editor's shortcuts but Escape and ⌘S. On WebKit, Backspace on
    a focused menu button deleted the words still selected behind it, which closed the menu and
    sent the next Delete to the page (the e2e test caught it on mobile): Backspace and Delete on
    the text's buttons now do nothing.
  - A short field has no menu over a selection, and no code or strikethrough: its toolbar is the
    one place to format, reached with Alt+F10. Its limit counts the words people read, the
    Markdown capped at four times that.
  - A translation takes the page's format with each field's words, and keeps it in step.
  - An auto-reply fills merge tags in link addresses, each answer URL-encoded.
  - A library video's title is cut to one line and 200 characters; a video in a list or a quote
    is refused there with a reason (the docs play videos at the top level only), and a picked
    one goes after the list or quote.
  - ⌘S saves the page while typing anywhere in the editor (this was on main for the panel's
    field too), never the browser's Save Page As.
  - The writing checks' link answers hold three minutes or until the window is back in focus,
    and a failed lookup isn't kept. Without the canvas's editors, formatted Text is never typed
    into as plain text: a double-click goes to the panel's field.
- **Open items:**
  - Only the `Text` primitive formats. Section blocks' `EText`s (a card's title, a hero's lead)
    stay plain; turning `formattable` on for one is a prop, plus its text fields' `format` for
    agents.

#### Part B in production (2026-12-02)

Merged as 10d86162 (#145) and deployed at 18:58Z, with server and web both SUCCESS. GitHub Actions
was off, so it merged on the local gate.

- **The local gate:**
  - lint, types, build and site styles passed;
  - server tests passed 877 of 878. The one failure was the form-files 429 flake, which passed on
    rerun;
  - web unit tests passed 832, and the 8 server-render timeouts at load average 64–96 passed on
    rerun;
  - the full e2e suite, desktop and mobile WebKit, passed 1153 with 72 skipped. Its one failure was
    a WebKit preload abort, and that spec passed 13/13 on rerun.
- **Phone fix found by CI.** Before the gate, CI caught four mobile WebKit failures in in-place
  editing. TipTap takes its Mac/iOS keys from the iPhone user agent, where Ctrl+A moves to the
  line's start. ProseMirror reads Mod from the Linux platform, so on an emulated phone select-all
  turned into line-start. `SelectAllKey` (`rich-text/select-all.ts`) makes Mod-a select all in both
  editors. A real Mac or iPhone behaves as it did.
- **Migration.** Production has 90 migrations, and
  `authors.bio_format` and `topics.description_format` exist as nullable columns.
- **Checked live with the read-only demo account:**
  - double-clicking a blog post's lead paragraph on the canvas opens the inline TipTap editor;
  - selecting a word shows the "Format the selection (Alt+F10)" bar with Bold, Italic, Inline code
    and Link;
  - Escape leaves without changes;
  - the home page loads only the small rich-text renderer chunks (1–4 KB each), and the editor
    itself stays out.
