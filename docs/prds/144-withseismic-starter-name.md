# PRD 144: The product is WithSeismic Starter

## Goal

PRD 133 named the product Operator Stack on 2026-12-05. A check on 2026-12-08 of how AI
assistants answer for it found the name can't be used: operatorstack.com, .io, .dev, .app and
.co, operator-stack.com and theoperatorstack.io all belong to other products, and asked for
"Operator Stack" by name the assistants described those or said ours didn't exist (29 wrong
claims of 85). They do recommend the product, but under the repository's name.

The owner chose the new name the same day. Asked "Call the product 'WithSeismic Starter' and
keep 'Operator Stack' as a tagline?", they answered "Yes, WithSeismic Starter". And of the
wording: "Just keep it as public because I don't want it really as open source, honestly."

This PRD renames the product across its site and repository, and takes the new name to a site
that's already running through the site patch, as PRD 133 took the old one.

## Locked decisions

- The name is **WithSeismic Starter**: in full the first time on a page, in titles, meta titles
  and descriptions, navigation, the wordmark, structured data, RSS and email subjects and
  footers. After that, "the Starter" is fine where the full name reads heavily.
- **Operator Stack is no longer a name.** It stays in two places: as `alternateName` in the home
  page's structured data, with "React SaaS Starter", so search engines join old and new; and
  once on the home page in lower case, as a description ("the operator stack").
- The name changes, the sentences don't. Where a sentence no longer reads right, the smallest
  rewording that fixes it. No new claims, British spelling.
- The copy says **public**, or "free, with the code on GitHub", never "open source", where it
  describes this product. What it says of other tools (the stack it's built with, Ghost,
  WordPress) stays.
- The address (starter.withseismic.com), the repository's name, package names, addresses such as
  `/compare/starter-vs-kajabi`, CSS class names and the design's own name in code and the
  handbook ("the Operator Stack look") stay.
- History stays as written: earlier changelog entries, PRDs up to 143, the decisions already
  recorded and the docs' history file.
- No change to design, layout or behaviour, and none to dependencies.

## Acceptance criteria

1. WHEN a visitor reads any template page, its title or its description THE SYSTEM SHALL call
   the product WithSeismic Starter, and SHALL NOT call it Operator Stack.
2. WHEN a search engine reads the home page's structured data THE SYSTEM SHALL give
   `Organization` and `WebSite` an `alternateName` of "Operator Stack" and "React SaaS Starter"
   while the site's name starts with the product's, and none on a copy with its own name.
3. WHEN a visitor reads the home page THE SYSTEM SHALL say "the operator stack" once, in lower
   case, as a description of the product.
4. WHEN the copy describes the product's code THE SYSTEM SHALL call it public, never open
   source.
5. WHEN the site patch runs on a site at an earlier template point THE SYSTEM SHALL replace each page it
   hasn't edited with the renamed copy, keep the replaced copy in the page's history, and leave
   an edited page's words alone.
6. WHEN the site patch's content fixes run THE SYSTEM SHALL give an answer, a glossary term, the
   Get started form's step 2 paragraph and the free-guide popup's note the new name where they
   read as first installed or as PRD 133's fixes left them, and SHALL leave a copy a person
   changed.
7. WHEN the server sends an email, shows a two-factor or passkey prompt or answers an MCP client
   without `APP_NAME` set THE SYSTEM SHALL use WithSeismic Starter.

## Implementation Notes

- **Template** (`packages/contracts/src/site-template/`): every "Operator Stack" in copy is
  WithSeismic Starter, 176 mentions in 35 files: the header's wordmark and menus, the footer's
  ticker, copyright and credit, the home page and its title, `/about`, `/pricing`, `/features`,
  `/demos`, the comparisons and their hub, `/alternatives`, the case study, contact, the blog,
  guides, use cases, integrations, partners, the changelog, status, the UI kit, the answers, the
  glossary, the newsletter's first issue and the sample poll. Comments that name the product
  follow; comments that name the design keep "the Operator Stack look".
- **The description on the home page**: the uses picker's heading, "The Operator Stack is for…",
  is "WithSeismic Starter is the operator stack for…" (`stack-home.ts`). It's the one place the
  old name is in a page's words.
- **Sentences reworded** so they read right with the new name:
  - Framer's comparison, a note: "With Operator Stack, your own agent…" is "On WithSeismic
    Starter, your own agent…".
  - The do-it-yourself comparison's description: "What you get on day one with Operator Stack"
    is "…from WithSeismic Starter".
  - `/alternatives`, a button: "Compare it with Operator Stack" is "Compare it to WithSeismic
    Starter".
  - `/use-cases`' description: "What teams build with Operator Stack" is "…build on WithSeismic
    Starter".
  - `/partners`' description: "your own product gets with Operator Stack" is "…gets from
    WithSeismic Starter".
  - The second mention in a description is "the Starter": Shopify's, Framer's and Webflow's
    "…and when the Starter fits better", Ghost's "what else the Starter runs", and the
    comparisons' updates question, "When the Starter ships a feature you want".
  - The free-guide popup's note: "an Operator Stack overlay" is "a WithSeismic Starter overlay".
- **Public, not open source** (`versus/ghost.ts`, `pages/about.ts`):
  - Ghost's description: "both open source, both 0%" is "both with public code, both 0%".
  - Ghost's hero: "Both are open source" is "Both have public code".
  - Ghost's table row: "Open-source code you can change" is "Public code you can change".
  - Ghost's question: "Ghost is open source too. Why switch?" is "Ghost's code is public too.
    Why switch?".
  - `/about`: "one open, tested starting point" is "one public, tested starting point".
  - Left, as they describe other tools: the home hero's "Built with an open-source stack" and
    the older home's "An open-source stack" (React, Hono and the rest), Ghost's "An open-source
    newsletter and membership platform" and WordPress's "The open-source site builder".
  - Left, as facts rather than the phrase: "MIT, in your repo" in Ghost's table, the README's
    MIT badge and "Yes, MIT licensed", and the `LICENSE` file. MIT is an open-source licence,
    so whether the repository keeps it is the owner's call, outside this PRD.
- **Structured data** (`packages/contracts/src/seo.ts`): `siteDefaults.name` is WithSeismic
  Starter and `siteDefaults.alternateNames` lists the two former names. The home page's
  `Organization` and `WebSite` carry them as `alternateName` while the site's name starts with
  `siteDefaults.name`. The site's name is Site settings' name, else the home page's title, so on
  a site that hasn't set one it's "WithSeismic Starter: the platform you own, down to the code".
- **Outside the template**: `APP_NAME`'s default (`config/env.ts`, the name emails, two-factor
  and passkey prompts show), the MCP server's title, the emails' preview brand, the app's
  sidebar, the admin panel's top bar and the UI kit page's mark, the montage's name ("A tour of
  the WithSeismic Starter"), the launch checklist download, `.env.example`, `deploy/RAILWAY.md`,
  two public docs and the README's heading.
- **Content fixes** (`modules/pages/content-fixes.ts`): each fix now knows two old wordings. An
  answer or glossary term is changed where it's as released ("the starter", `asReleased`) or as
  PRD 133's fix left it (today's words under the former name, `asFormerName`); each has a pinned
  hash (`released`, `formerly`). The Get started paragraph and the free-guide note list PRD
  133's words as `interim`. So production, after point 76's fixes, and a copy still at an older
  point both arrive at the new name, and a copy a person changed is listed as left alone.
- **The header** (`nav.css`): the wordmark is 38px longer. From 1280 to 1320 wide that left
  the links 19px short and "Open the demo" wrapped, so the links sit 2px closer on each side
  in that band.
- **The admin panel's top bar** (`admin/shell.tsx`): on a phone the longer name pushed the
  Admin badge over the search button (the design annotations' e2e spec checks it), so the name
  is cut short there at 84px. These two are the only style changes in this PRD.
- **Template point 78** (`template-versions.json`, from `pnpm --filter @repo/server
  site:versions`).
- **Tests**: the content fixes' unit test pins both hashes and the integration test adds a site
  as PRD 133 left it; the comparison, sample component, automations, site settings and sign-in
  brand specs, the versus, environment and two-factor tests use the new name.
- **Docs**: the handbook's site editor, search engines, answers, glossary, deployment, billing,
  comparisons, feature pages, new business and getting started pages; `docs/DECISIONS.md` has
  the decision.

### What was left

- **History**: `CHANGELOG.md` before this entry, PRDs up to 143 (140 and 142 name Operator
  Stack in their goals, and are other sessions' files), the decisions of 2026-12-06 and
  2026-12-07, `docs/BACKLOG.md`, and `apps/server/src/modules/docs/history.json` (commit
  subjects).
- **The design's name**: "the Operator Stack look" in comments in `apps/web/src/features/site/`
  and `packages/contracts/src/`, and in the handbook.
- **Fixtures**: `packages/starter-take/tests/` tells a made-up repository's history, with a
  commit called "Rename the starter to Operator Stack".
- **Recorded pictures**: the demo clips and their posters were recorded with the old wordmark
  in the header, and the montage's title and description in the media library are the recorded
  ones. `pnpm demos:record` then `demos:publish --apply` on production redoes them. The visual
  baselines in `apps/web/tests/visual/baselines/` that draw the header, the footer or the app's
  sidebar show the old name until `pnpm test:visual --update`.
- **The wordmark on a phone**: up to 393px wide the header cuts it short ("WithSeismic St…" at
  375px; it needs 158px and has 139). The header lets the name give way before the button, so
  nothing overflows, but the name isn't whole. A smaller wordmark on phones, or the mark alone,
  is a design call left to the owner.
- **The sample poll's question** on a site that already has it: installed once, and no content
  fix reaches polls (as PRD 133 noted). The newsletter's first issue likewise.
- **Public docs** (`docs/public/`) call the product "the starter" throughout and never said
  Operator Stack, so they're unchanged but for the montage's title and `APP_NAME`'s default.

## Status

- Built on `autopilot/withseismic-starter-name`. Not merged: a merge to `main` deploys the live
  site, and that waits for the owner. After the deploy, run the site patch on production (dry
  run, then `--apply`) and set the site's name in Admin → Site settings.
