# Decisions

Settled choices. Add the user's new calls here with the date; don't relitigate these.

## How autopilot runs here

- **Status:** Paused (2026-12-13, AI Agent & Crawler Analytics wave complete across PRs #409–#410 and migration `0191_ai-crawler-visits.sql` — PRD 185 `b2880934b` server-side zero-PII AI crawler & live-fetch capture engine, 25+ bot registry with `user_fetch`/`search`/`training` intents, AI-to-human referral loop, live `robots.txt` posture audit, labelled demo sample report, and `/api/admin/analytics/ai-agents` + CSV export; PRD 186 `920124113` `Admin → Analytics → AI agents` dashboard with drillable `DataTable` v2 tables & URL filters, 1-click Site Settings AI crawler `robots.txt` policy presets, read-only `analytics_ai_agents` MCP tool, Playwright desktop + mobile e2e, and updated handbook docs; all verified live on https://starter.withseismic.com with 0 console/network errors; zero planned PRDs remain open). Before this: Running (2026-12-13, user kicked off the AI Agent & Crawler Analytics wave on autopilot: "Do we have ai agent tracking in analytics like useragent checks etc? so we know which pages and how many over all are visitir? ... Envoke autopilot to plan and eliver on a full feature set for that" — PRDs 185–186: server-side zero-PII AI crawler & live-fetch capture engine with `robots.txt` posture & AI-to-human referral loop, `Admin → Analytics → AI agents` dashboard with CSV export & URL filters, 1-click Site Settings AI crawler policy presets, `analytics_ai_agents` MCP tool, and docs). Before this: Paused (2026-12-13, Forkable Platform wave complete across PRs #405–#408 — PRD 182 `c7ca47738` declarative module manifest `defineModules` + server/scheduler/MCP/Admin enforcement + `Admin → Developers → Platform`, PRD 183 `6c584b2ca` isolated `pgSchema("app")` + dual Drizzle migrator `drizzle.__app_migrations` + `defineWebApp` + `pnpm check:boundaries` in `pnpm verify`, PRD 184 `56aa37789` linear release upgrades `pnpm starter:upgrade` replacing removed `packages/starter-take` + updated `/docs/take-new-features` & `docs/handbook/50-forking-and-upgrades.md`, and fresh-fork rehearsal hardening PR #408 `95c602e34`; all verified live on https://starter.withseismic.com). Before this: Running (2026-12-13, user kicked off the Forkable Platform wave on autopilot after researching industry patterns: "How do others do the picking of features, then? Because I think probably we should deprecate or even remove that in place of something tested, like a tested pattern for number one. for number two., same as above. we want a solved pattern for this. Lets do the research please then implement with /autopilot" — PRDs 182–184: declarative module manifest `defineModules` with presets & server/admin/MCP enforcement, isolated custom `app` Postgres schema + dual Drizzle migrator + `defineWebApp` + `pnpm check:boundaries`, and linear release upgrades `pnpm starter:upgrade` replacing PRD cherry-picking `starter:take`). Before this: Paused (2026-12-12, 100% Stripe-Optional Payments & Commerce wave complete across PRs #401–#403 — PRD 179 zero-Stripe Setup/Status/Automations readiness & subscription parity (`listInvoices`, `pauseSubscription`, `updateSeats`, `switchInterval`, provider-aware Billing copy), PRD 180 provider-agnostic one-time checkout, refunds & webhook fulfillment for Credit Top-Ups, Gift Memberships & Paid 1:1 Bookings/Packages, and PRD 181 provider-agnostic hosted Store Checkout with server-applied discounts & updated `/docs/payment-providers`; zero planned PRDs remain open). Before this: Running (2026-12-12, user kicked off the 100% Stripe-Optional Payments & Commerce wave on autopilot: PRDs 179–181 — provider-agnostic Setup/Status/Automations readiness & subscription parity (`listInvoices`, `pauseSubscription`, `updateSeats`, `switchInterval`), provider-agnostic one-time checkout & refunds for Credit Top-Ups, Gift Memberships & Paid 1:1 Bookings/Packages, and provider-agnostic Hosted MoR Store Checkout across Paddle, Lemon Squeezy, and Whop with zero Stripe keys required). Before this: Paused (2026-12-12, Multi-Provider Payments & Merchant of Record wave complete across PRs #397–#399 and migration `0190_payment-providers.sql` — PRD 176 + PRD 154 Part A pluggable `PaymentProviderAdapter` registry, Stripe Managed Payments MoR with tax codes & mixed-cart fallback, and `Admin → Subscriptions → Payment providers` console; PRD 177 Paddle Billing & Lemon Squeezy MoR adapters; PRD 178 + PRD 154 Part B Whop Payments MoR adapter, `/docs/payment-providers`, `/docs/leaving-lemon-squeezy`, and 6 updated comparison pages; zero planned PRDs remain open). Before this: Running (2026-12-12, user unblocked PRD 154 and kicked off the Multi-Provider Payments & Merchant of Record wave on autopilot: "Dont worry about existing subs, nobody is using this yet. Do you think its worth doing? I think also we should implement Sqeezy and paddle, and maybe even whop payments too. autom ode" — PRDs 154 & 176–178: pluggable `PaymentProviderAdapter` architecture, Stripe Managed Payments MoR with tax codes & mixed-cart fallback, Paddle Billing, Lemon Squeezy, Whop Payments, `Admin → Subscriptions → Providers` console, comparison page updates, and MoR setup/migration docs). Before this: Paused (2026-12-12, Security-First Dual Customer & Admin API + MCP Platform wave complete across PRs #393–#396 and migrations `0187`–`0189` — PRD 172 scoped Admin API keys + dual-auth Admin REST/MCP, PRD 173 Public Customer REST API v1 `/api/v1/*` + granular org scopes + `/docs/api-v1`, PRD 174 isolated Customer MCP Server `POST /api/v1/mcp` + 18 tenant-pinned tools + `/organisation/api` MCP Connect card, and PRD 175 UGC prompt-injection framing + persisted kill-switch policies + `Admin → Developers → Security` + `/docs/customer-and-admin-api` & `/docs/mcp-security`; only PRD 154 waits on the user in `Needs you`). Before this: Running (2026-12-12, user kicked off the Security-First Dual Customer & Admin API + MCP Platform wave on autopilot: "we need to expose an MCP and an API so that customers can use and interact with lots of stuff on the app, but also, as an admin, I can also do this. I think, in the interest of safety, maybe we really have to think about security there. Write this all up as a PRD wave, I believe, whilst you complete the rest. Keep going on autopilot." — PRDs 172–175: Scoped Admin API Keys + Dual-Auth Admin REST/MCP, Public Customer REST API v1 + Granular Org Scopes, Isolated Customer MCP Server `/api/v1/mcp`, and MCP/API Security Guardrails + Policy Engine + Security Console + Docs). Before this: Paused (2026-12-12, PRD 171 Unified Admin Tables & UI Polish wave complete across PRs #388–#392 — DataTable v2 + KpiGrid/KpiCard, Core People/Billing/Ops, Analytics & all 10 report suites, Content/Store/Bookings/Courses/Forms, Events/Newsletter/Audience/Affiliates/Links/Paywalls, all raw admin `<select>`s replaced, and global static regression guard active across all 25 admin directories; only PRD 154 waits on the user in `Needs you`). Before this: Running (2026-12-12, user kicked off PRD 171 on autopilot: "Ok lets smash it autopilot go" — unifying every legacy admin `<Table>` and raw `<select>` onto `@repo/ui` `DataTable` v2 + `KpiGrid`/`KpiCard` across Core People/Billing/Ops, Analytics & all 10 reports, and Content/Commerce/Growth, plus a static regression guard). Before this: Paused (2026-12-12, Operator Growth & Monetisation wave complete — PR #385 light syntax highlighting, API reference hover cards & updated Hooks docs, PR #386 PRD 170 Activation Checklist, Customer Health Score, Churn Radar & In-App NPS (`0185_customer-health.sql`), and PR #387 PRD 169 Credit / Token Wallet & Prepaid Top-Up Packs (`0186_credits.sql`) are all merged and deployed on https://starter.withseismic.com; only PRD 154 waits on the user in `Needs you`). Before this: Running (2026-12-12, user kicked off the Operator Growth & Monetisation wave on autopilot: "Lets go into autopilot mode and deliver solid implemntations for #1 from your above list - credits. And #2." — shipping light syntax highlighting + API hover cards + hooks docs update, PRD 169 Credit / Token Wallet & Prepaid Top-Up Packs, and PRD 170 Activation Checklist, Customer Health Score, Churn Radar & In-App NPS). Before this: Paused (2026-12-12, SaaS Power-Ups & Extensible Patterns Wave complete — PRDs 163–168 across PRs #377–#384 and migrations `0180`–`0184` are all merged and verified live on https://starter.withseismic.com: extensible server wiring, overlap-guarded `TaskScheduler`, shared billing wiring, Workers health tab, modular `agent-tools/tools.ts` & `routes/index.ts`, org-scoped API keys & self-serve org webhooks, failed-payment dunning & cancel-save/pause flows, runtime feature flags & gradual rollouts, public roadmap & MRR-weighted feature voting, unified app-wide notification center & B2B Stripe Tax/VAT ID collection; only PRD 154 waits on the user in `Needs you`). Before this: Running (2026-12-12, user kicked off the SaaS Power-Ups & Extensible Patterns wave on autopilot: "Yeah I trust you to get it done with autopilot if you like. all of that needs doing" — PRDs 163–168: extensible server wiring + background task scheduler + Workers health + PRD 162 test fixes + modular routes/agent-tools, org-scoped customer API keys & self-serve org webhooks, dunning & cancel-save/pause flows, runtime feature flags & gradual rollouts, public roadmap & MRR-weighted feature voting, unified app-wide notification center & B2B Stripe Tax/VAT IDs). Before this: Paused (2026-12-11, PRD 162 complete — Parts A (`5efd91d22`, PR #373), B (`0b36eb2e2`, PR #374), and C (`f4e5f883f`, PR #375) are all merged and live on https://starter.withseismic.com: complete first-party analytics registry, PostHog server-event parity, `window.dataLayer` + Google Consent Mode v2, multi-platform server conversion dispatcher across Meta/Pinterest/TikTok/GA4 MP/sGTM for all 11 canonical revenue & soft events, SSRF-proof first-party tracking reverse proxy `/api/t/*`, and upgraded Admin Events console; only PRD 154 waits on the user in `Needs you`). Before this: Running (2026-12-11, user kicked off PRD 162 on autopilot: complete first-party analytics event registry across all modules, PostHog server-event parity, structured `window.dataLayer` for GTM/GA4 + Consent Mode v2, multi-platform server-side conversion dispatcher across Meta/Pinterest/TikTok/GA4 MP/sGTM for all revenue and soft events, and a first-party tracking reverse proxy `/api/t/*`). Before this: Paused (2026-12-11, Solid-Starter Wave complete: PRDs 157–161, the #356 review fix batch, and the user's 2026-12-11 mid-wave calls — PRs #357–#372 — are all merged and live on https://starter.withseismic.com; only PRD 154 waits on the user in `Needs you`). Before this: Running (2026-12-11, the user pulled `origin/main` and kicked off a craft & quality wave on autopilot: wrap up as a client-ready starter that's easy to build on top of — shared `@tanstack/react-table` `DataTable` (10 rows/page by default) and searchable `Combobox` in `@repo/ui`, a clean tabbed `Admin → Developers`, a better Experiments flow with searchable page combobox and multi-page support, Framer page designer everywhere including remaining gaps, and breaking down the worst multi-thousand-line God files: PRDs 157–160 + #356 review fix batch). Before this: Running (2026-12-10, the user ran `/autopilot` with a new brief: event page templates in the full editor, filled from the event's fields, previewed with a chosen event, one design per event, rich text for events, and "this dynamic setup... for everything that we have": the wave "pages built from your data", PRDs 155 and 156). Before this: Paused (2026-12-10, the user: "let's finish off the open and planned prds. then when it's all shipped, let's pause and reflect"). Every planned PRD is live apart from PRD 154, which waits on the user (local currencies against GBP only). `/autopilot resume` restarts. Before this: Running (2026-12-09, the user: "autopilot resume gogogigi"): no pause after the support wave. Land 143 B1/B2, build PRD 145 (on-brand email, templates, campaigns, onboarding) and PRD 135, then carry on down the backlog. Before that: Running (2026-12-08, the user: "You can start it with autopilot, please, and remember, you can use multiple sub-agents to get the work done faster."): the support wave (PRDs 140–143, `docs/BACKLOG.md`, "Wave: talk to your customers"), with side sessions and builders. Then the user, the same day: "use autopilot pause once you've delivered all of the currently open PRD work" and "I think you can create sub-sessions to complete the 140, 141, and 143": finish PRDs 140–143 with side sessions, then pause. Before that: Paused (2026-12-07, after shipping everything built: "Don't start PRD 135. I just need you to now ship everything that you've done."). Live: 83 B, the launch small ones, 136, 138, 139, PRD 133 parts A and B with its content fixes (part C dropped), and the /simplify pass (#285). Open: PRDs 134, 135 and 137, the follow-ups row, PRD 99's event replays and Needs you (98 B, 106 A2, 115 B). The home page was replaced from the template over the owner's draft at their word ("Replace the home page", 2026-12-07). `/autopilot resume` restarts the loop. Before that: running, shipping only (user 2026-12-07, later: "Don't start PRD 135. I just need you to now ship everything that you've done."): nothing new starts. Land what is built or being built (83 B, the launch small ones, 133 as far as its builder has got, 138, 139, 136), run /simplify over what shipped, ship that, then set Status to Paused. PRDs 134, 135, 137, the follow-ups row and PRD 99's event replays stay open. Earlier the same day: closing out (user 2026-12-07: "Time to now finish off all of the PRDs, and when you've finished and shipped, everything's happy with /simplify. We're going to deliver on those and then pause."): land the open PRs (83 B, the launch small ones, 133 A to C, 138, 139), build PRDs 134, 135, 136 and 137, the follow-ups row and PRD 99's event replays as lessons; parts that wait on the user (98 B, 106 A2, 115 B) stay in Needs you. Then run /simplify over everything shipped in this wave, ship what it changes, and set Status to Paused. Before that: running again from 2026-12-06 evening ("bro we need autopilot and to fix all of it thanks", after the day's report listed what PRD 131 left unfixed): fix every open item logged that day first, then carry on down the backlog. It had been paused for under an hour that day at the user's word ("pause after youve managed to complete and merge and get live"). Before that: Running (since 2026-11-28; on 2026-12-03 the user asked to "complete everything currently written with /autopilot", with side sessions allowed: see the wave in BACKLOG). On 2026-12-04 the user closed the wave ("land them and let them complete all the open PRDs we have. Dont write any more though"): land the open PRs, let the lanes finish the PRD parts already written (100 C2, 102 D, 103 C2, PRD 70), write no new PRDs or parts, then stop the lanes and the loop. Later on 2026-12-04 the user asked for one more ("Land the rest please. One thing that we will need is an autopilot that builds out the documentation for the entire thing ... docs should be a feature"): PRD 117, docs as a feature and a docs autopilot, built by a docs lane after the wave's last PRs land. Parts that wait on the user (83 B, 89 C, 98 B, 104 C, 106 A2, 115 B) stay in Needs you (89 C and 104 C, the main video, closed 2026-12-06: the user kept the montage). Ending (user call 2026-11-30: "ship them as they land and then when we have nothing new to complete, lets call it a day. The last one will be to create some demos of every single feature ... and then have one main demo video"): ship 82B, 87A and the 83A polish, finish the user's open asks (87B, 88, then PRD 90 organisation settings and PRD 91 the marketing site selling every feature, both asked 2026-11-30, and PRD 92 coming soon and maintenance mode, asked 2026-11-30, and PRD 93 the store, asked 2026-11-30), then PRD 89 (feature demos and the main video) with PRD 91's clips on every page last, then stop the loop. On 2026-12-01 the user added the creator platform wave (PRDs 99–103 and 93 part D, planned in `docs/BACKLOG.md`); it runs before the demos, so they cover it too. Later on 2026-12-01 the user brought the demo work forward ("remember to pick up the video work too"): PRD 104 gives every live feature a page, a Features menu entry, a place on the home page and a clip now, and each new PRD ships its own; only the main video (PRD 89C) stays last. The user also asked (2026-12-01) for the marketing site to "show all features off properly": PRD 106 runs every feature a visitor can meet live on starter.withseismic.com, tastefully (one interruption per visit, no invented proof), each marked with what it's built with. Later on 2026-12-04 the user reopened newsletter and community work: "what other features are we possibly missing on the newsletter and community front... Start up those subsections with autopilot to start delivery on some of the key things that we're missing there... we should start working on how we make our core product better", and "If events are live, then we need a page and demo usage on the starter". So new PRDs (or parts) for newsletter and community gaps are allowed again, starting with PRD 102 part E (events on show). Then (2026-12-04) the user parked imports and asked for the rest: "i dont really care so much about importing from other platforms right now because its more to upkeep know. but lets deliver everything thats planned". PRD 119 and PRD 100 part D go to the parking lot, PRD 122 drops its Substack import, and PRD 118 part C (the live room) is a go. Part C3 of PRD 100, already built, still lands. On 2026-12-05 the user called the close-out: "When open prds are finished and all sessions are feeling good, we can close out for the day." The lanes finish the PRD parts already in flight (123 B in #246, 126 A1 in #243 and its claimed part A2, 125, and the PRD 128 demo lesson), and the lead finishes its claimed UX row; nobody claims anything new (PRD 127 and the unclaimed UX rows wait). Once those are live and the lanes report clean, the lanes stop and the loop stops with a final report. On 2026-12-06 the user restarted it for the page editor ("With Autopilot, I want you to go through that and build all of the style stuff"), after comparing our editor with Framer's: PRD 130, the inspector and layers, parts A to C in order. Later that day the user added PRD 131 (bulk actions in the media library: "sometimes you just want to … delete them all, but then they might be used elsewhere"), then "get all features and polish complete and ship it too", then the pause above.
- **Ship rights:** granted on 2026-11-28 ("i give you ship rights yes."). Autopilot may push to
  GitHub's `main`, merge and deploy to the Railway project below without asking, and install or
  patch site pages in production through `railway ssh`. Never bypass branch protection, and
  never set passwords or secrets: the user sets those. One exception, on 2026-12-04: the user
  had autopilot generate the web push keys ("please generate the keys for me i give you full
  permission"). `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT`
  (`https://starter.withseismic.com`) are set on the `server` service, and no copy is kept.
- **Base branch:** `main`. Claims are made in `docs/BACKLOG.md` on the base branch.
- **Deploy targets:** Railway project `react-saas-starter` (5e10994d-94a2-407d-b5b7-fba9ca0ad710),
  environment `production` (1ef231c6-3448-4b89-80f3-68bfd6a6d413), services `web`, `server` and
  `Postgres`. Pushes to `main` deploy `web` and `server` from GitHub; the result shows as commit
  statuses. The demo is at https://starter.withseismic.com, with https://api.starter.withseismic.com
  (API and Scalar) and https://mcp.starter.withseismic.com (MCP), all custom domains on `web`
  (port 8080). DNS is on Cloudflare (withseismic.com), CNAMEs and `_railway-verify` TXT records,
  DNS only. `web` sets `API_HOST` and `MCP_HOST`; `server` sets `MCP_URL`, and `APP_ORIGIN` and
  `BETTER_AUTH_URL` to https://starter.withseismic.com. On 2026-11-28 the `Postgres` service,
  which had no deployment since 2026-11-01, was redeployed with its volume intact. `README` documents the one-click Railway template.
- **The real surface:** the web app on :4300 and the API on :4301 locally (configs in
  `.claude/launch.json`), against Docker Postgres `saas-starter-pages-test` on 127.0.0.1:5499
  (`starter_dev`, `starter_test`). Check pages in the browser pane as text; hit the API with curl.
- **Test account:** a dev admin exists in `starter_dev` (admin access is the user `role`
  column); its credentials are not kept in the repo. Local servers on other ports share
  localhost cookies, so a side session's sign-in can sign the pane out.
- **Third-party services:** Stripe test mode only; tests never call Stripe (signed fixtures).
- **Forkable platform architecture (2026-12-13, research in `docs/research/2026-12-13-forkable-modules-and-upgrades.md`):**
  - Replace PRD cherry-picking (`pnpm starter:take`) with two industry-proven patterns: (1) a single declarative module manifest (`packages/contracts/src/app/modules.ts`, `defineModules` with presets `all|saas|creator|commerce|minimal` + dependency resolution, enforced across server routes, scheduler, MCP tools, Admin nav and search) so buyers enable only the optional modules they need without 40 micro-packages; and (2) linear release upgrades (`pnpm starter:upgrade`) onto an `upgrade/<ref>` branch that automatically preserve all protected buyer `app/` zones and report Core drift.
  - Isolate buyer custom database tables in PostgreSQL `pgSchema("app")` (`packages/db/src/schema/app/`) with a dedicated Drizzle config (`drizzle.app.config.ts`), migration folder (`packages/db/drizzle-app/`), and migration journal (`app.__app_migrations`) so upstream Core migrations (`packages/db/drizzle/`) never collide with buyer migrations. Extend Core entities via 1:1 FK extension tables in `app`, never by mutating Core tables.
  - Enforce boundaries automatically with `pnpm check:boundaries` inside `pnpm verify`.
- **Changelog voice (2026-12-12):** Write every `CHANGELOG.md` entry for non-technical readers, leading with the feature and its concrete value (no SQL table names, migration numbers, internal component/file names, or raw HTTP/crypto jargon).

## Product

- A React SaaS starter: auth, organisations, billing, affiliates, an admin panel and a
  Framer-style page editor that edits the marketing site in place (PRDs 18–21).
- Experiments (PRD 22): page and section A/B and multi-armed tests built in the same editor,
  with goals (click, visit, sign-up, subscribe), fixed split or Thompson-sampling bandit, and
  results over time. Admins never count; bots get the control. On 2026-12-11 (PR #365), the user
  promoted **Compare variants** directly into the Experiment detail top bar (not buried inside the
  `⋯` menu), confirmed Control always reflects the live page, restored the scroll-fill
  `IntroStatement` band ("We help teams launch a real product sooner…") onto the homepage, and
  added `demo-sample-data --refresh-experiment` to rebuild the demo experiment from the live
  homepage.

- AI-written content comes from the buyer's own agent, never from a model key on our server
  (user, 2026-11-29: "It should always be that an agent like Claude Code can hook in and do
  these instead"). Features that write copy (test variants, translations) expose agent tools
  over MCP/WebMCP that read the text and save a draft or a proposal; the editor shows a
  copyable prompt and the connect command. No `ANTHROPIC_API_KEY` or other provider keys.

- Framer parity (user, 2026-11-29): "I want us to get feature parity alongside Framer ... work out
  what's missing and how to create the best version possible of that feature, and deliver them
  all", with "form builders and webhooks for the forms" and "a really smooth, fucking amazing UX
  for everything". Framer's editor is the design reference for the editor and admin tools
  (measured with carbon-copy techniques; recon in `docs/parity/framer/recon/`). The wave
  (PRDs 73–83) goes ahead of PRDs 70–72.
- No CMS collections (user, 2026-11-29: "we're building properly like... developers"). Content
  types are built in code by the buyer's developers; PRD 76 is parked.
- Page designs bind to our own typed data (2026-12-10, PRD 155): an event page, and later products, posts, courses and booking types, is a design in the site editor whose layers hold that item's fields (`{event.title}`, a picture bound to the cover). Sources and their fields are one registry in code (`packages/contracts/src/data-fields.ts`); admins design how our data looks, they don't define new data, so the no-collections call stands.
- The creator platform (user, 2026-12-01): "The starter becomes the platform a founder or expert
  uses to publish, teach, sell and build a community. It runs on code and a Stripe account they
  own, and no platform takes a cut." Courses, bundles, a newsletter, members' home and community
  (PRDs 99–102, 93 part D) share the site's members, plans, pages, analytics, experiments,
  affiliates, translations and agent tools.
  - The bar is classy: it looks like the site, it's at least as good on a phone as the best course
    player and community, and it never shows fake social proof.
  - Product feeds and ad catalogues (PRD 103) come right after checkout, ahead of the wave.
- Positioning (user, 2026-12-01): keep competitor names out of the headline, and make the claim
  only once it's true.
  - The headline is "The creator platform you own."
  - The subline is "Your site, newsletter, store, courses and community in one codebase, with
    growth tools that measure every step to revenue."
  - It goes on the site once PRDs 99A, 100A, 101A and 102A are live.
  - The brand list, "Everything you'd stitch together from Framer, Substack, Kajabi and Skool.",
    goes only on the comparison pages, once shipped.
- Who it's for (user, 2026-12-03, for the comparison pages, PRD 115): people who want to own
  everything, all of the code, extend it, and "dip back in and pick up new features as you can,
  but you are not held hostage to someone else's roadmap"; comfortable with Claude Code or other
  LLM tools, wanting "a best-practise codebase that they know is going to scale with them and
  whatever teammates that they bring on", while owners who don't code still "feel like they're in
  control of their website and they're not held hostage by a custom build at all". Named
  comparisons are approved for the comparison pages.
- Home message (user, 2026-12-03, "do it all"): the home page takes the same message, replacing
  the 2026-12-01 headline. The hero reads "The platform / you own / down to the code", and the
  subline says the site, newsletter, store, courses and community are one best-practice
  codebase you extend with Claude Code, take new features into when you want them, and run from
  the editor. Competitor names still stay off the home page. Ships with PRD 115 part A.
- Who it's for on the home page (user, 2026-12-06): "Those cards, 'Build, Sell, Teach, and Run,'
  should be 'Operate the Stack is for,' and then list out everything that you would want to do"
  — newsletters, communities, courses, stores, websites and SaaS apps, each with the platforms it
  replaces (Kajabi, Skool, Substack, Circle, Ghost, Webflow, Framer, WordPress, Shopify, Lovable,
  building it yourself) and its features. This replaces "competitor names still stay off the
  home page": they're named under the hero, each linking to its comparison page, and stay out of
  the headline. A tour film of everything goes between the hero and that section. With nothing
  ticked every use shows, and an Everything badge comes first ("if nothing ticked, it should all
  be shown, and might as well put an everything pill too"), and Everything is what's ticked
  when the page opens ("by default we should have 'everything' ticked"). The uses tick like checkboxes, an
  empty box on hover and a tick when on, and a use's feature badges aren't plain links: each
  opens the feature on the row's right with more about it and a link to its page ("Instead of
  it just being a straight link there, it should show more content and then a link to see
  more").
- The home's features, biggest first (user, 2026-12-06): list the features "from biggest to
  smallest" (your own Substack, Skool or Kajabi, then e-commerce, then the rest) as "some rows,
  and then it shows stuff… as you hover". They replace the groups' card bands: every feature is a
  row ranked in `stackFeatureRanking`, ten show, and hovering one shows its clip and a link
  beside the rows. The same day: "don't do rounded edges for any of the video embeds", and the
  home is a measured copy of ideogram.ai's design (its type, spacing and list geometry), not
  an approximation, so every video embed on the site is square. Headings keep Tanker, the
  site's face before the port ("can we use the font that we had previously… because it's a
  pretty good font"), at the reference's sizes; Newsreader is gone from the site, share cards
  and certificates.
- Your design on top (user, 2026-12-08): the home page and `/features` say that every feature is
  underneath and "you skin it your way. You design the site exactly as you want… It's all code at
  the end of the day". It's driven with Claude, not WYSIWYG first, which "makes it perfect for
  building for clients, non-technical, or bigger teams": you design it in code, they run the pages
  from the editor. The home's Websites use reads "A site designed in code, edited without it".
- What's for sale (user, 2026-12-07, "Operator Stack is free, the code's on GitHub"): the product
  itself costs nothing; the code is the public template at
  https://github.com/dougwithseismic/react-saas-starter. The site's main next step is Get the
  code, with Open the demo beside it. The £0, £15 and £8-a-seat plans, the shop's products and
  checkout are the demo's samples, showing what a buyer's own product can sell; the site says
  so wherever it shows them, and never asks a visitor to pay for Operator Stack.
- The name (user, 2026-12-08): the product is **WithSeismic Starter**. Asked "Call the product
  'WithSeismic Starter' and keep 'Operator Stack' as a tagline?", the answer was "Yes,
  WithSeismic Starter". This replaces the name of 2026-12-05 (PRD 133), which a check of AI
  assistants' answers found belongs to other products. Operator Stack stays only as an
  alternate name in the home page's structured data, with React SaaS Starter, and once on the
  home page as a description in lower case. The code is called public, never open source
  ("Just keep it as public because I don't want it really as open source, honestly."). The
  address, the repository's name and the design's name in code ("the Operator Stack look")
  stay. PRD 144.
- Site currency (user, 2026-12-03, "GBP for the demo site dude. Im UK"): the demo site sells and
  bills in GBP (£). Plans' labels and Stripe prices are in GBP like the shop, so one currency
  shows everywhere. Competitors' prices on the comparison pages keep the currency they publish.
- The public demo is open by design (user, 2026-12-08: "It should kind of be like, 'Hey, it's
  open, and everyone can see it,' but that's okay because it's a demo"). Real people are unlikely
  to sign up and buy there, so new features don't add masking for the read-only demo beyond what
  exists. The demo still never writes.
- No hosted multi-tenant cloud version (user, 2026-12-08: "nah lets skip it"). The product stays
  one business per deployment; don't plan a cloud wave unless the user brings it back.
- One email sender (user, 2026-12-03, "we shouldn't be forcing people to use multiple email
  senders… if resend is the way and we use React Email, then I would drop Loops completely"): the
  research (#193) found Loops' API can't send campaigns, so every email goes through Resend,
  rendered from React Email components in the repo, with SES as the fallback. Loops is removed,
  and designing emails in the product follows (PRD 116).
- Code first (user, 2026-12-01): "We're aiming for the all-in-one starter for anyone that wants to
  launch a business of some type (but also remember its code first, too, so we should also include
  things like hooks for our own code that gets registered and run like onSignUp". The buyer's own
  code lives in `apps/server/src/app/` and plugs in through one typed `defineApp` entry: hooks on
  every lifecycle event, guards, and later jobs, routes, editor blocks and agent tools (PRD 105).
  Starter modules raise events into one catalogue; they never import the buyer's code directly.
- Every feature is shown (PRD 104; user, 2026-12-01: "If it has a page, it needs a video."). A
  feature's PR ships its catalogue entry (which makes its page, its menu entry and its home band
  card), its public docs page with a `::video` line, and its clip recipe; its clip is published
  straight after it deploys. `apps/web/tests/feature-catalogue.test.ts` fails `pnpm verify` and
  names what's missing. Work still in progress is marked `status: "building"` and is asked for
  none of it.
- The store (PRD 93, user ask 2026-11-30) is a typed module in code, in Shopify's shape (products, variants, categories, cart, orders), not a CMS. Checkout is Stripe Embedded Checkout on the site's own `/checkout`; Stripe's webhook is the only writer of order payment state, as with subscriptions.
- Door sales (PRD 147 part C1, which asks for a door sale "the store keeps as a paid order") are
  the one exception: the door page writes a paid order with `store_orders.door_payment` (`cash`
  or `card`, taken outside Stripe on the venue's own reader), no Stripe session or payment
  intent, so it's never refunded through Stripe (refunded by hand) and Stripe's webhook never
  touches it.
- Affiliates earn on what's paid (user, 2026-12-05, asked about a switch to yearly late in the
  commission window: "they should earn on what gets paid I guess or it should be an option idk.
  Its a starter"): commission is earned on every invoice paid inside the commission window, so a
  yearly invoice paid in month 11 earns on the whole year. An option to cap it is parked.

## Architecture and conventions

- See `AGENTS.md`: server routes in modules, DTOs in `packages/contracts`, schema and migrations
  in `packages/db`, Better Auth owns authentication, Stripe's webhook is the only writer of
  subscription state, TanStack Query owns remote data, navigable state in router URLs.
- Gate: `TEST_DATABASE_URL=postgresql://starter:starter@127.0.0.1:5499/starter_test pnpm verify`,
  plus `cd apps/web && npx playwright test tests/e2e` for UI changes.
- 2026-12-02, the user: GitHub Actions is out of billing and won't run ("Actions wont ever recover
  becuse we're out of billing"). The gate above, run locally on the PR's head, is the merge gate,
  and every PR runs the whole e2e suite (desktop and mobile WebKit) before it merges. A PR's report
  carries the tail of both logs. Nobody waits for CI checks on GitHub.
- Charts use the dataviz reference palette as `--chart-1..8` tokens in `@repo/ui`.
- Commits: one feature per commit, explicit paths, plain messages, no co-author trailers.
