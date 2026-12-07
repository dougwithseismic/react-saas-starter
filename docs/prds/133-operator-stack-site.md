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
- On a phone nothing scrolls sideways and no heading breaks mid-word. The header's phone
  Get started (PR #277) stays.
- Production gets each part through a template point and the site patch: unedited pages are
  replaced, edited pages keep their copy and get only new sections or links in a draft.

## Acceptance criteria

1. WHEN a visitor opens `/features` THE SYSTEM SHALL show it in the Operator Stack look: a
   photograph hero with the page's title and buttons, then each feature group with its
   photograph, its words, an index of its features and a row per feature (its clip when
   published, icon, name, pitch, points, page and docs links), then the questions and a
   closing band.
2. WHEN a visitor opens `/features/<slug>` THE SYSTEM SHALL show the feature's group photograph
   with a breadcrumb to `/features` and its group, its name, pitch, Try it and Read the docs;
   what it is beside its clip; how it works with its steps, buttons and docs; related features;
   and a closing band with Get in touch and Get started.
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
   on GitHub, in the header on a wide screen and in the footer, and the footer's GitHub mark
   SHALL go to the same repository.
8. WHEN the site patch runs after a part's template point THE SYSTEM SHALL replace the pages a
   site hasn't edited, keep the replaced copy in the page's history, and leave an edited page's
   copy alone (new links in a draft; `--replace <slug>` to take the new look).
9. WHEN a visitor reads a page this PRD reaches THE SYSTEM SHALL call the product Operator
   Stack, and SHALL not claim what the site can't do (a shop line while checkout is off, roles
   it isn't hiring for).

## Parts

- **Part A, the selling pages**: `/features`, every `/features/<slug>` and `/demos`; Get the
  code in the header and footer; the name, the copy fixes and contrast on the pages it
  touches (home, `/about`, the header and footer). Template point 75.
- **Part B, pricing, comparisons and the changelog**: `/pricing` (after the launch small ones
  land: the pricing card's interval and the plan through sign-up), with Get the code there too
  and the plans labelled as the demo's samples until the owner says what Operator Stack costs
  (BACKLOG, Needs you); `/compare` and every comparison, `/alternatives`, `/changelog` (paged
  on a phone).
- **Part C, docs, legal and the sign-in screens**: `/docs`, the legal pages, sign-in and
  sign-up (titled for Operator Stack, the site's colours, 4.5:1 buttons and links, the demo
  as the main button on a phone).

Cross-part items from the deep UX pass of 2026-12-07:

| Item | Part |
|---|---|
| Get the code in the header and footer, the footer's GitHub mark | A (done) |
| Get the code on `/pricing` | B |
| One name on the pages reached | A for its pages, `/about` and the header; B and C for the rest (list below) |
| The home page's shop line, `/about`'s Careers rows, the Explore sticker over `/about`'s heading | A (done) |
| Contrast of `.os` text | A (done, `--os-soft`) |
| Pricing's empty band and a price on a phone's first screen | B |
| Sign-in and sign-up | C |
| The free guide popup's copy | Not in the template: Admin → Overlays; its behaviour is the launch small ones' |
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
- **Header and footer**: `codeRepo` in `sitemap.ts`; Get the code as the header's last link
  and in the footer's About column; the GitHub mark points at it. From 1280 to 1440 the
  header's links sit in the room between the brand and the buttons (`nav.css`), so the longer
  row never runs over the brand.
- **Copy**: "the starter" becomes Operator Stack in the header's menus, `/about`, the home page
  and every feature page; the home page's shop line no longer promises a working checkout;
  `/about`'s Careers rows no longer list shipped work as still to build; the Explore sticker
  moves off `/about`'s heading (`home.css`).
- **Contrast**: `.os` secondary text uses `--os-soft` (#5e606a on white, 6.3:1).
- **Template point 75** (`template-versions.json`). Locally the site patch's dry run says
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

## Status

- Part A: building since 2026-12-07 on `autopilot/133-site-port`.
