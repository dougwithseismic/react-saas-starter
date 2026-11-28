# PRD 23: Layout primitives and nested layers

## Goal

Pages in the editor are trees of small, selectable layers, as in Framer: a Section holds Stacks
and Grids, which hold Text, Images, Buttons and Icons. Each layer can be selected on the canvas or
in Layers, dragged into another container, reordered, inserted from the Insert tab and styled from
the Style panel, with its own values per breakpoint. The site template is rebuilt from these
layers wherever a section is plain layout, so the Layers panel shows real trees instead of a flat
list of whole sections, and the site looks exactly as it did.

## Locked decisions

- **The basic blocks become the primitives.** Section, Stack, Heading, Text, Button, Image,
  Spacer and Divider keep their names and gain the new model; Grid and Icon are added. A page
  saved with the old props still renders: old props are read as the matching styles.
- **One style model for every layer.** A layer's look is a `style` object with up to four
  buckets: `desktop`, `tablet`, `phone` and `hover`. Each bucket maps a CSS property from a fixed
  list to a value. Tablet inherits desktop and phone inherits tablet, as in Framer. Values are
  numbers (pixels where the property takes a length) or short CSS strings from a safe character
  set: no `url(`, no `;`, braces, angle brackets, backslashes or `!`.
- **Styles compile to one class per distinct style** (`lp-<hash>`), injected once into a single
  stylesheet before paint, with the tablet and phone buckets in the site's container queries
  (1280 and 810). Identical layers share a class. No inline styles for responsive values.
- **Site tokens are presets, not limits.** Colours (`var(--ink)` and the rest), the type scale
  (`t-hero` … `t-tag`, the kicker), button variants, the gutter and the section rhythm
  (132/96/64) are offered as presets in the Style panel; any custom value is allowed.
- **`paddingInline: "wrap"`** is the site container on one element: the gutter, centred at a
  1920px maximum, with the band's background still full-bleed.
- **Tags come from a fixed list per type** (a Stack can be `div`, `section`, `ul`, `li`, `nav`,
  `header`, `footer`, `article`, `aside` or `figure`; Text can be `p`, `span`, `h1`–`h6`, `li`,
  `blockquote` or `label`). The server refuses any other tag and the renderer never renders one.
- **Motion is a prop.** `appear` (first-fold entrance), `appear-zoom`, `reveal` (on scroll) and
  `line` on any layer; `zoom` on an image; `fill`, `chars` and `count` effects on text. None of
  it runs in the editor; reduced motion turns it off.
- **Whole sections are presets.** The template still lists sections by name with their content;
  a preset turns each converted section into a primitive tree when the page is built, and the
  Insert tab inserts the same tree. Old section blocks stay registered so saved pages keep
  rendering, but converted ones are no longer offered on their own.
- **Interactive sections stay blocks** where their behaviour isn't layout: the nav menu, feature
  tabs, the FAQ accordion, tickers, the stat bars, carousels and the forms.
- **Limits:** a page holds up to 1,500 layers, nested at most 32 deep; every string is length
  checked and every `href` and `src` passes the safe-URL check at any depth.
- **Visitors never download the editor.** Style panels are attached to blocks by the editor and
  the live editor, not by the blocks themselves.

## Acceptance criteria

1. WHEN an admin opens a template page in the editor THE Layers panel SHALL show each converted
   section as a tree of named layers (Section › Stack › Text …), with an icon per type and the
   text content as a hint.
2. WHEN an admin selects a nested layer on the canvas or in Layers THE Style panel SHALL show that
   layer's own controls and a breadcrumb of its parents; choosing a parent selects it.
3. WHEN an admin inserts a Stack and drops a Text into it, edits the text and publishes THE public
   page SHALL show the text inside the stack.
4. WHEN an admin drags a layer in Layers or on the canvas into another container THE layer SHALL
   move there, and dropping into a layer that isn't a container SHALL be refused.
5. WHEN the editor shows Tablet or Phone and an admin changes direction, columns, gap, padding,
   font size or visibility THE change SHALL apply at that breakpoint and below only, and the
   control SHALL show that it overrides the larger breakpoint, with a reset.
6. WHEN an admin inserts a site section from the Insert tab THE section SHALL arrive as an
   editable primitive tree (for converted sections) looking as it does on the template.
7. WHEN a visitor views any template page at 1440, 1024 or 390 wide THE page SHALL look as it did
   before this change.
8. WHEN a save holds an unknown block, a tag outside the list, a style property outside the list,
   an unsafe style value, an unsafe link or image at any depth, more than 1,500 layers or nesting
   deeper than 32 THE server SHALL refuse it with 400. Every template page SHALL validate.
9. WHEN a visitor loads a public page THE downloaded code SHALL contain no Style panel code.

## Implementation Notes

Built on `claude/site-primitives-510e85` (2026-11-28).

**Model and rendering**
- `packages/contracts/src/layout.ts` holds the primitive names, tag lists, type presets, button
  variants, motion types, the style key whitelist, `isSafeStyleValue`, `compileStyles` and
  `layoutIssues`. The web and the server share it.
- `apps/web/src/features/site/primitives/` renders Section, Stack, Grid, Text, Heading, Button,
  Image, Icon, Divider and Spacer. `style.ts` hashes each compiled style to an `lp-<fnv>` class
  and inserts its rules once with `useInsertionEffect`. Tablet and phone rules sit in
  `@container page` queries, so the editor's device frames show them without media queries.
  Every primitive root carries `data-block="<type>"`.
- Pages saved before PRD 23 still render. A primitive with no `style` (and, for text, no preset
  or tag; for buttons, no variant) is read with the PRD 20 block defaults, which Craft used to
  fill in at load. The Style panel converts it to styles on the first edit.
- Hover zoom scales a frame inside the image's clipping box, so the box keeps its size and
  the image keeps its own zoom-in transition.

**Editor**
- `editor/layers.tsx`: the Layers tree with type icons, content hints, collapse, and HTML5
  drag and drop (before, after, or into a container's middle half). It refuses drops into
  the layer's own descendants and into layers that can't hold it. `Breadcrumb` is shared with
  the live editor.
- `editor/layout-panel.tsx`: the primitive Style panel. It edits the bucket for the viewport
  shown (Desktop, Tablet below 1280, Phone below 810), with an override dot and a reset per
  property, presets for spacing, colours and type, and visibility.
- `editor/blocks.tsx`: the Insert tab (Layout, Basic, Sections). Converted sections arrive as
  primitive trees through the same presets the template uses.

**Template**
- `site-template/presets/` turns 14 sections into primitive trees at build time:
  - PageHero
  - home: IntroStatement, ValueMosaic, ProcessSteps, ImageCallout, PostCards, LetsTalk
  - inner pages: StatsRow, ImageChart, Careers, FeatureGrid, LegalText, NotFound, PostArticle
- The template now builds 706 primitive layers and 40 whole blocks. The largest page has 189
  nodes.
- 21 sections stay blocks because their behaviour isn't layout yet:
  - SiteNav, SiteFooter, HomeHero (rotation), AboutSplit (scroll drift)
  - ServicesGrid, PricingPlans, CaseGrid, PostGrid, RelatedCards: hover on a card changes a
    child
  - ServiceDetail (current-page link), CaseStudy (CTA hover edge)
  - FeatureTabs, FaqList, BigTicker, Testimonials, TeamList, CaseCards, ConsultForm,
    ContactIntro, StatsBars, LogoWall
- Visual parity: before and after full-page captures of all 22 template pages at 1440, 1024
  and 390 (reduced motion). Page heights are identical and 57 of 66 captures match exactly. The
  other 9 differ only where the copy states the page limit, which changed from 500 to 1,500
  (about, guides/add-a-page-block, features/page-editor, blog/pages-without-a-deploy). Motion
  was checked separately with motion on.

**Server**
- `pageContentSchema` runs `layoutIssues` on every primitive. It also enforces the 32-deep
  nesting limit (counting linked nodes) and refuses a node listed under two parents. Props
  nested deeper than 8 levels are refused rather than skipped. The page limit is now 1,500
  nodes.
- Unit tests in `apps/server/tests/unit/pages.test.ts` cover:
  - tags, presets, variants, motion and effects
  - the style whitelist and unsafe values (url, image-set, `;`, `}`, quotes, comments, more
    than 300 characters)
  - links inside primitives, depth, node count, shared nodes and deep props
  - `compileStyles` output
  - every template page validating, with more than 100 primitive layers

**Bugs found while building**
- Craft's `useEditor` keeps the collector from a component's first render. The breadcrumb and
  the live editor's block panel showed the previous selection's data until they were keyed by
  the selected id.
- Style fields whose value matched a preset ignored typing.
- `structuredClone` can't copy an immer draft inside `setProp`, so restyling a layer that
  already had styles threw.

**Open**
- A group-hover style bucket would unlock the card sections. A `drift` motion would unlock
  AboutSplit. A current-page link state would unlock ServiceDetail.
- Components (a master layer tree with instances and overrides) are proposed as PRD 24.
