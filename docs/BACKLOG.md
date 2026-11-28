# Backlog

`[ ]` to do · `[~]` shipped up to a seam, or being built · `[x]` complete for users end to end.
Everything through 2026-11-28 is pushed to GitHub's `main` and deployed to
https://starter.withseismic.com (see `docs/DECISIONS.md`).

## Needs you

- **Stripe live keys**, when you're ready to take real money.

## Launch bar

The starter is the product: a buyer clones it and has a sellable SaaS.

- [x] Sign-up, sign-in, email verification, password reset, organisations and invitations
- [x] Plans, checkout, customer portal and subscription state from Stripe's webhook (PRD 18)
- [x] Affiliate program with commissions from paid invoices (PRD 19)
- [x] Admin panel and the page editor (PRD 20)
- [x] Editable marketing site with on-page editing (PRD 21)
- [x] A/B and multi-armed tests on site pages (PRD 22)
- [x] Public changelog page reading from `CHANGELOG.md` (PRD 24)
- [x] Deployed demo at https://starter.withseismic.com (API at api.starter, MCP at mcp.starter)
- [x] Docs: a getting-started guide that takes a stranger from clone to deployed in one sitting
  (`docs/handbook/02-getting-started.md`, dry-run on a fresh clone)

## Queue

- [x] PRD 18 — Billing
- [x] PRD 19 — Affiliates
- [x] PRD 20 — Admin panel and page editor
- [x] PRD 21 — Editable marketing site
- [~] PRD 22 — Experiments (pushed 2026-11-28; Layers doesn't list Split test arms yet)
- [x] PRD 23 — Nestable layout primitives in the site editor
- [x] PRD 24 — Public changelog page and "what's new" marker
- [x] PRD 25 — Experiment templates: one-click tests for the hero headline, the primary call to
  action and the pricing layout, plus a sample-size estimate on the create dialog
- [~] PRD 26 — Experiments dashboard (pushed 2026-11-28; flags aren't emailed yet)
- [x] PRD 27 — Affiliate program, fleshed out: dashboards over time, campaign tags, link builder,
  per-affiliate rates, fraud flags, emails, an editable program page
- [x] PRD 28 — Handbook for builders and their agents at Admin → Docs, with the agent tools page
  and handbook tools
- [x] PRD 29 — Agent tools over WebMCP and an MCP endpoint, hosted by the backend
- [~] PRD 30 — Affiliate groups with their own rates and joining rules, invites, short links
  and deep links, for parity with Dub Partners (pushed 2026-11-28)
- [x] PRD 31 — Analytics and events, measured first-party: an event registry in code, every
  event captured to Postgres (and PostHog when set), sessions, bounces, Admin → Analytics and a
  conversion query (live 2026-11-28, 599ae72; migration 0011)
- [x] PRD 32 — Experiments on measured events: goals from the registry with any/all, a measured
  baseline, tooltips on allocation, and a full New experiment page (live 2026-11-28, 58f77af)
- [x] Sign-in methods (magic link, passkeys, two-factor, social, last method, multi-session,
  breached-password check), onboarding, the app shell with organisation switcher and user
  menu, account settings and `/design-system` (2026-11-28; migration 0012)
- [x] Admin impersonation with a reason and banner, bans, ending sessions, a passkey step-up for
  every admin change, and an append-only audit log at Admin → Audit (live 2026-11-28, 42a10cb;
  migration 0014)
- [ ] Content roadmap: everything a product needs to do what `docs/content-roadmap.md` preaches,
  starting with HTML crawlers can read (`docs/content-roadmap-checklist.md`)

## UX

- [x] Editor: an empty-state hint for every empty container, not only Split test arms
- [x] Results: export a test's daily numbers as CSV

## Parking lot

- Segment results by device and referrer
- Scheduled start and stop dates for experiments
- Email or Slack an admin when a test is ready to call or its traffic split breaks
- Personalisation rules (show a variant to a segment instead of testing)
- Affiliate coupon codes (a Stripe promotion code per affiliate, attributed from the invoice)
- Personal access tokens for the MCP endpoint (Better Auth's API key plugin)
