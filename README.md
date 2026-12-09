<div align="center">

# WithSeismic Starter

**The platform you own, down to the code.**

Your site, newsletter, store, courses and community in one best-practice React and Hono
codebase. Extend it with Claude Code, take new features into it when you want them, and run it
from the editor. Accounts, teams, Stripe billing, an affiliate program, an admin panel, A/B
tests and AI agent tools are wired together, and it deploys in one click.

[**Live demo**](https://starter.withseismic.com) ·
[**Try the admin panel**](https://starter.withseismic.com/sign-in) ·
[**Deploy on Railway**](https://railway.com/deploy/saas-starter-with-react-hono-and-better-auth--saas-starter-with-react-hono-and-better-?referralCode=dougie) ·
[**Read the handbook**](docs/handbook/00-start-here.md)

[![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![CI](https://github.com/dougwithseismic/react-saas-starter/actions/workflows/ci.yml/badge.svg)](https://github.com/dougwithseismic/react-saas-starter/actions/workflows/ci.yml)
![React 19](https://img.shields.io/badge/React-19-149eca)
![Hono](https://img.shields.io/badge/API-Hono-e36002)
![Better Auth](https://img.shields.io/badge/auth-Better%20Auth-111)
![Stripe](https://img.shields.io/badge/billing-Stripe-635bff)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)

![The starter's marketing site](docs/screenshots/site-home.webp)

</div>

## Try it now

The demo is the starter exactly as it ships, running on Railway.

| What | Where |
| --- | --- |
| Marketing site, edited in the browser | https://starter.withseismic.com |
| Read-only admin login | https://starter.withseismic.com/sign-in, then **Sign in to the demo** (`test@demo.com`; the password is shown on that page) |
| API reference (Scalar) | https://api.starter.withseismic.com |
| MCP endpoint for AI agents | `https://mcp.starter.withseismic.com` |

The demo account can open everything, the admin panel and page editor included, and can't change
anything, so look around freely. Want the real thing? [Deploy your own](#deploy-in-one-click) in
about five minutes.

## Why this starter

Most boilerplates stop at sign-in and a Stripe button. Then you spend the next three months
building the admin panel, the team invites, the webhook edge cases, the landing page your
marketer can't edit, and the affiliate program you promised a partner. This starter ships those.

- **Make money on day one.** Stripe Checkout, the customer portal and a webhook that is the only
  writer of subscription state. Plans and entitlements live in one file you edit.
- **Sell to teams.** Organisations with owners, admins and members, email invitations and a
  protected final owner. Billing is per organisation.
- **Grow without new tools.** An affiliate program paid from real invoices, A/B and multi-armed
  tests that count sign-ups and payments (not just clicks), and analytics through PostHog.
- **Change the site without a deploy.** A 20+ page marketing site whose every heading, button and
  image is edited in place in a Framer-style editor, then published.
- **Run it from one place.** An admin panel for users, organisations, subscriptions, pages,
  experiments, affiliates, agent tools and the handbook, with a read-only role for demos and
  reviewers.
- **Ready for AI agents.** Your app's own tools over MCP and WebMCP, scoped to what the signed-in
  person could already do, plus a handbook that coding agents read before they change anything.

### Compared with a typical boilerplate

| | This starter | Typical boilerplate |
| --- | --- | --- |
| Email and password auth, verification, reset | ✅ | Usually |
| Organisations, roles and invitations | ✅ | Sometimes |
| Stripe billing with webhooks and a customer portal | ✅ | Usually |
| Admin panel for users, teams and subscriptions | ✅ | Rarely |
| Read-only role for demos and reviewers | ✅ | Rarely |
| Affiliate program with commissions, statements and payouts | ✅ | Rarely |
| Marketing site edited in place, published without a deploy | ✅ | Almost never |
| Server-side A/B and bandit tests with no flicker | ✅ | Almost never |
| AI agent tools over MCP and WebMCP | ✅ | Almost never |
| Handbook for people and coding agents | ✅ | Rarely |
| One-click deploy with migrations | ✅ | Sometimes |
| Unit, integration and browser tests in CI | ✅ | Sometimes |

## What's inside

### Accounts and teams
- Sign-up, sign-in (password, emailed link, passkey, Google, GitHub), two-factor with backup
  codes, several accounts per device, email verification, password reset and email change
  through [Better Auth](https://better-auth.com). The starter never handles passwords or
  cookies itself.
- Organisations with owner, admin and member roles, email invitations (or a shareable link), and
  protection so the last owner can't leave or be removed.
- Session list and revocation, profile edits and account deletion.

### Billing
- Free, Pro and Team plans as an example, defined once in `packages/contracts/src/billing.ts`
  with their entitlements. Server code asks `billing.entitlements(organizationId)`.
- Stripe Checkout and the customer portal. Price changes keep old subscribers on their plan.
- Signed webhook handling for checkout, subscription, invoice, refund and dispute events. Tests
  use signed fixtures and never call Stripe.

### Affiliate program
- Anyone can apply; an admin approves. Affiliates get a link, a link builder with campaign tags,
  and a dashboard of visits, sign-ups, paying customers and earnings.
- Commissions come only from paid invoices, wait out a refund window, and can be reversed.
- Monthly statements with CSV export, recorded payouts, per-affiliate rates and self-referral
  flags. A read-only token lets a script or agent pull the reports.

### Marketing site and page editor
- Home, about, features, pricing, guides, blog, partners, contact, legal and a not-found page,
  with scroll reveals, count-ups, tickers and page transitions.
- A Framer-style editor built on Craft.js: nest layers, drag to reorder, style per screen size,
  double-click to type. Drafts save themselves and go live when you publish.
- Admins can edit straight on the live site and publish without leaving the page.

### Experiments
- A/B or multi-armed bandit tests on any page or any single section, built in the same editor.
- Goals: a click, a page visit, a new account or a paid subscription. Visitors are assigned on
  the server before render, so there's no flicker and no third-party script.
- Results with conversion rates, uplift, chance to be best and a daily chart. "Needs a decision"
  flags tests that are ready to call, look broken or have stalled.

### Admin panel
- Overview, users, organisations, subscriptions, pages, experiments, affiliates, agents and docs,
  with search, paging and a details panel. Light and dark themes.
- Roles: `user`, `admin`, and `viewer`, which sees everything and changes nothing. The server
  checks the role on every call.

### AI agents
- Tools for pricing, affiliate terms and site pages for anyone; account, subscription and
  affiliate earnings for the signed-in user; reports, experiments and the handbook for admins.
- Served over MCP at `/api/mcp` (or its own host) and registered with WebMCP in browsers that
  support it. Tools that write are off until an admin turns them on, and inputs are never stored.
- Admin → Agents shows 30-day usage and recent calls, and lets you switch tools on or off,
  reword what agents are told, or run any tool yourself.
- Your own agent writes test variants and translations: the editor hands it a prompt, and it
  saves a draft for you to review.

### The handbook
- [`docs/handbook`](docs/handbook/00-start-here.md) explains every part: what it does, how it
  works, where the code is, how to change it, and how to check it. It starts with a checklist
  for [spinning up a new business](docs/handbook/01-new-business.md).
- Admins read it at Admin → Docs, with search and copy-as-Markdown. A reference page of every
  route, environment variable and page block is generated from the code.

## Screenshots

| Home | Pricing |
| --- | --- |
| ![Marketing home page](docs/screenshots/site-home.webp) | ![Pricing page](docs/screenshots/site-pricing.webp) |

The app and admin panel follow the system's light or dark setting, or the Theme menu in the app's
sidebar:

| | Light | Dark |
| --- | --- | --- |
| **Admin overview** | ![Admin overview, light](docs/screenshots/admin-overview-light.webp) | ![Admin overview, dark](docs/screenshots/admin-overview-dark.webp) |
| **Page editor** | ![Page editor, light](docs/screenshots/page-editor-light.webp) | ![Page editor, dark](docs/screenshots/page-editor-dark.webp) |
| **Experiment results** | ![Experiment results, light](docs/screenshots/admin-experiment-light.webp) | ![Experiment results, dark](docs/screenshots/admin-experiment-dark.webp) |
| **Affiliate dashboard** | ![Affiliate dashboard, light](docs/screenshots/affiliate-dashboard-light.webp) | ![Affiliate dashboard, dark](docs/screenshots/affiliate-dashboard-dark.webp) |
| **Affiliate admin** | ![Affiliate admin, light](docs/screenshots/admin-affiliates-light.webp) | ![Affiliate admin, dark](docs/screenshots/admin-affiliates-dark.webp) |
| **Handbook** | ![Handbook at Admin, Docs, light](docs/screenshots/admin-docs-light.webp) | ![Handbook at Admin, Docs, dark](docs/screenshots/admin-docs-dark.webp) |
| **Agent tools** | ![Agent tools at Admin, Agents, light](docs/screenshots/admin-agents-light.webp) | ![Agent tools at Admin, Agents, dark](docs/screenshots/admin-agents-dark.webp) |

## Quick start

You need Node.js 24+, pnpm (via `corepack enable`) and Docker. The
[getting-started guide](docs/handbook/02-getting-started.md) walks through every step below, then
deploys to Railway, with what to check and what to do when something goes wrong.

```bash
gh repo create my-app --private --template dougwithseismic/react-saas-starter --clone
```

```bash
cd my-app && corepack enable && pnpm install
```

```bash
cp apps/server/.env.example apps/server/.env && cp apps/web/.env.example apps/web/.env
```

Set `BETTER_AUTH_SECRET` in `apps/server/.env` to the output of `openssl rand -base64 48`, then:

```bash
docker compose up -d --wait
```

```bash
DATABASE_URL=postgresql://starter:starter@localhost:5433/starter pnpm db:migrate
```

```bash
pnpm dev
```

Open http://localhost:4300 (`localhost`, not the `127.0.0.1` address `pnpm dev` prints: sign-in
only accepts `APP_ORIGIN`), create an account, and make it an admin:

```bash
docker compose exec postgres psql -U starter -d starter -c "UPDATE \"user\" SET role = 'admin' WHERE email = 'you@example.com';"
```

Then open Admin → Pages → **Install site template** to get the marketing site. It's your first
admin change, so the app asks you to add a passkey first. No third-party keys are needed: email,
analytics, billing and the rest switch on when you add theirs; see the [setup checklist](#full-setup-checklist).

## Deploy in one click

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/saas-starter-with-react-hono-and-better-auth--saas-starter-with-react-hono-and-better-?referralCode=dougie)

The template creates Postgres, the API and the web proxy on one private network. Only the web
proxy is public, so the app and API share one HTTPS origin. It generates the auth secret, runs
migrations before each API deploy and needs no input. Email, analytics and billing stay off until
you add the email, PostHog and Stripe variables. The button uses my Railway referral code.

- Custom domains, including separate `api.` and `mcp.` hosts: [`deploy/RAILWAY.md`](deploy/RAILWAY.md).
- Anywhere else with Docker Compose and Caddy: [`deploy/compose.yaml`](deploy/compose.yaml) and
  the [deployment handbook](docs/handbook/30-deployment.md).
- A public demo like ours: create an account, make it a `viewer`, and set `DEMO_EMAIL` and
  `DEMO_PASSWORD` on the server to show its login on the sign-in page.

## Stack

| Layer | Choice |
| --- | --- |
| App | React 19, Vite, TanStack Router and Query, Zustand for UI preferences, Tailwind |
| UI | Radix primitives in `packages/ui`, a Framer-inspired design system, light and dark |
| Page editor | Craft.js with typed blocks and per-breakpoint styles |
| API | Hono with Zod OpenAPI, Scalar reference at `/docs/api`, Pino logs |
| Auth | Better Auth with the organisation plugin |
| Data | Postgres with Drizzle ORM and reviewed migrations |
| Billing | Stripe Checkout, customer portal and webhooks |
| Email and analytics | Resend or Amazon SES with React Email templates, PostHog (both optional) |
| Agents | MCP and WebMCP tools from one registry |
| Tooling | pnpm, Turborepo, TypeScript, Biome, lefthook, Playwright, GitHub Actions |
| Deploy | Railway template, or Docker Compose with Caddy |

## How it fits together

```mermaid
flowchart LR
  Visitor[Visitors and users] --> Caddy[Caddy web service]
  Agent[AI agents] -->|MCP| Caddy
  Caddy -->|static files| App[React app]
  Caddy -->|/api| API[Hono API]
  API --> Auth[Better Auth]
  API --> DB[(Postgres)]
  Stripe[Stripe] -->|signed webhook| API
  API --> Email[Resend or Amazon SES]
  API --> PostHog[PostHog]
```

```text
apps/
  web/        React app: product, admin panel, marketing site and page editor
  server/     Hono API: one folder per module in src/modules
packages/
  contracts/  Shared Zod schemas, plans, affiliate terms and business rules
  db/         Drizzle schema and migrations
  ui/         Design tokens and UI primitives
deploy/       Dockerfiles, Caddyfile, Compose file and Railway notes
docs/         Handbook, decisions, backlog and PRDs
```

## Quality built in

- `pnpm verify` runs Biome, type checks, unit and integration tests, and production builds.
  Playwright covers the browser flows in Chromium and WebKit.
- CI runs migrations, `pnpm verify` and the browser tests on every push.
- lefthook formats and lints on commit and type-checks on push.
- Server modules authorise on the server, never in the browser. Stripe's webhook is the only
  writer of subscription state, and only paid invoices create commissions.

## Full setup checklist

<details>
<summary>Every step from clone to a verified production app (15 steps)</summary>

1. **Create the application repository.** Use the public GitHub template to create a private repository: `gh repo create my-app --private --template dougwithseismic/react-saas-starter --clone`. Open the new folder and read `AGENTS.md`.
2. **Install the local tools and dependencies.** Use Node.js 24+, the pnpm version pinned in `package.json`, and Docker Compose. Run `corepack enable` and `pnpm install`.
3. **Set the application identity and local configuration.** Replace the starter name and branding. Copy `apps/server/.env.example` and `apps/web/.env.example` to `.env` files in their respective folders. Generate `BETTER_AUTH_SECRET` with `openssl rand -base64 48`. Set `DATABASE_URL`; keep `APP_ORIGIN` and `BETTER_AUTH_URL` at `http://localhost:4300`. The web app uses port 4300, Hono 4301, and local PostgreSQL 5433. Keep secrets out of Git.
4. **Start and migrate PostgreSQL.** Run `docker compose up -d --wait`, then `DATABASE_URL=postgresql://starter:starter@localhost:5433/starter pnpm db:migrate`. Use a separate disposable database for integration tests and migrate it too. Keep schema changes and reviewed migrations in `packages/db`.
5. **Configure email.** One provider sends every email: Resend by default, or Amazon SES. In Resend, verify `mail.<your domain>` for account emails and `news.<your domain>` for the newsletter, keeping open and click tracking off on `news.`. Set `RESEND_API_KEY` and `EMAIL_FROM` (an address on `mail.`, such as `Acme <hello@mail.acme.com>`) on the server, and add one Resend webhook at `https://<domain>/api/newsletter/webhooks/resend` whose signing secret is `RESEND_WEBHOOK_SECRET`. Every email (reset, verification, invitations, sign-in links, orders, forms, courses and the rest) is a React Email template in `packages/emails/src/templates/`; edit them there and preview them with `pnpm --filter @repo/emails preview`. Account emails never add anyone to a marketing list. Without configuration, recovery and verification cannot deliver email; manual invitation links still require a verified recipient.
6. **Configure analytics.** Set server `POSTHOG_PROJECT_KEY` and `POSTHOG_HOST`, plus browser `VITE_POSTHOG_PROJECT_KEY` and `VITE_POSTHOG_HOST`, using the same project and its ingestion host. Browser keys must be public project keys. Browser values require a rebuild; unset keys disable analytics. For another provider, replace the sinks in `apps/web/src/lib/analytics.ts` and `apps/server/src/modules/analytics/analytics.ts` without changing feature code. Verify client and server events, user identification and logout reset.
7. **Configure Stripe billing.** Organisations subscribe to the plans in `packages/contracts/src/billing.ts` (Free, Pro and Team as an example); edit their names, labels and entitlements there. Work in Stripe test mode. Create a recurring price for each paid plan and set `STRIPE_PRICE_PRO` and `STRIPE_PRICE_TEAM`; to change a price later, list the new id first and keep the old one after a comma so its subscribers stay on the plan. Set `STRIPE_SECRET_KEY` to the test secret key (or a restricted key that can write customers, Checkout Sessions and portal sessions and read invoices). Install the Stripe CLI, run `stripe listen --forward-to localhost:4301/api/billing/webhook` and set `STRIPE_WEBHOOK_SECRET` to the `whsec_` secret it prints. In the dashboard's Customer Portal settings, allow payment method updates, cancellation and switching between the paid prices. Restart the server, open an organisation's billing page, subscribe with a [test card](https://docs.stripe.com/testing) and check the plan turns active. Billing stays off, and the page says so, until both keys are set. The webhook handles `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`, `charge.refunded` and `charge.dispute.closed`, plus `checkout.session.expired`, `checkout.session.async_payment_succeeded` and `checkout.session.async_payment_failed` for the store's checkout, and `payment_intent.succeeded` and `payment_intent.canceled` for event tickets that need the host's yes; give a hosted endpoint exactly those events and API version `2026-10-28.endive`, the one the server's Stripe SDK uses. Server code reads an organisation's plan with `billing.entitlements(organizationId)`, and paid invoices, and refunds and lost chargebacks on them, reach the `invoicePaid` and `invoiceRefunded` listeners passed to `createBilling` in `apps/server/src/index.ts` (see `apps/server/src/modules/billing/hooks.ts`).
8. **Set up the affiliate program.** Any signed-in user can apply at `/affiliates`. An app admin approves them, which gives them a code and a link (`/?ref=<code>`). The terms (rate, months, cookie days, refund window and payout minimums) are in `packages/contracts/src/affiliates.ts`, next to the plans; edit them there. Make someone an admin in the database with `UPDATE "user" SET role = 'admin' WHERE email = 'owner@example.com';`, since the auth API can't set the role. Admins see Affiliate admin in the sidebar (`/admin/affiliates`): applications, affiliates, commissions, the month's statement with its CSV export, and payouts. Commissions come from paid invoices, so they need billing from step 7. Each turns approved once the refund window passes; a person pays it (bank transfer, PayPal, Wise) and records the payout on the statement. To let an agent or a script read the reports, set `AFFILIATES_READ_TOKEN` (`openssl rand -base64 48`) and send it as `Authorization: Bearer <token>` to `GET /api/admin/affiliates`, `/api/admin/affiliates/applications` and `/api/admin/affiliates/statements/<YYYY-MM>` (add `/export` for CSV). The token can't see payout details or change anything. The server module is `apps/server/src/modules/affiliates`.
9. **Connect logging and monitoring.** Set `LOG_LEVEL` and connect the server's Pino JSON output to your hosting log service. Confirm request IDs, method, path, status and duration are visible. Keep credentials, request bodies and query strings out of logs. Monitor `/health/ready` and application failures.
10. **Apply the frontend design.** Update tokens and primitives in `packages/ui`, then layouts and screens in `apps/web/src`. Keep TanStack Query for remote data, TanStack Router for navigable state, and Zustand for UI preferences. Better Auth owns authentication; Hono enforces API access. Put new server modules in `apps/server/src/modules` and shared DTOs in `packages/contracts`.
11. **Check local account flows.** Run `pnpm dev` and open `http://localhost:4300/sign-in`. The login API is `POST /api/auth/sign-in/email`; Scalar is at `/docs/api` and the API specification at `/openapi.json`. Check signup, login, logout, profile updates, email verification/change, password recovery/change, session revocation and account deletion. Check organisation creation/editing/deletion, member roles, invitations and protection of the final owner. Check billing as an owner and as a member.
12. **Run the automated checks.** Run `pnpm verify`, install browsers with `pnpm --filter @repo/web exec playwright install chromium webkit`, then run `pnpm test:e2e`. Set `TEST_DATABASE_URL` to the migrated disposable database to include persistence and permission tests. Confirm GitHub Actions can run; account billing or spending limits can block jobs before they start.
13. **Configure production hosting.** For Railway, follow `deploy/RAILWAY.md`. Otherwise, provision the domain, PostgreSQL and application host. Copy `deploy/.env.example` to `deploy/.env` and supply the production domain, database credentials, auth secret, email settings (`EMAIL_FROM`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`), analytics settings, Stripe settings and, if you use one, the affiliate read token. Add a Stripe webhook endpoint at `https://<domain>/api/billing/webhook` and use its signing secret. Keep the frontend and API on the same HTTPS origin through Caddy or an equivalent reverse proxy. Preserve the SPA fallback, run migrations before starting the API, and allow only verified proxy socket IPs or private CIDR ranges in `TRUSTED_PROXY_IPS`. Keep the database private and configure backups.
14. **Build and deploy.** Validate the configuration with `docker compose --env-file deploy/.env -f deploy/compose.yaml config`, then build and start it with `docker compose --env-file deploy/.env -f deploy/compose.yaml up --build -d`, or use your host's equivalent pipeline. Point DNS at the host and verify HTTPS. Validate the Docker templates on the deployment host; a successful local Node/Vite build does not prove container deployment. Changing browser analytics settings requires rebuilding the web image.
15. **Verify the live application.** Check `/health/ready`, `/docs`, `/docs/api`, direct account/invitation URLs and cookie persistence. Repeat the account and organisation flows with real test users, confirm email arrival from `EMAIL_FROM` and usable links, confirm PostHog events and identity reset, complete a test-mode subscription and see it in the webhook's delivery log, follow an affiliate link through sign-up to a test subscription and see the pending commission, and confirm logs and alerts. Test database restore and the release rollback process before relying on the application.

</details>

## Hand it to a coding agent

<details>
<summary>A copyable prompt that sets the starter up for your product</summary>

```text
Use this starter to set up [APP NAME] in a new private repository. Configure local development, PostgreSQL, Better Auth, Resend email with React Email templates, PostHog analytics, Stripe billing in test mode and structured logging. Apply [DESIGN REFERENCE] to the React frontend while preserving the account and organisation flows. Deploy to [HOSTING PROVIDER] at [DOMAIN]. Work through the checklist below, run the database and browser tests, and verify the live account flows. Keep credentials server-side, report missing provider access or configuration, and distinguish tested integrations from live delivery. Keep the scope to accounts, organisations, billing and the affiliate program unless I specify product features.
```

</details>

Agents working in this repo follow [`AGENTS.md`](AGENTS.md) and read the
[handbook](docs/handbook/00-start-here.md) before changing a part of the product.

## FAQ

**Is it free?** Yes, MIT licensed. Use it for client work and commercial products.

**Do I need Stripe, Resend and PostHog to start?** No. The app runs without them and each part
switches on when you add its keys. Billing says so on the page until it's configured.

**Can I use another email or analytics provider?** Yes. Email already works with Resend or
Amazon SES (`EMAIL_PROVIDER`), behind one transport module, and analytics sits behind one small
module too; the handbook's [email](docs/handbook/12-email.md) and
[analytics](docs/handbook/13-analytics.md) pages show what to replace.

**Can I host it somewhere other than Railway?** Yes. Anything that runs Docker works with the
Compose file and Caddyfile in `deploy/`.

**How do I change the plans?** Edit `packages/contracts/src/billing.ts`, then set each paid plan's
Stripe price id. See [Billing](docs/handbook/20-billing.md).

**How do I get new features once I've customised my copy?** Run `pnpm starter:take` to list
what the starter has shipped since your copy started, by PRD, then `pnpm starter:take <PRD>` to
bring one feature across onto a new branch, with its migrations written again after your own and
`pnpm verify` run at the end. It never pushes or merges. See
[Taking features from the starter](docs/handbook/50-taking-updates.md).

**Is the marketing site separate from the app?** It's the same app and origin, so sign-ups,
experiments and affiliate referrals share one database. Pages are data, edited in the browser.

## Docs

- [Getting started](docs/handbook/02-getting-started.md): from clone to deployed, in one sitting
- [Handbook](docs/handbook/00-start-here.md): every part of the product, for people and agents
- [Changelog](CHANGELOG.md): what's new
- [Railway guide](deploy/RAILWAY.md): services, variables and domains
- [Decisions](docs/DECISIONS.md) and [backlog](docs/BACKLOG.md): how it's built and what's next

## License

[MIT](LICENSE) © 2026 Doug Silkstone
