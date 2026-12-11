---
title: What's in the starter
summary: The parts the starter ships with, the stack they're built on, and which ones need an outside account before they switch on.
section: Get started
sources: package.json, deploy/.env.example, deploy/RAILWAY.md, deploy/compose.yaml, deploy/*.Dockerfile, apps/server/src/config/env.ts, packages/contracts/src/feature-catalogue.ts
---

The starter is a full-stack codebase for a subscription business. You clone it, rename it, set your plans and prices, and deploy it. Accounts, teams, billing, a marketing site you edit in the browser, A/B tests, an affiliate programme, a store, courses, a newsletter and a community are already built.

::video{demo="montage" title="A tour of the WithSeismic Starter"}

## What you get

Every part below is built in. Most work as soon as the app runs; a few switch on when you add an outside account (see below). Each has its own page in these docs, and they're grouped as on your site's `/features` page.

### Build your site

- **A page editor**: the marketing site's pages are built from blocks, edited in the full editor or on the live page, published without a deploy and served as finished HTML. See [Edit pages in place](/docs/edit-pages-in-place).
- **Reusable components** with variants and props: edit one and every copy follows. See [Reusable components](/docs/reusable-components).
- **Forms** with steps and show/hide rules, an inbox for the answers, and connections to Slack, the newsletter and your own tools. See [Forms](/docs/forms) and [Connect forms](/docs/connect-forms).
- **Overlays**: modals, slide-ins, banners and more, from over 40 ready-made ones. See [Overlays](/docs/overlays).
- **A media library** for images, PDFs, videos and captions. See [The media library](/docs/the-media-library).
- **Videos, maps, tabs and slideshows**, and **hover, press and scroll effects**. See [Videos, maps, tabs and slideshows](/docs/embeds-tabs-and-slideshows) and [Hover, press and scroll effects](/docs/hover-press-and-scroll-effects).
- **Page history**, **preview links and scheduled publishing**, and **comments and presence**, for working on pages as a team. See [Page history](/docs/page-history), [Preview links and scheduled publishing](/docs/preview-links-and-scheduling) and [Comments and presence](/docs/comments-and-presence).
- **Site search**, **languages** with each translation at its own address, and **formatted text** written as it will look. See [Site search](/docs/site-search), [Languages and translations](/docs/languages-and-translations) and [Writing formatted text](/docs/writing-formatted-text).
- **Redirects and custom code**, a **cookie banner**, **response headers and files**, and **coming soon and maintenance mode**. See [Redirects and custom code](/docs/redirects-and-custom-code), [Cookie banner](/docs/cookie-banner), [Response headers and files](/docs/headers-and-files) and [Coming soon and maintenance mode](/docs/coming-soon-and-maintenance-mode).

### Grow

- **A/B and multi-armed bandit tests** on site pages, with audiences that keep seeing what won for them. See [A/B and bandit tests](/docs/ab-and-bandit-tests).
- **First-party analytics & tracking proxy** stored in your own database across all modules, `window.dataLayer` + Google Consent Mode v2 for GTM/GA4, a first-party reverse proxy (`/api/t/*`) for PostHog, GTM, GA4 and conversions, real visitors' page speed, and email sign-ups, enquiries and gated downloads. See [Analytics and the audience](/docs/analytics-and-the-audience). Every video plays through the site's own player and is measured: how far people watch, what they skip and the parts they replay. See [Video analytics](/docs/video-analytics).
- **Sitemap, robots, llms files and share cards** for search engines and AI assistants. See [Search engines and assistants](/docs/search-engines-and-assistants).
- **An answers library, comparison pages and free tools** for the questions buyers ask before they pay, and **a glossary** that links every mention of a term to its definition. See [Answers, comparisons and free tools](/docs/answers-comparisons-and-free-tools) and [The glossary](/docs/the-glossary).
- **An affiliate programme** with groups, referral and short links, commissions from paid invoices, monthly statements and recorded payouts. See [The affiliate programme](/docs/the-affiliate-program).

### Sell

- **A store** for physical and digital products and bundles, with a cart, Stripe's checkout on your own page, and orders you fulfil from Admin. See [The store](/docs/the-store).
- **Product feeds and conversion tracking** for Meta, Google, Pinterest, TikTok, GA4 Measurement Protocol, and Server-Side GTM — with server-side revenue & soft events through a first-party proxy. See [Product feeds and conversion tracking](/docs/product-feeds-and-meta).
- **Members-only content**: lock pages, sections and answers to plans, signed-in visitors or buyers, and design the paywall everyone else sees. See [Members-only content](/docs/members-only-content).

### Teach and community

- **Courses** of modules and lessons, each lesson a page you write in the editor, with free preview lessons and a player made for phones: speed, 15-second skips, chapters, and Listen, which keeps playing with the screen off. See [Courses](/docs/courses).
- **A newsletter** at `/newsletter`, emailed from your own domain, with paid posts, and podcast episodes with a public feed for Apple Podcasts and Spotify and a private one for each paying member. See [The newsletter](/docs/the-newsletter).
- **A community** at `/community`, with spaces by plan, threads, live chat spaces and direct messages, a digest and moderation, and an app members add to their phone's home screen. See [The community](/docs/the-community).
- **Events**: calls, workshops and meetups, once or as a series, with RSVPs, reminders, a live room with the stream, a chat and a Q&A, and replays. See [Events](/docs/events).
- **A members' home** at `/home`, each signed-in member's own page. See [Members' home](/docs/members-home).

### Run

- **Accounts and sign-in** by password, emailed link, passkey, Google or GitHub, with two-factor, several accounts per browser, email verification and password reset. See [Sign-in and accounts](/docs/sign-in-and-accounts).
- **Organisations** with members, roles (owner, admin, member) and invitations. See [Organisations, members and roles](/docs/organisations-members-and-roles).
- **Single sign-on and an audit log**, for teams on Okta, Google Workspace, Microsoft Entra or any OpenID Connect provider. See [Single sign-on and the audit log](/docs/single-sign-on-and-the-audit-log).
- **Stripe billing per organisation**, with example Free, Pro and Team plans, paid monthly or yearly, and the entitlements each one grants, and plans people can buy for someone else as a gift. See [Plans and billing](/docs/plans-and-billing) and [Gift memberships](/docs/gift-memberships).
- **Email** from your own domain, with every email one you can reword in Admin. See [Email](/docs/email).
- **An admin panel** for users, organisations, subscriptions, content and an audit log, with a read-only viewer role. See [The admin panel](/docs/the-admin-panel).
- **Tools for AI agents** over MCP and WebMCP, analytics of what agents call, and an OpenAPI reference for the API. See [Agents and the API](/docs/agents-and-the-api) and [MCP analytics](/docs/mcp-analytics).
- **Automations, webhooks and alerts, and hooks**: weekly reports and site audits, signed webhooks and Slack alerts, and your own code that runs when things happen. See [Automations](/docs/automations), [Webhooks and alerts](/docs/webhooks-and-alerts) and [Hooks](/docs/hooks).
- **A one-click deploy** with the Railway template. See [Deploy to Railway](/docs/deploy-to-railway).

## The stack

| Part | Built with |
| --- | --- |
| Web app | React with Vite, TanStack Router and TanStack Query, Tailwind |
| API | Hono |
| Database | Postgres through Drizzle |
| Authentication | Better Auth |
| Payments | Stripe Checkout, the Customer Portal and webhooks |
| Email | Resend (or Amazon SES), with every email a React Email template in the repo |
| Analytics | Your own Postgres, with PostHog as an option |
| Repository | A pnpm and Turborepo monorepo |

The web app, the API and the shared types live in one repository. Plans, entitlements and the affiliate terms are each defined once and read by both the API and the web app, so the pricing page and the server never disagree.

## What needs an outside account

The app runs with none of these. Each one turns on when you add its keys.

| Service | What it switches on | Without it |
| --- | --- | --- |
| Stripe | Paid plans, Checkout, the Customer Portal, invoices | Every organisation is on Free and the billing page says billing is off |
| Resend, or Amazon SES | Every email: password reset, verification, sign-in links, invitations, audience emails, orders, courses and the newsletter | No email is sent, each feature says email isn't set up, and the sign-in page leaves out emailed links |
| PostHog | Funnels and retention in PostHog | Analytics still work from your own database |
| Google or GitHub | Social sign-in buttons | Password, emailed link and passkey sign-in still work |
| Cloudflare Turnstile | A bot check on forms | Forms work without the check |
| S3-compatible storage | Media library uploads kept in a bucket | Uploads are kept on the server's disk (`MEDIA_DIR`). In production they're refused until a bucket or a disk is set |
| Meta, Google Merchant Center, Pinterest or TikTok | Catalogue ads, events sent from the server, and catalogue changes within minutes | The product feeds still serve, and nothing is sent to the ad platforms |

Passkeys and two-factor need no outside account. Nor do notifications on members' phones and computers: they use a key pair you make with `pnpm --filter @repo/server push:keys`.

## How it runs in production

Production is three services: Postgres, the API and a Caddy web server. Only Caddy is public. It serves the app and forwards API calls to the server, so the app and the API share one HTTPS address and sign-in cookies stay first-party. Migrations run before each API release. The [Railway template](https://railway.com/deploy/saas-starter-with-react-hono-and-better-auth--saas-starter-with-react-hono-and-better-?referralCode=dougie) sets all of this up in one click and is the quickest way live; Docker Compose with Caddy works anywhere else. See [Deploy to Railway](/docs/deploy-to-railway).

## Where to go next

1. [Run it locally](/docs/run-it-locally) to get your own copy working on your machine.
2. [Deploy to Railway](/docs/deploy-to-railway) to put it on a public address in one click.
3. [Plans and billing](/docs/plans-and-billing) to set your prices and take a test payment.
