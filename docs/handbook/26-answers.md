---
title: Answers library
summary: One buyer question per page, answered in the first lines by a named author and grouped by topic, with search, RSS, structured data and a two-pane editor.
area: Product
order: 26
---

## What it does

The answers library is where the site answers the questions buyers ask before they pay: "How
long should an A/B test run?", "What should a pricing page show?". Each answer is one page at
`/answers/<slug>`. The question is the heading, a 40 to 60 word short answer comes first (the
part search results and AI assistants quote), and the full answer follows with an "On this
page" outline. Every answer has a named author, belongs to one or more topics, links to related
answers and ends with a next step (pricing, by default), so no page is a dead end.

Visitors browse `/answers`: it searches as they type, keeps the search in the address
(`?q=`), filters by topic with chips that show how many answers each topic has, and says what
to do when nothing matches. Each topic has a page at `/topics/<slug>` and each author a profile
at `/authors/<slug>`. A feed at `/answers/rss.xml` lists the newest answers.

Admins write answers at Admin → Answers. The list filters by status (all, draft, published),
by Agent drafts and by Stale, and searches; the filter is in the address (`?status=` or
`?show=agent|stale`). The editor is two panes: the fields on the left and, on the right, the
public page as it will look, at desktop or phone width. A draft saves itself as you type; a
published answer is live, so its edits wait for Update (or ⌘S) and the editor warns before you
leave with changes unsaved. It counts the short answer's words against the 40 to 60 target and
shows the answer as a search result. An answer can list its sources (name and web address);
the page shows them under the answer. Publish and Unpublish are one click. Authors and topics
are managed on their own tabs, inline.

**Agents draft answers (PRD 59).** A connected agent, such as Claude Code, can research and
write answers through four agent tools (see [Agent tools](agent-tools)): `list_answers` and
`get_answer` read the library, `draft_answer` saves a draft, and `draft_article` makes a long
guide or post as an unpublished page. Nothing an agent writes is published. Its work carries a
"Drafted by an agent" marker (an Agent badge in the list) until a person edits or publishes it.
Answers that need a refresh show a Stale badge (with the days since the last edit) or Falling;
selecting one shows "Refresh with an agent", a prompt to copy into the agent. Draft with an
agent, beside New answer, is the same handoff for a new question.

An agent's redraft of a draft answer replaces the draft. An agent's redraft of a published answer
never touches what visitors read: it waits beside the answer as a revision. The editor shows it in
a bar under the top bar, with Preview revision, Discard and Publish revision.

The site template ships six answers by one author across four topics, written against this
handbook. Installing the template adds them.

## How it works

**Data** (`packages/db/src/schema/answers.ts`, migration `0016_answers.sql`):

| Table | Holds |
| --- | --- |
| `authors` | Slug, name, role, photo, bio, up to six links, and an optional `user_id` |
| `topics` | Slug, name, description |
| `answers` | Slug, question, short answer, Markdown body, `status` (`draft` or `published`), author, an optional next step (label, address, text), `published_at`; from migration `0031_agent-drafts.sql`, `sources` (a JSON list of `{ title, url }`), `agent_drafted_at` and `agent_revision` |
| `answer_topics` | Which topics an answer is filed under, in order |

Deleting an author leaves their answers without a byline. Deleting a topic removes it from
every answer.

**Public reads** (`apps/server/src/modules/answers/routes.ts`, no sign-in):

| Route | Returns |
| --- | --- |
| `GET /api/answers?q=&topic=` | Published answers as cards, every topic with its count, and the total |
| `GET /api/answers/{slug}` | One published answer, its author, its next step (or `defaultNextStep`) and up to four related answers |
| `GET /api/topics/{slug}` | A topic, its published answers and the other topics. A search within a topic is `GET /api/answers?q=&topic=` |
| `GET /api/authors/{slug}` | An author and their published answers |
| `GET /answers/rss.xml` | RSS 2.0 of the newest published answers, outside `/api` so readers find it at the site's address |

Only published answers are ever returned; a draft's address is a 404. Successful responses
carry `Cache-Control: public, max-age=60`; errors are not cached. Search splits the query into
words, and every word must appear in the question, short answer or body (`ilike`). A question
that contains the whole search ranks first, then the newest. Related answers are those sharing
the most topics, then the newest, topped up with the latest so the page always has some.

**Admin writes** (`/api/admin/answers`, `/api/admin/authors`, `/api/admin/topics`) check the
`admin` role on the server and need a recent passkey sign-in like every admin change (see
[Admin panel](admin-panel)). Each write has an audit rule in
`apps/server/src/modules/audit/actions.ts` (`answer.created`, `answer.updated`,
`answer.published`, `answer.unpublished`, `answer.deleted`, and `author.*` and `topic.*`).
Publishing needs a question and a short answer (`publishIssues`); otherwise it's a 400 that
names what's missing, and an edit that would leave a live answer without them is refused the
same way. Publishing also sets `updated_at`, so a new answer's dates never predate it. A slug or
topic slug that is taken is a 409.

**Agent drafts and staleness (PRD 59).** `agent_drafted_at` is set when `draft_answer`
writes an answer and cleared by any person's edit (`PATCH`) or by publishing; the list's
`draftedByAgent` is true while it's set or while a revision waits. On a published answer,
`draft_answer` stores `agent_revision` (question, short answer, body, topic ids, sources, the
agent's note, the `updatedAt` it read and when) and leaves the row's `updated_at` alone, so the
live answer and its dates don't move. Two admin routes act on it, each with an audit rule:

| Route | Does |
| --- | --- |
| `POST /api/admin/answers/{id}/revision/publish` | Copies the revision live and clears both markers (`answer.revision_published`). A 409 `CONFLICT` when the answer changed after the agent read it, so a person's newer edit is never overwritten |
| `DELETE /api/admin/answers/{id}/revision` | Drops it; the live answer is unchanged (`answer.revision_discarded`) |

One revision waits at a time: a second `draft_answer` on the same live answer is a 409 until a
person publishes or discards the first. Unpublishing moves `updated_at`, so a waiting revision
(or an agent's read of the live answer) is out of date and Publish revision refuses it; it also
refuses on an unpublished answer. `POST /api/admin/answers/{id}/publish` takes an optional
`{ baseUpdatedAt }`, which the editor and the list's panel send, and answers 409 when the answer
changed since, so an agent's redraft can't go live unseen. A new agent draft can't take an old
address that still redirects (409). The link guard (`apps/server/src/modules/agent-tools/links.ts`)
parses drafts with the same Markdown and GFM parser the site renders with, and checks every link,
definition, autolink, bare address and image; site links can't carry a query string. The guide
preset's related cards keep only guides published on the site.

The editor sends `baseUpdatedAt` with every save; when the answer changed since it was opened
(an agent redrafted it), the save is a 409 and the editor asks you to reload rather than write
over it. An answer is stale when it's published and hasn't changed for
`contentLimits.staleAfterDays` (180) days, and falling when its new visitors in the last 30 days
are at most half those of the 30 before (from at least 10; `fallingPaths` in
`analytics/metrics.ts`). `GET /api/admin/answers?show=agent|stale` filters by them, and the
counts include both.

Renaming keeps links working (PRD 41): when an answer that has been published, a topic or an
author gets a new slug, its old address goes in `answer_redirects` (one of `answer_id`,
`topic_id`, `author_id`, pointing at the row, not a path) and answers 301 to the new one through
the same lookup as page redirects (`publishedRedirects` in `seo/sources.ts`). Taking an address,
by renaming or creating, removes any redirect from it, so renaming back never loops. An
unpublished answer's old address stops redirecting until it's live again.

**Rendering.** The public page and the editor preview use the same component
(`answer-view.tsx`), so the preview is the page. Markdown goes through react-markdown with
remark-gfm (`markdown.tsx`): tables, lists and code render, raw HTML is dropped, a body `#`
becomes `##` (the question is the only `h1`), and links off the site open in a new tab.
`rehypeAnswerHeadings` gives `##` and `###` headings the same ids as `answerOutline` in
contracts, so the outline links land on them. The outline highlights the section being read.

**Server rendering and head tags.** The public routes render on the server like site pages
(see [Search engines](seo-and-crawlers)): their components load with `lazyRouteComponent`, their
loaders fetch through `api()` with `queryClient.ensureQueryData`, and a missing answer, topic or
author throws `notFound()`, so the response is a 404. Each route's `head`
(`apps/web/src/features/answers/head.ts` and `routes.tsx`) is the shared `headFor` from
contracts with the origin from `siteOrigin()`, plus the RSS alternate link. It sets the title,
description, canonical address, Open Graph and Twitter tags, and JSON-LD built in contracts:

| Page | JSON-LD |
| --- | --- |
| Answer | `Article`, `FAQPage` (the question and short answer), `BreadcrumbList` |
| Topic | `CollectionPage` with an `ItemList` |
| Author | `ProfilePage` with a `Person` |
| Library | `CollectionPage` |

A search (`?q=`) is a view of the library, so the browser marks it `noindex`. The server renders
by path alone, so crawlers get the plain library with its canonical address.

**Sitemap and llms files.** `answersSource(answers)` in
`apps/server/src/modules/answers/seo.ts` is a `SeoSource` listing the library, every published
answer, and the topics and authors with published answers, as site-relative paths with their
last-modified dates. `apps/server/src/app.ts` passes it to `seoRoutes` with the pages source.

**On site pages.** The `AnswerCards` block (`apps/web/src/features/answers/block.tsx`) shows
the newest published answers, optionally from one topic, with a link to the library. The
template's pricing page uses it for the pricing topic. Visitors never see it empty; the editor
explains why it's empty. The template's menu (Resources) and footer link to `/answers`.

**The template's answers** (`packages/contracts/src/site-template/answers.ts`) install with
the template (`POST /api/admin/pages/template`) and with `scripts/site-reset.ts`. Authors,
topics and answers whose slugs already exist are left alone.

## Where it lives

| Path | Holds |
| --- | --- |
| `packages/contracts/src/answers.ts` | Limits, `snippetWords`, `defaultNextStep`, addresses, schemas, word count, reading time, outline, snippet, `publishIssues`, `slugFrom` and the JSON-LD builders |
| `packages/contracts/src/site-template/answers.ts` | The template's author, topics and answers |
| `packages/db/src/schema/answers.ts` | The four tables |
| `apps/server/src/modules/answers/service.ts` | Queries, search, related answers, writes and the template install |
| `apps/server/src/modules/answers/routes.ts` | Public and admin routes |
| `apps/server/src/modules/answers/rss.ts` | The feed |
| `apps/server/src/modules/answers/seo.ts` | The sitemap and llms source |
| `apps/web/src/features/answers/` | Public pages, the Markdown renderer, head tags, the `AnswerCards` block |
| `apps/web/src/features/answers/admin/` | The admin list, editor, autosave and the authors and topics tabs; `with-agent.tsx` (the refresh and draft prompts) and `revision.tsx` (the revision bar) |
| `packages/contracts/src/agent-drafts.ts`, `apps/server/src/modules/agent-tools/links.ts` | The draft tools' inputs; the link guard (`refusedLinks`) |
| `apps/server/tests/unit/answers.test.ts`, `apps/server/tests/integration/answers.test.ts` | Contract helpers, structured data, the feed, the seed; routes against a database |
| `apps/web/tests/answers.test.tsx`, `apps/web/tests/e2e/answers.spec.ts` | Head tags and Markdown; the library, an answer page and the editor in a browser |
| `apps/server/tests/unit/answer-drafts.test.ts`, `apps/server/tests/integration/answer-drafts.test.ts`, `apps/web/tests/e2e/answer-drafts.spec.ts` | The link guard and draft tools; modes, conflicts, revisions and markers against a database; the Agent drafts filter, stale prompt and revision bar in a browser |

## Change it

### Add an answer

1. Admin → Answers → New answer. Type the question as a buyer would, ending in a question mark.
2. Write the short answer first: the direct answer in 40 to 60 words. Check the search result
   preview reads well on its own.
3. Write the full answer in Markdown with `##` sections; they become the outline.
4. Pick the author and topics, then Publish.

### Change the default next step

1. Edit `defaultNextStep` in `packages/contracts/src/answers.ts`.
2. An answer's own next step (in the editor's Next step section) overrides it.

### Ship different answers with the template

1. Edit `packages/contracts/src/site-template/answers.ts`. Keep short answers between 40 and
   60 words, give each body at least two `##` sections, and file every topic under at least one
   answer. The unit test checks all three.
2. Check every claim against this handbook.
3. Run `pnpm --filter @repo/server exec tsx scripts/site-reset.ts` against a development
   database to see them.

### Have an agent refresh a stale answer

1. Turn on `draft_answer` in Admin → Agents (Approval if you want to see each call first).
2. Admin → Answers → Stale, select the answer and copy the prompt under Refresh with an agent.
3. Paste it into your connected agent. Its redraft waits as a revision; open the answer, preview
   it, then Publish revision or Discard.

### Show answers on another page

1. Open the page in the site editor and add an Answer cards block.
2. Set its topic address (empty for every topic) and how many answers to show.

## Rules

- Public routes return published answers only. Never return a draft's content to a visitor.
- Cache only successful public responses; set the header after the query succeeds.
- Admin routes check `role` on the server, and every admin write needs an audit rule.
- The editor preview and the public page use the same component; don't fork it.
- Markdown never renders raw HTML.
- Agents never publish. `draft_answer` writes drafts and revisions only, and its links must pass
  `refusedLinks`; a person's edit or publish clears "Drafted by an agent".
- Heading ids come from `headingId`, shared with `answerOutline`, so the outline and the
  anchors can't drift.
- Public route loaders use `ensureQueryData` with `api()` and relative `/api` addresses, and
  never read `window` or `document` during render, so the pages can be prerendered.

## Check it

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/answers.test.ts
```

```bash
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/answers.test.ts
```

```bash
cd apps/web && npx playwright test tests/e2e/answers.spec.ts
```

Then open `/answers`, search, open an answer and follow its outline; in Admin → Answers, edit
an answer and watch the preview and the word count.
