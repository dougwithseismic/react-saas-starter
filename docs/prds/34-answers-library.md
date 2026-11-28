# PRD 34: Answers library

## Goal

The first foundation in `docs/content-roadmap.md` is being *worth finding*: one real buyer question per
page, answered at the top, written by a named person, grouped by topic. Today the starter only has
seeded `guides` and `blog` template pages built from blocks, which nobody but a designer can write.

Give every product built on the starter an answers library: a writer opens Admin → Answers, types a
question, a short direct answer and a markdown body, picks topics and an author, sees exactly how it
will look in search, and publishes. Visitors get a library they can search and browse by topic,
answer pages that answer in the first lines, author pages, related answers, breadcrumbs and an RSS
feed. Search engines and assistants get Article, BreadcrumbList, FAQPage and ProfilePage data.

## Locked decisions

- **Tables (migration 0015)**: `authors` (slug, name, role, bio, photo URL, links as jsonb, optional
  `user_id`), `topics` (slug, name, description), `answers` (slug, question, short answer, markdown
  body, author, status `draft`/`published`, `next_step` jsonb `{ label, href, text }`,
  `published_at`, `updated_at`, `created_at`) and `answer_topics`. Slugs follow `pageSlugSchema`'s
  word rules, one segment.
- **Addresses**: `/answers` (library), `/answers/<slug>`, `/topics/<slug>`, `/authors/<slug>`, and
  `/answers/rss.xml` served by the server. `answers`, `topics` and `authors` join `reservedPaths`.
- **Writing is markdown with a live preview**, rendered by the same component on the admin preview
  and the public page (`react-markdown` + `remark-gfm`, already installed). Headings get anchors and
  feed an "On this page" list on long answers.
- **The short answer is the snippet.** The editor counts words and nudges toward 40–60, and shows a
  search-result preview (title, URL, description) as the writer types.
- **Every answer ends in a next step**: its `next_step`, or the site default (the pricing page) when
  unset. Never a dead end.
- **Public data is published-only** and cached like pages (`Cache-Control: public, max-age=60`).
- **Admin routes check `role` on the server** and every admin write route gets a rule in
  `apps/server/src/modules/audit/actions.ts`.
- **Head and structured data** go through each public route's TanStack Router `head` option (title,
  description, canonical, Open Graph, and JSON-LD as a `script` of type `application/ld+json`), so
  the server render from PRD 33 puts them in the HTML. Article on answers, FAQPage built from the
  question and short answer, BreadcrumbList, ProfilePage on authors, CollectionPage on topics.
- **Sitemap and llms files**: export a source from `apps/server/src/modules/answers/seo.ts` that lists
  published answers, topics and authors as `{ path, title, description, lastmod, text }`. PRD 33
  registers it.
- **On the marketing site**: an `AnswerCards` site block (latest answers, optionally one topic) for
  the page editor, and an "Answers" entry in the site template's header menu and footer.
- **Seed content**: the template installs a handful of real answers about running a SaaS on the
  starter (a/b testing a landing page, pricing pages, affiliates, being found by assistants), with an
  author and topics, so a fresh install shows a living library. Draft them with the `alex-voice`
  skill where it helps, and fact-check them against `docs/handbook/`.

## UX bar

- Library: a search field that filters as you type (server-side `q`, debounced, in the URL), topic
  chips with counts, answers as rows with the question, the short answer's first line, topic and
  date; an empty search says what to try instead.
- Answer page: question as the H1, the short answer in a highlighted block, byline with photo and
  dates ("Updated 3 Nov 2026"), reading time, body, "On this page" on wide screens for long
  answers, topics, related answers (same topics first), the next step, and breadcrumbs.
- Admin: list with status filter and search; editor in two panes (fields and markdown on the left,
  the live page on the right) with autosave, Publish/Unpublish, and the snippet preview. Authors and
  topics are managed inline (create a topic by typing it).

## Acceptance criteria

- WHEN an admin publishes an answer THE answer SHALL appear at `/answers/<slug>`, in the library,
  on each of its topic pages, on its author's page and in the RSS feed.
- WHEN an answer is a draft THE public API, pages, feed and source SHALL not include it.
- WHEN a visitor types in the library search THE list SHALL filter and the query SHALL be in the URL.
- WHEN a non-admin calls an admin answers route THE server SHALL answer 403.
- WHEN an answer page renders THE head SHALL carry its title, description, canonical and Article,
  FAQPage and BreadcrumbList JSON-LD.

## Implementation Notes

_Filled in after shipping._
- Live 2026-11-29 at 7e9ae9f (PR 11), migration `0016_answers`. Production already had the site
  template, so the seed answers and template changes were applied with a one-off script over
  `railway ssh`, which ran as a dry run (rolled back) first. It inserted 1 author, 4 topics,
  6 published answers and 7 topic links (insert-if-missing). It replaced the header, footer and
  pricing page with the new template only because each still matched a known untouched version
  and had no unpublished draft edits. Header and pricing had also missed the earlier Tools link
  and the "Most popular" label, so those arrived too.
- In production: `/answers` and `/answers/how-long-should-an-ab-test-run` answer 200 as
  server-rendered HTML in 0.24–0.27s. Answer pages carry FAQPage, Article, Person and BreadcrumbList
  JSON-LD. `/answers/rss.xml` serves RSS and the sitemap lists 7 answer addresses. In a browser,
  search ("affiliate") narrows the library from 7 links to 2 and sets `?q=`, in-app navigation
  opens the answer, pricing shows its answer cards, and there are no console errors.
