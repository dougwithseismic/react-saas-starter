---
title: What's in the starter
summary: The parts the starter ships with, the stack they're built on, and which ones need an outside account before they switch on.
section: Get started
sources: package.json, deploy/**, apps/server/src/config/env.ts, packages/contracts/src/feature-catalogue.ts
---

The starter is a full-stack codebase for a subscription business. You clone it, rename it, set your plans and prices, and deploy it. Accounts, teams, billing, a marketing site you edit in the browser, A/B tests and an affiliate programme are already built.

::video{demo="montage" title="A tour of the starter"}

## What you get

- **Accounts and sign-in** by password, emailed link, passkey, Google or GitHub, with two-factor, several accounts per browser, email verification and password reset. See [Sign-in and accounts](/docs/sign-in-and-accounts).
- **Organisations** with members, roles (owner, admin, member) and invitations. See [Organisations, members and roles](/docs/organisations-members-and-roles).
- **Stripe billing per organisation**, with example Free, Pro and Team plans and the entitlements each one grants. See [Plans and billing](/docs/plans-and-billing).
- **An affiliate programme** with groups, referral and short links, commissions from paid invoices, monthly statements and recorded payouts. See [The affiliate programme](/docs/the-affiliate-program).
- **A marketing site** whose pages you edit in place and publish without a deploy, served as finished HTML. See [Edit pages in place](/docs/edit-pages-in-place).
- **An answers library, comparison pages and free tools** for the questions buyers ask before they pay. See [Answers, comparisons and free tools](/docs/answers-comparisons-and-free-tools).
- **Sitemap, robots, llms files and share cards** for search engines and AI assistants. See [Search engines and assistants](/docs/search-engines-and-assistants).
- **A/B and multi-armed bandit tests** on site pages. See [A/B and bandit tests](/docs/ab-and-bandit-tests).
- **First-party analytics** stored in your own database, plus email sign-ups, enquiries and gated downloads. See [Analytics and the audience](/docs/analytics-and-the-audience).
- **An admin panel** for users, organisations, subscriptions, pages, experiments, affiliates and an audit log. See [The admin panel](/docs/the-admin-panel).
- **Tools for AI agents** over MCP and WebMCP, and an OpenAPI reference for the API. See [Agents and the API](/docs/agents-and-the-api).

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

Passkeys and two-factor need no outside account.

## How it runs in production

Production is three services: Postgres, the API and a Caddy web server. Only Caddy is public. It serves the app and forwards API calls to the server, so the app and the API share one HTTPS address and sign-in cookies stay first-party. Migrations run before each API release. The [Railway template](https://railway.com/deploy/saas-starter-with-react-hono-and-better-auth--saas-starter-with-react-hono-and-better-?referralCode=dougie) sets all of this up in one click and is the quickest way live; Docker Compose with Caddy works anywhere else. See [Deploy to Railway](/docs/deploy-to-railway).

## Where to go next

1. [Run it locally](/docs/run-it-locally) to get your own copy working on your machine.
2. [Deploy to Railway](/docs/deploy-to-railway) to put it on a public address in one click.
3. [Plans and billing](/docs/plans-and-billing) to set your prices and take a test payment.
