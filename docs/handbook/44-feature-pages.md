---
title: Feature pages and demos
summary: The feature index and catalogue drive a page per live feature at /features/<slug>, the header's Features menu, the home page's bands, /features, /demos and the footer; a coverage test names what a shipped feature still lacks (page, docs, recipe), and a feature still being built is asked for none of it.
area: Product
order: 44
---

## What it does

Every feature the product ships has, from its entry in `packages/contracts/src/feature-index.ts`
and its copy in `feature-catalogue.ts` (PRD 104, part A):

- **its own page** at `/features/<slug>`: a breadcrumb (Features / its group / the page, the
  last for screen readers), the name and pitch with its clip, what it does, how it works with
  Try it, three related features and one call to action;
- **a place in the header's Features menu**: on a computer, a panel with the groups as columns
  (each feature's name and a few words), then "All features" and "Watch the demos"; on a phone,
  a fold per group in the drawer. On a feature's own page its entry is marked as the current
  page;
- **a card in its group's band** on the home page and on `/features`, each linking to its page;
- **its clip on `/demos`**, every published clip by group, with a filter whose choice is in the
  address by the group's key (`/demos?group=sell`; an older link by the group's name,
  `?group=teach-and-community`, still opens it) and each opening full screen;
- **its clip on its public docs page**, through a `::video{demo="<key>"}` line.

The groups are Build, Grow, Sell, Teach and community, and Run (`featureGroupInfo`). The footer's
Features column has every lead feature, group by group, so each group has at least one link,
then All features and Demos; the About column links Integrations.

Before a clip is published, every place that plays it shows nothing: no frame, no gap. The pages
and the test work the same with none, some or all of the clips published.

## Ship a feature

1. Add its entry to `featureIndex` in `feature-index.ts` with `status: "building"` while it's
   being built, and its copy to `featureCopy` in `feature-catalogue.ts` (the catalogue throws if
   either has a key the other lacks). It stays off
   the menu, the home page and `/features`, has no page, and the coverage test asks nothing of it.
2. When it ships, fill in the entry (`name`, `short`, 40 characters at most, for the menu,
   `docs`, `clip` and `icon`) and its copy (`pitch`, three or four `points`, exactly three
   `steps`, `tryIt`, a page on this site or with `demo: true` a screen in the read-only demo
   account, which must start with a reserved path, three live `related` features and `pages`).
   Then remove `status`.
3. Write its public docs page in `docs/public/` with its `::video{demo="<key>"}` line, and add
   the page's title to `featureDocTitles` in `packages/contracts/src/site-template/features.ts`.
4. Write its clip's recipe in its group's file in `apps/web/tests/demos/recipes/` (see
   [Testing](testing)): 10 to 25 seconds, every caption held long enough to read.
5. Run `pnpm --filter @repo/server site:versions`, since the template has a new page.
6. Record the clip (`pnpm demos:record <key>`) and watch it. Once the feature is deployed,
   publish it (`pnpm demos:publish <key> --apply`) and commit `demos/published.json`.

`apps/web/tests/feature-catalogue.test.ts` names what's missing, one line per gap:

```
store is missing a docs page: docs/public/NN-the-store.md
store is missing a written clip recipe: "store" is still a stub in apps/web/tests/demos/recipes/
```

It checks the page exists and plays the clip, the docs page and its video line, and a recipe
that isn't a stub. It doesn't ask for a published clip: production gets a clip after its feature
is deployed, so the merge that ships a feature can't have one, and until then the places that
play it show nothing. It does check that every clip in `demos/published.json` is a live
feature's (or the montage's), under that feature's docs page, and that a feature's runs 10 to 25
seconds. It also holds each page to the template's shape (opening, points, steps, related features, call to
action), `/features`, `/demos` and the home page to every live feature, and building features off
all three.

## How it works

The catalogue is in two parts. `feature-index.ts` has what the site's own scripts read (the
menu, the feature blocks, the clip picker): names, `short` lines, groups, slugs, icons, docs and
clips, with `liveSummaries`,
`summariesIn`, `liveGroups`, `featureHref` and the rest. `feature-catalogue.ts` adds the page
copy (`pitch`, points, steps, `tryIt`, `related`, `pages`) and is read only by the site template,
which the web app loads with the editors (`features/site/template-props.ts`), not with public
pages. Importing the copy anywhere else in `apps/web/src` fails the catalogue test, and contracts
is `"sideEffects": false` so a page's bundle keeps only what it uses. The split took about 75 KB
(gzipped) off the scripts every page loads first, and the copy and template (43 KB gzipped) out
of the public pages entirely.

The site template builds the pages from the catalogue (`site-template/features.ts`):
`featurePage` per live feature, `featureBands` for the home page, `allFeatureSections` for
`/features` and `demoLibrary` for `/demos`. They're stored like any template page, so an admin
edits each in place, and the site patch adds a new feature's page to a live site. The blocks are
`FeatureHero`, `FeaturePoints` and `DemoLibrary` (`apps/web/src/features/site/blocks/feature-page.tsx`),
with the use-case pages' `DemoSteps` and `SolutionCards`; see [Site editor](site-editor) for each.

The hero's Try it goes where the steps' Try it does (`featureTryHref`): the page on this site, or
sign-in with the demo screen as its encoded `redirect`. A feature with nothing to open shows See
how it works instead, down to its steps, and its steps have no empty row where the buttons
would be. At tablet width the points sit two across, and an odd last one takes the whole row.

On `/features` each card has its own anchor (`/features#webhooks`). The router scrolls to it as
soon as the page renders, often before the web fonts arrive, and the cards above get shorter
when the fonts land. Safari's scroll anchoring can then leave the card under the header. So
`FeatureSections` scrolls to the card again once `document.fonts.status` reads `loaded`
(`useLandAfterFonts` in `blocks/features.tsx`), checked each frame from the second, or after 10
seconds if a font never arrives. It doesn't wait on `document.fonts.ready`, which Safari
resolves while fonts are still loading. It doesn't land if the visitor has already scrolled,
tapped or pressed a key, or if the page was reached by Back, Forward or a reload
(`arrivedRestored` in `lib/arrival.ts`, which follows the router's history and the browser's
navigation entry): the router has put the page back where the visitor left it, and landing
on the card would undo that.

The header's Features menu isn't stored: the template's Features entry has `features: true`, and
`SiteNav` reads the live features from the index as it renders (`featureColumns` in
`blocks/nav.tsx`). A feature that ships joins the menu without an edit to the header. The menu's
links are drawn the first time it opens (the drawer's while it's open), so pages don't carry 43
hidden links; `/features` and the footer are the crawlable lists. In the editor's Style panel
the entry shows only the fields its menu uses: the Features menu's demos link, or an own menu's
kicker, items and card.

The older feature pages (`features/authentication`, `organisations`, `billing`, `affiliates`,
`admin-panel`, `page-editor`, `newsletter`, `hooks`, `product-feeds`) are now made by
`featurePage` at the same addresses. The site patch replaces one a site never edited, and leaves
an edited one with its words and says so, since the new page shares none of its sections;
`--replace features/<slug>` brings the new one in over the edits. An edited `/features` or home
page gets the new groups' sections in its draft, for a person to publish, and the features that
moved into them (the store from Run; members-only content, product feeds and the newsletter
from Grow) leave their old group's section in the same draft, unless a person edited their card
there. The report lists each move, and each edited card left behind.

A feature's page, `/demos` and a `FeatureClip` describe their published clips to search engines
as `VideoObject`s; see [Search engines and assistants](seo-and-crawlers). Every feature page is
in the sitemap and the llms files like any published page.

**Try it here (PRD 106).** A feature's `tryHere` (`{ label, href }`) shows as a second button
beside Try it, in its page's steps (`DemoSteps`' `cta2`), and runs the feature in place with
something the template installs: Overlays opens `#overlay-try-it`, a modal only a link opens;
Forms opens `#overlay-try-a-form`, a sandbox form whose answers stay in its own inbox; the store's
goes to Fit for Business, members-only content's to the members' guide and the courses' to the
sample course's free lesson. The catalogue test holds each `tryHere` to an overlay, product,
lesson or page the template has. A Try it for an admin screen (`demo: true`) carries `demo=1`,
so the sign-in page signs into the read-only demo by itself and opens the screen (see
[Admin panel](admin-panel)).

**What's built in? (PRD 106).** The Features menu's last row (`.nav-fm-links` in
`FeaturesMenuContent`) and the drawer's Features fold have the "What's built in?" switch, as the
footer does. It turns on Feature spotting, which outlines each live feature on the page with a
link to its page here (see [Site editor](site-editor)). The first Escape closes the menu, the
next turns spotting off. The menu's switches follow the footer's setting: with the footer's
switch off, the site has no spotting. A menu that holds the changelog gets the "new" dot on its
name while the changelog has entries this browser hasn't seen (`useChangelogNews`), as a
top-level Changelog link does.

**Waiting for a feature.** Whatever names a feature reads the index as the page renders, and a
feature that isn't live draws nothing: a "Built with" mark, a spotting label, and a header link
with `whenLive: "<key>"` (`liveSummary`). The template's Community link waits that way, so it
shows with no edit once the catalogue lists `community` as live; the editor still shows it.

## Files

- `packages/contracts/src/feature-index.ts`: `featureIndex`, `featureGroupInfo`,
  `liveSummaries`, `summariesIn`, `liveGroups`, `featurePageSlug`, `featureHref`,
  `featureDocsHref`, `montageClip`, `clipOptions`.
- `packages/contracts/src/feature-catalogue.ts`: `featureCopy`, and `featureCatalogue` (each
  entry with its copy), `liveFeatures`, `featuresIn`, `featureByKey`, `featureTryHref`,
  `relatedFeatures`.
- `packages/contracts/src/site-template/features.ts`: `featurePage`, `featureBands`,
  `allFeatureSections`, `demoLibrary`, `featureDocTitles`; `pages/features.ts`: `/features`,
  the feature pages and `/demos`; `global.ts`: the header's Features entry and the footer.
- `apps/web/src/features/site/blocks/feature-page.tsx` and `feature-page.css`; the menu in
  `blocks/nav.tsx` and `nav.css`; `apps/web/src/lib/arrival.ts`;
  `apps/web/src/features/site/template-props.ts`; `blocks/built-with.tsx` and
  `spotting/` (PRD 106).
- `packages/contracts/src/site-template/showcases.ts`: what Try it here opens
  (`showcaseOverlayNames`, `freeLessonPath`).
- `apps/web/tests/feature-catalogue.test.ts`; `apps/web/tests/e2e/feature-pages.spec.ts`,
  `feature-clips.spec.ts`, `feature-spotting.spec.ts`, `demo-sign-in.spec.ts` and
  `site-nav.spec.ts`; `apps/server/tests/unit/demo-video.test.ts`.
