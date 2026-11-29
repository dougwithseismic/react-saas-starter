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
