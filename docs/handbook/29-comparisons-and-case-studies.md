---
title: Comparisons and case studies
summary: Site blocks and pages for "WithSeismic Starter vs X" against named platforms and "alternatives to Y", with honest per-row verdicts, a cost chart with its workings, and case studies that can't be published until the client approves them.
area: Product
order: 29
---

## What it does

Buyers search "X vs Y" and "alternatives to Y", and they believe results with numbers. The site
has seven blocks for those pages, each in the page editor's Insert tab:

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
- **Versus hero** (`VersusHero`, PRD 115): the two names facing each other in plain type with a
  "vs" between them, the one-line answer under them, up to three stat tiles and two buttons.
  With a **Photograph** (`image`, and `small` for its 1200px copy) it opens like the other
  Operator Stack pages (PRD 133, part B): the inner pages' shorter photo fold, the label, the
  names in white with "vs" in the accent, the answer, the line and the buttons at the bottom
  left, and the figures as dark glass cards on the right. Under 1120px the cards go under the
  buttons, three across; on a phone, one under another with the figure beside its label.
  Without a photograph it keeps the older look.
- **Own vs rent** (`OwnVsRent`): what you rent on their platform against what you own here,
  topic by topic (code, members, payments, domain, roadmap, design, leaving), a row each with
  the topic's icon. Each item has an optional `label` that replaces the topic's name, and
  `themLabel` and `usLabel` replace the columns' labels ("On <them> you rent…", "Here you
  own…").
- **Cost curve** (`CostCurve`): what each platform costs a month at your sales. A slider moves a
  bar per platform, cheapest first with ours in the accent colour, and a sentence says the
  yearly difference ("At $10,000 a month in sales, you'd pay $1,476 a year less here than on
  Kajabi."). Under it: the formula, a table of every input, the assumptions and the dated
  sources, so anyone can check the sums.
- **Agent session** (`AgentSession`): an example Claude Code session in a terminal window, the
  ask typed, then each step, then the result, with a copy button for the line that connects an
  agent to the site's own tools. The steps are a list of `{ text }`, so the editor can add,
  remove and reorder them.

The template ships these pages built from them:

| Page | Address |
| --- | --- |
| Compare WithSeismic Starter (the hub) | `/compare` |
| WithSeismic Starter vs Kajabi | `/compare/starter-vs-kajabi` |
| WithSeismic Starter vs Skool | `/compare/starter-vs-skool` |
| WithSeismic Starter vs Substack | `/compare/starter-vs-substack` |
| WithSeismic Starter vs Circle | `/compare/starter-vs-circle` |
| WithSeismic Starter vs Ghost | `/compare/starter-vs-ghost` |
| WithSeismic Starter vs Webflow | `/compare/starter-vs-webflow` |
| WithSeismic Starter vs Framer | `/compare/starter-vs-framer` |
| WithSeismic Starter vs WordPress | `/compare/starter-vs-wordpress` |
| WithSeismic Starter vs Shopify | `/compare/starter-vs-shopify` |
| WithSeismic Starter vs Lovable | `/compare/starter-vs-lovable` |
| WithSeismic Starter vs building it yourself | `/compare/starter-vs-building-it-yourself` |
| Alternatives to building from scratch | `/alternatives` |
| Alternatives to Kajabi, and to every other named platform (PRD 115, part B) | `/alternatives/<key>`, like `/alternatives/kajabi` |
| How this site runs on WithSeismic Starter | `/customers/this-site` |

Part B (2026-12-09) added Teachable, Thinkific, Podia, Mighty (formerly Mighty Networks) and
Patreon (creators), beehiiv and Kit (newsletters), Squarespace and Wix (sites), Gumroad
(commerce), Bubble, Bolt and v0 (builders), and ShipFast, MakerKit, supastarter and Open SaaS
(starter kits), each at
`/compare/starter-vs-<key>` like the ten above.

The addresses keep `starter-vs-` so links and search results from before the name still work.

**Alternatives pages** (PRD 115, part B). Every named platform also has an "Alternatives to
<name>" page at `/alternatives/<key>`, for that search, built from the same entries: the
inner pages' Photo hero with a trail back to Compare, **Why people look** (a Use case points
block of two to four reasons, each from the platform's sources), the **Alternatives** list
(WithSeismic Starter first and marked as us, then the platforms the entry names, each with what
it's best for, its line from the hub and a link to its comparison, then "Staying on <name>" with
who should stay), the cost chart across the platform and every alternative with fees, and
questions: the best alternative, when to stay, whether there's a free one (left out for a
platform that's free itself), how to move over (linking to the comparison's steps) and where
the facts come from. Then the closing band.

**In the Operator Stack look** (PRD 133, part B). Every comparison, the hub and the
do-it-yourself page open with the Versus hero on a photograph (a canyon per group: creators 4,
sites 1, commerce 3, builders 2), and `/alternatives` with the inner pages' Photo hero and a
trail back to Compare. Their buttons are **Get the code** (the repository on GitHub) then **Open
the demo** (`versusButtons` in `versus/pages.ts`), and each ends with the photo band that ends
the feature pages (`closingBand`) instead of the dark "Ready to build" band. WithSeismic Starter
is free, so the cost chart's bar for it (`ourCost`) is named "Free, hosted on Railway": the $20 of
hosting and Stripe's fees in your own account, as before.

The hub carries the brand line "Everything you'd stitch together from Framer, Substack, Kajabi
and Skool." in its hero. That line is the hub's alone: no other page uses it, and a test checks
this. The hub lists every comparison in groups (creators, newsletters, sites, commerce,
builders, starter kits), then **Alternatives to the platforms you know**, a Card group with an
entry per alternatives page naming the options on it, then the creators' cost chart. The groups
keep each Solution cards section within its eight cards. The site footer has a **Compare**
column with a link to the hub and one per platform marked `footer` (the first ten, "vs Kajabi");
the hub lists the rest.

## How it works

**Blocks.** `apps/web/src/features/site/blocks/compare.tsx` (Comparison, Alternatives),
`blocks/story.tsx` (CustomerStory), `blocks/versus.tsx` (VersusHero, OwnVsRent, AgentSession)
and `blocks/cost-curve.tsx` (CostCurve), registered in `features/site/registry.ts`, with their
names in `siteBlockNames` (`packages/contracts/src/site.ts`). Every prop has a setting, and each
block shows up in Admin → Design's workshop like any other section. They stay whole in the
editor (no preset), like Book a call. The matrix is a real `<table>` laid out as a grid, so it
stacks to the feature over the two verdicts on a phone, and screen readers read it as a table.
The pages about the product as a whole (`/compare/starter-vs-building-it-yourself`,
`/alternatives` and `/customers/this-site`) play the tour of the whole product, the montage
clip, under their hero (a `FeatureClip`, PRD 91; see [Site editor](site-editor), "Features and
their clips"). A named platform's page plays the clips its entry lists instead.

**Motion.** The versus blocks style themselves only with the site's tokens (`versus.css`), and
run their motion once, on the published page: the hero's names slide in as the page opens, the
cost bars glide as the slider moves, and the agent session plays when it first scrolls into
view. Under reduced motion, in a still preview (`[data-still]`, through site.css and
`useStill`) and in the editor they draw their end state: the session finished, with every step
shown and no caret. The server draws that end state too, so the page reads without JavaScript.

**The cost chart's sums.** `packages/contracts/src/versus.ts`: `platformCost` is the plan's price
a month, plus `sales × percent ÷ 100`, plus `(sales ÷ average order) × fee per order`.
`costRows` rounds each cost to a whole unit once, as its bar shows it, and sorts the bars
cheapest first (ties keep their order). `yearlyDifference` writes the sentence from those same
costs (against one platform, or against the dearest and the cheapest of several), so its yearly
figure is always twelve times the difference the bars show, and
`formatMoney` and `formatPercent` format the same way on the server and in every browser. The
server draws the bars as a real table at the default sales; the slider appears once the page is
running. Our bar (`ourCost` in `versus/pages.ts`) is $20 a month of hosting, Railway Pro's
minimum, which covers a typical app with Postgres, plus Stripe's fees in your own account (2.9% +
30¢ a card, plus 0.7% for Stripe Billing). Email is the only thing it leaves out, since you pay
your provider for it directly. The chart's footnote says so, with the other assumptions: US
cards, annual billing, the cheapest plan that fits, and a $10 average order. Railway's and
Stripe's pricing pages are listed under the bars, before the platform's.

The chart stays in US dollars on a site that sells in pounds: the platforms publish their prices
in dollars, and Railway and Stripe's US card fees are dollar figures too, so converting would add
a rate nobody quotes. The block says its currency under the formula ("Amounts are in USD ($)."),
whatever `currency` it's given.

**The competitor list.** A comparison with a named platform is data, not a hand-built page:
`packages/contracts/src/site-template/versus/`.

- `types.ts`: the `Competitor` type. An entry has its key (the address's last part), its name in
  plain text, its group and card, the hero, what you rent there by topic, the feature clips that
  answer it, the matrix rows, who should pick which, its published fees (`cost`, optional), an
  optional agent session, the steps to switch, its questions, its sources, its alternatives
  page (`alternatives`: what it's best for, the reasons people look, the other platforms the page
  lists by key, closest first, and `free` for a platform that's free itself) and whether the
  footer lists it (`footer`). `cost` is a list
  of plans, a bar each: the cheapest plan that fits, and where it matters one that wins at
  higher sales or another way to take payments (Skool Hobby and Pro, Shopify Basic with your own
  Stripe). Framer's page has none: it sells no checkout to compare. With more than one, each
  plan has a `name` for its bar ("Skool Pro"); with one, the bar takes the platform's name.
- One file per platform: `kajabi.ts`, `skool.ts`, `circle.ts`, `teachable.ts`,
  `thinkific.ts`, `podia.ts`, `mighty-networks.ts`, `patreon.ts` (creators), `substack.ts`,
  `ghost.ts`, `beehiiv.ts`, `kit.ts` (newsletters), `webflow.ts`, `framer.ts`, `wordpress.ts`,
  `squarespace.ts`, `wix.ts` (sites), `shopify.ts`, `gumroad.ts` (commerce), `lovable.ts`,
  `bubble.ts`, `bolt.ts`, `v0.ts` (builders) and `shipfast.ts`, `makerkit.ts`,
  `supastarter.ts`, `open-saas.ts` (starter kits). `kajabi.ts` is the one to copy.
- `competitors.ts`: the list, in the order the footer and the hub show them within a group.
- The research: `docs/market/creators-ai.md`, `docs/market/sites-commerce.md` and, for part B,
  `docs/market/versus-part-b.md` are the dated ledgers every claim on these pages traces to,
  line by line, with `docs/MARKET.md` ("Comparison pages (PRD 115)") over them.
- `pages.ts`: `versusPage(entry)` builds the page (hero, own vs rent, the clips, the matrix, the
  cost chart where fees apply, the agent session, how to switch, questions, then "Do I get
  updates?", which links to the public doc [How to take new features](/docs/take-new-features)
  through the FAQ block's **Link under the answer**, then a last one saying where the facts come
  from, and the closing call to action), `alternativesPage(entry)` builds its alternatives page
  (exported as `competitorAlternativesPage`) and `buildVersusHub(list)` builds `/compare`. The
  footer's Compare column is built from the same list (`site-template/global.ts`), and so are
  the addresses in `sitemap.ts` (`versusPath(key)`, `alternativesPath(key)`).

**The honesty rules.** `competitorIssues(entry)` lists what's wrong with an entry, and
`checkCompetitors` runs it on the list when the module loads, so a broken entry stops the build,
the tests and the server before it can reach a page:

- The platform wins at least three rows of the matrix. A matrix where we win every row reads as
  an advert, so give it the rows it really wins.
- Every claim has a source with an https address and the date it was read (`YYYY-MM-DD`). The
  last question on the page lists them, dated. A claim `docs/MARKET.md` marks unconfirmed stays
  off the page.
- An entry with `cost` has a source marked `fees: true`; the cost chart lists those under its
  bars, after Railway's and Stripe's. Each plan has a price and fees that are numbers of zero or
  more, and a `cost` with several plans names every one.
- Each page says who should pick the other platform (`picks.them`), in words a reader on that
  platform would agree with.
- Names are plain text, never logos.
- Clips are keys the feature catalogue has, the key is lowercase words joined by hyphens, the
  hero holds three stats at most, each topic appears in the ownership grid once, and no key is
  listed twice.
- The alternatives page has what the platform is best for, two to four reasons with a heading
  and a sentence each, and three to six other platforms, each in the list once and none of them
  the platform itself.
- Another starter kit's code is owned too, so neither of a kits entry's pages says "rent". Its
  ownership grid is headed "Licence and upkeep", "What comes with <kit>, and what comes with
  WithSeismic Starter.", with the columns "On <kit>…" and "Here…", and the row-by-row line
  ends "The rest is what comes built here." instead of "where owning it pays".

**Template point 83** (part B). The new comparisons, every alternatives page and the hub's new
groups and Alternatives list came in at the point after 82. The footer didn't change. Substack's
and Ghost's pages moved to the newsletters group with the same photograph, so their pages read
as before.

**Template point 84.** The four starter kits' comparisons stopped saying "rent": their
ownership grid compares the licence and the upkeep instead. The site patch updates the four
pages where an admin hasn't edited them.

**Template point 48.** The comparison pages came in at template point 48 (see
[Site editor](site-editor), the site patch). The site patch adds `/compare` and every
versus page a site doesn't have, and never overwrites one an admin has edited. The same point
gives the footer its Compare column and changes the home page's hero: an unedited `/` is
replaced, and an edited one whose hero is still a released template copy gets a draft with the
hero's new words, offered once: the offer is known by the hero's words alone, so a later
release that only recounts its counters doesn't make it again. A hero a person rewrote keeps
its words.

**The approval check.** `storiesAwaitingApproval(content)` in `packages/contracts/src/site.ts`
counts CustomerStory nodes whose `approved` prop isn't `true`. `pages.publish` in
`apps/server/src/modules/pages/service.ts` refuses with 409 while it's above zero, and the
editor shows the message under its toolbar. In the editor, the block itself shows a notice at
the top while it waits. The check runs on the server, so the admin panel, the MCP tools and the
API can't publish around it.

**Template pages.** `packages/contracts/src/site-template/pages/compare.ts` and the versus pages
from `site-template/versus/pages.ts`, listed in `inner.ts`, with addresses in `sitemap.ts`.
Being published pages, they're in the sitemap and llms.txt like any other.

**Translations (PRD 60).** Comparison, alternatives and case-study pages are site pages, so they
translate like any page (see [Site editor](site-editor)): Translate in the page's Languages,
or an agent through `get_page_text` and `save_page_translation`, served at `/<code>/compare/...`
with hreflang and a sitemap entry. Nothing here is translated separately. One gap: an
Alternatives option's `name` is skipped by the agent's text fields (`name` is a setting key in
`packages/contracts/src/text-fields.ts`, so brand names stay as they are); change it by hand in
the translation's editor when it should read differently. The versus blocks' `command`,
`currency` and a source's `read` date are setting keys too, so an agent's connect line, the
currency code and the dates stay as they are.

## Common tasks

**Add a comparison with a named platform.**

1. Copy `packages/contracts/src/site-template/versus/kajabi.ts` to `<key>.ts` next to it and
   fill it in from `docs/MARKET.md` and the ledgers in `docs/market/`: every claim from the
   platform's own pages or a published review, with its address and the date you read it, and
   nothing a ledger marks unconfirmed. Add new research to a ledger first. Give it the rows it
   really wins, at least three. Leave out a question about updates: every page gets "Do I get
   updates?" on its own.
2. Add it to the list in `versus/competitors.ts`, where it should sit in its group. Give it
   `alternatives`: what it's best for, two to four reasons people look for an alternative (from
   the ledger), and the three to six platforms its alternatives page lists, closest first. Add
   its key to the `others` of the platforms whose alternatives it is. Leave `footer` out unless
   the footer's Compare column should list it.
3. Run `pnpm --filter @repo/server site:versions`. The new page is in the template from the
   next point, and the footer and the hub change with it.
4. Run the checks below. A broken entry fails with a line saying what to fix.
5. Once it's deployed, `pnpm --filter @repo/server site:patch --apply` against a site's database
   adds the page if the site doesn't have it, and Install site template does the same for
   missing slugs.

**Write a one-off comparison.** For a page that isn't in the template, create a page in Admin →
Pages (an address like `compare/us-vs-them`), insert the versus blocks and a Comparison, and
follow the same honesty rules by hand: give the other side the rows it really wins, check every
claim about them against their own public pages on the day you publish, and say so in a note.

**Publish a client's case study.** Create a page at `customers/<client>`, insert a Case study
block, write the story, and send the client the preview. Once they agree in writing, turn on
**Client approved** in the block's settings and publish.

## Check it

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/versus.test.ts   # the sums, the entry checks, the pages
pnpm --filter @repo/web exec vitest run tests/ssr-versus.test.tsx tests/feature-catalogue.test.ts
TEST_DATABASE_URL=… pnpm --filter @repo/server test   # case-studies.test.ts; site-patch.test.ts: point 48
pnpm --filter @repo/web exec playwright test tests/e2e/compare.spec.ts
```
