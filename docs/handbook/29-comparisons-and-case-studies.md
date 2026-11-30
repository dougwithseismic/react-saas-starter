---
title: Comparisons and case studies
summary: Site blocks for "X vs Y" and "alternatives to Y" pages with honest per-row verdicts, and case studies that can't be published until the client approves them.
area: Product
order: 29
---

## What it does

Buyers search "X vs Y" and "alternatives to Y", and they believe results with numbers. The site
has three blocks for those pages, each in the page editor's Insert tab:

- **Comparison**: a feature matrix of your column against theirs. Every row has a verdict per
  side (Yes, Partly or No, optionally in your own words such as "Weeks of work"), and a note.
  Below it, "who should pick which" cards. On the published page, visitors can narrow the matrix
  to the rows where the two differ, with a line saying who is ahead on how many.
- **Alternatives**: a ranked list of options, each with what it's best for, a short honest
  description and an optional link. "This is us" highlights your own row.
- **Case study** (`CustomerStory`): the client, a title and summary, facts (industry, stack and
  so on), the result as big figures, chapters (the problem, what was done, the result) and the
  client's quote. **Client approved** is off by default, and a page holding a case study without
  it can't be published.

The template ships three pages built from them:

| Page | Address |
| --- | --- |
| The starter vs building it yourself | `/compare/starter-vs-building-it-yourself` |
| Alternatives to building from scratch | `/alternatives` |
| How this site runs on the starter it sells | `/customers/this-site` |

The comparison is with building it yourself, not a named competitor, and it gives that side the
rows it wins. The case study is this site's own, with figures read from the code.

## How it works

**Blocks.** `apps/web/src/features/site/blocks/compare.tsx` (Comparison, Alternatives) and
`blocks/story.tsx` (CustomerStory), registered in `features/site/registry.ts`, with their names
in `siteBlockNames` (`packages/contracts/src/site.ts`). They stay whole in the editor (no
preset), like Book a call. The matrix is a real `<table>` laid out as a grid, so it stacks to the
feature over the two verdicts on a phone, and screen readers read it as a table. The pages about the
product as a whole (`/compare/starter-vs-building-it-yourself`, `/alternatives` and
`/customers/this-site`) play the tour of the whole product, the montage clip, under their hero
(a `FeatureClip`, PRD 91; see [Site editor](site-editor), "Features and their clips").

**The approval check.** `storiesAwaitingApproval(content)` in `packages/contracts/src/site.ts`
counts CustomerStory nodes whose `approved` prop isn't `true`. `pages.publish` in
`apps/server/src/modules/pages/service.ts` refuses with 409 while it's above zero, and the
editor shows the message under its toolbar. In the editor, the block itself shows a notice at
the top while it waits. The check runs on the server, so the admin panel, the MCP tools and the
API can't publish around it.

**Template pages.** `packages/contracts/src/site-template/pages/compare.ts`, listed in
`inner.ts`, with addresses in `sitemap.ts`. Being published pages, they're in the sitemap and
llms.txt like any other.

**Translations (PRD 60).** Comparison, alternatives and case-study pages are site pages, so they
translate like any page (see [Site editor](site-editor)): Translate in the page's Languages,
or an agent through `get_page_text` and `save_page_translation`, served at `/<code>/compare/...`
with hreflang and a sitemap entry. Nothing here is translated separately. One gap: an
Alternatives option's `name` is skipped by the agent's text fields (`name` is a setting key in
`packages/contracts/src/text-fields.ts`, so brand names stay as they are); change it by hand in
the translation's editor when it should read differently.

## Common tasks

**Write a comparison with a named competitor.** Create a page in Admin → Pages (an address like
`compare/us-vs-them`), insert a Comparison block, rename the columns and rows, and give the other side the rows it really wins: a matrix where you
win every row reads as an advert. Check every claim about them against their own public pages
on the day you publish, and say so in a note.

**Publish a client's case study.** Create a page at `customers/<client>`, insert a Case study
block, write the story, and send the client the preview. Once they agree in writing, turn on **Client approved** in the block's
settings and publish.

## Check it

```bash
TEST_DATABASE_URL=… pnpm --filter @repo/server test   # case-studies.test.ts: publish refused, then allowed
pnpm --filter @repo/web exec playwright test tests/e2e/compare.spec.ts
```
