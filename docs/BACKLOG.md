# Backlog

`[ ]` to do · `[~]` shipped up to a seam, or being built · `[x]` complete for users end to end.
Ship rights aren't recorded yet, so "shipped" means merged into `main` locally (see
`docs/DECISIONS.md`).

## Needs you

- **Confirm ship rights.** May autopilot push to GitHub, merge and deploy without asking? Until
  then work is merged locally only. Unblocks every launch-bar item that needs production.
- **Pick a host and create it.** Railway is the default (`railway` CLI is installed but not
  linked to a project). Unblocks a live URL and production checks.
- **Stripe live keys and a domain**, when you're ready to take real money.

## Launch bar

The starter is the product: a buyer clones it and has a sellable SaaS.

- [x] Sign-up, sign-in, email verification, password reset, organisations and invitations
- [x] Plans, checkout, customer portal and subscription state from Stripe's webhook (PRD 18)
- [x] Affiliate program with commissions from paid invoices (PRD 19)
- [x] Admin panel and the page editor (PRD 20)
- [x] Editable marketing site with on-page editing (PRD 21)
- [x] A/B and multi-armed tests on site pages (PRD 22)
- [ ] Public changelog page reading from `CHANGELOG.md`
- [ ] Deployed demo at a public URL (needs you: ship rights and host)
- [ ] Docs: a getting-started guide that takes a stranger from clone to deployed in one sitting

## Queue

- [x] PRD 18 — Billing
- [x] PRD 19 — Affiliates
- [x] PRD 20 — Admin panel and page editor
- [x] PRD 21 — Editable marketing site
- [~] PRD 22 — Experiments (merged locally 2026-11-28; Layers doesn't list Split test arms yet)
- [~] PRD 23 — Nestable layout primitives in the site editor (building since 2026-11-28 in the
  `site-primitives` side session, branch `claude/site-primitives-510e85`)
- [ ] PRD 24 — Public changelog page and "what's new" marker
- [ ] PRD 25 — Experiment templates: one-click tests for the hero headline, the primary call to
  action and the pricing layout, plus a sample-size estimate on the create dialog
- [~] PRD 26 — Experiments dashboard (merged locally 2026-11-28; flags aren't emailed yet)
- [~] PRD 27 — Affiliate program, fleshed out: dashboards over time, campaign tags, link builder,
  per-affiliate rates, fraud flags, emails, an editable program page (building since 2026-11-28
  in the `affiliates-growth` side session; migration 0007, ports 4310/4311, databases
  `starter_dev_aff` / `starter_test_aff`)
- [~] PRD 28 — Handbook for builders and their agents at Admin → Docs (merged locally 2026-11-28;
  the agent tools page waits for PRD 29)
- [~] PRD 29 — Agent tools over WebMCP and an MCP endpoint, hosted by the backend (building since
  2026-11-28 in the `agent-tools` side session; migration 0008, ports 4320/4321, databases
  `starter_dev_agents` / `starter_test_agents`)

## UX

- [ ] Editor: an empty-state hint for every empty container, not only Split test arms
- [ ] Results: export a test's daily numbers as CSV

## Parking lot

- Segment results by device and referrer
- Scheduled start and stop dates for experiments
- Email or Slack an admin when a test is ready to call or its traffic split breaks
- Personalisation rules (show a variant to a segment instead of testing)
- Affiliate coupon codes (a Stripe promotion code per affiliate, attributed from the invoice)
- Personal access tokens for the MCP endpoint (Better Auth's API key plugin)
- A public `llms.txt` describing the site's pages and agent tools
