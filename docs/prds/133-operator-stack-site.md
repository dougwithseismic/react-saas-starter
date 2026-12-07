# PRD 133: The whole site in the Operator Stack design

## Goal

The owner's ask (2026-12-05), after reviewing the new home page: "Can we start calling React
Saas Starter more like the Operator Stack?", a layout "as close to the ideogram concept as
possible", white, yellow and blue rather than the purple gradient they called "sinful", and
then: "port the whole site to this new design".

The home page took the look in PRD 130's wave (template point 72). Every other public page
still wears the older inner-page look and, in places, the old name. This PRD moves them over
in three parts, from shared section blocks a site owner can edit in the page editor, and
applies them to production through the site patch without overwriting a page anyone edited.

## Locked decisions

- The name is **Operator Stack** in public copy. "The starter" goes from every page this PRD
  reaches.
- The layout follows ideogram.ai: a full-bleed photograph for the hero (cross-fading slides on
  the home page, one photograph on an inner page), a white headline bottom left, a small card
  bottom right.
- The palette is white, yellow and blue. **Never purple.**
- Photographs are real Unsplash landscapes, credited as `stack-home.ts` credits them; no drawn
  gradients or illustrations in a hero.
- Feature badges go in a marquee, not the hero. The stack strip uses real logo marks.
- Each page is built from editable blocks (`defineBlock`, `EText`, `ELink`, `EImage`), so the
  owner edits the new look in the page editor like any other page; a page's content stays and
  only its look changes.
- Text on the `.os` pages meets 4.5:1 contrast (3:1 for large text).
- On a phone nothing scrolls sideways and no heading breaks mid-word. The header's button,
  on a phone too, is Get the code (the lead, 2026-12-07; PR #277's phone Get started became
  it).
- Production gets each part through a template point and the site patch: unedited pages are
  replaced, edited pages keep their copy and get only new sections or links in a draft.
- Operator Stack is free, with the code on GitHub (owner, 2026-12-07: "Operator Stack is free,
  the code's on GitHub"; docs/DECISIONS.md). **Get the code**
  (https://github.com/dougwithseismic/react-saas-starter) is the site's main call to action,
  in the header, the hero and the footer, with **Open the demo** beside it as the second. The
  plans, the shop's products and checkout are the demo's samples, showing what a buyer's own
  site can sell; the copy says so wherever it shows them and never words anything as if a
  visitor pays for Operator Stack.

## Acceptance criteria

1. WHEN a visitor opens `/features` THE SYSTEM SHALL show it in the Operator Stack look: a
   photograph hero with the page's title and buttons, then each feature group with its
   photograph, its words, an index of its features and a row per feature (its clip when
   published, icon, name, pitch, points, page and docs links), then the questions and a
   closing band.
2. WHEN a visitor opens `/features/<slug>` THE SYSTEM SHALL show the feature's group photograph
   with a breadcrumb to `/features` and its group, its name, pitch, Try it and Read the docs;
   what it is beside its clip; how it works with its steps, buttons and docs; related features;
   and a closing band with Get the code and Open the demo.
3. WHEN a feature's clip is published THE SYSTEM SHALL show it in a card on the hero and beside
   the points, and open it full screen with sound, named for the feature; WHEN it isn't, THE
   SYSTEM SHALL draw no empty frame for it.
4. WHEN a visitor opens `/demos` THE SYSTEM SHALL list every published clip by group with a
   filter that keeps its choice in the address, each linking to its feature's page.
5. WHEN an owner opens any of these pages in the page editor THE SYSTEM SHALL let them edit its
   text, links and photographs in place and in the Style panel, as on the home page.
6. WHEN a visitor views these pages at 390px THE SYSTEM SHALL not scroll sideways and SHALL
   not break a heading mid-word.
7. WHEN a visitor looks for the code THE SYSTEM SHALL offer Get the code, the public repository
   on GitHub, in the header, as the first button of each ported page's hero and closing band
   (with Open the demo second) and in the footer, and the footer's GitHub mark SHALL go to the
   same repository.
8. WHEN the site patch runs after a part's template point THE SYSTEM SHALL replace the pages a
   site hasn't edited, keep the replaced copy in the page's history, and leave an edited page's
   copy alone (new links in a draft; `--replace <slug>` to take the new look).
9. WHEN a visitor reads a page this PRD reaches THE SYSTEM SHALL call the product Operator
   Stack, and SHALL not claim what the site can't do (a shop line while checkout is off, roles
   it isn't hiring for), and SHALL call the plans, shop and checkout the demo's samples, never
   something a visitor buys Operator Stack with.
10. WHEN a comparison page compares prices THE SYSTEM SHALL show Operator Stack as free (you
    run it on your own hosting), keeping the hosting cost where the page already counts it.

## Parts

- **Part A, the selling pages**: `/features`, every `/features/<slug>` and `/demos`; Get the
  code in the header and footer; the name, the copy fixes and contrast on the pages it
  touches (home, `/about`, the header and footer). Template point 76.
- **Part B, pricing, comparisons and the changelog**: `/pricing` (after the launch small ones
  land: the pricing card's interval and the plan through sign-up), leading with "Free. The
  code is on GitHub" and a Get the code button, the £0, £15 and £8-a-seat plans under a plain
  heading saying they're the demo's sample plans (what your own product can sell with the
  billing that's built in); `/compare` and every comparison (Operator Stack's price is free,
  the hosting cost kept where a page counts it), `/alternatives`, `/changelog` (paged on a
  phone).
- **Part C, docs, legal and the sign-in screens**: `/docs`, the legal pages, sign-in and
  sign-up (titled for Operator Stack, the site's colours, 4.5:1 buttons and links, the demo
  as the main button on a phone).

Cross-part items from the deep UX pass of 2026-12-07:

| Item | Part |
|---|---|
| Get the code as the header's button, in the footer, the footer's GitHub mark | A (done) |
| Get the code as the main button, Open the demo second (owner, 2026-12-07: free, code on GitHub) | A (done) on the home hero and its launch band, `/features`, `/demos`, every feature page's closing band and `/about`; B on `/pricing`, the comparisons and the rest |
| The plans, shop and checkout called the demo's samples | A (done) on the home page (the sample shop, the sample plans); B on `/pricing` |
| Operator Stack's price on the comparisons: free, hosting kept | B |
| Get the code on `/pricing` | B |
| One name on the pages reached | A for its pages, `/about` and the header; B and C for the rest (list below) |
| The home page's shop line, `/about`'s Careers rows, the Explore sticker over `/about`'s heading | A (done) |
| Contrast of `.os` text | A (done, `--os-soft`) |
| Pricing's empty band and a price on a phone's first screen | B |
| Sign-in and sign-up | C |
| The free guide popup's copy, and the Get started form's paragraph | A's guarded content fix after the launch small ones (#282): each changes only while the stored text is still the old default, listed in the site patch's dry run; the popup's behaviour is the launch small ones' |
| Demo clips in the old orange interface, the pricing clip's $0/$19/$10 | Re-record after A lands (`pnpm demos:record <feature>`, recipes in `apps/web/tests/demos/recipes`), publish with `pnpm demos:publish --apply` on production (the lead's) |

## Implementation Notes (Part A)

- **Blocks** (`apps/web/src/features/site/blocks/stack/`): `PhotoHero` gains `size: "page"`
  (a shorter fold, a deeper shade, an optional breadcrumb `crumbs`, and a film card bottom
  right that plays the feature's published clip and opens it full screen with sound);
  new `FeatureSplit`, `FeatureGroup` and `ClipLibrary` (`catalogue.tsx`, `catalogue.css`) and
  `PhotoBand` (`sections.tsx`); `LaunchBand` without pictures puts its steps on the right with
  an optional `note`, `docsTitle` and `docs`, and draws no button row when it has no buttons.
  The older feature blocks (`FeatureSections`, `FeatureHero`, `FeaturePoints`, `DemoSteps`,
  `DemoLibrary`) stay registered for pages that haven't taken the patch.
- **Templates** (`packages/contracts/src/site-template/`): `featurePage`, the features page
  (`allFeatureGroups`, `groupPhotos`), `/demos` (`clipLibrary`) and `closingBand` build the new
  pages from the feature catalogue, so a feature's content is unchanged. `formerFeatures`
  keeps the point-73 features page for the site patch's tests.
- **Header and footer**: `starterCode` in `sitemap.ts`; Get the code is the header's button
  (the lead, 2026-12-07), with Open the demo as its last link, and Get the code is in the
  footer's About column; the GitHub mark points at it. From 1280 to 1440 the
  header's links sit in the room between the brand and the buttons (`nav.css`), so the longer
  row never runs over the brand.
- **Copy**: "the starter" becomes Operator Stack in the header's menus, `/about`, the home page
  and every feature page; the home page's shop is "the sample shop" that "shows what your own
  site can sell", and its plans "the demo's sample plans"; `/about`'s Careers rows no longer
  list shipped work as still to build; the Explore sticker moves off `/about`'s heading
  (`home.css`).
- **Buttons** (free, the code on GitHub): Get the code (`starterCode`) then Open the demo
  (`sitemap.demo`, `/sign-in?demo=1`, which signs into the read-only demo without a click) on
  the header, the home hero, `/features`, `/demos`, `/about`'s "Read the code before you commit
  to it" and `closingBand`; Get the code on the home page's launch band ("From a fresh clone")
  and its SaaS path, Open the demo on its screens.
- **Contrast**: `.os` secondary text uses `--os-soft` (#5e606a on white, 6.3:1).
- **Template point 76** (`template-versions.json`; 75 is the launch small ones'). Locally the site patch's dry run says
  56 to replace and 60 up to date: the header, footer, home, `/about`, `/features`, every
  feature page, `/demos`, `customers/this-site` (it counts the blocks) and
  `site-status/coming-soon` (its GitHub link). On production every one of those pages'
  published copy is a released template copy (points 55 to 74), so the patch replaces them
  all unless a page has an unpublished draft, a test or schedule, or a copy someone
  published. An edited features page gets no new sections (`FeatureGroup` would list the
  features twice); `--replace features` takes the new look.
- **Tests**: the catalogue unit test checks the new page shape; the feature pages, feature
  clips and members' home e2e specs use the new classes; the site patch's tests use the
  point-73 features page as the former copy.

### Pages part A didn't reach that still say "the starter"

By count, in the template: the comparisons (`/compare` and its 11 pages, 9 to 20 each),
`/customers/this-site`, `/contact`, `/pricing`, `/guides/deploy-to-railway`, `/use-cases`,
`/guides`, `/partners`, `/alternatives`, `/use-cases/agent-run-growth`, three more guides,
`/blog` and three posts, `/integrations` and four integrations, `/changelog`, `/get-started`,
three more use cases, `/ui-kit`, `/overlays/launch-checklist`, `/about`'s closing "on the
starter?", and the answers library and glossary. Parts B and C take the pages they port; the
rest (guides, blog, integrations, use cases, answers, glossary) need a copy pass of their own.

## Implementation Notes (Part B)

- **Comparisons** (`versus/pages.ts`, `pages/compare.ts`): `VersusHero` takes a photograph
  (`image`, `small`): the inner pages' fold with the names in white, "vs" in the accent and the
  figures as glass cards on the right (under the buttons below 1120px). Every comparison, the hub
  and the do-it-yourself page use it, a canyon per group; `/alternatives` opens with the Photo
  hero and a trail back to Compare. Buttons are Get the code then Open the demo
  (`versusButtons`), and each page ends with `closingBand`. The product is Operator Stack in
  every entry; the cost chart's bar for it is "Free, hosted on Railway" (the $20 of hosting and
  Stripe's fees kept). Addresses keep `starter-vs-`.
- **Changelog**: the Photo hero and `closingBand`; on a phone `ChangelogFeed` shows ten entries a
  page (`?page=`, Newer and Older), a day's `#date` opening the page it starts on; wider screens
  and the HTML keep every entry.
- **Copy pass**: the block library's reused sections (Let's talk's "on the Operator Stack?", the
  FAQ, modules, deploy), contact, blog, articles, solutions (use cases and integrations), guides,
  partners (the affiliate programme as the one your own product gets, running here as a sample),
  polls, the case study, the answers library and the glossary say Operator Stack. Answers and
  glossary entries are installed once and never overwritten, so an installed site keeps their
  old words until a content fix brings the unedited ones across.
- **Pricing** (`pages/pricing.ts`), on the launch small ones (#282): the Page hero says "Free.
  The code is on GitHub" with Get the code then Open the demo, and calls the plans the demo's
  samples; the plan cards and #282's yearly prices and checkout are unchanged. With buttons,
  the hero stays a plain section rather than an instance of the Page hero component, whose
  props are only a title and an intro (PRD 78 B3); pricing's Let's talk is still one.
  Pricing's empty band and a price on a phone's first screen are not done.

## Implementation Notes (Content Fixes)

- **The step** (`modules/pages/content-fixes.ts`, run by the site patch where the template is
  installed, `--skip content-fixes` to leave it out): the Get started form's step 2 paragraph
  (field `flymgrm`, "The greate thing…" becomes Operator Stack's, spelt right), its ends (the
  five old feature-page routes and `/features` become `getStartedRoutes` and `starterCode`),
  the free-guide popup's note (node `nc8vBSj_oy`), and the answers' and glossary terms' fields
  that said "the starter" (`renamed` lists each phrase's old and new words).
- **The guard**: a form's or popup's copy changes only while it equals the old default, draft
  and live each on its own. Answers and glossary terms have one copy, so each fix rebuilds the
  released words from today's (`asReleased`) and changes only a stored field equal to them;
  `released` pins a hash of those words, so a template edit that breaks the rebuild fails the
  unit test rather than leaving every site's words alone. A copy a person changed is listed as
  left alone.
- **The record**: one "Site patch" audit entry per fix made (`answer.updated`,
  `glossary.updated`, `form.updated`, `page.updated`), with the run's template point,
  `contentFix` and the field it changed in its details; the popup's old live copy goes into
  its history.
- **Not covered**: the sample poll's question ("Which part of the starter…").
- **Tests**: `tests/unit/content-fixes.test.ts` (the hashes, the form's ends, the report) and
  `tests/integration/content-fixes.test.ts` (dry run, apply, a copy a person changed, the
  history, the audit entries, and a second run with nothing to do).

## Status

- Parts A and B: built on `autopilot/133-site-port` (PR #280), on the launch small ones (#282),
  with the content fixes and pricing's hero; pricing's empty band and phone fold, and sign-in
  and sign-up (part C), not started.
