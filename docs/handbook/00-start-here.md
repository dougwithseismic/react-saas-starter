---
title: Start here
summary: What the starter is, a map of every part, and how people and agents should work in this repo.
area: Start
order: 0
---

## What the starter is

A full-stack codebase for a subscription business. You clone it, rename it, set your plans and
prices, and deploy. It already has:

- accounts and sign-in (Better Auth) by password, emailed link, passkey, Google or GitHub,
  with two-factor, several accounts per device, email verification and password reset;
- organisations with members, roles and invitations;
- Stripe billing per organisation, with plans and entitlements;
- members-only pages, folders, sections and answers behind a paywall that sells those plans,
  with free reads a month, free with an email and early access;
- an affiliate program with commissions, statements and payouts;
- an admin panel for users, organisations, subscriptions, pages, experiments and affiliates;
- a marketing site whose pages are edited in the browser and served as finished HTML, with a
  sitemap, robots and llms files for search engines and assistants;
- A/B and multi-armed experiments on those pages;
- PostHog analytics, and email through one provider (Resend or Amazon SES) with every
  template in the repo, both optional.

The stack is a React app (Vite, TanStack Router and Query, Tailwind) in `apps/web`, a Hono API
in `apps/server`, and Postgres through Drizzle in `packages/db`. Shared types and business rules
live in `packages/contracts`. It is a pnpm and Turborepo monorepo.

This handbook lives in `docs/handbook/`. Admins read it at Admin → Docs. Agents read the files
directly.

## Map of the parts

Pages are grouped by their `area`.

Start

- [Start here](start-here): this page.
- [Getting started](getting-started): from an empty folder to your copy running locally and on Railway, in one sitting.
- [Spin up a new business](new-business): the ordered checklist from clone to first paying customer.

Platform

- [Architecture and conventions](architecture): apps, packages, the request path and where new code goes.
- [Auth and organisations](auth-and-organisations): Better Auth sessions, organisations, members, invitations and the app-wide `role`.
- [Email](email): one provider (Resend or Amazon SES) for every email; account mail from `EMAIL_FROM` on `mail.`, each kind a React Email template in `packages/emails`, and the newsletter from `news.`.
- [Analytics](analytics): first-party event registry in Postgres across all modules, `window.dataLayer` + Google Consent Mode v2, PostHog client + server parity, first-party tracking reverse proxy (`/api/t/*`), real-user speed, MRR/revenue, and guides for adding new events or analytics providers.
- [Hooks and guards](hooks): the buyer's own code in `apps/server/src/app`, run on the app's events through an outbox with retries, guards before sign-up and new organisations, scheduled jobs, the buyer's own routes under `/api/app`, the buyer's own agent tools beside the starter's, replaying an event, and Admin → Developers.
- [Design workspace](design-workspace): Admin → Design draws every app route, site block, UI kit component and feature component with a workshop, Pages as the pages table with every page and app screen drawn live, a map of any page joined to live cards of the blocks and components it renders, and the Map: the whole product on one canvas joined by "renders" and "links to" lines, drawn live once zoomed in, with git-status borders and Open in editor on a local development server, from a design manifest the server build writes from the code; the workshop draws a component alone at three widths in all its states, from `.workshop.tsx` files; Explore asks the admin's own agent for variants of any component and draws them live beside the current one, to apply and publish; Annotate pins notes on any part of a component and sends them to that agent, with an inbox of what's waiting; `get_design_map` gives agents the same map.

Product

- [Billing](billing): plans in `packages/contracts/src/billing.ts`, Stripe Checkout (also from a paywall), the portal and the webhook.
- [Affiliates](affiliates): applications, referral links, commissions from paid invoices and payouts.
- [Admin panel](admin-panel): the `/admin` screens and the server-side admin check.
- [Site editor](site-editor): site pages, blocks, the page editor and on-page editing, members-only pages, paywalls and their lead-ins, and coming soon and maintenance mode.
- [Experiments](experiments): split and bandit tests on site pages, goals and results.
- [Video analytics](video-analytics): the site's own player over library, YouTube and Vimeo videos, each view measured (seeks, skips, depth, milestones, the parts watched again), and admins' numbers, most-replayed curve and markers under each video and in Admin → Analytics → Videos.
- [Search engines and assistants](seo-and-crawlers): server-rendered pages, head tags and JSON-LD, robots, sitemap and llms files.
- [Public docs](public-docs): each doc's last change on main, `/docs/changes` and its feed, and coverage: what each doc declares it covers of the features, screens, settings, agent tools, API areas and server settings, what no doc covers, and the docs behind their code, in Admin → Docs → Coverage, `pnpm docs:coverage` and the `docs_coverage` tool.
- [Free tools](free-tools): calculators at `/tools` whose inputs live in the URL, and the Book a call block.
- [Comparisons and case studies](comparisons-and-case-studies): "X vs Y" and alternatives pages, and case studies that wait for the client's approval.
- [Use-case and integration pages](use-cases-and-integrations): pages for what buyers run on the starter and the services it connects to, each with demo steps and docs links.
- [Answers library](answers): buyer questions answered on their own pages, by topic and author, with search, RSS and structured data.
- [Glossary](glossary): a page per term, an A–Z index, and every mention across answers, docs and site pages linked to its definition with a hover card.
- [Audience](audience): email signups with double opt-in, the contact form's enquiries and gated downloads.
- [Outbound webhooks](webhooks): Admin → Integrations sends product events to Zapier, Make or your server, signed, retried and logged, queued from the app's event outbox beside the hooks.
- [Forms](forms): Admin → Forms builds forms with steps and rules, the Form block shows them on pages, and each form has an inbox and results.
- [Media library](media): Admin → Media and the editor's Upload and Library: files checked by their bytes, WebP sizes, srcset, stored in a bucket or on disk.
- [Automations](automations): Admin → Automations takes people through emails, waits, tags, plan access and notes to the admins from what the product records, and sends a weekly report, publish notices and a site audit by email, Slack or webhook.
- [Store](store): Admin → Store's products, variants and categories, and their server-rendered pages at `/products/…` and `/shop/…`, designed in the editor; the cart and checkout; orders fulfilled, cancelled and refunded in Admin → Store → Orders, with download links and Account → Orders.
- [Bookings](bookings): paid one-to-one sessions from the host's weekly hours and time off in their time zone; booking types with a length, a price or free, a meeting link, a buffer and notice; `/book` and `/book/<slug>` with the open times in the booker's zone; free ones confirmed at once and paid ones through the store's Stripe checkout with the slot held 15 minutes and confirmed by the webhook; never two bookings in one slot; emails with an .ics file; move or cancel by the booking's signed link, a paid one refunded in full; Admin → Bookings.
- [License keys](licenses): a key per unit of a download or bundle with the setting, made when Stripe's webhook pays the order and revoked by a full refund; three public calls (validate, activate, deactivate) that need no sign-in, answer any origin and are rate-limited; Admin → Store → Licenses to search, disable and free activations; keys in the order email, after checkout and in Account → Orders.
- [Product feeds and conversion tracking](product-feeds): Admin → Store → Feeds builds catalogue feeds for Meta, Google Merchant Center, Pinterest and TikTok (each in its platform's format, with its setup steps) with bad rows held back and a builder of rules, templates and labels; unified server-side conversion dispatching across Meta CAPI, Pinterest CAPI, TikTok Events API, GA4 Measurement Protocol, and Server-Side GTM for all 11 canonical revenue & soft events through the first-party `/api/t/*` proxy, plus a 7-step guide for adding new conversion platforms.
- [Courses](courses): Admin → Courses' modules and lessons, each lesson a page made in the editor, sealed on the server for visitors the course doesn't open for or until its timer opens it, with the player, progress, quizzes, cohorts, the Students tab, course emails, certificates of completion, the Analytics tab's completion funnel and revenue, a course sold alone in the store, the course page and player in the site's other languages, courses and students imported from Kajabi and Teachable with a dry run first, and the sample course and its lesson clips.
- [Newsletter](newsletter): Admin → Newsletter's posts, published to `/newsletter` and emailed to confirmed subscribers from your own domain, with paid posts behind a paywall break, one-click unsubscribe and honest results.
- [Feature pages and demos](feature-pages): the feature catalogue's page per feature, the header's Features menu, the home bands and `/demos`, and the test that names what a shipped feature lacks.
- [Members' home](members-home): each signed-in member's own page at `/home`, designed in the editor and rendered on the server for them: where to pick up, their courses, downloads, membership with Manage billing and a two-step cancel, orders and email choices; and where a sign-in from the site lands.
- [Community](community): members' spaces at `/community` (discussion, announcements or a course's students, opened by plan, feature or enrolment) with posts, threads, mentions, reactions, unread markers, search and the header's bell; moderators per space, checked on the server and audited; Admin → Community.
- [Events](events): one event model with an audience (anyone at `/events`, unlisted by link, or a space's members); Admin → Events' list, grid and editor; server-rendered `/events` and `/events/<slug>` designed in the site editor with schema.org `Event`; free registration by name and email with a waitlist, a signed link that cancels, reminders and the newsletter's double opt-in.
- [Verified reviews](reviews): ratings and a few words on a product, a course or the community, only from a buyer, a student who finished or a member for long enough, one each, each saying why it's verified; asked once in members' home and by email, shown by the Reviews block with the rating in structured data, and hidden (never edited) from Admin → Reviews.
- [Support chat](support): a chat bubble on the site and in the app, answered from Admin → Support; visitors known by a signed cookie until they sign in, notes kept from customers, unread replies emailed once with a link back, live on the real-time channel.
- [Short links and QR codes](short-links): Admin → Links makes `/go/<key>` links whose destination can change while the printed QR code stays the same, with UTM tags, history and restore, scheduled swaps, expiry with a fallback, clicks and scans recorded in the background, sign-ups, subscriptions and orders within 30 days credited to the last link followed, QR codes in SVG, PNG and a print-sheet PDF checked to scan, a daily health check, and Analytics → Links; a Share button on pages, posts, products, courses and events makes a link that follows the thing, with share cards, a destination per device and rotation between destinations that can pick its winner; links come in and go out as CSV, and agents list, make, swap and read them with five tools; a destination on a page with an A/B test can open one variant, its people kept out of the test's results and shown by link; the site's own short domain (go.example.com/<key>) once its DNS reaches the site, and links moved from Bitly, Rebrandly, Short.io and Dub by CSV or API key.

Operate

- [Deployment](deployment): Railway, Docker Compose, Caddy and migrations.
- [Testing and gates](testing): `pnpm verify`, integration tests, Playwright and hooks.
- [Agent tools](agent-tools): tools that let agents drive the app, the buyer's own included.
- [Status page](status): `/status`. The server checks every part each minute, keeps 90 days of uptime bars, and lists incidents that admins post or agents draft for approval. Incidents also go out in an RSS feed, and the footer shows a dot while something is wrong.
- [Running the content roadmap](content-roadmap): where each step of the content roadmap lives in Admin, and the monthly Search Console and assistant checks.
- [Forking, modules and linear upgrades](forking-and-upgrades): pick active modules in `packages/contracts/src/app/modules.ts`, keep custom tables in the isolated PostgreSQL `app` schema (`packages/db/src/schema/app/` and `drizzle-app/`), register custom Admin and App pages in `apps/web/src/app/extensions.tsx`, check boundaries with `pnpm check:boundaries`, and upgrade Core linearly with `pnpm starter:upgrade`.

Reference

- [Reference](reference): API routes, environment variables and site blocks, generated from the code.

## How to work in this repo as an agent

1. Read `AGENTS.md` at the repo root. Its rules apply to every change.
2. Find the page above for the part you are changing. Read its "Where it lives" list before you
   open code, so you change the right files.
3. Follow the page's "Change it" recipe for your task. If no recipe fits, follow the nearest one
   and the conventions in [Architecture and conventions](architecture).
4. Respect the page's "Rules" section. These are the things that break the product or its
   security when ignored.
5. Run the page's "Check it" commands, then `pnpm verify` from the repo root.
6. Do not commit or push unless the person you work for asks.

A browser agent driving the admin panel needs an admin account (see the first admin step in
[Spin up a new business](new-business)). Every `/api/admin/...` call is refused with 401 when
signed out and 403 for a user whose `role` is not `admin`.

## Page shape

Every page except this one, Getting started and the new-business checklist uses the same sections, in this order:

| Section | What it holds |
| --- | --- |
| What it does | The part's job for the business, in plain words. |
| How it works | The flow through the code. |
| Where it lives | Real paths and what each holds. |
| Change it | Recipes, one `###` heading per task, with numbered steps. |
| Rules | Constraints that must not be broken. |
| Check it | Exact commands and what to look at. |

## Key commands

| Command | What it does |
| --- | --- |
| `pnpm install` | Installs every workspace. |
| `docker compose up -d --wait` | Starts local Postgres on port 5433. |
| `pnpm dev` | Runs the web app (4300) and the API (4301). |
| `pnpm db:migrate` | Applies migrations from `packages/db/drizzle` (needs `DATABASE_URL`). |
| `pnpm verify` | Lint, type checks, tests and builds. |
| `pnpm test:e2e` | Playwright against the web app with the API stubbed. |
