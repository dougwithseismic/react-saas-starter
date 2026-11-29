# PRD 55: Integration and use-case pages

## Goal

The content roadmap audit found no integration or use-case pages: the pages buyers search for
("A/B testing for a SaaS pricing page", "Stripe affiliate program"). Add a template for each,
seed a first set, and link them from the nav, footer and sitemap.

## Locked decisions

- Pages built from editor sections, so they're edited in place like the rest of the site.
- Seed: 4 use cases (pricing page tests, affiliate launch, agent-run growth, self-serve
  onboarding) and 4 integrations (Stripe, Slack, MCP clients, Railway).
- Each page links to the matching docs and a "try it in the demo" step.
- No migration.

## Acceptance criteria

- WHEN a visitor opens a use-case or integration page THEN it SHALL render on the server with
  structured data and appear in the sitemap.

## Implementation Notes

Built 2026-11-29 on `autopilot/55-use-case-pages`. No migration.

- Blocks: `apps/web/src/features/site/blocks/solutions.tsx` (`SolutionHero`, `SolutionPoints`,
  `DemoSteps`, `SolutionCards`), registered in `features/site/registry.ts`, names in
  `siteBlockNames`. Whole blocks with no preset, built from the site's existing tokens and
  helpers (`Frame`, `Chip`, `Section`, `Kicker`, `site-btn`). Five icons added to
  `featureIcons` (`bell`, `bot`, `flask`, `server`, `terminal`).
- Template: `packages/contracts/src/site-template/pages/solutions.ts`, listed in `inner.ts`,
  addresses in `sitemap.ts`. Eight pages built by one `solutionPage` function (opening with a
  facts card, points, "Try it in the demo" steps beside the docs links, FAQ, related cards,
  Let's talk) and two index pages, `/use-cases` and `/integrations`. "Try it in the demo" jumps
  to `#demo`; "Open the demo" goes to `/sign-in`, which offers the read-only demo login. Every
  docs link goes through `docPath` to a page that exists in `docs/public/`.
- Copy: body prose drafted from factual briefs with the local voice model, then fact-checked
  against the handbook and code without restyling. Invented figures and claims were cut.
  Figures are read from the contracts (affiliate terms, alert events and limits, trial days,
  password minimum, the pricing experiment template). The agent pages describe the buyer's own
  agent writing variants and translations over MCP with admin approval, and say this loop needs
  no model key on the server; they don't mention `write_variants`, which PRD 57 removes.
- Structured data: `solutionStructuredData` in `packages/contracts/src/seo.ts` adds `HowTo`
  (DemoSteps) and `ItemList` (SolutionCards, site-internal links only) to
  `sitePageStructuredData`.
- Nav and footer: a Solutions mega menu after Product (eight items, "All use cases", an
  Integrations card). With seven top-level links the "Get started" button was clipped at 1440,
  so Tools moved into the Resources menu as "Free tools" and the header grid's side columns
  became `minmax(0,1fr)` instead of a fixed 340px. Footer: Use cases (About), Integrations
  (Features).
- Public docs: `50-the-admin-panel.md` gains the Setup and Alerts screens and an Alerts section
  (the Slack page links there); `51-agents-and-the-api.md` was out of date (it said there was no
  token system and listed two write tools) and now covers personal access tokens, the
  Off/Approval/On modes and the growth and translation tools.
- Handbook: new `34-use-cases-and-integrations.md`; block table in `23-site-editor.md`;
  structured-data list in `25-seo-and-crawlers.md`; map in `00-start-here.md`. Fixed
  `22-admin-panel.md`, which said four alert events above a table of five.
- Tests: `apps/server/tests/unit/seo.test.ts` (HowTo and ItemList, empty blocks add nothing),
  `apps/server/tests/integration/use-cases.test.ts` (template install, each page public with
  demo steps and docs links, all ten in the sitemap), `apps/web/tests/ssr-solutions.test.tsx`
  (server render with heading, demo anchor, docs links, Solutions menu, canonical and the four
  JSON-LD types) and `apps/web/tests/e2e/solutions.spec.ts` (use-case page, integration page,
  integrations index, on desktop and mobile).
- Production: like PRD 37, it needs a content patch: insert the ten pages (published) where the
  address is free, and replace the header and footer only if they still match a version nobody
  has edited. Otherwise add the Solutions menu and footer links in the editor.

### In production (2026-11-29)

- Live as 6c3b8b6 (PR #37).
- The guarded content patch inserted all ten pages, published (every address was free), and replaced the header and footer, which still matched the unedited template.
- Each page answers 200 and is server-rendered with breadcrumb and item-list structured data; the detail pages add FAQ and HowTo.
- The sitemap lists all 10.
- The Solutions menu shows on every page.
