---
title: Deployment
summary: How the starter runs in production on Railway or Docker Compose, with Caddy in front, migrations before the API and one HTTPS origin.
area: Operate
order: 30
---

## What it does

Production runs three pieces: Postgres, the API and a Caddy web server. Only Caddy is public. It
serves the app and forwards API calls to the server, so the app and the API share one HTTPS
address and sign-in cookies stay first-party. Migrations run before each API release. Email,
analytics and billing stay off until their variables are set.

## How it works

### Images

- `deploy/server.Dockerfile` installs the workspace (`pnpm install --frozen-lockfile
  --ignore-scripts`), runs `pnpm --filter @repo/server build`, and copies `node_modules`,
  `apps/server/dist`, `packages/db/drizzle` and `docs/handbook` (served at Admin → Docs) into a
  `node:24-alpine` image. It runs as `node`, exposes 4301 and starts
  `node apps/server/dist/index.mjs`. It also builds the web app's render bundle
  (`pnpm --filter @repo/web build:ssr`) and copies `apps/web/dist-ssr`, which renders public
  pages (see [Search engines and assistants](seo-and-crawlers)). The same image runs migrations with
  `node apps/server/dist/migrate.mjs`. `HANDBOOK_DIR` points the server at another handbook
  folder; unset, it finds `docs/handbook` above its own files. `sharp` (the media library's image
  resizing) ships prebuilt for linux-musl, so the alpine image needs no build tools; the image
  makes `.data/media` for uploads kept on disk.
- `deploy/web.Dockerfile` builds the SPA with `pnpm --filter @repo/web build`, taking
  `VITE_POSTHOG_PROJECT_KEY` and `VITE_POSTHOG_HOST` as build args, then copies `apps/web/dist`
  to `/srv` in a `caddy:2-alpine` image with `deploy/Caddyfile`.
- `.dockerignore` keeps `node_modules`, `dist`, `dist-ssr`, `.turbo` and `.env` files out of the build context.

### Caddy

`deploy/Caddyfile` proxies `/api`, `/media` (uploaded files), `/docs/api`, `/openapi.json`,
`/health` and the RSS feeds (`/answers/rss.xml`, `/changelog/rss.xml`, `/newsletter/rss.xml`,
`/status/rss.xml`, `/docs/changes/rss.xml`), the podcast's feeds, audio and artwork
(`/newsletter/podcast.xml`, `/newsletter/podcast/*`) to `API_UPSTREAM`
(default `server:4301`) and replaces `X-Forwarded-For` with the one client address it resolved.
Files that exist in `/srv` are served from there. Every other path goes to the server with
`X-Render-Request: 1`, which renders public pages and answers the shell for the app's paths. The
server needs `WEB_TEMPLATE_URL` (the web service's address) to fetch the built `index.html`;
without it, or when it answers `X-Render: off`, answers without `X-Render`, or is down, Caddy
serves `/index.html` itself, the SPA fallback. Health checks never reach the server: Railway's
(`Host: healthcheck.railway.app`) gets 200 and `/healthz` gets `ok`, both from Caddy, so a deploy
goes through while the site is in maintenance mode (PRD 92), whose pages answer 503. A 503 from
the server passes through untouched: `handle_errors` steps in only when the server can't be reached.
Responses are compressed (zstd or gzip) except the real-time stream, `/api/realtime` (PRD 118),
which compressing would hold back until a buffer filled; Caddy's proxy sends a
`text/event-stream` response on as it comes, and the server's heartbeat every 25 seconds keeps
the connection from idling out. Each API instance keeps one extra Postgres connection for
`LISTEN`, so instances share the stream's events without anything else to run.
With `SITE_ADDRESS` set, Caddy obtains certificates for that host. Unset, it serves plain HTTP on
`PORT`.

Three optional hosts get their own routes, matched before the rest:

- `API_HOST` (for example `api.example.com`) sends every path to the API and redirects `/` to the
  API reference at `/docs/api`.
- `MCP_HOST` (for example `mcp.example.com`) rewrites `/` and `/mcp` to `/api/mcp`, so agents
  connect to `https://mcp.example.com`. Set `MCP_URL` on the server to the same address and Admin
  → Agents shows it.
- `SHORT_HOST` (for example `go.example.com`) sends every path to the server, which sends
  `/<key>` on to the short link on the site's own domain. It's the short domain set in Admin →
  Links (see [Short links](53-short-links.md)); the server answers that host without it too,
  but then a key named like a built file (`/favicon.ico`) would get the file.

Unset, they match nothing. All three hosts are served by `web`, so `server` keeps no public
domain. With `SITE_ADDRESS` set (Compose), add the short domain to it too
(`example.com, go.example.com`) so Caddy gets its certificate.

The server can add the short domain to `web` itself through Railway's API when it has
`RAILWAY_API_TOKEN` (an account or team token) and `RAILWAY_WEB_SERVICE_ID` (the `web`
service's id); Railway sets `RAILWAY_PROJECT_ID` and `RAILWAY_ENVIRONMENT_ID` on every service.
Without them the admin adds the domain to `web` by hand and Admin → Links shows the record to
add.

### Migrations

`apps/server/src/migrate.ts` applies the SQL in `packages/db/drizzle` with Drizzle's migrator and
logs `Migrations up to date`. Applied migrations are skipped, so running it again is safe. It
never runs inside the API process.

### Railway

The template creates `Postgres`, `server` and `web` on one private network. `server` has no
public domain and runs `node apps/server/dist/migrate.mjs` as its pre-deploy command; its health
check is `/health/ready`. `web` holds the public domain (target port `8080`) and its health check
is `/`, which Caddy answers with 200 itself for Railway's checker (`Host: healthcheck.railway.app`),
so a deploy never waits on the server or the site's status (in maintenance mode, PRD 92, every page
answers 503). Settings live in the template's service settings, not `railway.json`. The Dockerfile path
is set with `RAILWAY_DOCKERFILE_PATH`. `deploy/RAILWAY.md` has every setting, watch path and
variable. A push to `main` rebuilds only the services whose watch paths it touches, so each service
watches every workspace package its image builds from (the server's includes `apps/web`, whose SSR
bundle it serves). The dashboard's Watch paths field sets them; `railway environment edit` doesn't,
but the API's `serviceInstanceUpdate` mutation (`railway api`) does.

### Docker Compose

`deploy/compose.yaml` runs `postgres` (17-alpine), a one-shot `migrate` service, `server` (starts
after `migrate` succeeds) and `web` (ports 80 and 443). It pins addresses on `172.29.71.0/24` so
the server trusts only Caddy's address (`TRUSTED_PROXY_IPS: 172.29.71.20`). `BETTER_AUTH_URL` and
`APP_ORIGIN` are built from `PUBLIC_HOST`.

The root `compose.yaml` is for local development only: Postgres on `127.0.0.1:5433`.

### Uploads

The media library (see [Media library](media)) keeps files in an S3-compatible bucket when
`S3_BUCKET` is set, with `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION`
and `S3_URL_STYLE` (`virtual` or `path`); a bucket missing any of those stops the server at
start with their names. Unset, files go to `MEDIA_DIR` (default `.data/media`). On Railway the
container's disk is replaced on every deploy, so set a Railway Bucket's credentials on `server`
(`deploy/RAILWAY.md`, Uploads); in production without a bucket the server logs a warning.
Compose mounts the `starter-production-media` volume at `MEDIA_DIR`. `S3_PUBLIC_URL` (optional)
makes pages load files from the bucket's public address or a CDN instead of through the server.

## Where it lives

- `deploy/RAILWAY.md`: Railway services, settings, variables, client addresses and checks.
- `deploy/server.Dockerfile`: API and migration image.
- `deploy/web.Dockerfile`: SPA build and Caddy image.
- `deploy/Caddyfile`: one-origin proxy, SPA fallback and trusted proxy settings.
- `deploy/compose.yaml`: self-hosted production stack.
- `deploy/.env.example`: variables for the Compose stack.
- `apps/server/src/migrate.ts`, `packages/db/src/migrate.ts`: the production migration runner.
- `apps/server/src/modules/health/routes.ts`: `/health` (process up) and `/health/ready` (database answers).
- `README.md`: the Deploy on Railway button and the full setup checklist.

## Change it

### Deploy on Railway

1. Click the Deploy on Railway button in `README.md`. It needs no input.
2. After the first deploy, add the optional variables to `server` (email, PostHog, Stripe,
   `AFFILIATES_READ_TOKEN`, the VAPID keys for push) and the `VITE_POSTHOG_*` variables to `web`, then redeploy.
3. Make the first admin from the `Postgres` service's Data tab, or `railway connect Postgres`:
   `UPDATE "user" SET role = 'admin' WHERE email = 'owner@example.com';`.

### Deploy with Docker Compose

1. Copy `deploy/.env.example` to `deploy/.env`. Set `PUBLIC_HOST`, `POSTGRES_PASSWORD`,
   `DATABASE_URL` (same password, URL-encoded) and `BETTER_AUTH_SECRET`
   (`openssl rand -base64 48`). Fill in the optional provider variables.
2. Validate: `docker compose --env-file deploy/.env -f deploy/compose.yaml config`.
3. Build and start: `docker compose --env-file deploy/.env -f deploy/compose.yaml up --build -d`.
4. Point DNS at the host. Caddy obtains the certificate for `PUBLIC_HOST`.

### Use a custom domain on Railway

1. Add the domain to `web` with target port `8080` (`railway domain <domain> -s web -p 8080`) and
   create the CNAME and `_railway-verify` TXT records it prints. With Cloudflare, leave them DNS
   only, so Railway issues the certificate.
2. Set `BETTER_AUTH_URL` and `APP_ORIGIN` on `server` to `https://<custom domain>` and redeploy
   `server`.
3. Optional: add `api.<domain>` and `mcp.<domain>` to `web` the same way, set `API_HOST` and
   `MCP_HOST` on `web` and `MCP_URL=https://mcp.<domain>` on `server`, and redeploy both. For a
   short domain, set `SHORT_HOST=go.<domain>` on `web` and save it in Admin → Links → Short
   domain (with `RAILWAY_API_TOKEN` and `RAILWAY_WEB_SERVICE_ID` on `server` it's added to
   `web` for you).

The starter's own demo runs this way at `starter.withseismic.com`, `api.starter.withseismic.com`
and `mcp.starter.withseismic.com`.

### Bring the site's pages up to the template

A release that changes template pages (new sections, new pages) doesn't touch a running site's
pages: they were copied in when the site was installed. The site patch (PRD 91; how it decides
is in [Site editor](site-editor)) brings them up to date without overwriting anyone's work, and
is in the server image:

1. Read what it would do: `railway ssh -s server -- node apps/server/dist/site-patch.mjs` (with
   Compose, `docker compose … exec server node apps/server/dist/site-patch.mjs`). It lists each
   page as add, replace, draft (new sections added to an edited page's draft), up to date or
   left alone, with the reason. Pages the site deleted or renamed, or that a person restored to
   an older copy, are left alone by themselves. A page a release after the site's own template
   added is added even when the site skipped releases, and the report says it's new since the
   site's template. On a new site whose template was never installed
   (an empty database) it adds every page and the answers library, as Admin → Pages → Install
   site template does, and says so.
2. To keep any other page out, add `--skip <slug>` (or its address, like `--skip /pricing`), as
   often as needed. A slug that isn't a template page stops it before it reads anything.
   `--skip glossary` leaves out the template's glossary terms. Pages it lists as hidden sit at
   `/glossary` or under it, where the glossary answers now: rename or delete them.
   To make an edited page the template's again, dropping the edits and any unpublished
   changes, add `--replace <slug>` (as often as needed). The copy it replaces stays in the
   page's history to restore; a page with a test or schedule on it, or no published copy, is
   still left alone. A slug can't be given to both.
3. If the plan is right, run it again with `--apply` (and the same `--skip`s and `--replace`s). It writes in one
   transaction, keeps each replaced page's old copy in its history, records each page it adds,
   replaces or drafts in the audit log as "Site patch" (adds and replacements reach the publish
   notification), and a second run finds nothing left to do.
4. Publish the drafts it named, after a look, from the editor.

A release that adds template pages lists them as add, and `--apply` adds them published. The
coming soon and maintenance pages (PRD 92) arrived this way: until the patch adds them, a site
switched to coming soon or maintenance shows the template's copy of the page, and Admin → Pages
has no page to edit for it.
The store's Product and Category pages (PRD 93, template point 26) arrive the same way: until
the patch (or Admin → Store's "Add it") adds them, `/products/…` and `/shop/…` answer 404 and
the store is left out of the sitemap. The same release updates the home and
`customers/this-site` pages where a site hasn't edited them, since they count the site's blocks.
Template point 76 (PRD 133) is a look, not new pages: it replaces `/features`, every
`/features/<slug>` and `/demos` with their Operator Stack copies where a site hasn't edited
them, along with the header and footer (Get the code), `/about`, the home page and the other
pages whose copy changed with it. An edited footer gets Get the code in a draft; an edited
features page gets nothing new, so `--replace features` (or `demos`, `features/<slug>`) is how
it takes the new look, its old copy kept in the page's history.
The same point brings content fixes: words outside the pages that still read the way the
template once wrote them. The Get started form's step 2 paragraph and its ends (the code, the
demo or an account, not the old feature pages), the free-guide popup's note, and the answers
and glossary terms that still said "the starter" for Operator Stack. Each changes only while
its stored words are still the old ones, a form or popup copy by copy (draft and live); a copy
a person changed is listed as left alone. They're recorded in the audit log as "Site patch"
like the pages, the popup's old live copy stays in its history, and `--skip content-fixes`
leaves the old words be.
Template point 78 (PRD 144) is a name, not a look: the product is WithSeismic Starter where
point 76 said Operator Stack, so the patch replaces every page whose words name it (the header
and footer, the home page, `/about`, `/pricing`, the comparisons and most others) where a site
hasn't edited them. Its content fixes give the same answers, glossary terms, Get started
paragraph and free-guide note the new name, whether they still read as first installed or as
point 76's fixes left them. A page a person edited keeps its words, the old name included: the
dry run lists each as left alone, and `--replace <slug>` takes the template's copy. Three things
no patch reaches are the site's name in Admin → Site settings, `APP_NAME` on the server where it
was set by hand, and anything typed into a page, a post or an email in the admin.
Template point 80 (the follow-ups of 2026-12-09) finishes the name where "the starter" was
left: the "Why build on the WithSeismic Starter" section on `/pricing` and the `/features`
intro, and, as content fixes, the launch checklist's guide popup line and download
description, and the montage clip's description in the library.
Template point 87 (PRD 155, part B) rebuilds the Event page (`events/event`) from the event
blocks and the event's fields in place of the one Event details block: the patch replaces it
where a site hasn't edited it, and the home page, `/features` and `customers/this-site` with
it, as they count the site's blocks. An edited Event page keeps its design, Event details
included, which still works; `--replace events/event` takes the new one, the old copy kept in
the page's history.
Template point 88 (PRD 156, part A1) does the same for the store's Product page
(`store/product`): built from the product blocks (Gallery, Price, Stock, Bundle contents, Buy
box, Reviews) and layers bound to the product's fields in place of the one Product details
block. The patch replaces it in place where a site hasn't edited it (same page, the old copy
kept as a version), and the home page, `/features` and `customers/this-site` with it, as they
count the site's blocks. An edited Product page keeps its design, Product details included;
`--replace store/product` takes the new one.
Template point 89 (PRD 156, part B) does the same for the newsletter's Post page
(`newsletter/post`): built from the Post blocks (Topics, Authors, Post body, Comments) and layers
bound to the post's fields in place of the one Newsletter post block, with a Newsletter signup
between the post and its comments;
the home page, `/features` and `customers/this-site` again with it. An edited Post page keeps
its design, Newsletter post included; `--replace newsletter/post` takes the new one.
Template point 91 (PRD 156, part D) adds the Booking type page (`bookings/type`), which draws
every `/book/<slug>` once it's there: All sessions, the type's name and the Times block, the
booking page as it was, so visitors see no change until someone edits it. The patch adds it
where a site has none (a site that deleted it gets the app's own booking page, as before), and
updates the home page, `/features` and `customers/this-site` where unedited, as they count the
site's blocks.
Sample content comes the same way, each only once and only where there's none: the sample
course, the store's sample products, the community's sample spaces and events, the newsletter's first issue and two sample issues (on the web only, never
emailed), the sample polls, a sample chat space (Lounge, beside the sample spaces), the sample
components, MCP analytics' sample calls and a sample
support conversation (labelled Sample data in Admin → Support; no email goes out). Each has a line in the report,
and all but the course have their own `--skip` (`community-samples`, `event-samples`, `newsletter-samples`, `poll-samples`,
`chat-samples`, `sample-components`, `agent-samples`, `store-samples`, `support-samples`).
A site that had the sample course before its free lesson worked the exercise through gets the
new lesson once, only where the lesson is still as the template or the earlier video-lesson
patch left it: the tour of the course page and its chapters go, the old copy stays in the page's
history, and the report's line says what it did or why it left the lesson alone.
`--skip free-lesson` leaves it be.

### Change browser analytics settings

1. Change `VITE_POSTHOG_PROJECT_KEY` or `VITE_POSTHOG_HOST` on `web` (Railway) or in
   `deploy/.env` (Compose).
2. Rebuild the web image. The values are compiled into the SPA.

### Add a server variable

1. Add it to `environmentSchema` in `apps/server/src/config/env.ts`.
2. Add it to `apps/server/.env.example`, `deploy/.env.example`, the `server` environment in
   `deploy/compose.yaml` and the tables in `deploy/RAILWAY.md`.
3. Add it to the `dev` task's `passThroughEnv` in `turbo.json`, so a value exported in the shell
   reaches `pnpm dev`. The server's dev script also reads `apps/server/.env` itself. Read the
   installed Turborepo docs before editing `turbo.json`, as `AGENTS.md` asks.

## Rules

- Keep the app and the API on one HTTPS origin. Auth cookies depend on it.
- Keep `server` and Postgres private. Only `web` gets a public domain.
- Run migrations before the API starts. Never run them inside the API process.
- `TRUSTED_PROXY_IPS` lists only verified proxy addresses or private ranges, never `/0`.
  `TRUSTED_PROXIES=0.0.0.0/0 ::/0` is for Railway's `web` only; never set it in Compose, where
  Caddy is the first hop.
- Do not set `SITE_ADDRESS` on Railway.
- `NODE_ENV=production` turns on secure cookies.
- Keep secrets out of Git. `deploy/.env` and `apps/*/.env` are not committed.
- Keep the final stage of `deploy/server.Dockerfile` last: Railway builds the final stage.
- On Railway, uploads need a bucket. Files written inside the container are lost on deploy.

## Check it

1. The `server` deploy log shows `Migrations up to date`, then `API started`.
2. `curl https://<domain>/health/ready` returns `{"status":"ready"}`.
3. `curl https://<domain>/healthz` returns `ok`, whatever the site's status.
4. Sign up at `/sign-up`, sign out, sign in, and create an organisation from the organisation switcher.
5. In the database, `select ip_address from session order by created_at desc limit 1;` shows your
   public address. A private address means a trust range is wrong.
6. Without Stripe keys the server logs `Billing is switched off; set the Stripe keys to take
   payments`, and the billing page says billing is off.
7. With Stripe keys, subscribe with a test card and check the webhook endpoint's delivery log in
   Stripe shows 200s.
8. Without `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` the server logs "Web push isn't
   set up", and the community's notifications page says so. Make them with
   `pnpm --filter @repo/server push:keys` (see the [community page](community), part D).
