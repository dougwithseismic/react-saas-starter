---
title: Glossary
summary: A page per term at /glossary/<slug>, an A–Z index with search, and the first mention of each term linked across answers, docs and site pages, rendered on the server, with a definition card on hover, tap and focus.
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
Translations into the site's other languages link nothing yet: the terms are written in its
default language. A
link has a dotted underline; hovering it, tapping it (the first tap opens the card, a second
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

The same migration adds `term_links` (on by default) and `term_link_skips` to `answers`.
A site page keeps its switches on the Craft ROOT node's props (`termLinks`, `termLinkSkips`),
so they save and publish with the page.

**Public reads** (`apps/server/src/modules/glossary/routes.ts`, no sign-in, cached for a
minute on success):

| Route | Returns |
| --- | --- |
| `GET /api/glossary-links` | Every published term as the linker reads it (id, slug, name, aliases, short definition, `autoLink`), A–Z, for the editors. Public pages never load it: each comes with the terms it mentions |
| `GET /api/glossary?q=&topic=` | Published terms A–Z as cards, topics with counts, the total |
| `GET /api/glossary/{slug}` | A published term with everything its page shows, and its neighbours A–Z |

A draft's address is a 404. Search (`searchGlossary` in contracts, shared with the index's search as
you type) needs every word somewhere in the names, aliases or short definition, and ranks names
that start with the search first, then names and aliases containing it, then the rest, each A–Z.

The published terms and their matcher are built once and cached in the server for 30 seconds
(`linkerCached`), and forgotten on any change visitors see. Every page read uses that one
matcher.

**Terms with the page.** A public page's response carries `terms`: only the published terms
its text mentions or links to by hand (`termsMentioned` in contracts, run by
`glossary.termsFor`). The site page (`/api/pages`, its tests' variants and audiences' content
included, none while it's locked), a preview, an answer, a doc and a term page all have it, so
the server's HTML and the first client render link the same mentions without shipping the
whole glossary. Translations (`isTranslation`, or a page served under a language prefix) get
none.

**Admin** (`/api/admin/glossary`) is behind `requireAdmin`: admins write, viewers read, anyone
else gets a 403. Every write has an audit rule (`glossary.created`, `.updated`, `.published`,
`.unpublished`, `.deleted`, `.revision_published`, `.revision_discarded`), and a slug change on a
published term is also recorded as `glossary.renamed`. Routes: list (`?q=&status=&show=&letter=`),
`missing`, create, get, `results`, `PATCH`, `publish` (optional `baseUpdatedAt`), `unpublish`,
`revision/publish`, `DELETE revision` and `DELETE`.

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
  or by reference, counts as that term's mention. The server, the renderer and the page plan
  read the same walk.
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
response is a 404.

**SEO sources.** `glossarySource` (`apps/server/src/modules/glossary/seo.ts`) lists `/glossary`
and every published term for the sitemap, `llms.txt`, `llms-full.txt` (the term's text from
`glossaryText`), share cards and the site's search.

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

**Agents** (`apps/server/src/modules/agent-tools/glossary-tools.ts`):

| Tool | Does |
| --- | --- |
| `list_glossary_terms` | The glossary A–Z with status, staleness and agent markers, plus the missing searches. Read only |
| `get_glossary_term` | One term, draft or published, by id or address, with its body, topics, sources, staleness, any waiting revision and the `updatedAt` to send back. Read only |
| `draft_glossary_term` | Creates a draft term, or redrafts one given its id and `updatedAt`, with the same clash rules as the editor and the link guard (`refusedLinks`). On a published term it stores `agent_revision` and leaves the live term alone; one revision waits at a time. Never publishes. Off by default like every write tool |
| `find_missing_terms` | Phrases the published pages, answers, terms and docs use that no term defines (`missing.ts`): acronyms, capitalised names and repeated two- or three-word phrases, minus stopwords and every existing name and alias, each with counts, where it appears and an example sentence. Read only |

**The template's terms** (`packages/contracts/src/site-template/glossary.ts`) install with the
template and with `scripts/site-reset.ts`, in one transaction: a term is left out when its
address or any of its names is taken, and a name another term takes while they're written
fails the whole install (a 409) rather than leaving some terms in. A next step only points at a
published page or a free tool the site has; otherwise the term uses the site's default. The site
patch (`apps/server/src/site-patch.ts`) adds new ones the same way, on a site the template is
installed on or is being added to, and skips a term someone deleted or renamed away (it reads
`glossary.deleted` and `glossary.renamed` in the audit log), so edits are never overwritten.
`--skip glossary` leaves the terms out. The template's menu (Resources) and footer link to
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
| `packages/contracts/src/site-template/glossary.ts` | The template's 20 terms and their topics |
| `packages/db/src/schema/glossary.ts` | The six tables |
| `apps/server/src/modules/glossary/service.ts` | Reads, writes, clashes, redirects, results, missing searches, agent drafts and the template install |
| `apps/server/src/modules/glossary/routes.ts` | Public and admin routes |
| `apps/server/src/modules/glossary/seo.ts`, `sources.ts`, `missing.ts` | The SEO source; the pages and docs results read; the missing-terms heuristic |
| `apps/server/src/modules/agent-tools/glossary-tools.ts` | The four agent tools |
| `apps/web/src/features/glossary/` | The index and term pages, head tags, the linker plumbing and card (`links.tsx`, `page-plan.tsx`), the Glossary block, `TermSelect` |
| `apps/web/src/features/glossary/admin/` | The list, editor, autosave, aliases and pickers, the off switches and the agent prompts |
| `apps/server/tests/unit/glossary.test.ts`, `apps/server/tests/integration/glossary.test.ts` | The linker (with its speed guard), search, clashes, structured data, the template and the missing heuristic; roles, clashes, redirects, the terms each page carries, the reserved address, missing searches, SEO sources, agent tools and audit against a database |
| `apps/web/tests/e2e/glossary.spec.ts` | The index, a term page, the card on hover, tap and keyboard, the editor and an answer with links, on desktop and phone, with public pages never loading every term; `hydration.spec.ts` serves each page its terms; `page-folders.spec.ts` checks the reserved address in Admin → Pages |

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

### Link terms in a new renderer

1. Have its API response carry `terms` from `glossary.termsFor(...)` (none for a
   translation), and render inside `<GlossaryTerms terms={data.terms}>`. In an editor, give it
   `"all"` instead.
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
- Names and aliases are unique ignoring case through `glossary_names`; don't check uniqueness
  in application code alone.
- Admin routes check `role` on the server, and every admin write needs an audit rule.
- Agents never publish. `draft_glossary_term` writes drafts and revisions only, through the
  link guard.
- The template install and the site patch never overwrite a term, name or redirect that exists.
- Nothing else may live at `/glossary` or under it.

## Check it

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/glossary.test.ts
```

```bash
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/glossary.test.ts
```

```bash
cd apps/web && npx vitest run tests/glossary.test.tsx
cd apps/web && npx playwright test tests/e2e/glossary.spec.ts tests/e2e/hydration.spec.ts
```

Then open `/glossary`, search for "mrr", open a term, and hover a dotted link on an answer.
In Admin → Glossary, edit a term and watch the preview and the word count.
