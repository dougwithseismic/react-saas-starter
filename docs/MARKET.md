# Market

A light scan written 2026-11-28 from what's known about these products; refresh it with live
research at the next wave boundary.

## What buyers use today

- **SaaS starter kits:** ShipFast, Supastarter, Makerkit, Bullet Train, SaaS Pegasus, Gravity,
  and open-source boilerplates (create-t3-app, Next.js SaaS templates). Most give auth, billing
  and a landing page; few give an admin panel, fewer an affiliate program, almost none an
  in-place page editor.
- **For the marketing site:** a separate Framer or Webflow site, or a headless CMS, with the
  product on another origin. Edits need a designer or a deploy.
- **For CRO testing:** VWO, Optimizely, AB Tasty, PostHog experiments, GrowthBook, Statsig.
  Script-tag tools flash the control and slow the page; product-analytics tools need a
  developer to wire each variant in code.

## Table stakes

Auth with organisations, Stripe billing with webhooks, transactional email, a landing page,
typed end to end, one-click deploy, docs.

## Our wedge

One codebase where the marketing site, the product and the growth tooling share data:
- pages edited in place in a Framer-style editor and published without a deploy;
- A/B and bandit tests built in that same editor, assigned on the server before render (no
  flicker), counting real sign-ups and first payments, not just clicks;
- an affiliate program paid from real invoices.

## What it takes to switch

Clone, set a handful of environment variables, deploy (Railway template). The site template's
24 pages are data, so a buyer replaces copy and images in the editor rather than in code.
