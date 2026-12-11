---
title: Deploy to Railway
summary: Deploy the starter in one click with the Railway template, the quickest and recommended way, then connect your repository, add your own domain and switch on the extras.
section: Get started
covers-features: deploy
covers-api: Health
covers-env: BETTER_AUTH_URL, APP_ORIGIN, MCP_URL, BETTER_AUTH_SECRET, DATABASE_URL, PWNED_PASSWORD_CHECK, ADMIN_PASSKEY_STEP_UP, NODE_ENV, PORT, LOG_LEVEL, TRUSTED_PROXY_IPS, WEB_TEMPLATE_URL, WEB_SSR_ENTRY
sources: deploy/.env.example, deploy/RAILWAY.md, deploy/compose.yaml, deploy/*.Dockerfile, apps/server/src/config/env.ts, apps/server/src/migrate.ts, apps/server/src/site-patch.ts, apps/server/src/modules/pages/template-patch.ts
---

The quickest and recommended way to put the starter live is the one-click Railway template:

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/saas-starter-with-react-hono-and-better-auth--saas-starter-with-react-hono-and-better-?referralCode=dougie)

It creates the whole production setup with no input: Postgres, the API and a public web service on one private network, with the auth secret generated, migrations run before each release and only the web service exposed. Setting that up by hand is the rest of an afternoon; the template takes 10 to 20 minutes, most of it the first build. Then you make yourself an admin, connect your own repository and add a domain.

The link carries the starter's Railway referral code.

::video{demo="deploy" title="Deploy to Railway"}

## Deploy the template

1. Click [**Deploy on Railway**](https://railway.com/deploy/saas-starter-with-react-hono-and-better-auth--saas-starter-with-react-hono-and-better-?referralCode=dougie) and sign in to Railway if asked. There's nothing to fill in: click **Deploy**.
2. The template creates three services: `Postgres`, `server` (the API, which runs migrations before each deploy) and `web` (the app behind a Caddy proxy, the only public service). It also generates the auth secret.
3. Wait for `server` and `web` to show **Active**. The first build is the slowest.
4. Open the `web` service's public domain (Settings → Networking) and add `/health/ready`. It says `{"status":"ready"}`.
5. Sign up on the live site.
6. Make yourself an admin. In Railway, open the Postgres service's **Data** tab and run:

   ```sql
   UPDATE "user" SET role = 'admin' WHERE email = 'you@example.com';
   ```

   Or, with the Railway CLI and `psql` installed, run `railway connect Postgres` and paste the same line.
7. Reload, open Admin → Pages and click **Install site template**.

Railway bills by usage. Check their pricing before you deploy.

## Deploy your own copy

The template builds the starter's own repository. To deploy your copy, and have every push redeploy, open `server` and `web` in Railway in turn, go to **Settings → Source** and connect your GitHub repository. Keep the root directory and the Dockerfile paths the template set: `deploy/server.Dockerfile` and `deploy/web.Dockerfile`, held in each service's `RAILWAY_DOCKERFILE_PATH` variable.

Keep `server` and Postgres private. Only `web` gets a public domain. The app and the API share that one HTTPS address, and sign-in cookies depend on it.

## Use your own domain

1. Add the domain to `web` with target port `8080`, or run `railway domain <domain> -s web -p 8080`.
2. Create the CNAME and `_railway-verify` TXT records Railway shows, at your DNS provider. On Cloudflare, set both to DNS only so Railway can issue the certificate.
3. On `server`, set `BETTER_AUTH_URL` and `APP_ORIGIN` to `https://<your domain>` and redeploy `server`. Sign-in is refused from any other address.
4. Update the Google and GitHub callback URLs if you use them.

> Passkeys belong to the host in `APP_ORIGIN`. Ones added on the Railway domain stop working on your own domain, so move to your domain before people add passkeys.

Separate `api.` and `mcp.` hosts are optional. Add them to `web` the same way, set `API_HOST` and `MCP_HOST` on `web` and `MCP_URL=https://mcp.<domain>` on `server`, then redeploy both. The `api.` host sends `/` to the API reference; the `mcp.` host is the address agents connect to. See [Agents and the API](/docs/agents-and-the-api). For your own short domain for links (`go.<domain>`), set `SHORT_HOST` on `web` and add it in Admin → Links; see [Short links and QR codes](/docs/short-links-and-qr-codes).

## Switch on the extras

Each one is off until its variables are set on `server` in Railway, or in `apps/server/.env` locally. Each takes a redeploy or a restart.

| Turn on | What you set | More |
| --- | --- | --- |
| Payments | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_TEAM` (test mode first), and `STRIPE_PRICE_PRO_YEARLY`, `STRIPE_PRICE_TEAM_YEARLY` to sell them yearly | [Plans and billing](/docs/plans-and-billing) |
| Every email | `RESEND_API_KEY`, `EMAIL_FROM` (an address on a `mail.` subdomain verified in Resend) and `RESEND_WEBHOOK_SECRET` | [Email](/docs/email) |
| Google or GitHub sign-in | `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, or `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` | [Sign-in and accounts](/docs/sign-in-and-accounts) |
| Analytics in PostHog | `POSTHOG_PROJECT_KEY` and `POSTHOG_HOST` on `server` (also enables `/api/t/ph/*` reverse proxy & server parity), plus `VITE_POSTHOG_PROJECT_KEY` and `VITE_POSTHOG_HOST` on `web` | [Analytics and the audience](/docs/analytics-and-the-audience) |
| GA4, GTM & Server-Side GTM | `GA4_MEASUREMENT_ID`, `GA4_API_SECRET`, `GTM_CONTAINER_ID`, `SGTM_ENDPOINT` (optional `SGTM_PREVIEW_HEADER`) on `server` | [Product feeds and conversion tracking](/docs/product-feeds-and-meta) |
| Meta, Pinterest & TikTok CAPI | `META_DATASET_ID`, `META_CAPI_ACCESS_TOKEN`, `PINTEREST_AD_ACCOUNT_ID`, `PINTEREST_CONVERSIONS_TOKEN`, `TIKTOK_PIXEL_CODE`, `TIKTOK_EVENTS_ACCESS_TOKEN` on `server` | [Product feeds and conversion tracking](/docs/product-feeds-and-meta) |
| A public demo login | `DEMO_EMAIL` and `DEMO_PASSWORD` for an account whose role is `viewer` | [The admin panel](/docs/the-admin-panel) |
| Affiliate report access for scripts | `AFFILIATES_READ_TOKEN`, at least 32 characters | [The affiliate programme](/docs/the-affiliate-program) |

The `VITE_POSTHOG_*` values are compiled into the web app, so change them and rebuild `web`.

Until email is set up, password-reset and verification emails can't be delivered. Set it up before you invite real users.

Upgrading a deployment that used Loops: remove the 17 Loops variables (every name starting `LOOPS`) from `server`, set `EMAIL_FROM`, `RESEND_API_KEY` and `RESEND_WEBHOOK_SECRET`, and rename `NEWSLETTER_PROVIDER` to `EMAIL_PROVIDER` if it's set. Then redeploy `server`.

In production, new passwords are checked against Have I Been Pwned, which needs outbound HTTPS from `server`. Set `PWNED_PASSWORD_CHECK=off` to skip it. Admin changes need a passkey sign-in from the last 15 minutes; set `ADMIN_PASSKEY_STEP_UP=off` only where admins can't use passkeys.

## The server's own settings

The template sets these on `server`, and the Compose deploy sets them in `deploy/compose.yaml`, so you rarely change them.

| Setting | What it does |
| --- | --- |
| `NODE_ENV` | `production` on a live site, which the server's image sets. Sign-in cookies are then sent only over HTTPS, new passwords are checked against Have I Been Pwned, email needs a real provider, uploads need a bucket or a `MEDIA_DIR` (see [The media library](/docs/the-media-library)), and files left over from replaced uploads are cleared every six hours. Locally it's `development`, where email without a provider is written to the log instead of sent. |
| `PORT` | The port the API listens on: `4301` unless you set it. On Railway it's only reachable on the private network. |
| `LOG_LEVEL` | How much the server logs: `debug`, `info` (the default), `warn`, `error` or `silent`. |
| `TRUSTED_PROXY_IPS` | The addresses or ranges of the proxies in front of the server, comma separated, such as `10.0.0.0/8`. The server takes a visitor's address from `X-Forwarded-For` only when the request comes from one of them, which keeps rate limits and sign-in records per visitor. Unset, every visitor shares the proxy's address. A `/0` range is refused, and the server won't start with a malformed entry. The template trusts Railway's private ranges; locally it's `127.0.0.1,::1`. |
| `WEB_TEMPLATE_URL` | Where the server fetches the web app's built page to render public pages into: the `web` service's private address on Railway. Unset, public pages are drawn in the browser only, so crawlers that don't run JavaScript get the plain app shell without the page's words (see [Search engines and assistants](/docs/search-engines-and-assistants)). |
| `WEB_SSR_ENTRY` | The path to the web app's render bundle. Unset, the server finds `apps/web/dist-ssr/entry-server.js` above its own folder, which is where the image puts it. |

## Check the deploy

1. The `server` deploy log shows `Migrations up to date`, then `API started`.
2. `curl https://<domain>/health/ready` returns `{"status":"ready"}`.
3. Sign up, sign out, sign in, and create an organisation from the organisation switcher.
4. Without Stripe keys, the billing page says billing is off. With them, subscribe with a test card and check the webhook's delivery log in Stripe shows 200s.

## Bring a running site's pages up to date

A new release can add pages or sections to the site template, such as a feature's clip. Your site's pages were copied from the template when it was installed, so a release doesn't change them. The site patch does, without overwriting your work. In the server's container:

1. Run `node apps/server/dist/site-patch.mjs` (on Railway, `railway ssh -s server -- node apps/server/dist/site-patch.mjs`). It changes nothing: it lists what it would add, replace or put in a page's draft, and what it leaves alone and why.
2. If that's right, run it again with `--apply`. Add `--skip pricing` (any page's slug, as often as you like) to keep a page out.
3. Look over the pages it gave new sections in their draft, and publish them from the editor.

It adds pages the template gained and replaces pages nobody has changed, keeping the old copy in their history. On a new site where the template was never installed, it adds every page, as **Install site template** does. If you skipped releases, pages any of them added are added too. A page you edited gets only the new sections, in its draft, each once. Pages you deleted, renamed or restored to an older copy, and pages with a test, translations, audience rules, unpublished changes or a scheduled publish, are left alone. Each page it changes is in the audit log, by "Site patch".

It also adds samples, so each feature has something to show. It adds each one only as the table says, and never changes what you've made:

| What it adds | When | Leave it out with |
| --- | --- | --- |
| The template's glossary terms | Terms whose address and names aren't taken, unless you deleted or renamed them | `--skip glossary` |
| Sample products | A store with nothing in it yet. On one that had them before, the sample bundle and the course sold on its own, if they're missing, and the payment plan and the order bump two samples show, each on a sample you haven't changed | `--skip store-samples` |
| The sample course | A site with no courses, unless you deleted the sample course before. On a site that already has it, the free lesson's worked examples and a place for its own video, in place of the course tour, if that lesson is still as it was added | `--skip free-lesson` (the free lesson only) |
| Sample spaces and posts | A community with no spaces | `--skip community-samples` |
| Sample events: weekly office hours and a past live lesson, with no meeting link until you add one | A calendar with no events | `--skip event-samples` |
| The newsletter's first issue and two sample issues, on the web only | A newsletter with no issues of its own beyond drafts | `--skip newsletter-samples` |
| Sample polls with no votes: a post asking what the next live lesson should cover, and a poll at the end of the newsletter's first issue | A community with no polls, and a first issue you haven't edited | `--skip poll-samples` |
| The sample components the about page's cards are made of | Unless you deleted them | `--skip sample-components` |
| Sample agent activity in MCP analytics | Once | `--skip agent-samples` |
| A sample support conversation in Admin → Support, labelled Sample data and still open | Once | `--skip support-samples` |
| The forms the showcase pages use | With their pages | |

To make a page the template's again even though someone edited it, add `--replace` and its slug, such as `--replace home`. It drops the page's unpublished changes, and the copy it replaces stays in the page's history to restore.

## Not using Railway

The same app runs anywhere with Docker Compose and Caddy. Copy `deploy/.env.example` to `deploy/.env` and set `PUBLIC_HOST`, `POSTGRES_PASSWORD`, `DATABASE_URL` (same password, URL-encoded) and `BETTER_AUTH_SECRET` (`openssl rand -base64 48`). Then:

```bash
docker compose --env-file deploy/.env -f deploy/compose.yaml config
docker compose --env-file deploy/.env -f deploy/compose.yaml up --build -d
```

Point DNS at the host and Caddy obtains the certificate for `PUBLIC_HOST`.
