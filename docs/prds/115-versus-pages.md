# PRD 115: The starter versus the platforms people use today

## Goal

People shopping for a way to run their business online compare what they know: Kajabi, Skool,
Substack, Webflow, Framer, Shopify, WordPress. A page per platform puts the starter in that
comparison, honestly and visually. It shows what the starter does, through its own clips and
live blocks, and who each option suits.

The user's brief (2026-12-03):

> for starter.withseismic.com, we should create out all the industry pages, like starter versus
> Kajabi or whatever, versus Webflow, versus Framer, versus Substack. We should have a really
> solid amount of content that's very visual and shows off everything that we can do, because
> there are loads of ways that we can use this data versus Shopify versus WordPress. Some of them
> are going to be really good fits, like versus School.
>
> It's basically: if you want to own everything or own all of the code, if you want to be able to
> extend upon it, if you want to dip back in and pick up new features as you can, but you are not
> held hostage to someone else's roadmap, then that's great. We're building this for that
> specific reason.
>
> It's for people that are comfortable with Claude Code or using LLMs to develop and just want to
> move as quickly as possible with a best-practise codebase that they know is going to scale with
> them and whatever teammates that they bring on. This is something that I've built based on me
> being able to move as fast as possible with custom build, whilst also allowing non-technicals,
> owners, founders, whatever, to also feel like they're in control of their website and they're
> not held hostage by a custom build at all.

## Locked decisions

- **The message on every page.** You own all of it: the code, the members, the Stripe account,
  the domain and the roadmap. Extend it with Claude Code or any agent, and take new features
  from the starter when you want them, on your own schedule. The codebase follows best practice,
  so it scales with you and the people you hire. Owners who don't code still run the site in the
  editor and the admin, so nobody is held hostage by a custom build either.
- **Who it's for, said plainly.** People comfortable building with Claude Code or other LLM
  tools. Each page says who should pick the other platform instead. Skool, Kajabi and Substack
  are strong fits for the starter; Shopify and WordPress are partial fits; the pages say where.
- **Honest rows.** Every page gives the other platform the rows it really wins (at least three).
  Every claim about a competitor carries its source and the date it was read, kept in
  `docs/MARKET.md`. Unconfirmed claims are left out of the page.
- **No logos.** Competitors are named as plain text. No trademarks as images, no screenshots of
  their products.
- **Fees are worked, not asserted.** The cost chart takes each platform's published plan price,
  cut and card fees, shows the inputs, and states the assumptions (US cards, annual billing,
  cheapest plan that fits).
- **Pages are data.** One typed file of competitors drives every page through one page builder,
  so adding a platform is adding an entry. The pages are ordinary site pages: editable in the
  editor, translatable, in the sitemap and llms.txt.
- **The brand list** "Everything you'd stitch together from Framer, Substack, Kajabi and Skool."
  goes on the comparison hub only, per the 2026-12-01 decision. The home page headline is a
  separate call.

## Part A

Four site blocks, each in the editor's Insert tab with settings for every field:

1. **VersusHero**: the two names facing each other, the one-line answer, three stat tiles and
   two actions. Motion on load, off under reduced motion.
2. **OwnVsRent**: per topic (code, members and data, payments, domain and sending reputation,
   roadmap, design, leaving), what you rent on their platform and what you own here.
3. **CostCurve**: a revenue slider; a bar per platform for its monthly cost at that revenue
   (plan price + percentage cut + per-order fee), ours highlighted; the yearly difference in
   words; inputs and sources under the chart. Works without JavaScript as a table at the
   default revenue.
4. **AgentSession**: a terminal window that plays an example Claude Code session against the
   starter (the ask, the files it reads, the change, the tests), labelled as an example, plus
   the `claude mcp add` line for the live site's agent tools.

Pages:

- `/compare` hub: every comparison as cards by group (Creators, Sites, Commerce, Builders),
  the stack cost chart across the creator platforms, and the brand list line.
- `/compare/starter-vs-<platform>` for Kajabi, Skool, Substack, Webflow, Framer, Shopify,
  WordPress, Circle, Ghost and Lovable, each: VersusHero → OwnVsRent → the clips that answer
  that platform (the editor for Webflow and Framer, courses and community for Kajabi and Skool,
  the newsletter for Substack, the store for Shopify) → Comparison → CostCurve where fees apply
  → AgentSession → switching steps → FAQ → call to action.
- Footer: a Compare column. Sitemap and llms.txt entries. Production gets them through the
  site patch.

### Acceptance criteria

- WHEN a visitor opens `/compare/starter-vs-kajabi` THEN the system SHALL show the hero, the
  ownership grid, at least one live feature clip (once published), the matrix with Kajabi
  winning at least three rows, the cost chart, the example agent session, switching steps and
  an FAQ, all readable on a 390 px phone.
- WHEN the visitor moves the revenue slider THEN every bar and the yearly difference SHALL
  update, and the figures SHALL match the formula shown under the chart.
- WHEN JavaScript is off THEN the cost chart SHALL read as a table at its default revenue.
- WHEN reduced motion is on THEN the hero and the agent session SHALL show their final state
  without animating.
- WHEN an admin opens any comparison page in the editor THEN every block SHALL be editable,
  including each platform's fee inputs.
- WHEN `/compare` loads THEN the system SHALL list every comparison page with a card linking to
  it.

## Part B

More platforms from the same data: Teachable, Thinkific, Podia, Mighty, beehiiv, Kit, Patreon,
Gumroad, Squarespace, Wix, Bubble, Bolt, v0 and the other SaaS starter kits. An "alternatives
to <platform>" page per platform for that search.

## Implementation Notes

### Part A (LIVE 2026-12-03, 4c342a7e, PR #181)

- One typed entry per platform in `packages/contracts/src/site-template/versus/` (Kajabi, Skool,
  Substack, Circle, Ghost, Webflow, Framer, WordPress, Shopify, Lovable): hero, rent rows, matrix
  (the platform wins at least three), picks, cost plans, switching steps, FAQs and dated sources.
  `checkCompetitors` in `packages/contracts/src/versus.ts` runs at load and fails closed.
- Four blocks: VersusHero, OwnVsRent, CostCurve (revenue slider; each cost rounded once in
  `costRows`, so the yearly sentence matches the bars) and AgentSession. `/compare` groups the
  ten by creators, sites, commerce and builders; the footer has a Compare column.
- Our side of the cost chart: Railway Pro's $20 minimum, Stripe's 2.9% + 30¢ and 0.7% Stripe
  Billing. Kajabi at $10,000 a month in sales: $680 here against $803, $1,476 a year.
- Home hero: "The platform / you own / down to the code"; page title "React SaaS Starter: the
  platform you own, down to the code". New public doc `/docs/take-new-features`.
- Site patch, template point 48. The hero refresh is keyed on its words (`sectionWordsKey`), so
  recounted stats don't re-offer a discarded draft. Runs and Install site template record the
  pages they held back in their audit details (`held`); a later run adds them once it can,
  unless the audit log shows a person deleted them.
- Production: dry run 11 to add (/compare and ten pages), 3 to replace (/, /site-footer,
  /customers/this-site, all unedited template copies), /store/product left alone (unpublished
  changes); applied; the second dry run showed 111 up to date. All 13 pages return 200 with SSR,
  no horizontal overflow at 390 or 1280, sources listed on each.
- Gates: server 1125/1125, web 1064 passed, e2e compare/home-hero/ui-kit/feature-clips 26 passed.
- Part B is LIVE (see "Part B (LIVE 2026-12-09)" below). Runs from before this change recorded
  no `held`, so a page one of them held back can still read as deleted. Circle's bars leave out
  its 0.7% fee; ours include 0.7% Stripe Billing even against Shopify (conservative).

### Part B (LIVE 2026-12-09, a10622868, #320)

- 17 more platforms (Teachable, Thinkific, Podia, Mighty, Patreon, beehiiv, Kit, Squarespace, Wix,
  Gumroad, Bubble, Bolt, v0, ShipFast, MakerKit, supastarter, Open SaaS) and an "Alternatives to
  <platform>" page for all 27, from `alternativesPage(entry)` and each entry's `alternatives`.
- Claims read live on 2026-12-09, sourced and dated in `docs/market/versus-part-b.md`;
  `checkCompetitors` also refuses bad alternatives lists. Hub groups for newsletters and kits.
- Production: template point 83; the site patch added 44 pages and replaced /compare and the
  footer (162 up to date after). /alternatives/kajabi and /compare/starter-vs-shipfast checked as
  the demo viewer. Gates on the merge with #319: server 1696/1696, web unit 1647, e2e 178 passed.
- Fixed 2026-12-09 in 050f0f170 (#323, template point 84): the four starter-kit pages compare
  "What comes with <kit>, and what comes with WithSeismic Starter", licence and upkeep, with no
  "rent"; `checkCompetitors` refuses a kits entry that says it. Site patch replaced the four
  pages; production checked with curl (no "rent" on /compare/starter-vs-shipfast or
  /compare/starter-vs-open-saas).