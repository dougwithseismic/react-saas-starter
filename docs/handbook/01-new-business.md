---
title: Spin up a new business
summary: An ordered checklist from cloning the starter to taking the first live payment and running the first experiment.
area: Start
order: 2
---

New to the starter? Do [Getting started](getting-started) first: it gets a copy running locally and
on Railway. Then work through these steps in order. Each one names the files, commands and variables it touches.
Steps 1–8 run locally; steps 9–11 run against production.

## 0. Clone and install

1. Create a private repo from the template:
   `gh repo create my-app --private --template dougwithseismic/react-saas-starter --clone`.
2. Use Node.js 24 or later (`engines` in `package.json`) and Docker Compose.
3. Run `corepack enable`, then `pnpm install`. pnpm's version is pinned in `package.json`
   (`packageManager`).
4. Read `AGENTS.md`.

## 1. Name and brand

The product name appears as plain strings. Replace each one:

| File | What to change |
| --- | --- |
| `apps/web/index.html` | `<title>Workspace</title>` and the `description` meta tag. |
| `apps/web/src/features/shell/app-shell.tsx` | The "WithSeismic Starter" name in the app sidebar. The sign-in and sign-up pages take theirs from the site's header, so change it in the editor. |
| `packages/contracts/src/seo.ts` | `siteDefaults.name`, the site's name until Admin → Site settings sets one, and `siteDefaults.alternateNames`, the starter's former names: empty the list. |
| `APP_NAME` on `server` | The name authenticator apps and passkey prompts show (default "WithSeismic Starter"). |
| `apps/web/src/features/admin/shell.tsx` | The name in the admin panel's top bar. |
| `apps/server/src/modules/docs/routes.ts` | `info.title` ("Account API") of the OpenAPI document. |
| `packages/contracts/src/site-template/global.ts` | `brand`, nav links, footer, `ticker` and `credit`. |
| `packages/contracts/src/site-template/home.ts`, `pages/*.ts` | The template's page copy. |
| `DEMO_EMAIL` on `server` | Leave it unset unless you run a public read-only demo. It marks the starter's own demo: while it's set, the app calls your plans samples ("Sample plan: this is how your customers would subscribe.", on Stripe Checkout too) and the dashboard offers the starter's code. Unset, none of that shows. |

The site template files only set what step 5 installs into the database. Once pages are
installed, edit them in the editor; changing the template files does not change them.

Theme tokens live in `packages/ui`:

1. `packages/ui/src/tokens.css` holds the `--fr-*` raw values and the semantic variables
   (`--background`, `--primary`, `--chart-1`…) for light and `[data-theme="dark"]`. Change the
   values here; components read only the semantic names.
2. `packages/ui/src/styles.css` sets fonts, element defaults and shared classes.
3. The marketing site has its own scoped tokens (`--ink`, `--lime`, `--font-display`…) on
   `.site` in `apps/web/src/features/site/kit/site.css`.

Do not move auth, data fetching or routing into `packages/ui`. See
[Architecture and conventions](architecture).

## 2. Environment

1. Copy `apps/server/.env.example` to `apps/server/.env` and `apps/web/.env.example` to
   `apps/web/.env`.
2. Set `BETTER_AUTH_SECRET` to the output of `openssl rand -base64 48`.
3. Keep `DATABASE_URL=postgresql://starter:starter@localhost:5433/starter`,
   `BETTER_AUTH_URL` and `APP_ORIGIN` at `http://localhost:4300`, and `PORT=4301`.
4. Start Postgres: `docker compose up -d --wait` (root `compose.yaml`, port 5433).
5. Migrate: `DATABASE_URL=postgresql://starter:starter@localhost:5433/starter pnpm db:migrate`.
6. Run `pnpm dev` and open `http://localhost:4300/sign-up`.

The server validates its variables at start-up in `apps/server/src/config/env.ts` and refuses to
start when a required one is missing or malformed. The full list is on the [Reference](reference)
page.

## 3. Plans and prices

1. Edit `plans` in `packages/contracts/src/billing.ts`: `name`, `description`, `price` (a label
   only), `trialDays` and `entitlements` (`seats`, `projects`, `features`). `null` means no limit.
2. Add or rename feature flags in `featureIds` in the same file.
3. In Stripe test mode, create a recurring price per paid plan, in `planCurrency` (GBP as
   shipped; change it and the labels together). Set `STRIPE_PRICE_PRO` and
   `STRIPE_PRICE_TEAM` in `apps/server/.env`.
4. Set `STRIPE_SECRET_KEY` (`sk_test_...`).
5. Run `stripe listen --forward-to localhost:4301/api/billing/webhook` and set
   `STRIPE_WEBHOOK_SECRET` to the `whsec_...` it prints.
6. Restart the server, open an organisation's billing page and subscribe with a Stripe test card.

A new paid plan id also needs a price variable in `apps/server/src/config/env.ts`, a line in
`planPrices` in `apps/server/src/modules/billing/config.ts`, and the env example files. See
[Billing](billing).

## 4. Affiliate terms

1. Edit `affiliateTerms` in `packages/contracts/src/affiliates.ts`: `commissionPercent`,
   `commissionMonths`, `cookieDays`, `refundWindowDays`, `payoutMinimums` (smallest currency
   unit, so `5000` is $50.00).
2. A change applies to commissions earned after it. See [Affiliates](affiliates).

## 5. Site content

1. Make yourself an admin first (step 8), then open Admin → Pages (`/admin/pages`).
2. Click "Install site template". It adds the template pages, published, and skips addresses
   already in use.
3. Click a page, then "Edit page" to open the editor at `/admin/pages/$pageId/edit`. The shared
   "Header" and "Footer" pages (`site-header`, `site-footer`) appear on every page.
4. Publish each page. Use "New page" for extra pages.
5. In development, `pnpm --filter @repo/server site:reset` puts every template page back as it
   ships and discards edits to those pages. See [Site editor](site-editor).

## 6. Email sender

1. In Resend, verify `mail.<your domain>` for account mail and `news.<your domain>` for the
   newsletter, adding the DNS records it shows.
2. Create an API key and set it as `RESEND_API_KEY` in `apps/server/.env`.
3. Set `EMAIL_FROM` to an address on `mail.`, such as `Acme <hello@mail.acme.com>`. Every
   account email (resets, verification, invitations, sign-in links, orders and the rest) now
   sends.
4. Once deployed, add a Resend webhook at `https://<web domain>/api/newsletter/webhooks/resend`
   and set its signing secret as `RESEND_WEBHOOK_SECRET` on the server, so bounces and
   complaints come back.
5. To change what an email says, edit its template in `packages/emails/src/templates/`. See
   [Email](email).

## 7. Analytics

1. Server: set `POSTHOG_PROJECT_KEY` and `POSTHOG_HOST` in `apps/server/.env`.
2. Browser: set `VITE_POSTHOG_PROJECT_KEY` and `VITE_POSTHOG_HOST` in `apps/web/.env`. These are
   compiled into the build, so rebuild after changing them.
3. Unset keys turn analytics off. See [Analytics](analytics).

## 8. The first admin

The auth API cannot set `role`. Set it in the database:

```sql
UPDATE "user" SET role = 'admin' WHERE email = 'owner@example.com';
```

Locally, use any Postgres client on port 5433, or
`DATABASE_URL=postgresql://starter:starter@localhost:5433/starter pnpm db:studio`. The admin sees the
admin panel at `/admin` on their next load. After that, an admin can change other users' roles
in Admin → Users (`PATCH /api/admin/users/{userId}`).

## 9. Deploy

Railway: use the Deploy button in `README.md` and follow `deploy/RAILWAY.md`. Elsewhere: copy
`deploy/.env.example` to `deploy/.env`, fill it in, then run
`docker compose --env-file deploy/.env -f deploy/compose.yaml up --build -d`. Repeat steps 6–8
against production. See [Deployment](deployment).

## 10. Stripe live mode

1. In Stripe live mode, create the live prices and set `STRIPE_PRICE_PRO` and
   `STRIPE_PRICE_TEAM` on the server.
2. Add a webhook endpoint at `https://<domain>/api/billing/webhook` for
   `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`,
   `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`, `charge.refunded`
   and `charge.dispute.closed` (plus `checkout.session.expired`,
   `checkout.session.async_payment_succeeded` and `checkout.session.async_payment_failed` for the
   store and gift memberships, and `payment_intent.succeeded` and `payment_intent.canceled` for
   event tickets that need the host's yes), on API version `2026-10-28.endive`. For the store's checkout also set
   `STRIPE_PUBLISHABLE_KEY` (`pk_live_...`).
3. Set `STRIPE_SECRET_KEY` (`sk_live_...` or `rk_live_...`) and the endpoint's
   `STRIPE_WEBHOOK_SECRET`. Redeploy the server.
4. In the Customer Portal settings, allow payment method updates, cancellation and switching
   between the paid prices.
5. Subscribe once and check the endpoint's delivery log shows 200s. The server logs a warning if
   a live key is set outside `NODE_ENV=production`.

## 11. The first experiment

1. Open Admin → Experiments (`/admin/experiments`) and click "New experiment".
2. Pick the name, the page, what changes ("The whole page" or "One section"), the goal (Click,
   Visit, Sign-up or Subscribe) and the traffic ("Fixed split" or "Multi-armed bandit").
3. For a whole-page test, build each variant with its edit button ("Edit in the editor"). For
   a one-section test, the page holds a `SplitTest` block with one arm per variant.
4. Publish the page, then click "Start test".
5. Read the results on the experiment's page. Once it is completed, "Promote…" makes a variant
   the page: the winner is offered first, and any variant can be promoted. "Promote and
   publish" makes it live in one step. See [Experiments](experiments).
