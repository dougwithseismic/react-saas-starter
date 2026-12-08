---
title: Getting started
summary: From an empty folder to your own copy running locally and deployed on Railway, in one sitting.
area: Start
order: 1
---

This guide takes you from nothing to your own copy of the starter, running on your machine and
live on the internet, in about an hour. Every command here has been run on a fresh clone, most
recently on 7 December 2026 at commit `12d05711e`, with Node 24.22, pnpm 11.25 and no
third-party keys. When you're done, [Spin up a new business](new-business) covers the rest:
branding, prices, email, Stripe live mode and your first experiment.

At the end you will have:

- the app at `http://localhost:4300`, with an admin account and the marketing site installed;
- the same app on Railway at a public HTTPS address;
- a list of what to switch on next.

## Before you start

You need:

- **Node.js 24 or later.** Check with `node --version`. Older versions print an "Unsupported
  engine" warning and aren't supported.
- **pnpm**, through Corepack, which ships with Node 24: `corepack enable`.
- **Docker** with Docker Compose, for the local database. Docker Desktop includes both.
- **A GitHub account**, and the GitHub CLI (`gh`) if you want step 1 in one command.
- **A Railway account** for step 10. Railway bills usage; a small app like this one costs little,
  but check their pricing first.

You don't need a single third-party key to follow this guide. Stripe, Resend (email), PostHog
(analytics), Google and GitHub sign-in, a storage bucket and the rest are optional, and each
turns on when you add its keys (step 12). Without them:

- accounts, passkeys, two-factor, teams, the admin panel, the site editor, courses, the
  community and the newsletter all work;
- no email is sent, so sign-up lets you straight in, and newsletter issues are written to the
  API's log instead;
- the billing page says billing is off, and the store's checkout says it isn't taking
  payments yet;
- Google and GitHub sign-in buttons don't show;
- uploads are kept on your disk (in `apps/server/.data/media`) instead of a bucket.

## 1. Make your own copy (2 minutes)

Create a private repository from the template and clone it:

```bash
gh repo create my-app --private --template dougwithseismic/react-saas-starter --clone
```

```bash
cd my-app
```

Without the GitHub CLI: open the repository on GitHub, click **Use this template → Create a new
repository**, make it private, then `git clone` it.

## 2. Install (2 to 5 minutes)

```bash
corepack enable && pnpm install
```

pnpm's version is pinned in `package.json`, so Corepack fetches the right one. The install also
sets up the git hooks that lint and type-check before you commit and push.

## 3. Configure (2 minutes)

Copy the example settings for the API and the web app:

```bash
cp apps/server/.env.example apps/server/.env && cp apps/web/.env.example apps/web/.env
```

Open `apps/server/.env` and replace `BETTER_AUTH_SECRET` with a fresh secret. Generate one with:

```bash
openssl rand -base64 48
```

Leave everything else as it is, and `apps/web/.env` as copied. The defaults are the local
database on port 5433, the web app on 4300 and the API on 4301. Never commit the `.env` files;
they're already in `.gitignore`.

## 4. Start the database (1 minute)

```bash
docker compose up -d --wait
```

This starts Postgres 17 in Docker on port 5433. Then create the tables:

```bash
DATABASE_URL=postgresql://starter:starter@localhost:5433/starter pnpm db:migrate
```

It ends with "migrations applied successfully".

## 5. Run it (1 minute)

```bash
pnpm dev
```

This starts the web app and the API together. The API logs a few warnings as it starts, such
as "Email isn't set up" and "Billing is switched off": those are the optional keys from step 12,
and nothing is wrong.

Open http://localhost:4300/health/ready: it says `{"status":"ready"}` once the API can reach the
database. The API's reference is at http://localhost:4300/docs/api.

Use `localhost` as written, even though `pnpm dev` prints `http://127.0.0.1:4300`. Sign-in only
accepts the address in `APP_ORIGIN`, and refuses any other with "Invalid origin".

Open http://localhost:4300/sign-up and create your account. Without email set up, no emails
are sent, and you can sign in straight away.

## 6. Make yourself an admin (1 minute)

The admin role can't be granted through the app, so the first admin is set in the database. In a
second terminal, in the project folder, with your email in place of the example:

```bash
docker compose exec postgres psql -U starter -d starter -c "UPDATE \"user\" SET role = 'admin' WHERE email = 'you@example.com';"
```

It prints `UPDATE 1`. Reload the app: **Admin** appears in the sidebar. From now on you can make
other people admins (or read-only viewers) in Admin → Users.

## 7. Install the marketing site (2 minutes)

Open Admin → Pages and click **Install site template**.

This is your first admin change, and admin changes need a passkey, so the app asks you to add
one: click **Add passkey** and use Touch ID, Face ID, Windows Hello, your password manager or a
security key, then **Use passkey** to confirm. The install then carries on. From now on an admin
change asks you to confirm with the passkey if you haven't used it in the last 15 minutes. If
your browser can't make passkeys, set `ADMIN_PASSKEY_STEP_UP=off` in `apps/server/.env` and
restart `pnpm dev` (locally only; see step 12).

The install adds the home page, pricing, features, blog, guides, changelog and legal pages, and
publishes them. It also fills what's still empty with samples to look round: products in the
store, a course, community spaces with posts, events and a poll, and the newsletter's first issue
with its poll.

Open http://localhost:4300. Signed in as an admin, you'll see a toolbar at the bottom of every
page. Click **Edit page**, click any heading, type, and publish. Pages live in the database, so
changing them never needs a deploy. [Site editor and pages](site-editor) covers the editor.

## 8. Make it yours (10 minutes, or as long as you like)

Two changes make it feel like your product. Do them now or come back later:

1. **The name.** It appears in a handful of files; the table under "Name and brand" in
   [Spin up a new business](new-business) lists each one. The marketing site's copy is in the
   pages you just installed, so change it in the editor.
2. **Plans and prices.** Plan names, prices shown and what each plan unlocks are in
   `packages/contracts/src/billing.ts`. The prices charged come from Stripe (step 12).

Commit as you go. The hooks run Biome on commit and the type checks on push.

## 9. Check everything (5 minutes)

```bash
pnpm verify
```

It runs the linter, the type checks, the unit tests and the production builds. Run it before
every deploy. [Testing and gates](testing) covers the database and browser tests too.

Push your work to GitHub:

```bash
git push
```

## 10. Deploy to Railway (10 to 20 minutes)

1. Open the README on GitHub and click **Deploy on Railway**. Sign in to Railway if asked.
2. The template needs no input. It creates three services on one private network: Postgres,
   `server` (the API, which runs migrations before each deploy) and `web` (the app and a Caddy
   proxy, the only public service). It also generates the auth secret.
3. Wait for both `server` and `web` to show **Active**. The first build is the slowest.
4. Open the `web` service's public domain (Settings → Networking) and add `/health/ready`. It
   says `{"status":"ready"}`.
5. Sign up on the live site, then make yourself an admin there. In Railway, open the Postgres
   service's **Data** tab and run:

   ```sql
   UPDATE "user" SET role = 'admin' WHERE email = 'you@example.com';
   ```

   Or, with the Railway CLI and `psql` installed, run `railway login`, then `railway link` in
   the project folder and pick the new project, then `railway connect Postgres` and paste the
   same line.
6. Reload, then install the site template in Admin → Pages, as in step 7. The live site asks
   for a passkey the same way; add it here, since passkeys belong to the address they were
   made on.

The deploy button builds the starter's own repository. To deploy your copy and have every push
redeploy, open each of `server` and `web` in Railway, go to **Settings → Source**, and connect
your GitHub repository. Keep the root directory and Dockerfile paths the template set
(`deploy/server.Dockerfile` and `deploy/web.Dockerfile`, set by each service's
`RAILWAY_DOCKERFILE_PATH` variable). [Deployment](deployment) explains the
services, and `deploy/RAILWAY.md` lists every variable.

Not using Railway? The same app runs anywhere with Docker Compose and Caddy: see "Deploy with
Docker Compose" in [Deployment](deployment).

## 11. Use your own domain (10 minutes plus DNS)

1. In Railway, add the domain to `web` with target port `8080`, or, with the CLI linked as in
   step 10, run `railway domain <domain> -s web -p 8080`.
2. Create the CNAME and `_railway-verify` TXT records it shows at your DNS provider. On
   Cloudflare, set both to DNS only so Railway can issue the certificate.
3. On `server`, set `BETTER_AUTH_URL` and `APP_ORIGIN` to `https://<your domain>` and redeploy
   `server`. Sign-in is refused from any other address, so don't skip this.
4. Passkeys belong to the host in `APP_ORIGIN`, so ones added on the Railway domain stop
   working here. Move to your own domain before people add passkeys, and update the
   Google and GitHub callback URLs if you use them.

Separate `api.` and `mcp.` hosts are optional; "Use a custom domain on Railway" in
[Deployment](deployment) covers them.

## 12. Switch on the extras

Each one is off until its variables are set on `server` in Railway (or in `apps/server/.env`
locally), and each takes a redeploy or a restart. Admin → Setup shows which are on, what's still
needed before you can sell, and the next step for each:

| Turn on | What you set | Where it's explained |
| --- | --- | --- |
| Uploads on Railway (Admin → Media and the editor's image fields) | A Railway Bucket and the `S3_*` variables pointing `server` at it. Until then the live site refuses uploads ("Media storage isn't set up"), because a deploy replaces the container's disk. Locally they work without it. | "Uploads" in `deploy/RAILWAY.md` |
| Payments | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_TEAM` (test mode first), and `STRIPE_PRICE_PRO_YEARLY`, `STRIPE_PRICE_TEAM_YEARLY` to sell yearly too | [Billing](billing) |
| The store's checkout | `STRIPE_PUBLISHABLE_KEY`, with the Stripe keys above | [Store](store) |
| Every account email (reset, verify, invite, sign-in links, orders and the rest) | `RESEND_API_KEY`, `EMAIL_FROM` on a domain verified in Resend, and `RESEND_WEBHOOK_SECRET` for bounces | [Email](email) |
| Google or GitHub sign-in | `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, or `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`, with the callback URL `https://<your domain>/api/auth/callback/<provider>` | [Auth and organisations](auth-and-organisations) |
| Analytics | `POSTHOG_PROJECT_KEY` and `POSTHOG_HOST`, plus `VITE_POSTHOG_*` on `web` | [Analytics](analytics) |
| Community notifications on phones and computers (web push) | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT`; make the pair once with `pnpm --filter @repo/server push:keys` | [Community](community) |
| A public demo login | `DEMO_EMAIL` and `DEMO_PASSWORD` for an account whose role is `viewer` | [Admin panel](admin-panel) |

Until email is set up, password-reset and verification emails can't be delivered. Set it up
before you invite real users.

Passkeys and two-factor sign-in need nothing set. `APP_NAME` is the name authenticator apps
and passkey prompts show (default "WithSeismic Starter"). In production, new passwords are
checked against Have I Been Pwned, which needs outbound HTTPS from `server`; set
`PWNED_PASSWORD_CHECK=off` to skip it.

Admin changes need a passkey sign-in from the last 15 minutes, so your first admin adds a
passkey the first time they change something (step 7). Set `ADMIN_PASSKEY_STEP_UP=off` only
where admins can't use passkeys; see [Admin panel](admin-panel).

## If something goes wrong

| What you see | What to do |
| --- | --- |
| `docker compose up` says "Bind for 127.0.0.1:5433 failed: port is already allocated" | Another Postgres is using it. Change `5433` in `127.0.0.1:5433:5432` in `compose.yaml` to a free port, and use that port in `DATABASE_URL` in `apps/server/.env` and in the migrate command. |
| Sign-in or sign-up says "Invalid origin" | You opened `127.0.0.1`. Open http://localhost:4300, the address in `APP_ORIGIN`. |
| "Add a passkey to your account to make admin changes" | Expected the first time; see step 7. |
| `pnpm install` prints "Unsupported engine" | Node is older than 24. Install Node 24 and run `corepack enable` again. |
| `pnpm db:migrate` fails to connect | The database isn't up yet. Run `docker compose ps` and wait for "healthy". |
| The API stops at start-up with a validation error | A required setting is missing or malformed in `apps/server/.env`. The error names it under `path`. |
| `http proxy error` lines when `pnpm dev` starts | The web app started a second before the API. They stop once the API is up. |
| `/admin` says you can't open it | Your account isn't an admin yet. Run step 6 again with the exact email you signed up with, then reload. |
| Sign-in fails on the live site after adding a domain | `BETTER_AUTH_URL` and `APP_ORIGIN` on `server` must match the address in the browser exactly, with `https://`. |
| The billing page says billing is off | Expected until both Stripe keys are set. See step 12. |

## What next

- [Spin up a new business](new-business): the full checklist, through Stripe live mode and your
  first A/B test.
- [Architecture and conventions](architecture): where new code goes.
- Working with a coding agent? Point it at `AGENTS.md` and [Start here](start-here) first.
