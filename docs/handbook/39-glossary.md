---
title: Glossary
summary: A page per term at /glossary/<slug>, an A–Z index with search, and the first mention of each term linked across answers, docs and site pages, rendered on the server, with a definition card on hover, tap and focus. Terms translate into the site's other languages, import from CSV, Framer or Webflow, and show as a Term of the day or an embed on partners' sites.
area: Product
order: 39
---

## What it does

The glossary defines the words the site uses (PRD 96). Each term has a page at
`/glossary/<slug>`: the term as the only `h1` with its aliases, a 15 to 45 word short
definition first (the part search results, assistants and the hover card show), then a
Markdown explanation with an "On this page" outline, related terms and answers, sources, the
author, a next step (pricing by default) and the previous and next terms A–Z. `/glossary` lists
every published term A–Z with its short definition: a letter bar that greys out empty letters,
search as you type kept in `?q=` (aliases match, and while searching the matches are one list,
best first), and topic chips with counts. Topics and authors are the [Answers library](answers)'
own.

The point of it is the linking. The first mention of each published term, or one of its
aliases, links to its page wherever the site's words are: answers, other terms' explanations,
public docs, and site pages' Text blocks and articles. The links are in the server's HTML.
A page in another of the site's languages links the terms translated into that language, to
their pages in it (part B). A link has a dotted underline; hovering it, tapping it (the first tap opens the card, a second
follows the link) or tabbing to it opens a card with the short definition and "Read the full
definition",
which stays in the viewport, never covers the link and shifts nothing. Esc closes it.

Admins write terms at Admin → Glossary, in the sidebar's SEO group with Answers. The list
filters by status, Agent drafts and Stale, by letter, and searches, all in the address. The
editor works like the answers editor: two panes with the public page on the right at desktop
or phone width, a draft that saves itself, Update or ⌘S for a published term with a warning
before leaving unsaved, the short definition's word count and a search result preview. Each
term shows its views, link clicks and the published pages that link to it. "Missing" lists
what at least three different visitors searched the glossary for and didn't find.

The site template ships 20 terms across four topics, written against this handbook.

**Part B** adds four things:

- **Translations**, following [PRD 60's answers](answers): a term published in French
  reads at `/fr/glossary/<slug>`, the French index at `/fr/glossary` lists the terms translated
  into French, and everything on those pages (mentions, related terms, the pager, topics,
  answers) links within French. hreflang, the sitemap and the llms files list every language.
- **Import** from a CSV, or a Framer or Webflow CMS export, with a preview of what each row
  would do before anything is saved, and **Export CSV** back out.
- The **Term of the day** block.
- An **embed** for partners: an `<iframe>` snippet that shows a term's definition card on
  their site, linking back.

## How it works

**Data** (`packages/db/src/schema/glossary.ts`, migration `0069_glossary.sql`, which also
indexes every foreign key the tables are read by and `glossary_terms.status`):

| Table | Holds |
| --- | --- |
| `glossary_terms` | Slug, name, `aliases` (JSON, up to 10), short definition, Markdown body, author, `status` (`draft` or `published`), `auto_link` (on by default), next step, sources, `link_skips` (terms not linked in this term's own explanation), `agent_drafted_at`, `agent_revision`, `published_at` |
| `glossary_names` | One row per name and alias, keyed by `termKey` (NFKC, lower case, spaces collapsed). Its primary key is what makes names unique across terms |
| `glossary_term_topics` | Which answer topics a term is filed under, in order |
| `glossary_related_terms`, `glossary_related_answers` | The related terms and answers picked in the editor, in order |
| `glossary_redirects` | A published term's old address, pointing at the term |
| `glossary_term_translations` | A term's translation into one language (part B, migration `0096_glossary-translations.sql`): the draft's name, aliases, short definition and body; `published` (the live words, JSON) and `published_at`; `source` (the original's words when it was last translated, for "Original changed"); `agent_drafted_at`. Keyed by term and language, deleted with the term |
| `glossary_translation_names` | One row per name and alias a translation claims, keyed by language and `termKey`, so a name is unique within each language |

The same migration adds `term_links` (on by default) and `term_link_skips` to `answers`.
A site page keeps its switches on the Craft ROOT node's props (`termLinks`, `termLinkSkips`),
so they save and publish with the page.

**Public reads** (`apps/server/src/modules/glossary/routes.ts`, no sign-in, cached for a
minute on success):

| Route | Returns |
| --- | --- |
| `GET /api/glossary-links?language=` | Every published term as the linker reads it (id, slug, name, aliases, short definition, `autoLink`), A–Z, for the editors. Public pages never load it: each comes with the terms it mentions |
| `GET /api/glossary?q=&topic=&language=` | Published terms A–Z as cards, topics with counts, the total, and `alternates` (every language with a translated term) |
| `GET /api/glossary/{slug}?language=` | A published term with everything its page shows, its neighbours A–Z, and `alternates` (every language it's published in) |
| `GET /api/glossary-today?topic=` | Term of the day (part B), cached 5 minutes |
| `GET /api/embed/glossary/{slug}?theme=dark` | A published term's embeddable card as HTML (part B, below) |

With `language`, the three reads answer in that language (part B): the terms translated into
it, in its words, with links within it. A language the site doesn't offer, or one the term (or
any term, for the index) isn't published in, is a 404; a code that isn't a language at all is a
404 too.

A draft's address is a 404. Search (`searchGlossary` in contracts, shared with the index's search as
you type) needs every word somewhere in the names, aliases or short definition, and ranks names
that start with the search first, then names and aliases containing it, then the rest, each A–Z.

The published terms and their matcher are built once and cached in the server for 30 seconds
(`linkerCached`), one per language, and forgotten on any change visitors see. Every page read
uses that one matcher.

**Terms with the page.** A public page's response carries `terms`: only the published terms
its text mentions or links to by hand (`termsMentioned` in contracts, run by
`glossary.termsFor`). The site page (`/api/pages`, its tests' variants and audiences' content
included, none while it's locked), a preview, an answer, a doc and a term page all have it, so
the server's HTML and the first client render link the same mentions without shipping the
whole glossary. A translation (`isTranslation`, or a page served under a language prefix)
gets the terms translated into its language, each with `language` set, so its links go to
`/<code>/glossary/<slug>`.

**Admin** (`/api/admin/glossary`) is behind `requireAdmin`: admins write, viewers read, anyone
else gets a 403. Every write has an audit rule (`glossary.created`, `.updated`, `.published`,
`.unpublished`, `.deleted`, `.revision_published`, `.revision_discarded`), and a slug change on a
published term is also recorded as `glossary.renamed`. Routes: list (`?q=&status=&show=&letter=`),
`missing`, create, get, `results`, `PATCH`, `publish` (optional `baseUpdatedAt`), `unpublish`,
`revision/publish`, `DELETE revision` and `DELETE`. Part B adds the translation routes,
`import/preview`, `import` (audited `glossary.imported`, with counts only) and `export.csv`,
below.

- **Names are unique ignoring case.** Saving claims every name and alias in `glossary_names`
  in the same transaction. A clash is a 409 with the code `NAME_TAKEN` whose message names the
  owner, for example `"MRR" already belongs to "Monthly recurring revenue". …`
  (`termClashMessage`); an address another term has is `SLUG_TAKEN`. The editor shows those
  beside the field and treats any other 409 as a newer save to reload.
- **Publishing** needs a name and a short definition (`glossaryPublishIssues`); an edit that
  would leave a live term without them is refused the same way.
- **Saves carry `baseUpdatedAt`**, so an edit over an agent's newer redraft is a 409 and the
  editor asks you to reload.
- **Renaming** a published term's slug stores the old path in `glossary_redirects`; it answers
  301 through `publishedRedirects` with pages and answers. Taking an address removes its
  redirect, so renaming back never loops.
- **Stale**: published and unchanged for `contentLimits.staleAfterDays` (180) days, or falling
  (`fallingPaths`). `?show=agent|stale` filters by them.
- **Results** count `page_viewed` on the term's path and `glossary_link_clicked` (sent by term
  links and the card's link) for the last 30 days, and list the published pages, answers,
  terms and docs whose words link to it now (`sources.ts` reads pages and docs; pages behind a
  password are left out).
- **Missing** groups the last 90 days of `glossary_searched` events that found nothing,
  leaving out searches a published term now answers. The index sends one only after the
  visitor types (not for a `?q=` in a link), once they stop, with the search written the way
  names compare (`termKey`). What visitors type is untrusted, and admins and agents read it, so
  a search is listed only when at least three different visitors made it, in letters, digits,
  spaces and a little punctuation up to 60 characters, and never when it looks like an email
  or a phone number. `list_glossary_terms` marks the list as visitors' input, and the
  copyable "Draft with an agent" prompt quotes a search as a JSON string to treat as data.

**Translations (part B)** live in `apps/server/src/modules/glossary/translations.ts`, inside
the glossary service, with their routes in `translation-routes.ts` under
`/api/admin/glossary/{termId}/translations`: list, create (`{language}`, a copy of the
original), get, `PATCH` (`name`, `aliases`, `shortDefinition`, `body`, `upToDate`,
`baseUpdatedAt`), `publish` (optional `baseUpdatedAt`), `unpublish` and `DELETE`. All are behind
`requireAdmin`, and each write is audited (`glossary.translation_created`, `_updated`,
`_published`, `_unpublished`, `_deleted`, with the term as the target).

- Only a language the site offers (Site settings → Languages) can be started.
- A translation's names and aliases are claimed in `glossary_translation_names`, draft and live
  both, so no two terms share a name within a language; a clash is a 409 `NAME_TAKEN` naming the
  owner. A name may repeat another language's.
- **Publishing** needs the term itself published, a name and a short definition, no alias that
  repeats the name, and words that differ from the original. It's refused for an agent's draft
  unless it carries the `baseUpdatedAt` the editor showed.
- `source` keeps the original's words as they were translated; `outdated` lists the fields the
  original changed since, until **Mark as up to date** (`upToDate`).
- Publishing, unpublishing or deleting a translation forgets the cached linkers. A translated
  term disappears with its original: unpublishing the term takes every translation off.
- A translated page's related terms, mentions and A–Z neighbours are the terms translated into
  its language; its answers are those with a translation published in it, in their words. Its
  topics, author and next step are the original's.

In Admin → Glossary, a term's editor ends with a Languages panel: one row per language the
site offers, with the translation's status, "Original changed" when the original's name,
aliases, short definition or explanation changed since it was translated, and an Agent badge
for an agent's draft. Translate starts a draft and opens it at
`/admin/glossary/<termId>/translations/<language>`: a full-window editor with the original
folded above each field and a preview of the page in that language. The draft saves itself; a
name or alias another term's translation already has in that language is refused on that
field. Publish sends the version on screen, so an agent's later save isn't published unseen. The
editor also gives the prompt and connection command for an agent to translate through
`get_glossary_term_text` and `save_glossary_term_translation`. Read-only accounts see the editor
without its save, publish or delete actions.

**Import and export (part B).** Admins import terms from Admin → Glossary → Import
(`/admin/glossary/import?source=csv|framer|webflow`). The file is read in the browser (up to
2 MB and 2,000 rows; the server's body limit answers a larger request with a 413) and previewed
first (`POST /api/admin/glossary/import/preview`): each row is shown as Add, Update, Unchanged
or Skip, with a reason, up to 500 rows listed and the rest counted. Nothing is written until
"Import N terms" (`POST /api/admin/glossary/import`), which plans the file again in one
transaction.

- Rows match an existing term by slug, then by name or alias. An update changes only the
  columns the file has (a blank cell leaves a field alone) and keeps the term's address and
  status; a live term must still pass the publish checks.
- New terms are drafts unless "Publish new terms" is ticked, and then only those ready to
  publish go live. Webflow's Archived rows are left out and its Drafts stay drafts.
- Rich text from Framer or Webflow is converted to Markdown by the course import's converter
  (`htmlToMarkdown`), never stored as HTML. Links go through the same unsafe-link check as the
  editor.
- Aliases split on `;`, `|` or new lines, and on commas only when none of those appear.
- Name clashes, repeated rows, unsafe links and old redirected addresses are skipped with a
  reason. Re-importing the same file changes nothing.
- **Export CSV** on the list (`GET /api/admin/glossary/export.csv`) downloads every term (Name,
  Slug, Aliases, Short definition, Body, Topics, Status). A cell that starts with `=`, `+`, `-`
  or `@` gets a leading `'`, so spreadsheets don't run it, and the import strips it again, so
  the file imports back unchanged. It's the site's own content, with no one in it, so the
  read-only demo account can download it too (`csvExports.content`, PRD 114).

The parsing and limits are pure, in `packages/contracts/src/glossary-import.ts`; the plan and
apply are in `modules/glossary/imports.ts` and `import-routes.ts`. Nothing logs a row.

**Term of the day and the embed (part B).** The `TermOfTheDay` block shows one published term
a day. It is picked by `termOfTheDay` in `packages/contracts/src/glossary-today.ts`: each term
gets a fixed shuffled position from a stable hash of its id, and the term shown is the day
number since 1970 mod the count, so every term shows once before any repeats. The day turns
over at midnight in the site's time zone (UTC if unset or unknown). An optional topic limits the
pick to that topic's terms. The server works it out at `GET /api/glossary-today?topic=`
(public, cached 5 minutes), so the server's HTML and the browser agree. For visitors the block
draws nothing when there's no term; in the editor it says why.

Partners embed a published term with the term editor's **Embed** button, which gives a
copyable `<iframe>` snippet for `GET /api/embed/glossary/{slug}`: a self-contained card with no
script and inline CSS (`?theme=dark` for dark sites), linking back to the term page. An iframe
rather than a script tag: nothing of ours runs on the partner's page, nothing of theirs can
reach our app or a visitor's session, and it works under a strict Content Security Policy. That
route is the only address other origins may frame (`frame-ancestors *`, no X-Frame-Options,
`Cross-Origin-Resource-Policy: cross-origin`, `isGlossaryEmbed` in `modules/glossary/embed.ts`);
everything else keeps `SAMEORIGIN`. The card's own CSP allows no script, form or base URL. It is
rate-limited to 120 requests a minute per address, cached 5 minutes, marked `noindex`, and a
404 for a draft or an unknown slug, so unpublishing a term removes its embed within the cache.

**The linker** is pure and lives in `packages/contracts/src/glossary.ts`, so the server and
the browser make the same links:

- `termMatcher(terms)` splits every name and alias of the terms that link automatically into
  words, from the original text (so "İstanbul" keeps its letters), and files them in a trie.
  A word is letters, digits, marks, `_` and `-`, with a `.` or `@` between two of them joining
  them, so "Node.js", an email or a domain is one word and "stripe" isn't found in
  "stripe.com". Matching is one pass over the text's words, however many terms there are,
  taking the longest name at each word: 1,000 terms with 10 aliases each (11,000 names) link
  60,000 characters in about 2.5 ms, and a unit test fails above 10 ms.
- Names match whole words, ignoring case, and the last word may take a plural `s` or `es`
  ("conversion rates", "businesses"), so the template has no plural aliases. A name in
  capitals ("MRR", "B2B") matches only in capitals, so "Mrr" or "arr" in a sentence don't.
  Single letters never match.
- `linkTerms(text, matcher, state)` splits text into strings and term segments. The state
  (`termLinkState`) holds the terms already linked, the skips, the current term (never linked
  on its own page) and the page's budget of 10 links. Only a term's first mention links.
- `parseMarkdown` parses Markdown the way the site renders it (GitHub's extensions), and
  `linkTermsInMarkdown` links that tree, never inside headings, links, images, code, raw HTML
  or definitions, nor a docs `::video` line. A link someone wrote to `/glossary/<slug>`, inline
  or by reference, counts as that term's mention, and so does one to its translation at
  `/<code>/glossary/<slug>` (`glossarySlugOf`). A term with `language` links to its page in that
  language (`glossaryTermPath(slug, language)`). The server, the renderer and the page plan read
  the same walk.
- `pageTermPlan(nodes, matcher, settings)` decides, for a Craft page, which Text block and
  which article gets which term, in reading order, body text only (headings, buttons and links
  are never linked). A Text with formatting (`format: "markdown"`, PRD 97 part B) isn't linked:
  its words aren't the text as stored. `pageTermLinkSettings` reads the page's switches from ROOT.
- `termsMentioned(matcher, { texts, markdown, pages })` lists the terms some content needs.
  A matcher built from just those links the content exactly as the full one does.

**Rendering.** Which terms a page links with comes from `GlossaryTerms`
(`apps/web/src/features/glossary/links.tsx`): a public page gives it the `terms` its response
carried, so the client's first render makes the same links as the server's; an editor gives it
`"all"`, which loads `/api/glossary-links`, as a person types any term; nothing given means no
links, so a new surface can't pull the whole glossary by accident. Markdown renders through
`AnswerMarkdown` with a remark plugin that runs `linkTermsInMarkdown` and marks automatic links
with `data-term`; the `a` component draws every glossary link, written or automatic, as a
`TermLink` with its card. `useMarkdownTermLinks` gives a renderer its matcher, skips and current
term. Site pages use `TermPlanProvider` (`page-plan.tsx`); `EText` and the Article block ask it
for their terms. It collects the page's text from the editor's state only when a node's data
changes, and in the editor plans again 300 ms after the last change, so typing stays smooth.
The card is a portal positioned after it measures itself, so it can't shift the layout or
overflow at 375px; on a link that wraps it sits by the line the pointer is on (or the first
line, for keyboard focus).

In the editors, term links render as spans that don't navigate, and their card offers "Don't
link this term here", which adds the term to the answer's, term's or page's skips. The site
canvas shows links on Text blocks that aren't being edited; the one being typed in shows plain
text, so inline editing is unchanged. An Article that links terms renders a section at a time on
the canvas too (PRD 97 part B): each section starts where the linker left off in the ones
before it, so a term still links at its first mention in the whole text, and typing re-reads
only the section being typed in, unless it changed what the ones after it link.

**Off switches**, all honoured by the same linker: a term's **Link automatically**
(`auto_link`), an answer's **Link terms** (`term_links`), a page's **Link glossary terms**
under Search and sharing (ROOT `termLinks`), and the per-place skips. A term's own explanation
has skips but no switch.

**Head tags and structured data** (`apps/web/src/features/glossary/routes.ts`): the shared
`headFor` with title, description, canonical, Open Graph and Twitter tags and JSON-LD built in
contracts. The index is a `DefinedTermSet` listing its terms; a term page has a `DefinedTerm`
(in the set), a `BreadcrumbList` and a `FAQPage` with "What is <term>?" answered by the short
definition. A search (`?q=`) is marked `noindex`. A missing term throws `notFound()`, so the
response is a 404. A translation's head has its own canonical, `og:locale`, an hreflang link per
language (with `x-default` on the original) and JSON-LD at its addresses with `inLanguage`. The
routes are `/$lang/glossary` and `/$lang/glossary/$slug`, which match only a language code, so
any other address falls through to the site's pages.

**SEO sources.** `glossarySource` (`apps/server/src/modules/glossary/seo.ts`) lists `/glossary`
and every published term for the sitemap, `llms.txt`, `llms-full.txt` (the term's text from
`glossaryText`), share cards and the site's search. Each language's index and each published
translation is an entry of its own, every language listing the others for hreflang.

**Framer page designer for term pages (PRD 159, part A).** Every term page at `/glossary/<slug>` (and its translations at `/<lang>/glossary/<slug>`) can be designed visually in the page editor through the **Glossary term** system page (`glossary/term`, opened directly from **Design page** in Admin → Glossary). Its layers bind to `{term.*}` typed fields (`termFields` in `packages/contracts/src/data-fields.ts`), and **Insert → Glossary** provides modular blocks (`TermBody` with glossary auto-linking excluding itself and optional outline; `TermSources`; `TermTopics`; `TermAuthor`; `TermRelated`; `TermNextStep` with A–Z pager). The editor's **Previewing** bar (`GET /api/admin/glossary/page-preview`, drafts for admins only, published for content editors, masked sample for the demo viewer) fills the canvas live. When `glossary/term` is published, `GET /api/pages` serves `/glossary/<slug>` (preserving `DefinedTerm`/`FAQPage`/`BreadcrumbList` JSON-LD, glossary auto-linking and translations); when unpublished, the route falls back cleanly to `TermView`.

**Blocks and links in the site editor.** The `Glossary` block (`block.tsx`) shows a few terms as
cards (the latest, one topic's, or picked) with a link to `/glossary`, or every term A–Z in two
columns; the page's loader fetches the index when a page has one, so it renders on the server.
"Latest" means most recently published. Visitors never see it empty, loading or failed (it
draws nothing); the editor says why it is. Every Markdown field (answers, terms'
explanations, the Article block, store descriptions) is the formatted text editor (PRD 97),
and the server refuses one with a `javascript:` link or the like (400, part B),
whose link box lists published terms by name or alias (`termLinks` in
`apps/web/src/features/markdown/links.ts`, from `/api/glossary-links`) and links the selection,
or inserts the term's name, as `[words](/glossary/<slug>)`. A link field's **A glossary term** kind points a button
or link at a term.

The blocks, for the block reference:

- `Glossary`: a few terms as cards, or every term A–Z; props kicker, title, show (cards or
  list), pick (latest, topic or picked), topic, count, terms and link.
- `TermOfTheDay` (part B, `today-block.tsx`): the day's glossary term as a card linking to its
  page; props kicker, title, topic (blank for every term), link label; shows nothing to visitors
  when no published term matches.
- `TermBody`, `TermSources`, `TermTopics`, `TermAuthor`, `TermRelated`, `TermNextStep` (PRD 159,
  part A, `features/glossary/blocks`): pieces of a glossary term's page in **Insert → Glossary**.

Both read the default language: on a translated page they show the original terms.

**Agents** (`apps/server/src/modules/agent-tools/glossary-tools.ts`):

| Tool | Does |
| --- | --- |
| `list_glossary_terms` | The glossary A–Z with status, staleness and agent markers, plus the missing searches. Read only |
| `get_glossary_term` | One term, draft or published, by id or address, with its body, topics, sources, staleness, any waiting revision and the `updatedAt` to send back. Read only |
| `draft_glossary_term` | Creates a draft term, or redrafts one given its id and `updatedAt`, with the same clash rules as the editor and the link guard (`refusedLinks`). On a published term it stores `agent_revision` and leaves the live term alone; one revision waits at a time. Never publishes. Off by default like every write tool |
| `find_missing_terms` | Phrases the published pages, answers, terms and docs use that no term defines (`missing.ts`): acronyms, capitalised names and repeated two- or three-word phrases, minus stopwords and every existing name and alias, each with counts, where it appears and an example sentence. Read only |
| `get_glossary_term_text` | A term's name, aliases, short definition and explanation for translating into one of the site's languages (part B), by id or address (a translated address works), with the translation's words, `outdated` fields and the `baseUpdatedAt` to send back. Read only |
| `save_glossary_term_translation` | Saves translated fields into the language's draft, starting it if there's none. Refused when a field's links or images differ from the original's, an in-page anchor misses a translated heading, a name is another term's in that language, or the draft changed since the read (CONFLICT). Never publishes. Off by default |

**The template's terms** (`packages/contracts/src/site-template/glossary.ts`) install with the
template and with `scripts/site-reset.ts`, in one transaction: a term is left out when its
address or any of its names is taken, and a name another term takes while they're written
fails the whole install (a 409) rather than leaving some terms in. A next step only points at a
published page or a free tool the site has; otherwise the term uses the site's default. The site
patch (`apps/server/src/site-patch.ts`) adds new ones the same way, on a site the template is
installed on or is being added to, and skips a term someone deleted or renamed away (it reads
`glossary.deleted` and `glossary.renamed` in the audit log), so edits are never overwritten.
`--skip glossary` leaves the terms out. Its content fixes (PRD 133, `--skip content-fixes` to
leave them out) change a term's explanation that still said "the starter", or "Operator Stack"
as PRD 133's fix left it, to today's words (WithSeismic Starter, PRD 144), only while it's
exactly the words the template released or that fix wrote (see [Site editor](site-editor)), as
a `glossary.updated` entry by the site patch. The template's menu (Resources) and footer link to
`/glossary`.

**The reserved address.** The glossary answers at `/glossary` and every address under it. A
page can't be created at or moved to one (the slug check says so); a page a site made there
before the glossary is hidden by it. The site patch lists published pages at `glossary` or
`glossary/*` as hidden, and Admin → Pages shows such a page with "The glossary now answers at
this address; rename or delete this page."

## Where it lives

| Path | Holds |
| --- | --- |
| `packages/contracts/src/glossary.ts` | Limits, schemas, `termKey`, letters, search, word counts, clash messages, `glossaryPublishIssues`, JSON-LD builders, the linker and the page plan |
| `packages/contracts/src/glossary-translations.ts`, `glossary-import.ts`, `glossary-today.ts` | Part B: translation schemas, outdated and publish checks; the import's parser, columns and limits; Term of the day |
| `packages/contracts/src/site-template/glossary.ts` | The template's 20 terms and their topics |
| `packages/db/src/schema/glossary.ts` | The eight tables |
| `apps/server/src/modules/glossary/service.ts` | Reads, writes, clashes, redirects, results, missing searches, agent drafts and the template install |
| `apps/server/src/modules/glossary/routes.ts` | Public and admin routes |
| `apps/server/src/modules/glossary/translations.ts`, `translation-routes.ts` | Translations and their admin routes |
| `apps/server/src/modules/glossary/imports.ts`, `import-routes.ts` | The import's plan and apply, and the export |
| `apps/server/src/modules/glossary/embed.ts` | The embed card and its framing headers |
| `apps/server/src/modules/glossary/seo.ts`, `sources.ts`, `missing.ts` | The SEO source; the pages and docs results read; the missing-terms heuristic |
| `apps/server/src/modules/agent-tools/glossary-tools.ts` | The six agent tools |
| `apps/web/src/features/glossary/` | The index and term pages (both languages; `paths.ts` builds their links), head tags, the linker plumbing and card (`links.tsx`, `page-plan.tsx`), the Glossary and Term of the day blocks, `TermSelect` |
| `apps/web/src/features/glossary/admin/` | The list, editor, autosave, aliases and pickers, the off switches, the agent prompts, the Languages panel and translation editor, the import and the Embed button |
| `apps/server/tests/unit/glossary.test.ts`, `apps/server/tests/integration/glossary.test.ts` | The linker (with its speed guard), search, clashes, structured data, the template and the missing heuristic; roles, clashes, redirects, the terms each page carries, the reserved address, missing searches, SEO sources, agent tools and audit against a database |
| `apps/server/tests/integration/glossary-translations.test.ts`, `glossary-import.test.ts`, `glossary-embed.test.ts`; `apps/server/tests/unit/glossary-import.test.ts`, `glossary-today.test.ts` | Part B against a database: translations (roles, clashes per language, publishing rules, public reads, linking within a language, sitemap, agent tools, audit); the import's preview, apply, limits and refusals; Term of the day and the embed's headers, 404s and rate limit |
| `apps/web/tests/e2e/glossary.spec.ts` | The index, a term page, the card on hover, tap and keyboard, the editor and an answer with links, on desktop and phone, with public pages never loading every term; `hydration.spec.ts` serves each page its terms; `page-folders.spec.ts` checks the reserved address in Admin → Pages |
| `apps/web/tests/e2e/glossary-languages.spec.ts`, `glossary-translations-admin.spec.ts`, `glossary-import.spec.ts`, `glossary-today-embed.spec.ts` | Part B: a translated term and index, the translation editor, the import and the Term of the day block with the Embed button |

## Change it

### Add a term

1. Admin → Glossary → New term. Type the name as people say it, in sentence case.
2. Add aliases: abbreviations and other names. Each can belong to one term only.
3. Write the short definition in 15 to 45 words, so it reads well on its own in the card.
4. Write the explanation with `##` sections, pick related terms and answers, then Publish.

### Stop a term linking everywhere

Turn off **Link automatically** in its editor. Use it for terms that are also everyday words
("Entitlement", "Webhook" are fine; "Trial" may not be). Written links still show its card.

### Ship different terms with the template

1. Edit `packages/contracts/src/site-template/glossary.ts`. Keep short definitions between 15
   and 45 words, give each body `##` sections, file each term under a template topic, and only
   relate terms and answers that exist. The unit test checks these, and that no two terms share
   a name or alias.
2. Check every claim against this handbook.
3. Run `pnpm --filter @repo/server site:versions`, then
   `pnpm --filter @repo/server exec tsx scripts/site-reset.ts` against a development database.

### Have an agent write or refresh terms

1. Turn on `draft_glossary_term` in Admin → Agents.
2. Ask it to run `find_missing_terms`, or open Admin → Glossary → Missing, and pick what's
   worth defining.
3. Copy the prompt under Draft with an agent (or Refresh with an agent on a stale term). Its
   drafts and revisions wait for you to publish.

### Translate a term

1. Add the language in Admin → Site settings → Languages.
2. Open the term in Admin → Glossary and choose Translate on its row in the Languages panel.
3. Translate the name, aliases, short definition and explanation; keep every link's address as
   it is. Publish once the term itself is published.

Or turn on `save_glossary_term_translation` in Admin → Agents and copy the editor's agent
prompt; the agent's draft waits for you to review and publish.

### Import terms from another site

1. Export the collection as CSV from Framer or Webflow, or make a CSV with a Name column (and
   any of Slug, Aliases, Short definition, Body, Topics, Status).
2. Admin → Glossary → Import, pick the source and the file, and read the preview's reasons.
3. Choose Import. Running it again changes nothing.

### Link terms in a new renderer

1. Have its API response carry `terms` from `glossary.termsFor(content, language)` (the
   translation's language, or `null` for the original), and render inside
   `<GlossaryTerms terms={data.terms}>`. In an editor, give it `"all"` instead.
2. If it renders Markdown, pass `termLinks={useMarkdownTermLinks()}` to `AnswerMarkdown`.
3. If it renders Craft content, render inside `TermPlanProvider` and read the block's terms
   from `useTermPlan`.

## Rules

- Public routes return published terms only. A draft is never linked or shown to a visitor.
- The linker stays pure and in contracts. Never link on the client alone: the server's HTML and
  the first client render must match, so a public page links only the `terms` its response
  carried.
- Never send a public page the whole glossary; `termsFor` picks what it needs.
- Visitors' searches are untrusted: keep Missing's filters, and label them as data wherever an
  agent reads them.
- Never link inside headings, links, buttons, code or form fields, or a term on its own page.
  At most 10 automatic links a page, first mention only.
- Names and aliases are unique ignoring case through `glossary_names`, and within each language
  through `glossary_translation_names`; don't check uniqueness in application code alone.
- A translated page links only terms translated into its language, never the original's pages.
- Only `/api/embed/glossary/{slug}` may be framed by other origins, and it never runs script.
  Every other address keeps `SAMEORIGIN`.
- An import is untrusted: keep its size and row limits, convert CMS HTML to Markdown, never
  store it raw, and keep exported formula cells defused.
- Admin routes check `role` on the server, and every admin write needs an audit rule.
- Agents never publish. `draft_glossary_term` and `save_glossary_term_translation` write
  drafts and revisions only, through the link guard.
- The template install and the site patch never overwrite a term, name or redirect that exists;
  the patch's content fixes change only a field that's still exactly as the template released it.
- Nothing else may live at `/glossary` or under it.

## Check it

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/glossary.test.ts
```

```bash
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/glossary.test.ts tests/integration/glossary-translations.test.ts tests/integration/glossary-import.test.ts tests/integration/glossary-embed.test.ts
```

```bash
cd apps/web && npx vitest run tests/glossary.test.tsx
cd apps/web && npx playwright test tests/e2e/glossary.spec.ts tests/e2e/hydration.spec.ts tests/e2e/glossary-languages.spec.ts tests/e2e/glossary-translations-admin.spec.ts tests/e2e/glossary-import.spec.ts tests/e2e/glossary-today-embed.spec.ts
```

Then open `/glossary`, search for "mrr", open a term, and hover a dotted link on an answer.
In Admin → Glossary, edit a term and watch the preview and the word count. With French added
under Site settings → Languages, translate a term, publish it and open `/fr/glossary`.
