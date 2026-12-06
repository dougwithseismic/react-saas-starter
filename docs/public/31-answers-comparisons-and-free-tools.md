---
title: Answers, comparisons and free tools
summary: The answers library, the comparison, alternatives and case study blocks, and the free calculators, and how each one turns a buyer's question into a next step.
section: Your site
covers-features: answers, comparisons, free-tools
covers-screens: /admin/answers, /admin/answers/$answerId/edit
covers-api: Answers
sources: apps/server/src/modules/answers/**, packages/contracts/src/answers.ts, apps/web/src/features/answers/**, apps/web/src/features/site/blocks/compare.tsx, apps/web/src/features/site/blocks/story.tsx, apps/web/src/features/tools/**
---

Buyers ask questions before they pay, compare you with the alternatives, and try something useful if it's free. The starter has a page type for each: an answers library, three blocks for comparison and case study pages, and free tools at `/tools`. All of them are server-rendered and listed in the sitemap.

## The answers library

::video{demo="answers" title="Answers"}

Each answer is its own page at `/answers/<slug>`. The question is the heading. A short answer of 40 to 60 words comes first, which is the part search results and assistants quote. The full answer follows with an "On this page" outline. Every answer has a named author, belongs to one or more topics, links to related answers and ends with a next step, pricing by default.

Visitors browse `/answers`. It searches as they type, keeps the search in the address (`?q=`), and filters by topic with chips that show each topic's count. Each topic has a page at `/topics/<slug>` and each author a profile at `/authors/<slug>`. New answers appear in the feed at `/answers/rss.xml`.

### Writing answers

Write answers at Admin → Answers. The editor has the fields on the left and the public page on the right, as it will look, at desktop or phone width.

- A draft saves itself as you type. A published answer is live, so its edits wait for **Update** or ⌘S.
- The editor counts the short answer's words against the 40 to 60 target and shows the answer as a search result.
- You write the body as it will look, with headings, lists, tables, links, and images and videos from the media library. It's kept as Markdown, and raw HTML is never shown. See [Writing formatted text](/docs/writing-formatted-text).
- A video in a published answer plays through your site's own player and is measured, with a **Stats** switch for admins, as on any page: see [Video analytics](/docs/video-analytics).
- Publishing needs a question and a short answer. Publish and Unpublish are one click.
- Renaming a published answer, a topic or an author keeps the old address working with a permanent redirect.
- When the site offers other languages, translate an answer by hand or with a connected agent; see [Translate answers](/docs/languages-and-translations#translate-answers).

Authors and topics are managed on their own tabs. The site template ships six answers by one author across four topics. The **Answer cards** block puts the newest answers, optionally from one topic, on any site page; the template's pricing page uses it.

## Comparison and alternatives pages

::video{demo="comparisons" title="Comparisons and case studies"}

Buyers search "X vs Y" and "alternatives to Y". Three blocks in the page editor's Insert tab cover those pages:

| Block | What it shows |
| --- | --- |
| Comparison | A feature matrix of your column against theirs. Each row has a verdict per side (Yes, Partly, No, or your own words) and a note, followed by "who should pick which" cards. Visitors can narrow it to the rows where the two differ. |
| Alternatives | A ranked list of options, each with what it's best for, a short description and an optional link. "This is us" highlights your own row. |
| Case study | The client, a summary, facts, the result as big figures, chapters and the client's quote. |

The template ships three pages built from them: `/compare/starter-vs-building-it-yourself`, `/alternatives` and `/customers/this-site`.

To compare yourself with a named competitor, create a page in Admin → Pages at an address like `compare/us-vs-them`, insert a Comparison block, and give the other side the rows it really wins. A matrix where you win every row reads as an advert. Check every claim about them against their own public pages on the day you publish.

> A case study block has **Client approved** off by default, and a page holding an unapproved case study can't be published. The server enforces it, so neither the admin panel, the API nor an agent can publish around it. Send the client the preview, get their agreement in writing, then switch it on.

## Free tools

::video{demo="free-tools" title="Free tools"}

A free tool lets a visitor put in their own numbers and get an answer at once, then shows a next step that depends on it. The starter ships two:

- **A/B test duration** (`/tools/ab-test-sample-size`): how many visitors a test needs to find a given lift, how many weeks your traffic takes to bring them, and what a bolder change would buy. It uses the same estimate as Admin → Experiments, so the two agree.
- **SaaS revenue** (`/tools/saas-revenue-calculator`): price, visitors, conversion and churn turned into twelve months of recurring revenue, the ceiling churn levels it off at, and which lever moves month twelve the most.

`/tools` lists them, each card already showing an answer from the defaults. Nothing a visitor enters is stored. The inputs live in the address, so **Copy link** shares the exact result, and a mangled link still opens a working tool with defaults filled in. Tool pages wear the site's published header and footer.

Tools are written in code, not built in the page editor. Each one is a single entry: its inputs, a calculation, and the headline, summary and next step worked out from the result.

## Book a call

Under every tool sits a **Book a call** section. It is an ordinary site block, so you can also put it on any page. Give it your Cal.com booking link and the button opens the booking page inside the section, with the tool's one-sentence result and the page address filled in as booking notes. With no booking link, the button uses a fallback link instead, such as a `mailto:` address or a site page.

Tool use and booking opens are recorded as analytics events, so you can count them as experiment goals. See [Analytics and the audience](/docs/analytics-and-the-audience).
