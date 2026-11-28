# Backlog

`[ ]` to do · `[~]` shipped up to a seam, or being built · `[x]` complete for users end to end.
Everything through 2026-11-28 is pushed to GitHub's `main`; nothing is deployed yet (see
`docs/DECISIONS.md`).

## Needs you

- **Confirm ship rights.** May autopilot push to GitHub, merge and deploy without asking? You
  asked for one push on 2026-11-28; until you confirm, later work is merged locally and pushed
  when you ask. Unblocks every launch-bar item that needs production.
- **Restart the production database.** Railway's `Postgres` service in `react-saas-starter` has no
  running deployment, so every `server` deploy since 2026-11-01 fails and the live API answers
  502. Redeploying `Postgres` (its volume is intact), then `server`, brings it back.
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
- [~] PRD 22 — Experiments (pushed 2026-11-28; Layers doesn't list Split test arms yet)
- [~] PRD 23 — Nestable layout primitives in the site editor (pushed 2026-11-28; not
  deployed)
- [ ] PRD 24 — Public changelog page and "what's new" marker
- [ ] PRD 25 — Experiment templates: one-click tests for the hero headline, the primary call to
  action and the pricing layout, plus a sample-size estimate on the create dialog
- [~] PRD 26 — Experiments dashboard (pushed 2026-11-28; flags aren't emailed yet)
- [~] PRD 27 — Affiliate program, fleshed out: dashboards over time, campaign tags, link builder,
  per-affiliate rates, fraud flags, emails, an editable program page (pushed 2026-11-28; not deployed)
- [~] PRD 28 — Handbook for builders and their agents at Admin → Docs (pushed 2026-11-28, with the
  agent tools page and handbook tools; not deployed)
- [~] PRD 29 — Agent tools over WebMCP and an MCP endpoint, hosted by the backend (pushed
  2026-11-28; not deployed)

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
