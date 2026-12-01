# PRD 96 — A glossary that defines your terms everywhere they appear

## Goal

The user asked on 2026-12-01 for a glossary: "It's similar to answers in that it sits under SEO
probably."

A glossary is one of the most reliable search plays a SaaS site has. "What is MRR?", "What is
churn rate?" and "What is an A/B test?" are searched every day by exactly the people who buy the
product. Each one deserves a short, quotable definition on its own page, which search results and
AI assistants can lift as it stands. Today a buyer of the starter would build that by hand as
pages, or in a Framer or Webflow CMS collection with no structured data, no linking and no agent
help.

We make it native and do more than a CMS can. Every term has its own page with the right markup.
An A–Z index searches as you type. The part nobody else does is that **every mention of a term
across the site links to its definition**: in answers, docs, articles and site pages, with a
definition card on hover or tap. Those links are rendered on the server, so crawlers follow them
too. Agents draft terms, and they find the terms the site uses but never defines.

## Locked decisions

### Where it lives

- The admin sidebar gains an **SEO** group holding **Answers** (moved from Site) and **Glossary**.
  Admin → Glossary works like Admin → Answers: a list with search, status (all, draft,
  published), letter, Agent drafts and Stale filters, all in the address, plus a two-pane editor.
- The data lives in its own module: `apps/server/src/modules/glossary`, schema and migration in
  `packages/db`, and limits, schemas, the JSON-LD builders and the linker in
  `packages/contracts/src/glossary.ts`. It reuses Answers' authors and topics, so one topic (for
  example Billing) gathers its answers and its terms.

### A term

- **Term**: the name ("Monthly recurring revenue").
- **Also known as**: abbreviations and synonyms ("MRR"), up to 10.
- **Short definition**: one or two sentences, 15 to 45 words, counted in the editor as Answers
  counts its short answer. Search results and assistants quote it, and the hover card shows it.
- **Explanation**: Markdown, with a formula or worked example where one helps, and an "On this
  page" outline when it has headings.
- Related terms (picked, plus the ones it mentions), related answers, topics, author, sources
  (name and address) and a next step, defaulting to pricing as answers do.
- **Link automatically**: on by default. Turn it off for terms that are also everyday words.
- Draft and published states, Publish and Unpublish in one click, and autosave for drafts. A
  published term's edits wait for Update or ⌘S, as answers do.
- A term's name and its Also known as entries must be unique across the glossary, ignoring case,
  so each mention links to exactly one term. The editor names the term that already owns a clash.
- Renaming a published term's slug keeps a 301 from the old address (PRD 41's rule).

### Public pages

- `/glossary` is the A–Z index:
  - a letter bar that jumps and greys out empty letters;
  - search as you type, kept in the address as `?q=` and `noindex` as Answers' search is, which
    also matches Also known as entries, so "MRR" finds Monthly recurring revenue;
  - topic chips with counts;
  - each term with its short definition.
- `/glossary/<slug>` is a term page:
  - the term as the only `h1`, its Also known as underneath, then the short definition first and
    the explanation after;
  - related terms, related answers, sources, the author and the next step, so no page is a dead
    end;
  - previous and next terms in A–Z order.
- Both render on the server, as Answers' pages do, with head tags, canonical, Open Graph and share
  cards (through the same `SeoSource`).
- **JSON-LD**:
  - the index is a `DefinedTermSet` with each term as a `DefinedTerm`;
  - a term page is a `DefinedTerm` (`name`, `alternateName`, `description` = the short
    definition, `inDefinedTermSet`), plus `BreadcrumbList`, plus `FAQPage` with "What is
    <term>?" and the short definition.
- Terms are in the sitemap, `llms.txt`, `llms-full.txt` and site search, like answers.
- The template's menu (Resources) and footer link to `/glossary`.

### Linking terms everywhere they appear (the wedge)

- Published terms with Link automatically on are linked where they are mentioned in:
  - answers' explanations and other terms' explanations;
  - public docs;
  - site pages' text blocks (body text, not headings).
- **The rules:**
  - Match whole words, ignoring case. A longer match wins over a shorter one ("churn rate" over
    "churn"), and Also known as entries match too.
  - Only the first mention on a page is linked, and a page carries at most 10 term links.
  - Never link inside headings, existing links, buttons, code, form fields, or the term's own page.
  - The original text and case are kept. Only a link is added.
- **Turning it off:** a page (Page settings → SEO) or an answer can turn term links off. In the
  editor, a mention's menu offers "Don't link this term here".
- **Rendered on the server.** The linker lives in contracts and runs in the shared renderers, on
  published terms (name, Also known as, slug and short definition). The server and the client
  run it on the same input, so hydration matches, and crawlers see real `<a href>` links. That
  input is a small cached public read included in the server-rendered data.
- **The definition card:** hovering on desktop, or tapping on a phone, shows a card with the term,
  its short definition and "Read more". It opens from the keyboard (focus), closes with Esc, and
  never blocks the link. The link styling is subtle (dotted underline) and comes from the site's
  own style tokens.
- **Editor preview:** the canvas and Answers' preview show term links as the live site will.

### Blocks for site pages

- **Glossary** block: an A–Z list, or a few terms (picked, or the newest, or one topic) as cards
  with their short definitions, and a link to `/glossary`. It explains when it's empty. It uses
  the site's style and adds to Insert like Answer cards.
- **Term** link in the text editor: select words, choose "Link to glossary term", and pick one.
  The link then shows the definition card even where automatic linking is off.

### Agents

- Agent tools:
  - `list_glossary_terms` and `get_glossary_term` (read);
  - `draft_glossary_term` (a draft only, never published), with the same link guard as answers;
  - `find_missing_terms` (read): terms the site uses often but doesn't define, found from words
    and phrases across published pages, answers and docs. Each comes with where it appears and
    how often.
- Agent work carries the "Drafted by an agent" marker until a person edits or publishes it. An
  agent's redraft of a published term waits as a revision, as answers do.
- "Draft with an agent" next to New term, and "Refresh with an agent" on a Stale term, hold the
  prompt to copy, as in Answers.

### Ready to use

- The site template ships 20 published terms on the product's own subject, each with a short
  definition and explanation written against the handbook: for example MRR, ARR, churn rate, NPS,
  CSAT, A/B test, conversion rate, statistical significance, entitlement, SSO, webhook, API
  token, audit log, paywall, lead magnet, exit intent. Installing the template adds them. The
  site patch adds them to live sites without overwriting edits, under its existing rules.
- The template's own answers and docs then show term links straight away.

### Results and housekeeping

- A term's editor shows its views, the clicks its links earned across the site, and the pages
  that link to it, from Analytics' existing events. `glossary_link_clicked` is a new event.
- Glossary searches that found nothing appear in the list as "Searched for but missing", so the
  admin can add them.
- Publish, unpublish, delete and rename are audited (`glossary.published`, `glossary.unpublished`,
  `glossary.deleted`, `glossary.renamed`). Admin writes check the user's role on the server, as
  Answers does.
- The Stale flag follows Answers: a term untouched for the stale period, or with falling traffic,
  gets the badge.

## Acceptance criteria

- WHEN a visitor opens `/glossary` THEN they SHALL see published terms A–Z with a letter bar,
  search and topic chips, AND typing "MRR" SHALL find "Monthly recurring revenue" through its
  Also known as.
- WHEN a crawler fetches `/glossary/monthly-recurring-revenue` THEN the server-rendered HTML SHALL
  hold the term, its short definition and `DefinedTerm`, `FAQPage` and `BreadcrumbList` JSON-LD,
  AND the page SHALL be in the sitemap, `llms.txt` and site search.
- WHEN an answer's explanation mentions "churn rate" twice and a published term "Churn rate" has
  Link automatically on THEN the first mention SHALL be a link to `/glossary/churn-rate` in the
  server HTML, AND the second SHALL not.
- WHEN a mention sits inside a heading, an existing link, a button or code THEN it SHALL not be
  linked.
- WHEN a visitor hovers or focuses a term link THEN a card with the short definition and "Read
  more" SHALL show, AND on a phone a tap SHALL show it, AND Esc SHALL close it.
- WHEN a page has term links turned off THEN none of its mentions SHALL be linked.
- WHEN an admin saves a term whose Also known as matches another term's name THEN the save SHALL be
  refused with the name of the term that owns it.
- WHEN a published term's slug changes THEN the old address SHALL 301 to the new one.
- WHEN an agent calls `draft_glossary_term` THEN a draft SHALL be saved with the agent marker AND
  nothing SHALL be published.
- WHEN an agent calls `find_missing_terms` THEN it SHALL return phrases used across published
  content that have no term, each with where it appears.
- WHEN server and client render a page with term links THEN the markup SHALL match, with no
  hydration warnings.
- WHEN the template is installed THEN 20 published terms SHALL exist and the template's answers
  SHALL show term links.

## Parts

- **Part A: the glossary.**
  - The data, the admin list and editor, the SEO group in the sidebar, the index and term pages,
    and the JSON-LD, sitemap, llms files and site search.
  - Automatic linking with the definition card across answers, docs and site pages, with the
    off switches.
  - The Glossary block and the Term link.
  - The agent tools including `find_missing_terms`, the template's 20 terms and the site patch.
  - The results in the editor, "Searched for but missing", audit, redirects, docs and the
    handbook page.
- **Part B: more languages and switching in.**
  - Translated terms, following PRD 60's answers: translated pages at `/<code>/glossary/<slug>`,
    hreflang, and linking within each language.
  - Import from CSV, or from a Framer or Webflow CMS export, with a preview before anything is
    saved.
  - A "Term of the day" block, and an embed so partners can show a definition card on their own
    sites, linking back.

Part A depends only on what's live (Answers, PRD 34; agent drafts, PRD 59; the site patch). It
doesn't touch overlays, the store or paywalls, so it can be built beside PRD 94 and before
PRD 95 part A. Its migration number is set at rebase, after PRD 93 part A's 0067 and PRD 94's.

## Tasks (part A)

1. Contracts: `glossary.ts` with the limits, schemas, word counts, `publishIssues`, the JSON-LD
   builders, the linker (`linkTerms(text or tree, terms, options)`, pure and shared by server and
   client) and the template's terms.
2. Server: the schema and migration (terms, aliases, term topics, related terms, link opt-outs),
   public reads (the index, a term, the cached linker input), admin writes with role checks, slug
   redirects, audit, the SEO sources (sitemap, llms files, search, share cards), agent tools, the
   template install and the site patch.
3. Web: the public index and term pages, the definition card, linking in the answer and doc
   renderers and in site page text blocks, the Glossary block and the Term link, Admin → Glossary,
   and the SEO sidebar group.
4. Tests:
   - unit tests for the linker: longest match, first mention, skip zones, case, aliases and the
     page cap;
   - integration tests for roles, clashes, redirects, SEO sources, agent tools and audit;
   - e2e on both projects for the index, a term page, the card on hover, tap and keyboard, the
     editor, and an answer with links;
   - hydration tests on pages with term links.
5. Docs: a handbook page (`docs/handbook/`, next to Answers), a public doc, and a CHANGELOG
   entry.

## Implementation Notes

### Part A

Built on `autopilot/96a-glossary`. Migration `0069_glossary` (drizzle-kit, regenerated after
PRDs 93A and 94A took 0067 and 0068): `glossary_terms`, `glossary_names`,
`glossary_term_topics`, `glossary_related_terms`, `glossary_related_answers` and
`glossary_redirects`, an index on every foreign key they're read by and on
`glossary_terms.status`, plus `term_links` and `term_link_skips` on `answers`. Template point 28.

**What was built**

- Contracts (`glossary.ts`): limits, the public and admin DTOs, `definitionLength` (15 to 45
  words), `glossaryPublishIssues`, `termClash` and `termClashMessage`, `searchGlossary` (shared
  by the server's `?q=` and the index's search as you type), the JSON-LD builders
  (DefinedTermSet, DefinedTerm, BreadcrumbList, FAQPage), `glossaryText` for the llms files, and
  the linker: `termMatcher` (a word trie), `linkTerms` for text, `parseMarkdown` and
  `linkTermsInMarkdown` for Markdown, `pageTermPlan` for a Craft page in reading order and
  `termsMentioned` for what a page needs. The template's 20 terms live in
  `site-template/glossary.ts`, checked against the handbook.
- Server (`modules/glossary`): public reads (`/api/glossary-links`, `/api/glossary`,
  `/api/glossary/{slug}`, drafts 404, old addresses 301), admin routes behind `requireAdmin`
  with an audit rule for every write, unique names through `glossary_names` in the same
  transaction (a clash is a 409 naming the owner), `baseUpdatedAt` conflicts, slug redirects,
  results (views, link clicks, the pages linking to a term) and "Missing" from the
  `glossary_searched` events that found nothing. `glossarySource` feeds the sitemap,
  `llms.txt`, `llms-full.txt`, share cards and site search. Agent tools:
  `list_glossary_terms`, `get_glossary_term`, `draft_glossary_term` (drafts and revisions only,
  through the link guard) and `find_missing_terms`. The template install, `site-reset.ts` and
  the site patch (template point 28) add the terms in one transaction without overwriting
  anything that exists; the template's Resources menu and footer link to `/glossary`. Public
  responses (site pages, previews, answers, docs, term pages) carry the `terms` they mention.
- Web: `/glossary` (hero search kept in `?q=`, `noindex` while searching, topic chips, an A–Z
  bar that greys out empty letters, terms under their letters) and `/glossary/<slug>` (the term
  as the only `h1` with its aliases, the definition box, the explanation with its outline,
  related terms and answers, sources, author, next step, previous and next). Both render on
  the server with their head tags and JSON-LD. Term links with the definition card in answers,
  term explanations, public docs, and site pages' Text blocks and Article blocks; the card opens
  on hover, focus and tap (a second tap follows), closes with Esc or a tap elsewhere, and
  stays in the viewport. The off switches: a term's Link automatically, a page's Link glossary
  terms (Search and sharing), an answer's Link terms, and "Don't link this term here" from the
  editors' previews. The Glossary block, Link to glossary term in every Markdown box, and
  "A glossary term" as a link kind. Admin → Glossary in a new SEO sidebar group with Answers:
  the list with its filters and inspector (results, linked from), the two-pane editor
  (autosaving drafts, Update or ⌘S live, word count, search result preview, phone preview,
  relations, sources, next step, agent revisions) and Missing.
- Docs: `docs/handbook/39-glossary.md`, `docs/public/54-the-glossary.md`, the admin panel
  pages for the SEO group, the Answers page for its new columns, the feature catalogue entry,
  a demo recipe, and the CHANGELOG.
- Tests: server unit tests for the linker (longest match, first mention, skip zones, case,
  aliases, the page cap, the page plan) and integration tests for roles, clashes, redirects,
  SEO sources, agent tools, the site patch and audit; web unit tests for Markdown linking and
  the block; `e2e/glossary.spec.ts` on both projects (index, term page, not found, the card on
  hover, keyboard and tap, the editor's word count, clash and publish); and the hydration spec
  now serves the glossary, so every template page renders term links, plus `/glossary`, a term
  and an answer with links.

**Decisions**

- The linker is pure and shared. Each public response carries only the terms its content
  mentions (`termsMentioned`, proven to link exactly as the whole glossary would), so the
  server's HTML and the first client render link the same mentions without shipping every
  term. Editors read every published term from `/api/glossary-links`. Pages are linked only
  where they're given terms (`GlossaryTerms`), so a surface someone forgets links nothing
  rather than loading the glossary.
- The matcher is a word trie built once per set of published terms and cached on the server:
  one pass over a page's words, about 2.5 ms for 60,000 characters at 1,000 terms with 10
  aliases each, with a unit test that fails above 10 ms. Building it takes about 15 ms.
- Names match a plural `s` or `es` on their last word, so aliases never list plurals; a name in
  capitals matches only in capitals; `.` and `@` between letters join a word.
- Markdown is linked on its syntax tree (mdast) by the same walk on the server, in the renderer
  and in the page plan.
- A site page's links are planned once for the whole page (`pageTermPlan`), not per block, so
  "first mention" and the cap of ten hold across blocks. The page's switches ride on the Craft
  ROOT node's props and publish with the page.
- Names are unique in the database (`glossary_names`' primary key on `termKey`), not only in
  application code. A mention inside the page's own term's name stays unlinked rather than
  falling back to a shorter term inside it.
- Terms share Answers' topics and authors rather than having their own.
- The index loads the whole glossary once and filters in the page with `searchGlossary`, the
  server's own rules, so search is instant and the server's `?q=` agrees with it.

**After review**

- The linker was rewritten as a word trie with a server cache and a speed guard; pages carry
  only their own terms; translations link nothing; plural and capitals rules replaced the
  plural aliases; Markdown links on mdast with one shared helper.
- Missing lists only searches at least three visitors made, in safe characters up to 60, with
  emails and phone numbers dropped; agent tool output labels them as visitors' input and the
  copyable prompt quotes one as data. `glossary_searched` fires only after typing, written as
  `termKey` compares names.
- `/glossary` is reserved: the slug check explains it, the site patch lists published pages
  there as hidden, and Admin → Pages tells the owner to rename or delete such a page.
- The template install is one transaction that fails on a name taken meanwhile; the site patch
  adds the glossary only where the template is or is being added (`--skip glossary` leaves it
  out), and next steps pointing at missing pages fall back to the default.
- Clashes carry `NAME_TAKEN` or `SLUG_TAKEN`, so the editor tells them from a newer save. The
  editor shows a query error when any of its reads fails; the Glossary block draws nothing
  while loading or failed; the card sits by the wrapped line the pointer is on; the site
  editor's plan follows node data changes, 300 ms after the last.
- Rough edges fixed: a search lists matches best first in one list; the term preview shows
  related answers' short answers and "Not published yet" on a draft; "Latest" is by publish
  date; focus moves to the short definition after Create and write; the editor's field is
  "Name", not a second "Term".

**Known gaps**

- Overlays, the answers library's chrome and other parts outside a page's own content get no
  term links; a written link to a term there is a plain link without the card.
- A member who sees a locked block inside a test variant or audience content gets no link for a
  term mentioned only there (locked content isn't scanned for everyone's response).
- Translations link no terms until part B translates the glossary.
- Answers and the glossary each keep their own agent revision code; a shared revision helper
  was left out of this part.

**In production (2026-12-01)**

- Merged as 03ab415 (#115); `server` and `web` deployed 17:16Z, migration `0069_glossary` ran on
  start. The site patch (dry run, then `--apply`) added the 20 template terms and refreshed six
  unedited template pages (header, footer, home, features, pricing, customers/this-site); nothing
  a person edited was touched.
- Checked as a signed-out visitor: `/glossary` lists 20 terms in eight topics with the A–Z bar,
  `/glossary/churn-rate` server-renders its `DefinedTerm` JSON-LD, the sitemap carries 21
  glossary addresses, and the answer "How do I A/B test my landing page?" links Free trial and
  Conversion rate to their terms in the server HTML.
- One stale copy: a request to `/glossary` made a minute before the patch kept serving "No terms
  yet" for about two minutes afterwards, then refreshed on its own. Worth a look in part B if
  the patch should clear it straight away.

