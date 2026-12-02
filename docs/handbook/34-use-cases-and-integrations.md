---
title: Use-case and integration pages
summary: Site pages for what buyers run on the starter and the services it connects to, each with demo steps, docs links, an FAQ and structured data, linked from the header, footer and sitemap.
area: Product
order: 34
---

## What it does

Buyers search for what they want to do ("A/B testing for a SaaS pricing page", "Stripe affiliate
program") and for the services they already use. The site template ships a page for each of
the first eight, plus two index pages:

| Page | Address |
| --- | --- |
| Use cases (index) | `/use-cases` |
| A/B testing for a SaaS pricing page | `/use-cases/pricing-page-tests` |
| Launch a Stripe affiliate program | `/use-cases/affiliate-launch` |
| Agent-run growth tests over MCP | `/use-cases/agent-run-growth` |
| Self-serve SaaS onboarding | `/use-cases/self-serve-onboarding` |
| Integrations (index) | `/integrations` |
| Stripe | `/integrations/stripe` |
| Slack | `/integrations/slack` |
| Claude Code and MCP clients | `/integrations/mcp-clients` |
| Railway | `/integrations/railway` |

Each page has the same five parts, all editable in place: an opening with a facts card, the
three or four points that matter, "Try it in the demo" steps next to links to the matching public
docs, an FAQ, and cards to the neighbouring pages. "Try it in the demo" in the opening jumps to
the steps; on the Railway page the opening's first button is **Deploy on Railway** instead, the
one-click template link (`railwayTemplate` in `packages/contracts/src/site-template/sitemap.ts`,
which carries the starter's Railway referral code). The Deploy to Railway guide's Deploy section
has the same button: a guide section takes an optional button under its paragraphs. "Open the demo" goes to the sign-in page, which offers the shared read-only demo
login. The agent-run growth and MCP pages describe the buyer's own agent connecting over MCP to
write variants and translations and run tests, with an admin approving each change.

The header has a **Solutions** menu with all eight pages, "All use cases" and an Integrations
card. The footer links Use cases (About column) and Integrations (Features column). Free tools
moved from the top bar into the Resources menu to make room.

## How it works

**Blocks.** `apps/web/src/features/site/blocks/solutions.tsx`, registered in
`features/site/registry.ts`, with their names in `siteBlockNames`
(`packages/contracts/src/site.ts`). They stay whole in the editor (no preset), like the
comparison blocks, and use the site's own tokens and helpers (`Frame`, `Chip`, `Section`,
`Kicker`, `site-btn`):

- `SolutionHero`: label chip, heading, text, a dark "Try it" button and an outline docs button,
  and a deep card with one or two icons, a title and label/value facts.
- `SolutionPoints`: kicker, heading, text and a grid of icon cards (three across, two when there
  are two or four).
- `DemoSteps`: a deep section with `id="demo"`: heading, text, the demo button (and an optional
  second, `cta2`), a note, and the docs list on the left (sticky on desktop); numbered steps on
  the right. With no button and no note it leaves no empty row for them, except in the editor,
  where the button's place stays to be filled.
- `SolutionCards`: a grid of linked cards (label chip, icon, title, text and link label). The
  index pages use two of them, one per kind.

The FAQ is the existing `FaqList`; the close is `LetsTalk`.

Under the hero, a page plays the demo clip of each feature it sells (PRD 91): a `FeatureClip`
per clip, placed by `withFeatureClips` from the feature catalogue's `pages`, so the catalogue
says which page shows which clip. Visitors see nothing there until the clip is published (see
[Site editor](site-editor), "Features and their clips").

**Template pages.** `packages/contracts/src/site-template/pages/solutions.ts` holds the eight
pages as data (`Solution`: hero, points, demo steps, docs, FAQs) and `solutionPage` turns each
into sections, so every page has the same shape. `useCasesPage` and `integrationsPage` are the
index pages. They're listed in `inner.ts`, with addresses in `sitemap.ts` (`useCases`,
`useCase.*`, `integrations`, `integration.*`, and `demo`, the sign-in page). Figures come from
the contracts rather than being typed in: affiliate terms from `affiliateTerms`, alert events
and the attempt and delivery counts from `alerts.ts`, the trial length and password minimum
from `facts`, and docs links through `docPath`. The header's Solutions menu and the footer links
are in `site-template/global.ts`. Icons the pages use were added to `featureIcons` in
`features/site/kit/glyph.tsx` (`bell`, `bot`, `flask`, `server`, `terminal`).

**Structured data.** `solutionStructuredData` in `packages/contracts/src/seo.ts`, called from
`sitePageStructuredData`, adds a `HowTo` for a `DemoSteps` block (a `HowToStep` per step, the
page's address as `url`) and an `ItemList` for a `SolutionCards` block (the cards whose link
stays inside the site). With the breadcrumb and the FAQ, a use-case page carries
`BreadcrumbList`, `FAQPage`, `HowTo` and `ItemList`. Like every published page, they're server
rendered and in the sitemap and llms.txt.

**An existing site.** Admin → Pages → Install the site template adds the ten pages where their
addresses are free and leaves every existing page alone, the header and footer included. On a
site whose header and footer already exist, add the Solutions menu and the two footer links in
the editor, or replace those two pages with the template's when they haven't been edited.

## Common tasks

**Add a use case or an integration.** Add its address to `sitemap.ts`, a `Solution` to `pages` in
`pages/solutions.ts`, a card to `useCaseCards` or `integrationCards` (the index pages and the
"Keep reading" cards read from these), and an item to the Solutions menu in `global.ts`. Link docs
that exist in `docs/public/` through `docPath`. Write each demo step so it can be followed in the
read-only demo: say where to click and what to look at, never something that has to save.

**Change a claim.** Check it against the handbook page for that part and the code first. Read
figures from the contracts instead of typing them, so the page changes when the product does.

**Write one in the editor instead.** Create a page in Admin → Pages and insert the four blocks
from the Insert tab; they work on any page.

## Rules

- Every claim matches the product as built: no features that don't exist, no invented numbers or
  customer results.
- Demo steps only ask for what the read-only demo allows.
- AI-written content comes from the buyer's own agent over MCP, never from a model key on the
  server (see `docs/DECISIONS.md`); the agent and MCP pages say so.

## Where it lives

- `packages/contracts/src/site-template/pages/solutions.ts`: the pages, cards and index pages.
- `packages/contracts/src/site-template/global.ts`: the Solutions menu and footer links.
- `packages/contracts/src/site-template/sitemap.ts`: the addresses.
- `packages/contracts/src/seo.ts`: `solutionStructuredData`.
- `apps/web/src/features/site/blocks/solutions.tsx`: the four blocks.

## Check it

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/seo.test.ts     # HowTo and ItemList
TEST_DATABASE_URL=… pnpm --filter @repo/server test                     # use-cases.test.ts: installed, public, in the sitemap
pnpm --filter @repo/web exec vitest run tests/ssr-solutions.test.tsx    # server render with structured data
pnpm --filter @repo/web exec playwright test tests/e2e/solutions.spec.ts
```
