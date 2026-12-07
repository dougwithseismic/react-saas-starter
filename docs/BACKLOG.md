# Backlog

`[ ]` to do · `[~]` shipped up to a seam, or being built · `[x]` complete for users end to end.
Everything through 2026-11-28 is pushed to GitHub's `main` and deployed to
https://starter.withseismic.com (see `docs/DECISIONS.md`).

## Needs you

- **Stripe keys**: production has none yet, so checkout is off (Admin → Setup says so). Set
  `STRIPE_SECRET_KEY` (test mode first), `STRIPE_PUBLISHABLE_KEY` (the store's checkout needs it),
  `STRIPE_PRICE_PRO`, `STRIPE_PRICE_TEAM` and, after adding the endpoint `/api/billing/webhook`
  in Stripe, `STRIPE_WEBHOOK_SECRET` on Railway's server service. For the store (PRD 93 part B),
  also send that endpoint `checkout.session.expired`, `checkout.session.async_payment_succeeded`,
  `checkout.session.async_payment_failed` and `charge.refunded`. Create the two plan prices in
  GBP, as the site sells and bills in pounds: Pro £15 a month, and Team £8 a seat a month
  (recurring monthly, per unit, so the quantity is the seat count). A price in another currency
  makes checkout refuse plans in the cart and Billing's "Prices are in GBP (£)" wrong. Switch to
  live keys when you're ready to take real money.
  Optional, for usage overage (PRD 70, live since 2026-12-04): create a Stripe meter `api_calls`
  and a graduated metered GBP price for Team past its 100,000 included calls, and set
  `STRIPE_USAGE_PRICE_TEAM` (steps in `docs/handbook/20-billing.md`, "Set up usage in Stripe"). Without it, usage is
  still counted and shown, and nothing past the allowance is billed.
- **Email (Resend, PRD 116 part A live since 2026-12-03)**: every email (account mail and the
  newsletter) goes through one Resend account; production has no email settings yet, so nothing
  sends. Steps in `docs/handbook/12-email.md` ("Set up Resend"):
  - Verify `mail.starter.withseismic.com` and `news.starter.withseismic.com` in Resend and add
    the DNS records it shows in Cloudflare (the same ones Admin → Newsletter → Sending checks).
  - Set `RESEND_API_KEY`, and `EMAIL_FROM` (an address on `mail.`), on Railway's server service.
  - Add one webhook at `https://starter.withseismic.com/api/newsletter/webhooks/resend` for
    `email.delivered`, `email.bounced`, `email.complained` and `email.suppressed`, and set its
    signing secret as `RESEND_WEBHOOK_SECRET`.
- **Meta catalogue and Conversions API (PRD 103, part A live since 2026-12-02)**:
  - Create a dataset (pixel) and a catalogue in Meta's Events and Commerce Managers.
  - Set `META_DATASET_ID`, `META_CATALOG_ID` and a system user's `META_CAPI_ACCESS_TOKEN` on
    Railway's server service.
  - Paste the feed URL from Admin → Store → Feeds into the catalogue's scheduled fetch.
  - Keep the cookie banner on opt-in (Settings → Cookie banner; production already is): the
    pixel and Meta's server events run only for visitors who said yes to it.
  - For ad spend and return on ad spend (PRD 103, part B, live since 2026-12-04): set
    `META_AD_ACCOUNT_ID` and `META_ADS_ACCESS_TOKEN` (a system user token with `ads_read`) on the
    server service. Without them Analytics → Ads says what to set and nothing imports.
- **Pinterest, TikTok and Google Merchant (PRD 103, part C2, live since 2026-12-04)**: each stays
  off until its settings are on Railway's server service (steps in `deploy/RAILWAY.md`).
  - Pinterest's Conversions API: `PINTEREST_AD_ACCOUNT_ID` and `PINTEREST_CONVERSIONS_TOKEN`.
  - TikTok's Events API: `TIKTOK_PIXEL_CODE` and `TIKTOK_EVENTS_ACCESS_TOKEN`.
  - Google's Merchant API push: `GOOGLE_MERCHANT_ACCOUNT_ID`, `GOOGLE_MERCHANT_DATA_SOURCE_ID`,
    `GOOGLE_MERCHANT_SERVICE_ACCOUNT`, `GOOGLE_MERCHANT_FEED_LABEL` and
    `GOOGLE_MERCHANT_LANGUAGE`, after the one-time developer registration and a product source
    "Using API" in Merchant Center.
- **Country targeting (optional)**: Railway's edge sends no visitor-country header, so PRD 61
  records no countries in production. To turn it on, proxy starter.withseismic.com through
  Cloudflare (orange cloud; a DNS change), keep the `*.up.railway.app` address private, then
  pick Cloudflare under Admin → Site settings → Countries.
- **Railway watch paths**: add `/apps/web/**`, `/packages/ui/**` and `/docs/public/**` to the
  server service (Settings → Source → Watch paths; the CLI can't set them) so a web-only or
  docs-only change still rebuilds the server that serves the crawlable pages and `/docs`. Until
  then, such a change is skipped and needs `railway up` from a clean export of main.

- **Courses (PRD 99, part B2 live since 2026-12-02)**: certificates are off on the sample course
  in production; turn them on in Admin → Courses → the course → Details if you want them. The
  lesson clips have captions but no voice: adding narration needs a text-to-speech service we're
  licensed to ship (say which, and it goes in the recorder), then `pnpm demos:record` and
  `pnpm demos:publish` for the 11 `course-*` clips.
- **The newsletter's first issue on the demo site (PRD 106, part B, live since 2026-12-04)**:
  production's newsletter has one draft, "Hello World", written by an admin on 2026-12-02, so
  the site patch never adds the template's first issue there (it stays out of a newsletter an
  admin has used) and `/newsletter` shows no issues. Either publish an issue of your own in Admin
  → Newsletter, or say so and the template's issue gets added anyway.
- **The Fit for Business bundle (PRD 93, part D)**: publish the draft bundle in Admin → Store so
  the store's bundle shows on the site.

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
- [x] PRD 22 — Experiments (pushed 2026-11-28; Split test arms in Layers live 2026-11-29, 202f2c0)
- [x] PRD 23 — Nestable layout primitives in the site editor
- [x] PRD 24 — Public changelog page and "what's new" marker
- [x] PRD 25 — Experiment templates: one-click tests for the hero headline, the primary call to
  action and the pricing layout, plus a sample-size estimate on the create dialog
- [x] PRD 26 — Experiments dashboard (pushed 2026-11-28), and a daily email to admins about tests
  that need a decision (live 2026-11-29, 9d0d139, migration 0020; sends once Loops is set, see
  Needs you)
- [x] PRD 27 — Affiliate program, fleshed out: dashboards over time, campaign tags, link builder,
  per-affiliate rates, fraud flags, emails, an editable program page
- [x] PRD 28 — Handbook for builders and their agents at Admin → Docs, with the agent tools page
  and handbook tools
- [x] PRD 29 — Agent tools over WebMCP and an MCP endpoint, hosted by the backend
- [x] PRD 30 — Affiliate groups with their own rates and joining rules, invites, short links
  and deep links, for parity with Dub Partners (pushed 2026-11-28, 3385337; checked live 2026-11-29)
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

### Wave: present online (the content roadmap, `docs/content-roadmap-checklist.md`)

Lanes run side by side. Shared append-only registries (changelog, `reservedPaths`,
`siteBlockNames`, `features/site/registry.ts`, `analyticsEvents`, audit rules) resolve on rebase.

| Lane | Rows | Owns | Ports (web/api) | Dev/test DBs | Migration |
| --- | --- | --- | --- | --- | --- |
| A | PRD 33 | `deploy/`, `apps/web/src/main.tsx`, `entry-server.tsx`, router factory, `modules/seo`, `features/site/page.tsx`, `queries.ts` | 4700/4701 | `starter_seo_*` | 0017 |
| B | PRD 34 | `modules/answers`, `features/answers`, answers admin, `AnswerCards` block | 4500/4501 | `starter_ans_*` | 0015 |
| C | PRD 35 | `modules/audience`, `features/audience`, signup/download/contact blocks | 4600/4601 | `starter_aud_*` | 0016 |
| D | PRD 36 | `features/tools`, `BookCall` block | 4800/4801 | `starter_tool_*` | none |
| E | PRD 37 | comparison and case study blocks, presets and template pages, the publish check for case study permission | 4900/4901 | `starter_cmp_*` | 0018 if needed |
| F | PRD 38 | first touch capture and copy, `modules/analytics` content report, funnels, stale pages | 5100/5101 | `starter_meas_*` | 0018 |

- [x] PRD 33 — A site crawlers and assistants can read: server-rendered HTML, true 404s, head
  tags and JSON-LD, robots, sitemap, llms.txt, site settings, slug redirects, share images
  (live 2026-11-28: part A f692b9a, share cards da6df6b, site settings and redirects 55f7009)
- [x] PRD 34 — Answers library: answer pages, library with search, topics, authors, RSS, admin
  editor with live preview (live 2026-11-29, 7e9ae9f)
- [x] PRD 35 — Audience: email signups with double opt-in, contact enquiries, gated downloads,
  Admin → Audience (live 2026-11-29, e8051d6; emails need the Loops template ids, see Needs you)
- [x] PRD 36 — Free tools (sample-size and revenue calculators) and a booking block (live
  2026-11-28, 0a9a5ac)
- [x] PRD 37 — Comparison pages and case studies (live 2026-11-29, 1a581fa)
- [x] PRD 38 — Measuring content: first touch, content report, funnels, stale pages (live
  2026-11-29, bf70554, migration 0018)

### Wave: finish the content roadmap (gaps left after PRDs 33–38)

Read from `docs/content-roadmap-checklist.md` on 2026-11-29. Built by the lead, one at a time.

- [x] PRD 41 — Content loose ends: 301s for answer, topic and author slugs, changelog RSS, falling
  traffic in the stale flag, a next step on every answer, handbook recipes (Search Console DNS,
  assistant mentions, checklist to Admin map) (live 2026-11-29, 3d36b17, migration 0019)
- [x] PRD 39 — Long-form writing: an Article block with Markdown in the page editor (live 2026-11-29,
  1657c38, no migration)
- [x] PRD 40 — Public product docs at `/docs` on the site, from `docs/public/`; the API reference
  moved to `/docs/api` (live 2026-11-29, 95f5a96 + fixes e975c49 and 3405a54, no migration)
- [x] PRD 42 — Follow-up sequence: a Loops event on confirm with the source, "Email me this" on
  tools (live 2026-11-29, f465a56, no migration; emails send once Loops is set, see Needs you)

### Wave: run the product without watching it (planned 2026-11-29)

- [x] PRD 43 — Scheduled start and stop for experiments (live 2026-11-29, b37ccb9, migration 0021)
- [x] PRD 44 — Experiment results by device and referrer (live 2026-11-29, fbfe80e, migration 0022)
- [x] PRD 45 — Affiliate coupon codes (live 2026-11-29, 73bf7ac, migration 0023)
- [x] PRD 46 — Personal access tokens for the MCP endpoint (Better Auth API keys) (live
  2026-11-29, c964ea5, migration 0024)

### Wave: tell the buyer what's left, and tell admins when it matters (planned 2026-11-29)

Built by the lead, one at a time, in this order.

- [x] PRD 47 — Setup checklist in the admin panel (live 2026-11-29, d27ed62, no migration)
- [x] PRD 48 — Alerts to Slack when something needs an admin (live 2026-11-29, e134fb5, migration
  0025)
- [x] PRD 49 — Show a variant to a segment without testing (live 2026-11-29, ac5440d, migration
  0026; device and source only)
- [x] PRD 50 — Hydrate the server-rendered site instead of replacing it (live 2026-11-29, 9294cc3,
  no migration; held pages still replaced)

### Wave: meet the 2026 bar (planned 2026-11-29, from the MARKET.md refresh)

Built by the lead, one at a time, in this order. Migrations from 0027.

- [x] PRD 51 — Agents propose, admins approve (live 2026-11-29, 84ceea6, PR #32, migration 0027)
- [x] PRD 52 — Write test variants with AI in the editor (live 2026-11-29, e4853d1, PR #33; moves to agent tools in PRD 57)
- [x] PRD 53 — Bandits that reward revenue, per audience (live 2026-11-29, 411744f, PR #34, migration 0028)
- [x] PRD 54 — Localised site pages, translated by connected agents (live 2026-11-29, 3d34795, PR #35, migration 0029)
- [x] PRD 57 — Agents write the variants: no model key anywhere; agents read sections and propose
  split tests through MCP tools (live 2026-11-29, e95bac7, PR #36, no migration)
- [x] PRD 55 — Integration and use-case pages (live 2026-11-29, 6c3b8b6, PR #37, no migration; content patch applied)
- [x] PRD 56 — A self-serve product tour (live 2026-11-29, b837096, PR #39, no migration; sample data seeded in production)

### Wave: agents run the whole site (planned 2026-11-29)

Every AI feature is the buyer's own agent over MCP, with admins approving (DECISIONS, 2026-11-29).
Built in this order; migrations from 0030.

- [x] PRD 58 — Agents propose page edits, reviewed as a diff in the editor (live 2026-11-29, a74f2a9, PR #38, migration 0030)
- [x] PRD 59 — Agents draft answers and articles (live 2026-11-29, 3a21b06, PR #40; migration 0031)
- [x] PRD 60 — Translate answers, docs and comparisons (live 2026-11-29, b5746cc, PR #43, migration 0034)
- [x] PRD 61 — Country targeting for variants and bandits (live 2026-11-29, d201623, PR #41, migration 0032)
- [x] PRD 62 — Refunds take revenue back out of tests (live 2026-11-29, 5894028, PR #42, migration 0033)

### Wave: sell to teams, switch in an afternoon (planned 2026-11-29)

Table stakes for B2B buyers, the agent growth loop, and an easy way in. Migrations from 0035.
Lanes: 63 waits for 62 (both billing); 65 and 66 are independent of billing and each other; 64
touches auth only; 67 touches a new integrations module.

- [x] PRD 63 — Per-seat billing (live 2026-11-29, fbcc921, PR #47, migration 0036_seat-billing; site plan prices follow billing since 8700aa3, PR #50)
- [x] PRD 64 — Single sign-on for teams (live 2026-11-29, ecb11d1, PR #46, migration 0035_sso)
- [x] PRD 65 — Agents suggest the next test (live 2026-11-29, 6f33024, PR #45, no migration)
- [x] PRD 66 — Agents import your existing marketing site (live 2026-11-29, 3ccb63e, PR #48, migration 0037_import-site)
- [x] PRD 67 — Outbound webhooks (live 756dff0, PR #52, migrations 0039 + 0040; verified 2026-11-29)

### Wave: Framer parity, and better (planned 2026-11-29, user's brief)

The user, 2026-11-29: feature parity with Framer, form builders with webhooks, and a smooth UX for
everything (`docs/MARKET.md`, Framer parity). Lanes run side by side; shared registries (changelog,
`siteBlockNames`, `features/site/registry.ts`, editor Insert tab, admin nav, `analyticsEvents`,
audit rules, agent tools) resolve on rebase. Migrations are regenerated at merge.

| Lane | Rows | Owns | Ports (web/api) | Dev/test DBs | Migration |
| --- | --- | --- | --- | --- | --- |
| A | 73 → 74 | `modules/forms`, `features/forms`, Form block, `contracts/forms.ts` | 5800/5801 | `starter_form_*` | 0043 |
| B | 75 | `modules/media`, `features/media`, image field upload, Image primitive srcset | 6400/6401 | `starter_media_*` | 0044 |
| D | 77 → 78 | `editor/*` shortcuts and selection, site styles, components | later | later | later |
| E | 79 | primitives states, overlays, embeds, `kit/motion` | later | later | none |
| F | 80 → 81 → 82 | `modules/seo`, pages panel, site settings, versions, automations | later | later | later |

- [x] PRD 73 — Form builder, submissions inbox and form results, with bulk actions and add/edit by hand (live 9298fdd, PR #56, migration 0043; verified 2026-11-29)
- [x] PRD 74 — Form destinations: per-form webhooks, email, Slack, auto-replies, audience sync, agent tools (live f20b28d, PR #59, migration 0045; verified 2026-11-30)
- [x] PRD 75 — Media library and uploads: part A live 3ce74b3 (PR #57, migration 0044, Railway Bucket `media`; verified 2026-11-30); part B (a private file field for forms) live f95d8b4 (PR #62, migration 0048, verified 2026-11-30); polish live c0f4b5e1 (PR #180, no migration, verified 2026-12-03: Markdown library images get srcset and sizes, SVG/MP4 metadata stripped, the startup sweep removed 9 replaced files and all 40 media files on /, /pricing and /features still load). Known limits (PDF/WebM metadata, glossary and newsletter Markdown without a manifest) are in the PRD's notes
- [x] PRD 77 (part A LIVE 2026-12-01 78c5ab7: copy/paste across pages and sites, multi-select, group/ungroup, zoom menu and shortcuts, quick actions palette; part B LIVE 2026-12-02 6bbe99d (#121, migration 0072_site-styles; no site patch): the editor's Styles tab for colours, text, links and Google or uploaded fonts, published together, with per-breakpoint section layout: site styles, fonts, per-breakpoint section props) — Site styles (colours, text styles, fonts) and editor speed (copy/paste, multi-select, zoom, shortcuts)
- [x] PRD 78 (part B1 LIVE 2026-12-03 8a7a9fbb (#194, no migration, no template point): a component's Hover and Pressed play on the whole instance, Swap component with Undo, and the usage view listing every page and instance; part B2 LIVE 2026-12-04 a9c00b65 (#197, no migration, no template point): components inside components from Insert → Components or a paste, cycles and chains deeper than five refused (Insert and Swap leave them out and say why), Where it's used lists the components that hold one, and Publish asks about nested components; part B3 LIVE 2026-12-04 c633bf73 (#200, no migration, template point 55): the Let's talk and Page hero samples, and the template's pages holding them where their plain sections match; site patch applied (2 samples added, 89 pages replaced, 113 up to date after); part A LIVE 2026-12-03 c4703399 (#157, migration 0092_components, template point 41 adds `/features/components`): components from any layer, variants with drafts, props and overrides, a component Publish that updates every live page, detach, copy and paste across pages, history and presence, agent tools, plain HTML for visitors, and instances named and drawn in Admin → Design; four review rounds, all fixed. clip published 2026-12-03; part A2 LIVE 2026-12-03 9ea5539b (#166, no migration, template point 45 replaces /about and adds the published sample Feature card and Stat card): the about page's cards are built from them; Install site template, site reset and the demo stage add them and keep a person's changes; the read-only demo finds them in Insert → Components and reads an admin's notes on them as hidden (PRD 114). Checked in production: site patch applied (91 up to date after), the demo viewer lists both published, /about's figures count up to 20%, 14, 12) — Reusable components with variants: components, instances, props and overrides, variants with drafts, a component Publish, server rendering, agent tools, and the variant contract PRD 109 builds on; part B adds Hover and Pressed states, nesting and swap (after 77)
- [x] (live 2026-11-30) PRD 79 — Interactions, overlays with triggers, slideshows, embeds (part A: embeds, tabs, accordion, slideshow and lightbox live 0ee4b80, PR #70; part B: hover and pressed states, scroll effects live ab5a34c, PR #71; part C: overlays with triggers and frequency caps live aefc2bb, PR #78; no migrations; all verified in production 2026-11-30)
- [x] PRD 80 — Site settings parity: custom code, redirects, passwords, cookie consent, headers, site search (part A live 14386b7, PR #60, migration 0046, verified 2026-11-30; part B live 2911f7d, PR #61, migration 0047, verified 2026-11-30; part C live 0dcb75a, PR #63, migration 0049, verified 2026-11-30; part D live 1546bb8, PR #64, migration 0050, verified 2026-11-30; part E live 44fe883, PR #65, migration 0051, verified 2026-11-30; part F live b6f8896, PR #66, migration 0052, verified 2026-11-30; part G live 1788d2a, PR #67, no migration, verified 2026-11-30 (search follow-up 2895320, PR #68; address lock 298d116, PR #69); part H live 36bdfbd, PR #72, migration 0053, verified 2026-11-30)
- [x] PRD 81 — Versions, preview links and scheduled publishing (part A: versions, restore and retention LIVE f359f5c (PR #76, migration 0055, verified 2026-11-30: the versions endpoint answers and Admin → Pages shows History, "Kept from the next publish on"; the first version is stored at the next publish; open: live-data blocks show today's data in both previews, Reload/accepting an agent edit skip the legacy-props upgrade (pre-existing)); part B: preview links and scheduled publish/unpublish LIVE 59ac208 (PR #88, migration 0058, verified 2026-11-30 as the demo viewer: /preview/* answers private, no-store, noindex and no-referrer, an unknown token shows the friendly screen and the API 404s, viewers read links and schedules (200) and are refused writes (403); production had no /preview pages or redirects; open: a banned admin's links still list as live, translations and an agent tool for either))
- [x] PRD 82 — Automations: weekly report, publish notes, site audit (part A: Admin → Automations, weekly report, publish notification, run log LIVE 85dc4d4 (PR #86, migration 0056, verified 2026-11-30: the page and this week's numbers load for the demo viewer (25 visitors, 3 sign-ups, top pages), changes and tests answer 403 for viewers); open: revenue starts at zero, no retries, the Loops notice template needs `subject` and `body`; part B: the site audit and stale-content nudge LIVE 1a3d9a2 (PR #93, migration 0061_site-audit), verified 2026-11-30 as the demo viewer: Admin → Automations lists Site audit with its schedule, pages-to-refresh span, channels and findings panel; `site-audit/latest` answers 200 (no audit has run in production yet), Run now answers 403 for the viewer and 401 signed out)
- [~] PRD 83 (part B building since 2026-12-07, builder agent, branch `autopilot/83-content-editor`, dbs `starter_ce_*`, ports 4378/4379, migration 0145 reserved) — Comments, presence and a content-editor role (part A: pinned comments, threads, @mentions, presence and a soft lock in the page editor; LIVE d7399fd (PR #91, migration 0060_page-comments), verified 2026-11-30 as the demo viewer: Pricing's comments, the people list and presence answer 200, a viewer's comment and heartbeat are 403, and the editor's Comment tool opens the Comments panel with the viewer's read-only copy; polish LIVE 6bed502 (PR #92, no migration, verified 2026-11-30: pins keep clear of the toolbar and canvas edges, Back/Forward follow `?comment=`); part B: the content-editor role)
- [x] (live 2026-11-30) PRD 84 — Step through a page's experiments and their variants on the live site, with the changed blocks highlighted (user ask 2026-11-30; live 5ff04b9 (PR #79) and fc3210f (PR #80, marks CSS in the site stylesheet); verified 2026-11-30 as the demo viewer: on-page list answers 200 `{experiments: []}` with `private, no-store`, 401 signed out, the bar's code loads only for admins and visitors' pages link no extra stylesheet; production has no tests yet, so the bar itself hasn't been seen with live data)
- [x] (live 2026-11-30, b4f68ab, PR #77, no migration; sample data applied in production) PRD 85 — The demo account gets a demo organisation and is already an active affiliate with sample referrals, commissions and payouts (user ask 2026-11-30; with PRD 84, ahead of 81B)
- [x] PRD 86 — A proper commissions table: filters, sorting, totals, a drawer and actions on every row, all in the URL (user ask 2026-11-30; LIVE 7605404 (PR #90, migration 0059 `affiliate_commissions_earned_idx`), verified 2026-11-30 as the demo viewer: 30 commissions with totals pending 9 / US$94.20, approved 8 / US$88.40, paid 12 / US$125.60, reversed 1, summing to US$308.20; the Approved filter, amount sort, search, date range and a bad date (400) answer right; the CSV export returns the 12 paid rows; the drawer opens from `?selected=`; the viewer's row menu has no Record the payout)
- [x] PRD 87 — Forms built like pages: designed Thank you, Error and Closed screens (part A), then the form itself in the page editor with any block between fields (part B) (user ask 2026-11-30, jumps the queue; part A LIVE 2026-11-30 (#94, migration 0062; server and web deployed 15:16Z, Screens switcher and results checked in production); part B LIVE 2026-11-30 (#96, migration 0064; server and web deployed 17:56Z, Build canvas with Layers checked in production as the demo viewer))
- [x] PRD 88 — Overlays designed where you see them: a gallery of real previews and the overlay over a real page in the editor, with its frame, kind, backdrop, entrance and form designed in place (part A); triggers, a rule builder for who sees it, priority, quiet time and a "Would it show?" checker (part B); results, pause, teasers, translations and agent tools (part C) (user ask 2026-11-30, jumps the queue; part A LIVE 2026-11-30 (#97, no migration; server and web deployed 18:36Z, the starter gallery checked in production as the demo viewer); part B LIVE 2026-11-30 (#102, migration 0065; server and web deployed 22:50Z, the list's rules, `/api/site/visitor` and the published overlay checked in production, the demo's three draft sample overlays seeded); part C LIVE 2026-12-01 (#107, e6d13f5, no migration; server and web deployed 09:13Z, the overlay cards, a results page matching Analytics, the new settings in the public API and the agent tools checked in production))
- [x] PRD 90 — Organisation settings for the one you're in: `/organisation` with General, Members, Billing, SSO and Audit tabs for the active organisation; create and switch only from the sidebar switcher; invitations to you in the switcher and on the dashboard; a Members tab built around inviting (many emails, seats, pending invites); old links redirect (user ask 2026-11-30; LIVE 2026-11-30 (#98, no migration; web and server deployed 19:19Z, checked as the demo viewer: General, Members, Billing and Audit log tabs, an old `/organisations?organisationId=` link redirects to "You're not in that organisation", `/organisation/billing` is a noindex app shell and robots disallows `/organisation`))
- [x] PRD 91 (part B now runs as PRD 104 part A, 2026-12-01) — The marketing site sells every feature, with a video on every page: one feature catalogue in contracts (home bands, `/features`, `/demos` and docs read it; tests fail on a feature without docs or a clip recipe), a new hero, `/features` rebuilt, copy for every live feature, clip slots on every page about a feature, filled once PRD 89 part B publishes the clips; production pages change only by the dry-run-first patch that never overwrites an edited page (user ask 2026-11-30: "If it has a page, it needs a video"; part A LIVE 2026-11-30 (#100, no migration; server and web deployed 22:15Z; production site patch applied: 34 pages replaced, the three pages a person had edited (home, pricing, integrations/slack) then replaced with `--replace` at the user's word ("we can ditch my changes completely", #101); /features checked in production); part B after 89B)
- [x] PRD 92 — Coming soon and maintenance mode: one Site status switch (Live, Coming soon, Maintenance) with two editor-designed system pages, a waitlist signup, 503 and Retry-After in maintenance, the real site for signed-in admins and whole-site preview links, an optional launch time, an admin bar while the site isn't live, agent tools and the production patch (user ask 2026-11-30; before PRD 89's clips so its clip is recorded too; LIVE 2026-12-01 fa64ec4 (PR #104, migration 0066_site-status; server and web deployed 07:38Z; site patch applied: Coming soon and Back soon added, /features and /customers/this-site replaced, home and pricing replaced with --replace; a rerun finds 43 up to date; verified: `/api/site/status` live, `/pricing` 200 with no X-Robots-Tag, `/healthz` ok, the system pages 404 publicly while live, Admin → Site settings → Site status says the site is live, Admin → Pages lists both pages))
- [x] PRD 93 (part B LIVE 2026-12-01 17e90bf (#117, migration 0071_store-checkout): cart, cart drawer, Buy now, Stripe's embedded checkout, orders and refunds; with no Stripe keys in production checkout is off, Add to cart hidden and the checkout route answers a polite 503; part C LIVE 2026-12-02 fe30423 (#127, migration 0079_store-orders; site patch refreshed /, /features and /pricing): Admin → Store → Orders with fulfil, cancel, refunds and notes, shipped, refunded and download-link emails, digital downloads, Account → Orders, the store funnel in Admin → Analytics, store agent tools and demo orders; part D LIVE as D1 (#137) and D2 (#155), recorded below; part A LIVE 154565c (PR #111, migration 0067_store), verified 2026-12-01: /shop renders its empty state, the store APIs answer 200, an unknown product 404s, Admin → Store loads for the demo viewer, and the site patch added store/product and store/category and refreshed home and customers/this-site (45 up to date); part B (cart and checkout) next in the store lane, after PRD 94 part A) — A store on the site, in Shopify's shape: products with options, variants and stock, categories, Product card, grid and details blocks, editor-designed product and category pages, a server-side cart with a drawer, Stripe Embedded Checkout inline on `/checkout` (the webhook the only writer of order payment), orders with fulfil and refund, emails, events, a store funnel, agent tools and a demo store; parts A (catalogue and pages), B (cart and checkout), C (orders and growth) (user ask 2026-11-30: "ecommerce with same shape as shopify (cart, inline stripe checkout etc), ecommerce cards, categories, pages"; after PRD 92 and before PRD 89's clips, so its clips are recorded too; checkout needs the Stripe keys in Needs you to work in production)
- [x] PRD 94 (part C LIVE 2026-12-03 5045ee49 (#183, migration 0103_store-page-unlock; no site patch): sell a page on its own as a store product, locks that open with any store purchase or a chosen product, guest orders counted for a verified address; follow-ups listed under UX below; part A LIVE 2026-12-01 082c39d (#114, migration 0068_page-access): page, folder and section locks, the Paywall overlay kind with four starters, Viewing as, server sealing, checkout from the paywall and unlock on return; part B LIVE 2026-12-02 9b37ee67 (#133, migration 0083_paywall-meter; no site patch): free reads per month, Free with your email with per-browser links, early access, locks on answers, an Admin → Paywalls overview, soft abuse caps (needs you: `LOOPS_PAYWALL_LINK_TEMPLATE_ID` for the browser-link email); part C done) — Members-only content: lock a page, a folder, a section or a coded component to a plan, and show a paywall designed like an overlay, with checkout from the paywall, unlock on return, no leaks to HTML, search or crawlers, results and A/B tests (part A); metering and lead-ins (part B); "bought this product" and pay-per-page (part C, after PRD 93 part B) (user ask 2026-12-01; the user chose it before PRD 93 parts B and C)
- [x] PRD 95 (part A LIVE 2026-12-01 91a7706 (#118, no migration, no site patch): the starter library of 49 overlays in New overlay, with filters by goal, kind and page; part B1 LIVE 2026-12-03 c034d80d (#189, migration 0107_audience-properties, no site patch): said versus tracked attribution, answers into audience properties, "has answered" rules; open: no overlay rule reads a property yet; part B2 LIVE 2026-12-04 41a14231 (#198, no migration, template point 54): a social proof block with real counts, a What's new corner from the changelog, a "Which plan is right for you?" quiz; site patch applied (2 pages); open: a link to a growth overlay opens it even when its facts are stale or empty; part C LIVE 2026-12-04 7636c64d (#202, migration 0114_stock-alerts, template point 56): store starters for free delivery over an amount, back in stock, a cart reminder and a first-order code; site patch applied (2 pages); back in stock emails wait for the email settings (Needs you); open: the cart reminder reads this browser's cart only, back in stock is per product) — A big library of marketing overlays: 32+ starters grouped by goal (NPS, how did you hear about us, CSAT, page helpful, exit survey, PMF, content upgrade, waitlist, countdown offers, announcements, refer a friend…), gallery search and filters, rating styles, "Other" with a box, a Countdown block, and real scores (NPS, CSAT, PMF) in results (part A); said-versus-tracked attribution, answers into audience properties, "has answered" rules, honest social proof, a plan quiz (part B); store starters (part C, after PRD 93 part B) (user ask 2026-12-01; part A starts after PRD 94 part A merges, since both add to the overlay gallery)
- [x] PRD 96 (part A LIVE 2026-12-01 03ab415 (#115, migration 0069_glossary): term pages, the A–Z index with search and topics, first-mention term links with a definition card, the Glossary block and Term link, agent tools, 20 template terms (site patch applied in production: 20 terms added, 6 template pages refreshed); part B LIVE 2026-12-03 4107b665 (#163, migration 0096_glossary-translations, template point 44): term translations at `/<code>/glossary/<slug>` with a Languages panel and full-window editor, CSV/Framer/Webflow import with a row-by-row preview and CSV export, the Term of the day block, and an embeddable definition card at `/api/embed/glossary/<slug>` (the one frameable address); site patch applied in production (4 template pages refreshed, `/store/product` left alone for its unpublished changes); open: the PRD's part B Known gaps, chiefly translated page labels and the blocks and embed reading the default language only) — A glossary that defines your terms everywhere they appear: term pages at `/glossary/<slug>` with a quotable short definition, Also known as and `DefinedTerm` JSON-LD, an A–Z index with search, every mention across answers, docs and site pages linked to its definition (server-rendered, first mention only, with a hover/tap definition card), a Glossary block and Term link, agent tools including `find_missing_terms`, 20 template terms, and an SEO group in the admin sidebar holding Answers and Glossary (part A); translations, CSV/Framer/Webflow import, Term of the day and an embeddable card (part B) (user ask 2026-12-01; part A takes the next free builder slot, since it touches neither overlays nor the store and PRD 95 part A waits on PRD 94 part A)
- [x] PRD 97 (part A LIVE 2026-12-01 622f503 (#119, no migration; site patch updated 3 guide pages); part B LIVE 2026-12-02 10d86162 (#145, migration 0089_short-text-formats, no site patch)) — Write formatted text the way it will look, stored as Markdown: a TipTap editor with Markdown shortcuts, toolbars, a slash menu, clean pasting from Google Docs/Notion/Word, link search across the site, media library images and a Markdown switch, in Answers (and translations), the Article block, product and category descriptions and glossary explanations; part B: in-place Article editing on the canvas, inline formatting in Text blocks, short fields, video, writing checks
- [~] (needs you: the yes to publish the book, part B) PRD 98 (part A LIVE 2026-12-01 ce03f8c (#116, no migration): 12 sample products in 5 categories led by Fit for Business, with original art, installed with the template, added by the site patch to empty stores (applied in production: 12 added, 11 on /shop, 1 draft), and Admin → Store → Remove sample products, audited; part B next: the real guide via lead-magnet-pdf) — A stocked demo store led by **Fit for Business**, a guide to growing a company and making it worth more every year: 12 sample products in four categories (guides, templates and tools, merch with Apparel and Desk) that show every store state (digital and physical, editions and variants, a sale price, sold-out and low stock, a draft), original Codex art, installed with the template, added to existing sites by the site patch only when the store is empty, and one-click Remove sample products in Admin → Store, audited (part A); the guide written for real with the lead-magnet-pdf skill, about 60 pages and a workbook, with chapter 1 given away for an email through a Free guide overlay (part B) (user ask 2026-12-01: "add demo products please (like ones that sell 'fit for business' guide that covers everything about growth and creating value"; part A takes the next free builder slot after PRDs 96A, 97A and 95A, so production's /shop stops being empty before checkout lands; part B can run alongside any code work)
- [x] PRD 89 (part B ran as PRD 104 part A; part C closed 2026-12-06 with the montage as the main video, the user's call: "Keep the montage") — A demo clip of every feature (recorded from scripts, captioned, re-recordable), one main demo video made with Remotion, a self-hosted Video block, clips on each docs page, a /demos page and the main video on the home page (user ask 2026-11-30; the last row of the run, after 87 and 88; part A LIVE 2026-11-30 (#95, migration 0063; Video block with library source, poster, captions and clip mode, docs `::video` directive, `pnpm demos:record` and `pnpm demos:publish`; server and web deployed 17:51Z, checked in production); part B (every clip and `/demos`) and part C (the main video) follow once 87, 88 and 90 are live)

### Wave: the creator platform you own (planned 2026-12-01, user's brief)

The user, 2026-12-01: "The starter becomes the platform a founder or expert uses to publish, teach,
sell and build a community. It runs on code and a Stripe account they own, and no platform takes
a cut."
- The bar is classy: it looks like the site, it's at least as good on a phone as the best course
  player and community, and it never shows fake social proof.
- Targets come from `docs/MARKET.md` (creator platforms; feeds and deliverability).
- Lanes run side by side, up to three builders. Migrations and template points are regenerated
  at merge, and ports and DBs are reserved in each claim.
- PRD 104 (a page, a menu entry and a clip for every feature) runs now, beside these lanes
  (user, 2026-12-01: "remember to pick up the video work too"). Each PRD in this wave ships its
  own catalogue entry, feature page, docs page and clip recipe. Only the main video (PRD 89C)
  stays last (closed 2026-12-06: the montage is the main video).

| Lane | Rows, in order | Owns |
| --- | --- | --- |
| Store | 93B → 103A → 93C → 93D → 103B → 103C | `modules/store`, checkout, orders, a new `modules/feeds`, consent-gated pixel and Conversions API |
| Creator | 99A → 100A → 101A → 99B → 100B → 101B → 102A → 102B → 102C → 102D → 99C (after 93D) → 100C | new `modules/courses`, `modules/newsletter`, `modules/members`, `modules/community`; the lesson page kind; the broadcast sender |
| Polish | 77B → 78, 94B/C, 95B/C, 96B, 97B, 98B | as each PRD says |
| Show | 104A → 106A → 104B (after 93B) → 106B (as features land) → each new feature's clip → 89C last (closed 2026-12-06: the montage) | the feature catalogue, `/features/<slug>`, the Features menu, home bands, `/demos`, clip recipes, the checkout preview |

- [x] PRD 104 (part A LIVE 2026-12-02 bf13afa0 (#141, no migration; site patch applied: 35 added, 15 replaced, 0 drafted): a page per feature (43 under /features/), the Features menu, every feature on the home page, /features and the footer, /demos with every clip (44 published, each feature page with its clip and VideoObject); the main video stays last as PRD 89 part C (closed 2026-12-06: the montage); part B LIVE 2026-12-02 6f628fce (#135, migration 0082_store-checkout-preview): with no Stripe keys the basket works and checkout opens as a labelled preview ("Preview: payments aren't connected yet", Pay "Preview only"), nothing created, admins see Connect Stripe, Admin → Store setting on by default; store clip published (17.3 s)) — Every feature shown:
  - Part A: `/features/<slug>` for every feature, a Features menu (desktop panel, phone
    accordion), home bands with every live feature, a strict coverage test, published clips and
    `/demos` for every live feature (PRD 89B and 91B), and the site patch.
  - Part B (after 93B): the checkout preview when Stripe isn't connected (a disabled card form,
    labelled, creating nothing), and the store clip through the basket and inline checkout.
- [~] (needs you: the call on the hero test's copy, part A2) PRD 106 (part B LIVE 2026-12-04 59c301f4 (#209, no migration, template point 60 applied: /features/members-home added; header, footer, /, /features, /demos, /pricing and the newsletter archive replaced; members' home clip published): Newsletter in the header and footer, the community on the home page, the members' home feature page; open: production's newsletter has an admin's "Hello World" draft, so the template's first issue isn't added there and /newsletter shows no issues (Needs you); part A LIVE 2026-12-03 d346b29c (#172, no migration, template point 47 applied; the site patch now reports 100 pages up to date): the template's showcases (What's new bar, launch checklist by email, Was this helpful?, Welcome back slide-in, two-step Get started, members' guide, newest products and the sample course on the home page), What's built in? and Built with marks, Try it here in place with a form sandbox, Try it on admin screens opening the read-only demo (its sessions keep no IP or device); layout fixes LIVE 81dd49f7 (#174: Built with inside a section, the What's new room while cookie consent asks, the spot bar above the cookie card below 1300px) and 07291409 (#176: the cookie banner's wrapper painted a white strip over the bottom of every page on desktop; floating roots now set their background with two classes), each checked in production at 1440/1024/390; next: part B as its rows land) — The site shows itself off: every feature running live on the marketing site:
  - Part A (after 104A merges, as both share the template pages):
    - Shop and Courses in the navigation;
    - an announcement bar, a content upgrade, a "Was this helpful?" survey and a return-visit
      nudge, with one interruption per visit at most;
    - the contact form, the "What are you building?" qualifier and the newsletter signup;
    - a real A/B test on the hero, and personalisation;
    - a members-only guide behind the paywall;
    - the store and the sample course on the home page;
    - "Built with" marks, and a "What's built in?" switch that outlines every feature on the page;
    - "Try it here" on feature pages;
    - one-click sign-in to the read-only demo for admin-side features;
    - the site patch.
  - Part B: the basket and checkout preview (with 104B), the meter (94B), and the newsletter,
    members' home, community and bundles as each ships.
- [x] PRD 103 (part A LIVE 2026-12-02 0d3f60e (#124, migration 0076_meta-feeds; site patch added /features/product-feeds, refreshed /, /features and /pricing); Meta stays off until the ids and token below are set; part C1 LIVE 2026-12-02 f21d571 (#131, no migration; site patch refreshed /, /features and /features/product-feeds): Google Merchant Center, Pinterest and TikTok feed presets from the same builder, no new keys; part B LIVE 2026-12-04 093cf433 (#210, migration 0117_ad-returns, no site patch): Meta ad spend from the Insights API beside Stripe revenue from the same traffic, return on ad spend net of refunds in Analytics → Ads, the `ad_returns` agent tool, rates from the ECB through Frankfurter; nothing imports until production has the Meta ads settings (Needs you); part C2 LIVE 2026-12-04 9a8cc3f9 (#212, migration 0119_ad-platforms, no site patch): Pinterest's Conversions API and TikTok's Events API beside Meta's (same ids as the feeds, same consent), click ids kept after a yes, a card per platform in Events, and Google feeds that send their changes through the Merchant API; each platform stays off until its settings are set (Needs you); part C done) — Product feeds and ad catalogues:
  - Part A:
    - a Meta feed with one row per variant (XML and CSV at an unguessable URL), every required
      field, `item_group_id` and UTM-tagged links;
    - validation that holds bad products back with reasons, and a health page;
    - the pixel after consent;
    - Conversions API events (ViewContent, AddToCart, InitiateCheckout, and Purchase only from
      Stripe's paid webhook) with `content_ids` equal to the feed ids and `event_id` dedup;
    - `items_batch` freshness;
    - a feed builder with rules, templates, custom labels and preview;
    - digital items out by default.
  - Part B: ad spend from Meta's Insights next to Stripe revenue (return on ad spend net of
    refunds).
  - Part C: Google Merchant Center (Merchant API), Pinterest and TikTok presets.
  - (User ask 2026-12-01; right after PRD 93 part B, ahead of the creator wave. Needs you: Meta
    dataset id, Conversions API token, catalogue id, and `ads_read` for part B.)
- [x] PRD 93 part D — Bundles: one checkout grants several products, courses or plans. (part D1 LIVE 2026-12-02 9ca3f98c (#137, migration 0084_store-bundles; site patch added the sample Fit for Business bundle as a draft): bundles of products, variants, courses and downloads, granted on Stripe's paid webhook and revoked on refund, no plan items; part D2 LIVE 2026-12-03 3594a5b6 (#155, migration 0091_store-bundle-plans, no site patch): plan items ("N months" prepaid, stacking and counted for paywalls, plan courses, newsletters and seats, or "starts the subscription" at checkout), the fair upgrade price (net of discounts and refunds, once per cart, down to a floor), revoke and cancel on full refund or lost chargeback, no subscription to a plan a prepaid term covers, commission on the plan share only)
  - A plan in a bundle either starts the subscription or grants N months.
  - "If bought separately" is always computed from real prices.
  - Grants are given only on Stripe's paid webhook, and refunds revoke them.
  - A fair upgrade price for items the buyer already owns.
  - (User ask 2026-12-01; after 93B and 93C. Spec in `docs/prds/93-store.md`.)
- [~] PRD 99 (part A LIVE 2026-12-01 1fbae15 (#120, migration 0070_courses; site patch added Course and Course list pages and the sample course, refreshed / and /customers/this-site); part B1 LIVE 2026-12-02 e199f68 (#125, migration 0077_courses-run-themselves; no site patch): timed release by date or cohort, quizzes that complete lessons, the Students tab and course emails with a one-click reminders opt-out; part B2 LIVE 2026-12-02 c2d80bd (#129, migration 0080_course-certificates; no site patch): certificates with a public page, PDF and share image, the completion funnel and revenue in the course's Analytics tab, A/B tests on the course page and the lesson clip recipes (captions only, no voice yet); part C1 LIVE 2026-12-02 165965e1 (#146, migration 0088_store-course-products; site patch added the sample course Zero to One Growth to the store at £29): a course as a store product of kind `course`, alone or in a bundle, through checkout; the paid order enrols, a full refund or lost chargeback closes it unless the buyer has it another way; affiliate commissions on course sales through billing's webhook listeners, with partial-refund clawback and the fraud checks; part C2 LIVE 2026-12-02 15b312d2 (#153, migration 0090_course-import, no site patch): course translations (drafts per language, agents through save_course_translation, published at /<language>/courses/<slug>, the player's words per language) and the Kajabi and Teachable import (dry run, then an idempotent import of a course as a draft or of students through Better Auth with no password, enrolment opening once verified, a worker past 200 rows, no emails unless invited); event replays as lessons wait for PRD 102's events) — Courses:
  - Part A:
    - modules and lessons, each lesson a page in the editor;
    - a course page with the full syllabus and the teacher, with `Course` data;
    - a classy player on desktop and phone, with resume to the second;
    - free previews, and access by free, email, plan or feature, sealed on the server;
    - the sample course Zero to One Growth for Challenger Brands, leading into Fit for Business.
  - Part B: timed release and cohorts, quizzes built with forms, certificates on every plan, the
    completion funnel with the drop-off lesson beside refunds, and course emails.
  - Part C: sold alone or in bundles, affiliates, translations, replays as lessons, and imports
    from Kajabi and Teachable.
  - (User ask 2026-12-01; part A needs no checkout.)
- [x] PRD 100 (part C1 LIVE 2026-12-04 f8d18b95 (#211, migration 0118_newsletter-imports, no site patch): posts and subscribers from Substack, beehiiv, Ghost and Kit in Admin → Newsletter → Import, checked row by row before anything is written, re-imports add only what's new; people paying on the old platform keep paying in Stripe untouched; imports of posts and subscribers from Substack, beehiiv, Ghost and Kit, dry run first; part C2 LIVE 2026-12-04 2d6aebe5 (#214, migration 0121_newsletter-reach, template point 61 applied: the archive page's Newsletter recommendations section): posts translated into the site's other languages at `/<lang>/newsletter`, up to twelve recommended newsletters with click-throughs in Grow, the first three after a signup; open: emails go in the main language only, search on a translated archive matches main-language words; part C3 LIVE 2026-12-04 404d4264 (#217, migration 0123_newsletter-paid-moves, template point 63 applied: the Substack, Ghost and WordPress comparisons replaced): imported paid subscribers linked to their existing Stripe subscriptions at their price once they sign in with that address (the webhook writes them; checkout waits while one moves), plus the agent tools' editor link; dormant in production until the Stripe keys are set (Needs you); part A LIVE 2026-12-02 fd61b55 (#122, migration 0073_newsletter; site patch added /features/newsletter and the newsletter post and archive templates, refreshed /, /features, /pricing and /customers/this-site): write once, publish at /newsletter with RSS, send to confirmed subscribers by topic, paywall break, tracking, suppressions; no sending provider in production yet, so emails go only to the test list; part B LIVE 2026-12-03 877576ba (#171, migration 0099_newsletter-grow, no template point): welcome emails (3 after confirming, 3 after a paid plan) in Admin → Newsletter → Grow, referrals with milestone rewards and a subscriber's Refer a friend page, subject line tests, revenue per post in Analytics → Newsletter, a Sent by a friend overlay starter; demo login sees counts only and promotion codes hidden; welcome emails wait on a sending provider like everything else; open: part C (switch to it), no top-referrers list, refunds not netted, visit records not pruned) — Newsletter:
  - Part A:
    - posts in the rich text editor with an archive, RSS and SEO;
    - sending through Resend (or SES) from a `news.` subdomain, blocked until SPF, DKIM and DMARC
      pass;
    - one-click unsubscribe, suppression and warm-up;
    - paid posts behind a paywall break, with a paid subscription as a plan;
    - honest opens, and clicks traced to revenue.
  - Part B: welcome sequences, referrals with milestones, subject tests.
  - Part C: imports from Substack (reattaching Stripe subscriptions), beehiiv, Ghost and Kit;
    translations; recommendations.
  - (User ask 2026-12-01. Needs you: the sender's key and the `news.` DNS records.)
- [x] PRD 101 (part B LIVE 2026-12-03 7a8736ab (#195, migration 0110_comments, template points 51 (`/pricing` in GBP) and 52 (`/integrations/slack`) applied): comments on lessons and posts with replies, hearts, pins, edits and reports, Admin → Comments (queue with keys, All, Settings), reply and comment emails, shared community mutes, agent tools, demo login masked; part A1 LIVE 2026-12-02 f6d58abb (#139, migration 0086_members-home; site patch added the members' home page at `account/members-home`, template point 39): `/home` in the site's look with Continue, Courses, Downloads, Membership, Orders and Email, and members land there after sign-in once its page is published, staff always in the app; part A2 LIVE 2026-12-03 49a446c8 (#170, migration 0098_member-profiles, template point 46 applied: added `account/member-profile`, replaced unedited `/`, `/customers/this-site` and members' home): a Profile section on members' home (photo, name, handle, bio, location, links, who sees it), `/members/<handle>` pages never indexed, admin change/take photo off/reset in Admin → Users, demo login sees real members masked; open: page comment threads don't show profiles, a deleted account's photo stays in media, mentions and reactions still use account names, a thread shows its first 200 top-level comments, comments write `community_mutes` directly, comment paging in SQL and indexes on (created_at, id) and (reporter_id, created_at)) — Members' home:
  - Part A: `/home` in the site's look (Continue, courses, downloads, membership with plain
    cancel, orders, email) and member profiles.
  - Part B: comments on lessons and posts, with held first comments, reports, Admin → Comments
    and reply emails.
  - (User ask 2026-12-01; after 99A.)
- [x] PRD 102 (part E LIVE 2026-12-04 87e90fcd (#219, migration 0124_community-event-series, template point 64 applied: `/features/events` added, 7 pages replaced, weekly office hours and a past live lesson added as sample events): events that repeat weekly or monthly with one-off changes, an events page, the events clip (published 2026-12-04); part D LIVE 2026-12-04 2dc9c3f0 (#215, migration 0122_community-push, template point 62 applied: the Kajabi and Circle comparisons replaced): the PWA, the phone tab bar, offline and web push (VAPID keys set on the server service 2026-12-04; push on); the home-screen label fix LIVE df42677a (#216); part C LIVE 2026-12-04 c0eacdbe (#207, migration 0116_community-levels, template point 59 applied: the Skool, Circle and Kajabi comparisons replaced): points for posts, replies, reactions, answers, finished courses and events, nine owner-named levels that can open spaces and courses, a member directory and a 7-day/30-day/all-time leaderboard, Admin → Community → Levels with corrections and flagged rings; open: points are counted per request with no cache past hundreds of members, no agent tools for levels; part B LIVE 2026-12-04 0489ae97 (#204, migration 0115_community-events, template point 57): events with going, maybe and can't go, a waitlist, reminders by email and in the bell, calendar files and a signed feed, replays as course lessons; site patch applied (3 pages); event emails wait for the email settings (Needs you); open: moving an event to another space keeps its answers, no sample events; part A2 LIVE 2026-12-03 1b4443ef (#186, migration 0105_community-run; site patch template point 49 added `/features/community` and refreshed /, /features, /demos and /pricing): the digest and mention, reply and new-post emails with signed one-click unsubscribe, per-space email settings, reports with escalation, the moderation queue, held first posts, slow mode, mutes and bans, drafts, community agent tools, Analytics → Community; community clip published 2026-12-03 with a marked answer, a report and a held post; open: emails wait for PRD 100's provider keys; part A1 LIVE 2026-12-02 b5f4bc46 (#143, migration 0087_community; site patch added the community page at `community/home`, template point 40): spaces, posts, threads, reactions, mentions with the in-app bell, unread, search, edit history and soft delete, moderators, Admin → Community, `/community` in the site's look; A1 follow-up LIVE 2026-12-02 606f74a1 (#149, no migration; site patch added the sample spaces Announcements, Introductions and Questions with a pinned welcome post and two starter threads by the first admin); the fix for the community search icon overlapping its text LIVE 2026-12-02 c86f0a4d (#150)) — Community:
  - Part A: spaces, posts, threads, reactions, per-space notifications, the digest, moderation
    roles.
  - Part B: events with a calendar, RSVP, reminders, and replays that become lessons.
  - Part C: the member directory, and levels that reward help (answers, courses, events), with
    unlocks and a leaderboard.
  - Part D: the installable web app with offline and web push.
  - (User ask 2026-12-01; after 101.)
- [x] Reposition the site: folded into PRD 115 part A (user 2026-12-03, "do it all"), LIVE 2026-12-03 4c342a7e. The home hero
  reads "The platform you own, down to the code." (see `docs/DECISIONS.md`); the original plan:
  "The creator platform you own." once PRDs 99A, 100A, 101A and 102A are live.
  - The subline: "Your site, newsletter, store, courses and community in one codebase, with
    growth tools that measure every step to revenue."
  - "Everything you'd stitch together from Framer, Substack, Kajabi and Skool." goes only on the
    comparison pages.
  - (User call 2026-12-01; recorded in `docs/DECISIONS.md`.)
- [~] (needs you: approval to name more competitors, part B) PRD 115 (part A LIVE 2026-12-03 4c342a7e (#181, template point 48 applied in production: 11 pages added, home, footer and /customers/this-site replaced); part B open: more platforms and "alternatives to" pages; known gap: a page an older patch run held back without recording it can still read as deleted) — The starter versus the platforms people use today: a page per platform (Kajabi, Skool, Substack, Webflow, Framer, Shopify, WordPress, Circle, Ghost, Lovable) and a `/compare` hub, built from one typed list of competitors with four new blocks (VersusHero, OwnVsRent, CostCurve with a revenue slider, AgentSession), honest rows and dated sources. Part B adds more platforms and "alternatives to" pages. (User ask 2026-12-03.)
- [x] PRD 116 (part A LIVE 2026-12-03 fbe8fa53 (#196, migration 0111_account-mail-dns, template point 53 applied): account email and the newsletter through one provider, 15 React Email templates in `packages/emails`, Loops and its 17 settings removed, hooks' `email.send` takes a template name; sends once the Resend settings are set (needs you: Resend); part B LIVE 2026-12-04 412139c3 (#199, migration 0112_email-templates, no template point): Admin → Emails with an email editor per kind, variable chips, a live preview with Gmail's clip warning, a test send, History, Reset to default, audited saves and read-only for viewers; follow-up LIVE 2026-12-04 16167517 (#205, no migration, no template point): setup hints name the chosen provider's settings (Resend or SES), and the unused `_kind` argument is gone) — One email sender: Resend with React Email components in `packages/emails`, Loops removed, SES the fallback (part A); designing emails in Admin → Email → Templates (part B) (user's call 2026-12-03, research #193)

### Wave: code first (planned 2026-12-01, user's brief)

The user, 2026-12-01: "We're aiming for the all-in-one starter for anyone that wants to launch a
business of some type (but also remember its code first, too, so we should also include things like
hooks for our own code that gets registered and run like onSignUp". Runs beside the creator wave;
PRD 105 part A touches auth's sign-up hook, billing's listeners and a new `apps/server/src/app/`
folder, so it stays out of the editor, store and newsletter lanes.

- [x] PRD 105 (part A LIVE 2026-12-02 ffc04c6 (#123, migrations 0074_hooks and 0075_hooks-payment-first-backfill; site patch added /features/hooks, refreshed /, /features and /pricing): the event catalogue, the outbox and worker, `defineApp({ hooks, guards })` with switched-off examples, Admin → Developers, `pnpm hooks:fire`, the test helper and read-only agent tools; part B1 LIVE 2026-12-02 db6be44 (#126, migration 0078_app-jobs; site patch refreshed /, /features and /features/hooks): scheduled jobs with a lease and run log, the buyer's own `/api/app` routes with the admin step-up and audit, and replay with limits; part B2 LIVE 2026-12-02 424ac44 (#130, migration 0081_deliveries-on-outbox; site patch refreshed /features and /features/hooks): webhooks, the publish notification and automations run on the hooks outbox with the same wire format, one delivery log in Admin → Developers, replay to hooks and to integrations that got the original, and the `site.status_changed` event (23 events); no rollback past 0081; part C1 LIVE 2026-12-02 97599bed (#134, no migration, no site patch needed): agent tools registered in code through `defineApp({ tools })`, served over MCP and WebMCP with the built-in tools' auth, listed in Admin → Developers; its follow-up LIVE 2026-12-02 2e5c185c (#142, migration 0085_proposal-asked-from): an approved proposal of a buyer's tool runs in the organisation it was asked from, refused if the asker has left it; part C2 LIVE 2026-12-04 6aa511ed (#203, no migration, no template point): blocks written in code (a React component and a zod schema of its props) in the page editor's Insert → Your blocks, a Style panel from the schema, saves checked against it, server rendering, and Admin → Developers → Blocks; open: Admin → Design draws only the first block under AppBlock) — Your code, wired in: one typed event catalogue, `defineApp({ hooks, guards })` in the buyer's own `apps/server/src/app/` folder, after hooks run durably from an outbox with retries and a run log, `beforeSignUp` and `beforeOrganizationCreate` guards, Admin → Developers → Hooks with Retry now and Send a test event, `pnpm hooks:fire`, a test helper and read-only agent tools (part A); scheduled jobs, the buyer's own API routes, one delivery log for webhooks and automations, replay (part B); editor blocks and agent tools registered in code (part C). Spec in `docs/prds/105-code-hooks.md`.

- [x] PRD 113 (part B LIVE 2026-12-03 dfc2b67c (#190, migration 0109_mcp-intents, no template point): the optional context input and intents, Admin → Agents → Analytics → Intents, `request_capability` and Missing; clip re-recorded with Intents and Missing and published 2026-12-03; part A LIVE 2026-12-03 4134f405 (#158, migration 0093_mcp-analytics, template point 42 adds `/features/mcp-analytics`), clip published 2026-12-03; part A2 LIVE 2026-12-03 566e693e (#175, migration 0101_sample-calls, a partial index; no template point, the site patch adds the samples once): sample agent activity by sample people (1,993 calls over 30 days installed in production, topped up hourly, kept out of rollups and the setup checklist, an admin can remove it, audited), today drawn dashed as "so far"; verified 11:10Z as the demo: 351 calls in 7 days (345 samples), 55 sessions, Priya's Claude Code session opens with 5 calls; UX nit: the Sessions list is headed Started but ordered by latest activity) — MCP analytics: what agents do with your MCP server (user ask 2026-12-02, after
  PostHog's MCP Analytics). Part A: client and harness on every call, derived agent sessions,
  unknown and forbidden calls logged, Agents → Analytics (tools, clients, sessions, p50/p95, error
  rates, 13-month rollups), `get_mcp_usage` for agents, and the same events sent to PostHog as
  `$mcp_*` when its key is set. Part B: intent from an optional `context` argument,
  `request_capability` for missing capabilities, Intents and Missing views. Starts after #134
  (105C1) merges, since both touch MCP serving; autopilot lane after 97B and 78A.

### Wave: the design workspace (planned 2026-12-02, user's brief)

The user, 2026-12-02, after showing Hexby (hexby.ai): maps of "the entire app and all of the pages
and the components", building components "with before-and-afters", and "Our coding agent, like
Claude, should be able to generate variants of components so that you can show different ones. We
have the baseline and then lots of different components … so we can design all we want and
visually tweak just like the pages." Reference screenshot: `docs/parity/hexby/annotations-panel.webp`, kept locally beside the Framer recon and not in git;
teardown in `docs/MARKET.md` ("Design workspaces").
- One lane, one builder at a time, beside the creator and store lanes, starting when a builder slot
  frees. It owns a new `modules/design` on the server, `apps/web/src/features/design`, `@repo/ui/workshop`
  and `scripts/design-manifest`; it touches PRD 83's comment threads (111) and PRD 78's variants (109).
- AI work is the buyer's own agent over MCP/WebMCP, never a model key on our server (DECISIONS); the
  browser never writes code: code variants and pull requests are the agent's, in the buyer's repo.
- Order: 107A → 108A → 109A (wants PRD 78 live for block variants; preview-only before) → 110A →
  111A → 112A, then the B and C parts.

- [x] PRD 107 (part A LIVE 2026-12-02 0c2d1613 (#140, no migration, no site patch): the manifest of site blocks, UI kit and app routes, Admin → Design with Components and Pages, site pages from the database, `get_design_map`; part B (the page map the user asked for on 2026-12-02: Design → Pages as the Pages table with live page previews and a Grid view, opening a page draws it with its components attached as live cards, click through to edit in the page editor or open the component view) LIVE 2026-12-02 cab6412c (#147, no migration, no site patch): 168 pages in the table with live previews, opening About draws its draft with 6 live component cards, select one for Edit in page editor (opens on that block) or Open in component view; feature components shipped with PRD 108 part C1; part C (whole-product Map graph with "renders" and "links to" edges, remembered layout, dev extras) LIVE 2026-12-03 617c088f (#156, no migration, no site patch): 483 nodes and 4851 lines on Everything; the developer changes route answers 404 in production; follow-up: site components as their own Map nodes once PRD 78 part A lands, so an instance draws a "renders" line; Design speed-up LIVE 2026-12-03 728ffad2 (#177) with e62000c6 (#178, blocks that reveal on scroll were pictured blank): site page drafts drawn in place as still previews, component cards from cached snapshots; in production Map all drawn 14.9 s → 5.9 s (355 → 90 MB), Components cold 15.4 s → 11.2 s (442 → 59 MB) and about 0.6 s warm, Pages first preview 3.3 s → 0.12 s, Page map 3.0 s → 0.37 s) — The map: every page, layout and component on one canvas (Admin → Design; a build-time
  design manifest of routes, site blocks, the UI kit and feature components, plus the site's pages
  from the database; Components, Pages and Map views; `get_design_map`)
- [x] PRD 108 (part A LIVE 2026-12-02 57193148 (#144, no migration, no site patch): the workshop format and `@repo/ui/workshop`, workshop files for the whole UI kit with the coverage test, site blocks from catalogue examples, the component view at `/admin/design/c/<id>` with widths, the states grid and theme, live Components cards; part B LIVE 2026-12-02 eede138c (#148, no migration, no site patch): the props panel (a UI kit state's props or a block's fields, live in every frame and kept in the link; a frame applies only props the panel could make), the tokens panel (155 app tokens in 13 groups, live, Copy as CSS), the code dock (admins on a local checkout only); "Ask your agent" stays open until PRD 109; part C1 LIVE 2026-12-02 310768d5 (#152, no migration, no site patch): workshops for the 25 feature components that 5+ app files import (4 left out with reasons, a coverage test for the rest), kind "Feature" in Design → Components, the component view and the map, drawn from typed fixtures with no server calls; part C2 LIVE 2026-12-03 e829a48a (#159, no migration; site patch template point 43 added `/ui-kit` and refreshed / and /customers/this-site): `pnpm test:visual` over 205 workshop entries with 1,563 macOS Chromium baselines (15 MB), local only and outside `pnpm verify` since CI is off; the public `/ui-kit` page with 69 live UI kit cards in a public `/ui-kit-frame` (UI kit ids only, noindex); open: a header or footer link to /ui-kit, 67 site block states that draw nothing, each frame's own consent request) — The workshop: any component isolated at 390/768/1280 in all its states (typed
  `*.workshop.tsx` files, every UI kit component covered, site blocks from catalogue examples; live
  props and tokens; visual checks; a public Components page later)
- [x] PRD 114 (LIVE 2026-12-03 c4a7aebc (#165), no migration, no site patch: the read-only demo account sees real people masked on every admin GET, search and agent tool, and the sample people in full; exports that carry people are refused, content exports aren't; a sweep calls all 211 admin GET routes and 55 agent tools as the viewer; production: 2 real users of 23, both masked; 0 subscribers, enquiries, design tasks and component notes at deploy. This unblocks PRD 106A's site patch) — The demo shows sample people, never real ones: the shared read-only demo login masks real visitors' emails, names, phones, IPs and answers on every admin screen, search, export and agent tool, and keeps the sample data in full; a sweep test calls every admin GET as a viewer (found while reviewing PRD 106: no real people in production yet, but 106 adds public forms)

- [x] PRD 109 (part A LIVE 2026-12-03 88d7fca4 (#161, migration 0095_design-tasks, no site patch): an Explore tab on every component's view and Design → Explore for reusable components; design tasks (generate alternatives, polish, match a screenshot or Figma frame, all states, a new feature) with the admin's words, a reference image and screenshots of what's in view; four admin agent tools (`list_design_tasks`, `get_component_context`, `save_component_variants`, `update_design_task`), no model on the server; a reusable component's variants live beside Current with Apply (409 on a stale draft), Edit and Discard with Undo, nothing live until Publish; images checked by their bytes, raster only, WebP, private under design/; part B LIVE 2026-12-03 3f32b8c2 (#182, migration 0102_design-task-variants, no site patch; verified in production: migration applied, a UI kit component's Explore tab asks your agent for code variants): code variants from `<name>.variants/` files drawn live beside Current with the agent's reason, Apply as a task for the agent, discard or keep per file, Try a new component at a checked path, the 50 open tasks cap now counted one at a time; open: Publish from the variants row publishes the main only, a variant on a task older than the 100-task list loses its rationale, opening a variant in Compare waits for a component pair) — Explore: your agent generates variants of any component next to the baseline (design
  tasks, presets incl. match a screenshot and show all states, `get_component_context` and
  `save_component_variants`; block variants are data, code variants are files the agent writes)
- [x] PRD 110 (part A LIVE 2026-12-02 fb5aae4b (#151, no migration, no site patch): the compare view at `/admin/design/compare` with side by side, slider and overlay plus Difference, widths, URL state and keys, pages draft against live from the editor's Compare button and versions from Versions; components baseline against variant waits for PRD 109; part B LIVE 2026-12-03 5c4164cb (#160, migration 0094_compare-share-links, no site patch): a test's variant against control, an agent's suggested edit against the draft, share links (preview links naming two sides; the sides come only from the link, 404/410 like preview links, private no-store and noindex), Compare with main on a local checkout only (404 in production); part C LIVE 2026-12-04 a1768a6e (#206, no migration, no site patch): Compare on every variant from its card in Admin → Design (reusable components' variants and code components' variant files), header and footer tests drawn on the home page with a page picker, a product test drawn on its product's page; open (UX): the experiment page's own Compare variants still previews each arm at the test's page path, and a product arm against Live or Draft draws the general Product page on that side) — Compare: before and after side by side, as a slider or an overlay with Difference
  (components, page draft vs published, versions, experiments, agent proposals)
- [x] PRD 111 (part B LIVE 2026-12-03 253d806f (#185, migration 0104_annotation-archive, no site patch): pins on app screens (dev builds) and Map cards, each pin shown only in the view it was made in, Clear resolved archives instead of deleting, a daily notes email to each admin when a mention or a ready note moved (off without the notice email); open: pins on routes with a parameter, a per-admin opt-out for the email, listing or restoring archived notes; part A LIVE 2026-12-03 ebe1d7e7 (#164, migration 0097_annotations, no site patch): Annotate mode in a component's view, variants and compare with pins that snap to named parts, the Notes panel with On screen and filters, Fix with agent and Fix all as design tasks with the note's status following its task, compare a variant against Current or another variant, the design inbox in the admin header, `list_annotations` plus two admin write tools off by default; the demo viewer sees notes' authors and bodies masked since PRD 114A (live 2026-12-03); open: part B: pins on app pages and the Map, Clear resolved, digests) — Annotate: pin notes on any component, queue them and "Fix with agent" (PRD 83
  threads with component targets, the Annotations panel with On screen, the Inbox)
- [x] PRD 112 (part B LIVE 2026-12-03 181040bc (#187, migration 0108_ship-pull-requests, no template point): Open a pull request through the agent, review bundle tools, the require-approval setting; part A LIVE 2026-12-03 211fd5fe (#173, migration 0100_review-boards, no template point): Ship menu in Admin → Design counting unpublished components, styles, page drafts and resolved notes and tasks; review boards with live and draft side by side at 390/768/1280 and still screenshots kept for admins; Approve or Request changes on the version reviewed; one Publish through each part's own publish under a lock; Reviews list; viewer reads boards masked; open: reviewers from a preview link, whether a pull request was merged isn't tracked) — Ship: send design changes for review, publish them, or hand them to your agent as a
  pull request (review boards with before/afters and an agent-written brief; no GitHub token in the
  starter)

### Wave: deliver what the plans promise, prove the speed, bill usage (planned 2026-11-29)

The Team plan sells an audit log customers can't see; the no-flicker claim has no real-user
numbers behind it (and the site painted unstyled unnoticed on 2026-11-29); usage billing and data
export are 2026 table stakes; buyers look for a status page. Migrations from 0041.
Lanes: 68 owns `modules/audit` and workspace settings; 69 owns analytics and the site beacon; 70
owns billing; 71 owns account/workspace export; 72 owns a new status module. 71 exports 68's log,
so it follows 68.

- [x] PRD 68 — Workspace audit log for Team (live 6740bbe, PR #54, migration 0041; verified 2026-11-29)
- [x] PRD 69 — Real-user speed per page and per variant, and a stylesheet guard (live c077478, PR #55, migration 0042; verified 2026-11-29)
- [x] PRD 70 (LIVE 2026-12-04 97893731 (#213, migration 0120_usage-billing, no site patch): a usage allowance per plan with overage billed through Stripe meter events or a hard cap with 402, Billing → Usage with the projection, 80%/100% banners and owner emails, a background outbox to Stripe; the example meters `/api/app/hello`, off by default) — Usage-based billing (Stripe meters, test fixtures only)
- [x] PRD 71 — Export your data (account and workspace), after 68 (LIVE 2026-12-04 cbe641be (#201, migration 0113_data-exports, no template point): Account → Privacy asks for a zip of your data, built in the background, kept 24 hours, three a day; organisation owners export the organisation's records; audited; the ready email waits for the Resend settings; no part B)
- [x] PRD 72 (LIVE 2026-12-03 6ed71035 (#188, migration 0106_status-page, site patch template point 50 added `/status` and the footer link): live checks every minute, 90-day bars, incidents in Admin → Status, an RSS feed, the footer's dot, agent tools; open: the intro names email and payments while they aren't set up) — Public status page with incidents

- [x] PRD 117 (part A LIVE 2026-12-04 fe7b1133 (#218, no migration, no site patch): each doc's date from git history via the committed history.json, /docs "Last changed", `/docs/changes` and its RSS feed, `covers-*` and sources on all 46 docs, `pnpm docs:coverage` (its check in `pnpm verify`), Admin → Docs → Coverage, the `docs_coverage` tool; coverage at merge: features 47/47, screens 77/91, settings 16/21, agent tools 63/112, API areas 38/46, server settings 51/73, 0 stale; part B LIVE 2026-12-04 807c47d2 (#221, no migration, no site patch): the docs autopilot project skill (`.claude/skills/docs-autopilot/`), `pnpm docs:coverage --next` and `--check` failing on a live feature no doc declares, three rounds (What's in the starter, Deploy to Railway, Courses); coverage now features 48/48, agent tools 69/112, 0 stale; part C batch 1 LIVE 2026-12-05 e91714fa (#226: docs for the design workspace, the status page and comments, agent tools declared on four docs, 8 stale docs refreshed; coverage screens 83/92, settings 21/23, agent tools 100/114, api areas 41/47, server settings 52/73); part C batch 2 LIVE 2026-12-05 2c3dc46a (#229: coverage complete, features 48/48, screens 92/92, settings 23/23, agent tools 114/114, api areas 47/47, server settings 73/73, 0 stale; `--next` reports nothing left)) — Docs that cover everything and say how current they are: dates from git on every
  page and `/docs/changes`, coverage of every feature, screen, setting, agent tool, API area and
  server setting, stale pages flagged in Admin → Docs, and a docs autopilot (a project skill)
  that writes pages until nothing is left (user ask 2026-12-04)

### Wave: complete everything written (planned 2026-12-03, user's call: "lets complete everything currently written with /autopilot - you can generate sub sessions")

Lanes (migrations and template points numbered at merge; e2e under the shared lock `~/.cache/starter-e2e.lock`):
- **Creator** (side session, ports 8570/8571, DB prefix `_l1`): 102 A2 → 101 B → 102 B → 102 C → 100 C2 → 102 D (100 C1 taken by the email lane, 2026-12-04).
- **Commerce and growth** (side session, ports 8580/8581, `_l2`): 94 C → one currency (GBP, the user's call 2026-12-03) → 95 B1 → 95 B2 → 95 C → 103 B → 103 C2 → 70.
- **Design, editor and agents** (side session, ports 8590/8591, `_l3`): 109 B → 111 B → 112 B → 113 B → 78 B → 105 C2 → 71.
- **Lead** (this session, ports 8600/8601, `_l0`): bookkeeping and the flaky row → 75 polish → 72 → 116 A (built by the side session email-one-provider, ports 8610/8611, `_l4`) → 116 B → 106 B with catalogue pages for 101, 107–112 (after 102 A2) → 106 A2 and the reposition (need the user's copy call) → 83 B → 98 B and 89 C (publish only with the user's yes; 89 C closed 2026-12-06 with the montage).
- **Docs** (side session, ports 8750/8751, DB prefix `_l5`, the user's ask 2026-12-04): 117 A → 117 B → 117 C.
- Shared files across lanes: `contracts/paywalls.ts` (94 C before 102 C), billing (100 C1 reads only), the site template (78 B vs 106 B), and the add-only lists (agent tools, site blocks, Analytics tabs, feature catalogue, changelog).

### Wave: a better core for newsletter and community (planned 2026-12-04, the user's call: "Start up those subsections with autopilot to start delivery on some of the key things that we're missing there… we should start working on how we make our core product better")

From the gap scan of our comparison pages, `docs/MARKET.md` and the PRD notes (2026-12-04). Not
planned, and why: apps in the stores (Apple and Google accounts per buyer, waits for install
numbers), discovery networks and sending included in the price (can't exist in a single-site
starter), video hosted by us (a paid provider; the live room embeds a stream instead).

- [x] PRD 102 part E — events on show: `/features/events`, recurring events, sample events and an
  events clip (LIVE 87e90fcd, #219; see the PRD 102 row)
- [x] PRD 118 (part A LIVE 2026-12-05 28a9fd57 (#222, migration 0127_messages, template point 65: the Substack and Circle comparisons patched); part B LIVE 2026-12-05 02d78c68 (#232, migration 0129_chat_spaces, template point 67 applied: /features, /features/community and the Substack and Circle comparisons): a space can be a chat, with live messages, a thread on any message, unread counts and the moderation tools; part C LIVE 2026-12-05 c555307e (#234, migration 0131_event_room, template point 68 applied: /, /features, the courses, community and events feature pages, /demos and the Skool and Circle comparisons): an online event's page becomes a live room with the stream (YouTube or Vimeo in the page, other links in a new tab), a live chat, a Q&A members upvote, pinning and moderation, who's in the room, and afterwards a summary into the replay; open: reports aren't applied in the room, no notification says a room opened, budgets per instance, the summary is taken once) — Direct messages and an inbox (A), chat spaces (B), a live room on an event's page
  with an embedded stream, live chat and Q&A (C, a go from the user 2026-12-04); real time from
  our own server, no third-party chat
- [x] PRD 124 (part A LIVE 2026-12-04 b7cb86b3 (#224, migration 0125_join-questions-and-profile-fields, no site patch): questions before joining the community or a space with approval in the moderation queue, existing members let in when it comes on, and up to 12 profile fields owners choose (shown or private, list fields filter the directory); open: level-locked courses ignore community approval, members-only profiles open to any signed-in account) — Questions before joining with approval, and profile fields owners choose
- [x] PRD 120 (part B LIVE 2026-12-05 94aeb4fb (#236, no migration, template point 69 applied: /features, /features/newsletter and /features/community): polls on the community and newsletter feature pages, and a sample poll ("What should the next live lesson cover?") posted in Announcements by the site's first admin, with nobody made up to vote; the newsletter's sample poll goes only on the template's first issue, which production's newsletter doesn't have, so it's on new sites only; part A LIVE 2026-12-05 67f7536d (#230, migration 0130_polls, no site patch): a poll on a community post or a newsletter post, with one or several answers, a closing time, results after voting or for moderators only, anonymous polls, one-click votes from the email (a scanner that only fetches the link never votes) and results by site and email; a chat message can't carry one) — Polls in community posts and newsletter posts, one-click voting from emails
- [x] PRD 121 (part A LIVE 2026-12-05 5992cc58 (#227, migration 0128_gifts, template point 66: /features and /features/billing patched): buy a term of a plan or paid newsletter at `/gift`, send it on a date, redeem it by link into a chosen workspace, refunds and ends handled from Stripe's webhook, Admin → Gifts; gifts go on sale once the Stripe keys are set (needs you: Stripe test keys); open: a Checkout opened before a redemption and finished after it still subscribes, see the PRD) — Gift a membership: a prepaid term bought once, sent on a date, redeemed by link
- [x] PRD 122 (part A LIVE 2026-12-04 8253650e (#223, migration 0126_podcasts, no site patch): a newsletter post can be an episode with audio from Media, a player on the post, the public feed at `/newsletter/podcast.xml` for Apple Podcasts and Spotify, and a private feed per member for paid episodes; open: importing from Substack is parked with the other imports, no sample episode yet) — Podcasts: episodes as posts with audio, public and private per-member feeds
- [x] PRD 123 (part A LIVE 2026-12-05 46eacc93 (#235, migration 0132_automation-flows, no template point): Admin → Automations → For people, starting confirmed people on sign-up, subscribe, purchase, plan start or cancel, course enrol or finish, event attendance, a tag or going quiet, then waits, emails, tags, plan access and admin notes in order, conditions checked before every step, four starters, per-step counts and revenue, the newsletter's sending with a one-click unsubscribe, at most 5 automation emails an address a day; dormant for sending until the email settings are in (Needs you); part B LIVE 2026-12-05 d6cf0ada (#246, migration 0135_automations-branch): if/otherwise steps, plan-change and failed-payment triggers, saved segments of people for sends and automations) — Automations: triggers, waits, emails, tags and access, starter automations for
  welcome per plan, win-back and unfinished courses

Lanes (migrations and template points numbered at merge; e2e under the shared lock):
- **Creator** (side session, ports 8570/8571, `_l1`): 100 C3 → 118 A (live) → 118 B (live) → 118 C (live c555307e, #234).
- **Design** (side session, ports 8590/8591, `_l3`): 102 E → 124 A (live) → 120 A (live) → 120 B (live 94aeb4fb, #236) → 125 A.
- **Docs** (side session, ports 8750/8751, `_l5`): 117 A → 117 B → 117 C (done) → 123 A (live 46eacc93, #235).
- **Commerce** (side session): 122 A (live) → 121 A (live) → store-starters flake (live 734851a5, #231) → the four PRD 94C UX follow-ups (live 0b06b88c, #233) → the tools and content-report mobile flakes (live f49eca4d, #237).
- Parked by the user on 2026-12-04 ("more to upkeep"): PRD 119 (Circle and Skool imports) and
  PRD 100 part D (imports finished). Both are in the parking lot.
- Shared files: the community module (118, 124 and 102 E), the newsletter module (120, 122),
  billing (121 reads prepaid terms), and the add-only lists.

### Wave: sell more to the same buyers (planned 2026-12-05, from a gap scan of competitors' October–December releases)

The newsletter and community wave is done apart from PRD 123 part A, in the merge queue. What a
buyer would still pick a competitor for, from `docs/MARKET.md` ("Next gaps, planned as PRDs
125–129") and the open PRD notes. Not planned, and why: AI that answers members (needs a model key
on our server, against DECISIONS), a tip jar and chat search (low value), challenges (later, from
cohorts and events), public events (waiting on the user's call).

- [x] PRD 125 (LIVE 2026-12-05 64319c03 (#250, migration 0136_monthly_or_yearly, no site patch): Monthly and Yearly on pricing, paywalls and Billing with the saving, **Switch to yearly** through Stripe (Billing waits for the webhook), one renewal offer a term by email and in Billing, a yearly seat increase invoiced at once, `GET /api/billing/plans` naming the plans checkout sells yearly so the site hides Yearly elsewhere; production has no Stripe keys (Needs you), so Billing is off and the toggle stays hidden there; open: the pricing card's button doesn't carry the Yearly choice into checkout, the user picks it again in Billing) — Monthly or yearly on every paid plan: both prices on pricing, paywalls and
  checkout, **Switch to yearly** through Stripe, one renewal offer a term
- [x] PRD 126 (part A1, the order bump, LIVE 2026-12-05 fb11ae29 (#243, migration 0134_order-bump); part A2, payment plans, LIVE 2026-12-05 826cd144 (#252, migration 0137_payment-plans, no template point): 2 to 12 monthly payments on a download or a course, Pay in full or the plan in the cart, a Stripe subscription a schedule ends after the last payment, paused when retries fail and reopened when paid, a plan Stripe stops early closed for good with its unpaid invoices voided, refunds spread newest first, commission on each payment inside the window from the first payment; production has no Stripe keys (Needs you), so checkout is a preview there; open: no sample product has a bump or a plan, so production shows neither (demo row below); the Stripe schedule, cancel and void calls are tested against the faked gateway only) — Payment plans and an order bump: a product or course in N payments that stop
  after the last, access suspended when retries fail, one tick-box bump at checkout
- [x] PRD 127 (part A LIVE 2026-12-07 c6026943 (#269, migration 0141_revenue-analytics, no template point). Verified on production: both deploys run c6026943 and the server logged "Migrations up to date"; `/api/admin/analytics/revenue` refuses a signed-out caller; the changelog shows the entry; in the public demo Admin → Analytics → Revenue renders (billing is off there: MRR £0.00, the empty states, and "Each customer's changes are hidden in the demo"). The webhook now keeps what each subscription event changed (`subscription_changes`), from this deploy on; no backfill. One review before merge found the report wrong for a site with subscribers from before prices were kept (they read as none, then as new on renewal): fixed with tests. Open: discounts and metered usage aren't in MRR; refunds come off the month of the payment; no total across currencies; no CSV; `/features/analytics` copy doesn't mention Revenue; not checked against live Stripe events) — Analytics → Revenue: MRR, ARR, new, expansion, contraction and churn by month and
  plan, store, course, gift and newsletter revenue net of refunds, cancellation reasons (after
  125 A)
- [x] PRD 128 (LIVE 2026-12-05 3c69e9c2 (#240, migration 0133_lesson_chapters, template point 70: /features and /features/courses patched): controls under a lesson's video (15-second skips, speed 0.75–2× kept per browser, keys), YouTube and Vimeo driven by postMessage, Listen with the lock screen, resume across devices, chapters in the editor and the `set_lesson_chapters` tool, `?t=` links, VideoObject with hasPart clips; open: the sample course has no video lesson, so production shows no player yet (demo row below); 4 public docs fell behind (01, 32, 39, 51), refreshing in the lead) — The lesson player on phones: speed, skips, chapters, lock-screen audio, resume on
  another device
- [x] PRD 126 demo (LIVE 2026-12-07 f53dd224 (#270, no migration, no template point; the site patch gave production's Pricing Playbook an order bump offering The Retention Field Manual and Investor Update Templates a payment plan of 3 monthly payments, and a second run changed nothing). Verified on production: `/products/investor-update-templates` shows "or 3 monthly payments of £3.00 (£9.00 in all)"; The Pricing Playbook in the cart shows the bump in checkout's summary, £12.00 (was £19.00). Billing is off there, so checkout is the labelled preview and nothing can be paid. Production's Fit for Business counts as edited (a stray " :0" at the end of a paragraph of its description, saved 2026-12-01), which is why the bump isn't on it: left as it is) — A sample download with a payment plan and a sample product with an order bump, set on a site
  that still has them as added (site patch), so production shows "or 3 monthly payments" and the bump at checkout
- [x] PRD 128 demo (LIVE 2026-12-05 e11c9fe4 (#248, no migration, no template point; the site patch gave production's sample lesson the courses clip and 5 chapters)) — A free-preview sample lesson
  in Zero to One Growth that plays a media-library video with chapters, so production shows the player
- [x] PRD 123 part B (LIVE 2026-12-05 d6cf0ada (#246, migration 0135_automations-branch, no template point)) — Automations branch: an if/else step, plan-change and failed-payment
  triggers, segments by tag, plan or purchase for sends and automations (after 123 A)
- [x] (live 2026-12-07, #272, migration 0142; the site patch put the Reviews block on the course page, members' home, community home and the customers page; production's product page keeps the owner's unpublished changes, so its block arrives when they publish or add it) PRD 129 — Verified reviews: asked once of buyers, students and members, shown with a
  Verified reason and the real count, a Reviews block, hide but never edit (after 126)
- [x] PRD 132 (part A LIVE 2026-12-06 1d8efb32 (#259, migration 0138_video-analytics, template point 73: /features and /features/analytics, site-patched on production). Verified there: both deploys run 1d8efb32; 0138 is the last migration, and `videos`, `video_views` and `video_markers` are in place; the public timeline answers, cached five minutes; the admin video endpoints refuse a signed-out caller; the Video analytics doc and the features pages' new point show; the site's CSS carries the player and the canvas ligature fix. Demo page live 2026-12-06: /growth-tactics, a page made on production only (not in the template), plays Elena Verna's "10 growth tactics that never work" from Lenny's Podcast (`youtube:IHwS2By9UKM`) through the site's own player, with 10 public markers, one per tactic. `::video` lines in docs, answers and Article blocks measured with the Stats switch, LIVE 2026-12-06 79f17bee (#264), verified on /docs/forms) — Video analytics:
  the site's own player over library, YouTube and Vimeo videos, each view measured (seeks, skips, depth,
  milestones, completion, the parts watched again), admins' insights under each video, markers on the
  timeline and Admin → Analytics → Videos

Lanes (migrations and template points numbered at merge; e2e under the shared lock):
- **Money** (design lane, ports 8590/8591, `_l3`): 125 → 127.
- **Commerce** (commerce lane, ports 8680/8681): flakes-3 (live 1eb4a690, #238) → 126 → 129.
- **Teach** (creator lane, ports 8570/8571, `_l1`): 128 → 128 demo → the community UX rows.
- **Docs** (docs lane, ports 8750/8751, `_l5`): 123 B once 123 A is live.
- Shared files: billing (125, 126, 127 read it; only 125 and 126 change the webhook, in separate
  cases), checkout (125, 126), and the add-only lists.

### Wave: an inspector you can see (planned 2026-12-06, user's brief after clicking through Framer: "the UX and the UI could be far, far better, more detailed… we should be able to see the padding change. It should know what pixels we're doing")

- [x] PRD 130 (part A LIVE 2026-12-06 244a315a (#253, no migration, no template point; verified on production: the changelog and the "Edit pages in place" doc show it and the editor's bundle carries the controls); part B LIVE 2026-12-06 3650fd24 (#254, no migration, no template point; verified: the changelog shows it and the editor's `layers` chunk carries the search); part C LIVE 2026-12-06 8604c776 (#255) and part D1, the image picker of pictures, LIVE 54f9fd81 (#256), both verified on the changelog and in the editor's chunks; part E1 (the layer menu with copy and paste style, and a menu on Style rows) LIVE 2026-12-06 af728c93 (#257), verified; part D2 (images as tiles in the Insert tab, with a tile's menu) LIVE 2026-12-06 472633a4 (#258), verified. part F (units beside type sizes, a border on chosen sides, the library's own images first in Insert) LIVE 2026-12-06 574507fa (#266), verified. Left out on purpose, in the PRD: context submenus, dropping a tile onto a layer) — An inspector and layers you can read at a glance: part A, padding, margin and radius as one value or four, sliders on gap and opacity, width and height modes with measured pixels, icon alignment, and the selection's size, padding and gaps drawn on the canvas with their pixels; part B, Layers with layout-aware icons, row marks, quick hide and lock, and search; part C, border, shadow and type as controls; part D, assets you pick by looking; part E, right-click everywhere, kept clean
- [x] PRD 131 (part A LIVE 2026-12-06 ce1d8c1f (#262, migration 0139_media-bin, no template point; verified on production: migrations up to date, a media file still serves, the bulk routes answer 401 signed out, the changelog shows it; and by hand on a local build: Unused → Select all → Delete kept 2 new files and binned 5, a binned file still served, the Bin and Restore worked). Bulk delete is a 30-day bin, not a hard delete: three reviews in a row found another way an in-use file could be removed. Part B LIVE 2026-12-06 2fade29f3 (#263, no migration; verified on production: deployed 18:58Z, the changelog shows it, the new routes answer 401 signed out, media serves; and by hand on a local build: Replace everywhere previewed one place and rewrote it, Empty the bin removed the unused file and restored the one in use). Two reviews; the second found no way for it to corrupt content. Part C, the follow-ups, LIVE 2026-12-06 32148c6d (#265; verified: deployed 19:16Z, and on a local build a use in a page's custom code reads "About: custom code" and a Replace preview leaves the page byte for byte as it was); user 2026-12-06: "get all features and polish complete and ship it too") — Bulk actions in the media library, safe for what's in use (user, 2026-12-06: "sometimes you just want to … delete them all, but then they might be used elsewhere"): select many, an Unused filter, and a bulk delete that removes the unused and keeps what's in use, saying where; part B, a 30-day bin and "replace everywhere"

### Wave: the whole site in the Operator Stack look, and leave with everything (planned 2026-12-07: the user's ask of 2026-12-05, "port the whole site to this new design", then a gap scan against MARKET.md)

- [~] (building since 2026-12-07, builder agent, branch `autopilot/133-site-port`, ports 4380/4381, dbs `starter_sp_*`, no migration expected) PRD 133 — The whole site in the Operator Stack design: every public page in the home page's look (white, yellow and blue, Tanker headings, real photographs, the feature marquee), built from shared section blocks and applied to production by a site patch. Part A the selling pages (/features, each feature page, /demos); B pricing (after the launch small ones), the comparisons and /changelog; C docs, legal and the sign-in and sign-up screens.
- [~] (building since 2026-12-07, builder agent, branch `autopilot/ux-launch-small`, ports 4382/4383, dbs `starter_ls_*`, no migration expected) Launch bar, small ones: the pricing card keeps Yearly into checkout (PRD 125 open item; paywalls already pass the interval); the getting-started guide re-run on a fresh clone (last run 2026-11-28, before about 120 migrations, the media bucket, push keys and the rename). S.
- [ ] PRD 134 — Export what you own: CSVs of orders and customers, course students and community members, and one owner zip of the whole business; owners only, never content editors or the read-only demo (after 83 B). M.
- [ ] PRD 135 — Course revenue you can trust: the course funnel matches lessons by id (renamed slugs, `/<lang>/` paths), leaves out admins' test checkouts, and shows refunds and renewals beside the lesson where students drop off, with a Revenue CSV (PRD 99 B2, PRD 127 open item). M.
- [ ] PRD 136 — `pnpm starter:take <PRD>`: list what's new upstream by PRD and bring one feature across (commits in order, migrations renumbered through `db:generate`, then `pnpm verify`), tested on a fixture repo. M.
- [ ] PRD 137 — Save a module or a whole course for offline on a phone (after 128; PRD 102 D saves one lesson). M–L.
- [ ] PRD 138 — An affiliate commission cap, per referral or per month, set in the program's settings and applied by billing's invoice listeners. S–M.
- [ ] Follow-ups (after 83 B and the chat thread): PRD 77 (check a colour's uses before removing it, a version check on styles, draft styles in preview links); PRD 102 (stored point totals, agent tools for levels); PRD 100 (the referral code through paywall and tool sign-ups, pruning `newsletter_visits`).

Lanes (migrations and template points numbered at merge; e2e under the shared lock):
- **Site** (133): owns the stack section blocks, the site template and its patch points.
- **Launch small**: the pricing card's interval, checkout intent, the getting-started guide and setup scripts; the pricing page's look waits for 133 B.
- Then 134 (admin data export), 135 and 138 (course analytics, affiliates), 136 (`scripts/` only), 137 (the service worker and the player).

## UX

- [x] (LIVE 2026-12-06 c06c2698 (#268, migration 0140_media-replacements, no template point). Verified on production: both deploys run c06c2698 and the server logged "Migrations up to date"; a library image answers 200; the admin media and page-version routes refuse a signed-out caller; the changelog shows the entry; the served app carries the dialog's new wording and the history note. Clicked through by hand locally on the first head (replace in 1 place, a stale save refused, an older version restored with the replacement and the notice). Two reviews: the first found six defects, all fixed before merge (a version published mid-replace, deleted components' kept copies, the dialog's promise, restores in one transaction, lock order, an agent revision); the second found none serious, and its six edge cases are in PRD 131's open items. Also: a request Postgres undoes to break a deadlock now answers 503 "try again", not a 500.) Media, after PRD 131: an answer open in another admin's editor can save the old file's address back after Replace everywhere (the dialog warns about pages only; answers' stale-save check compares `updated_at`, which a replace leaves alone there): name answers and translations in the dialog, or make the check trip. A test for the preview's lock-timeout path (55P03 and 57014, each with its own message). A bucket-form address still becomes the largest size on replace. Page history isn't rewritten, so restoring an old version brings the first file's address back
- [x] `community-run.test.ts` "Dee's is daily" fails on some dates (seen 2026-12-06, a Sunday, on main and with no change to the server): the weekly digest's tick also sends Dee's daily one, whose subject the test counts. Make the test's clock or its subject match exact, so `pnpm verify` passes every day: fixed with PRD 132 (2026-12-06): the test backdates its posts into the digest week, so the weekly tick has nothing new for Dee's daily one, and the strict "Dee's is daily" count stays
- [x] Admin sidebar in groups (Site, Growth, Customers, Settings) and site settings split into its own pages, plus list rows padded (user asks 2026-11-30): live d3188b7 (PR #73, no migration, verified 2026-11-30: groups fold, `/admin/site#redirects` lands on `/admin/site/redirects`, session rows inset); parent routes' links also claimed `aria-current` (TanStack marks every active parent): fixed in 8ce18f9 (PR #75, verified 2026-11-30: one current link on `/admin/site/redirects`)
- [x] Home hero: a linked badge for each feature in place of the answers search (user ask 2026-11-30): live 105a50c (PR #74, migration 0054 data only, verified 2026-11-30: 20 badges in the live home's draft and published copy, `updated_at` kept; a completed test's variant had no search and was left alone)
- [x] UX: the editor's "Unpublished changes" pill now compares the draft with the live copy (#89, live 2026-11-30: all 41 production pages read published with no changes, home included)
- [x] Editor: an empty-state hint for every empty container, not only Split test arms
- [x] Results: export a test's daily numbers as CSV
- [x] The first link click after a cold load of a server-rendered page can leave the router
  pending, so the title and canonical stay on the old page until the next click (PRD 33 notes;
  doesn't reproduce 2026-11-29 after pages render with their query: 7 cold-load first clicks across
  home, pricing, answers, tools, changelog and docs all moved title, canonical and content)
- [x] Flaky e2e: `[mobile] experiments.spec.ts:498` "compare shows two variants side by side"
  failed once on CI (element not found) and passed on the rerun of the same commit (2026-11-29;
  the preview frames get 15 s, 1877ed0)
- [x] Flaky e2e (reopened 2026-12-05: failed 1 of 3 in #232's gate, WebKit logging a cancelled `/api/pages?path=/contact&preload=1` preload as an "access control checks" error; fixed in f49eca4d (#237, live 2026-12-05); closed 2026-12-03: no repeat in the full local desktop and mobile e2e runs since CI went off, e.g. 347 passed on 2026-12-03): `[mobile] tools.spec.ts:82` "typing updates the result and replaces the URL" kept
  `daily=4000` without `variants=3` once on CI; tool address writes are now chained (PR #21), not
  reproduced locally, so watch for a repeat
- [x] Flaky e2e (found 2026-12-05; fixed in f49eca4d (#237, live 2026-12-05)): `[mobile] content-report.spec.ts:132` "the content view shows the funnel, credits pages and narrows to one landing page" failed once in #227's gate at line 181: after clicking the Traffic radio the URL stayed `/admin/analytics?view=content&sort=stale` for 5 s; passed 10/10 on rerun
- [x] Flaky e2e (fixed LIVE 2026-12-05 1eb4a690, #238, test-only, with the other; found 2026-12-05 in #234's gate): `[desktop] feature-spotting.spec.ts:284` "while the cookie banner asks, the bar rises above its card, so both stay in reach" fails about 1 run in 5 to 10 (1 of 10 on main 90a14e02, 2 of 5 on #234's branch): the bar sits above the card, but the hit test at the buttons' centres finds something else on top of both, so either something still animates or covers them when it checks
- [x] Flaky e2e (fixed LIVE 2026-12-05 1eb4a690, #238, test-only, with the other; found 2026-12-05 by the commerce lane while fixing the tools flake): `[mobile] experiments.spec.ts:974` fails 4 of 30, the same kind as tools.spec.ts:82: an unstubbed `/api/admin/agent-tools` fetch from agent-handoff.tsx is cancelled as the test moves on, and WebKit logs it as a page error. Also unchecked: other sideways-scrolling admin rows (form submissions, the experiments Segmented) may mis-hit on a real iPhone the way the analytics View row did
- [x] (fixed 2026-12-07, #275: the spec now answers the live page's passing reads, site status, consent, the bell's count, vitals and the admin's page list; 40/40 on repeat) Flaky e2e (found 2026-12-05 by the commerce lane in #238's gate): `[mobile] experiment-preview.spec.ts:285` "a draft test's variant shows library images with their sizes" failed in 2 of 3 full related runs and passed 30/30 alone: its unstubbed `/api/admin/experiments/on-page?slug=pricing` and `/api/site/status` calls fail, are tried again, and a reload cancels them, which WebKit logs as a page error ("… due to access control checks"). Stub them, as #238 did for experiments.spec.ts:974
- [ ] (not reproduced 2026-12-07: 160/160 alone and with 8 WebKit workers; a log in `submit` showed every Save reach the PUT, not pending, nothing invalid; the two failures' traces were lost with their worktree, so the next caught one keeps its trace) Flaky e2e (found 2026-12-07 in #274's gate, unrelated to it): `[mobile] store-admin.spec.ts:1209` "the order bump…" failed once at its second Save (`saves.length` stayed 1 for 5s after "Stop offering Field guide" then Save), then passed 6/6; in the rerun `[mobile] store-admin.spec.ts:605` "categories nest one level…" failed once with no table rows within 5s of its first `goto` (a cold first load). Find each cause from a caught failure, as #238 did.
- [x] (LIVE 2026-12-05 7d54b94f, #251) UX (found 2026-12-05 by the commerce lane in #238): Admin → Experiments' Status row overflows on a phone (2px at 390 wide, 5px at 360), so it scrolls sideways, and once scrolled WebKit sends taps to the radiogroup instead of the item (the analytics View row's quirk in #237). Stop the overflow rather than navigate with `viewTransition: false`, which made experiments.spec.ts "the dashboard … filters by status" fail 25 of 40 on mobile; not checked on a real iPhone
- [x] (LIVE 2026-12-07 8a22d9d5 (#276): members-only profiles open only to people let into the community (approved where approval is on, never banned; admins, moderators and the read-only demo still see them), checked in `letIntoCommunity` and passed into profile cards from each request's scope) Members-only profiles (PRD 101/124) open to every signed-in account, as their setting says ("Only signed-in members see your page."), including accounts not yet let into a community that asks join questions; consider limiting them to people let in when the community needs approval (found 2026-12-05 in the gap scan)

- [x] Fixed: site addresses with a trailing slash 301 to the address without it (live 2026-11-29,
  f841e24, PR #36)
- [x] (LIVE 2026-12-03 6a14d90c, #162, no migration: every write to a page's draft from the editor goes through `saveDraft`, which sends the base and moves it only on success, one write at a time per page; a refused details or settings save stops autosave with the changed-elsewhere notice and Reload; checked in production: the editor loads for the demo viewer with its details panel and Saved status; the refused and in-turn saves are covered by e2e, since production checks are read-only) Fix: the page editor's details save (title, address, SEO) moves the draft's base forward without a check, so a later canvas save from that tab can write over another tab's or an agent's edit without the "changed elsewhere" prompt. Send the base with the details save and move it only on the server's confirmation, as PRD 78 part A's third review did for translations (found 2026-12-03, pre-existing).
- [x] UX (PRD 94C follow-up; LIVE 2026-12-05 0b06b88c (#233, no migration, no site patch), with the other three): Admin → Community's space access doesn't offer "Bought a product"; the schema and viewer already accept it (creator lane, with 102C).
- [x] UX (PRD 94C follow-up; LIVE 2026-12-05 0b06b88c (#233, no migration, no site patch), with the other three): store purchases made from a paywall aren't counted as that paywall's conversions in Admin → Paywalls.
- [x] UX (PRD 94C follow-up; LIVE 2026-12-05 0b06b88c (#233, no migration, no site patch), with the other three): deleting a product a lock names takes access away from its buyers; only a page's own product refuses deletion. Refuse or warn for any product a lock names.
- [x] UX (PRD 94C follow-up; LIVE 2026-12-05 0b06b88c (#233, no migration, no site patch), with the other three): switching an email lock with free reads to Pay to unlock keeps the free reads on; the paywall's "Already a member? Sign in" footer shows to buyers too.
- [x] UX: one currency across the demo site (GBP switch LIVE 2026-12-03 135ca290 (#191, no migration, no template point): plans are £0, £15 a month and £8 a seat a month, structured data in GBP, comparison pages keep competitors' USD and say so; open: the Stripe plan prices must be created in GBP; common parts LIVE 2026-12-03 725e475c, #184, no migration: checkout and the cart say "Charged in GBP (£).", billing names the plans' currency, and Admin → Store → Settings warns in production that plans bill in USD while the shop sells in GBP; the user chose GBP on 2026-12-03). Store prices show £ while plans show $ (found in the 104A review, 2026-12-02). Pick the site currency in store settings, show sample products and plans in it, and say on checkout which currency is charged.
- [x] (LIVE 2026-12-03 73f88d95, #168, no migration: /about's server HTML now reads 20 %, 14, 12 and 1,500; a fresh load measured the figure at 1655px, off screen, at mount and counted it up from 0 when scrolled to; a figure on screen at load keeps its number) UX: figures that count up (`CountUp` in the site kit) render 0 in the server HTML until they scroll into view, so crawlers, link previews and readers without JavaScript see /about's "Counted in the code" as 0%, 0, 0, 0. Render the real figure on the server, and count up from zero after hydration only for a figure still off screen (found 2026-12-03 verifying PRD 78 part A2)
- [x] UX (deep pass at the 118–124 wave boundary, 2026-12-05; LIVE 2026-12-05 f2c32f67, #239, no migration: production CSS has the reset leaving out `.pl-card` and `.nl-ep-player`, and `.site` sets `color-scheme: light`): a newsletter post's poll answers and podcast scrubber are drawn bare by the site's form reset (answers in a one-letter column, no scrubber track); the chat, DM and live room composers wipe anything typed while a message is sending; poll radios look already ticked when the phone is in dark mode.
- [x] UX (wave pass; LIVE f5c36965, #241, server live with #244 110dbb5e): Install site template leaves /community ("The community has no spaces yet") and the newsletter empty; only the site patch added their samples.
- [x] UX (wave pass, worst for a buyer's first member; LIVE 9d7ef90c, #242): "Join with a free account" and "Start for free" toward the community take a new member through four app onboarding steps (about you, create a workspace with no skip, invite your team, ⌘K tips) before the community, while the copy says "Two quick questions". Someone joining the community should go straight in (`features/onboarding/page.tsx`, `features/members/landing.ts`). M.
- [x] (LIVE 2026-12-07 dc713e6f (#271): every trend chart; an empty one draws the zero line alone and no tick repeats the one above it. Verified in production's demo: the Revenue chart's axis reads £0.00 once) UX: Analytics → Revenue with no MRR yet draws its chart axis as £0.00, £0.01, £0.01 (seen in production's demo 2026-12-07); an empty chart should show one zero line or a plain axis (`features/admin/revenue-report.tsx`). S.
- [x] (LIVE 2026-12-07 69a79942 (#277): a visitor's "Get started" stays in the phone header beside the menu with the brand truncating first, and a top announcement bar under 480px drops its Built with line (155px to 127px on production); the hero's own button still sits under the cookie banner) UX (wave pass): the phone home page has no sign-up or pricing call to action on the first screen; the first sign-up link is about 11,000px down, "Get started" is only in the menu, and the announcement bar takes about 150px (site template hero, site header). S.
- [x] (live 2026-12-07, #273: the auth pages carry the site's mark and name, with copy that follows where the person is going) UX (wave pass): the sign-up page leaves the site's brand (blue hex logo, not the site's mark) and uses team-tool copy ("Work email", "Cancel any time", a "Design system" link), even on the way to the community (`features/auth/forms.tsx`). M.
- [x] (live 2026-12-07, #274, no migration: **New message** in the inbox finds members by name and opens a conversation; it offers only people who made a profile or posted, never by email; checked in production: the route answers 401 signed out, the read-only demo account is told it can't send) UX (wave pass): no way to start a DM in a new community: "Message" is only on directory cards, the directory reads "No member profiles yet", and the inbox has no new-message picker (`community/messages.tsx`, `community/belong.tsx`). M.
- [~] (building since 2026-12-07, builder agent, branch `autopilot/ux-chat-thread`, dbs `starter_ct_*`, ports 4366/4367, migration 0143 reserved if needed) UX (wave pass): opening a chat thread leaves the chat for a full post page with the rich-text editor and post moderation (Pin, Close, Hide, Delete, Mute, Earlier versions); a chat thread should open beside the chat. M–L.
- [x] UX (wave pass): a live or about-to-start event isn't shown in the feed (only under Events, "On now" below "Coming up"); the live page still asks "Are you going?"; on a phone the video scrolls away from the chat. M. Fixed 2026-12-06: **On now** (on, or starting within 15 minutes) leads the community's feed and the events page; while it's on the page shows **Who's going** and offers **Join in** for the meeting's link instead of asking; on a phone the stream sticks under the header above the chat. LIVE 785b28298 (#267), verified on production: both deploys run it, the events and community docs show the new text, the live bundle has On now (nothing is on now there, so the events page rightly shows none).
- [x] UX (wave pass; LIVE 2026-12-05 in #247, template point 71 applied on production): members' home on a phone says "Welcome back" on a first visit, shows "Nothing here yet" twice, puts "Start here" under the profile form, and says "The link is in the email we sent" when email is off (`members/blocks.tsx`). S.
- [x] (live 2026-12-07, #273: a "Welcome a new member" starter comes first; starters, the editor, Turn on and the list say when a trigger can't fire, store purchases included) UX (wave pass): Automations → For people's four starters all need billing or courses; "Welcome to Pro" turns on with no warning that its trigger can't fire while billing is off; there's no welcome starter for new members. S.
- [x] (LIVE 2026-12-07: a short episode reads "4 sec" and signed-in people see "Your account" in the site header (#273); the five community ones 8a22d9d5 (#276): the Chat kind's hint, join questions wait to be written, the search box keeps room on a phone (290px at 390), the Edit page bar slides away while typing in the room, the pinned message shows once with focus kept after Pin/Unpin/Hide; no migration) UX (wave pass, small ones): the Chat kind's hint says "Members post and reply"; a join question shows "Write something" before the admin has typed one; a 4-second episode reads "1 min"; the community search box is cut off on a phone; the page editor's toolbar covers the host's composer in the live room; the pinned message shows twice in the room; signed-in people still see "Get started" in the site header. S.

## Parking lot

- Affiliate commission cap: an option on the program to earn only on the part of a long invoice
  (a yearly one) that falls inside the commission window (user, 2026-12-05: "or it should be an
  option idk"). Today commission is earned on what's paid.

- PRD 119 (switch from Circle and Skool) and PRD 100 part D (imports finished): parked by the user on 2026-12-04, "i dont really care so much about importing from other platforms right now because its more to upkeep".

- PRD 76 — CMS collections: parked 2026-11-29 by the user ("cms collections i dont know if i
  really give a shit about it because we're building properly like... developers"). Content
  types stay in code; the PRD stays on file in case that changes.

