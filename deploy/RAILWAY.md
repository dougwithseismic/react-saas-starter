# Railway template

The template deploys the starter with no input. It creates three services on one private network:

- `Postgres`, Railway's PostgreSQL database.
- `server`, the Hono API, built from `deploy/server.Dockerfile`. It runs migrations as its pre-deploy command and has no public domain.
- `web`, Caddy built from `deploy/web.Dockerfile`. It serves the SPA and proxies the API to `server` over the private network. It holds the only public domain, so the SPA and the API share one HTTPS origin and the auth cookies stay first-party.

Keep the service names exactly as written: the variable references below use them.

## Settings live in the template, not in railway.json

Railway has deprecated Config as Code. Services in projects created after 28 August 2026 do not read `railway.json` or `railway.toml`, and existing files stop being read on 1 December 2026. A template deploy always creates a new project, so every setting below belongs in the template's service settings. The Dockerfile path is set with the `RAILWAY_DOCKERFILE_PATH` variable, so it travels with the variables.

## Postgres

| Setting | Value |
| --- | --- |
| Source | Railway PostgreSQL database (New, Database, PostgreSQL) |
| Service name | `Postgres` |
| Volume | The volume the database creates, mounted at `/var/lib/postgresql/data` |
| Networking | Private only. Remove the TCP proxy so the database has no public address. |
| Variables | The database's own. Leave them as they are. |

## server

| Setting | Value |
| --- | --- |
| Source | GitHub repo `dougwithseismic/react-saas-starter`, branch `main` |
| Root directory | `/` (the Dockerfile copies the whole workspace) |
| Builder | Dockerfile, from `RAILWAY_DOCKERFILE_PATH` |
| Pre-deploy command | `node apps/server/dist/migrate.mjs` |
| Start command | Empty. The image runs `node apps/server/dist/index.mjs`. |
| Healthcheck path | `/health/ready` (answers 200 once the database responds) |
| Healthcheck timeout | 300 seconds, the default |
| Restart policy | On failure, 10 retries |
| Networking | Private only. No public domain. |
| Volumes | None |
| Replicas | 1 |

Watch paths:

```text
/apps/server/**
/apps/web/**
/packages/ui/**
/packages/db/**
/packages/contracts/**
/packages/emails/**
/packages/typescript-config/**
/deploy/server.Dockerfile
/package.json
/pnpm-lock.yaml
/pnpm-workspace.yaml
/.dockerignore
/CHANGELOG.md
/docs/handbook/**
/docs/public/**
```

The server image bundles `CHANGELOG.md` (the public changelog page), `docs/handbook` (Admin →
Docs and the handbook tools), `docs/public` (the public docs at `/docs`) and the web app's server
bundle (it renders public pages), so a change to any of them must rebuild it. Without
`/docs/public/**`, a change that only edits the public docs is skipped and the site keeps the old
page.

Variables:

| Variable | Value | Description |
| --- | --- | --- |
| `RAILWAY_DOCKERFILE_PATH` | `deploy/server.Dockerfile` | Dockerfile for the API image. |
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` | Private connection string for the database. |
| `BETTER_AUTH_SECRET` | `${{secret(64)}}` | Signs sessions. Generated once per deploy of the template. |
| `BETTER_AUTH_URL` | `https://${{web.RAILWAY_PUBLIC_DOMAIN}}` | Public origin that auth links and callbacks use. |
| `APP_ORIGIN` | `https://${{web.RAILWAY_PUBLIC_DOMAIN}}` | The only origin allowed to call the API. |
| `NODE_ENV` | `production` | Enables secure cookies. |
| `PORT` | `4301` | API port on the private network. |
| `TRUSTED_PROXY_IPS` | `10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,100.64.0.0/10,fc00::/7` | Private ranges the proxy connects from. See Client addresses. |
| `LOG_LEVEL` | `info` | Pino log level. |
| `WEB_TEMPLATE_URL` | `http://${{web.RAILWAY_PRIVATE_DOMAIN}}:${{web.PORT}}` | Where the server fetches the built `index.html` to render public pages into. Unset, pages are rendered in the browser only. |

Optional, left out of the template so nothing has to be typed. Add them to `server` after deploying:

| Variable | Description |
| --- | --- |
| `EMAIL_FROM` | Who every email is from: an address, or a name and address like `Acme <hello@mail.acme.com>`, on a domain you've verified with the provider (a `mail.` subdomain of yours). With the provider's key, all fifteen kinds of email send: resets, verification, invitations, sign-in links, orders, forms, courses and the rest, each a React Email template in `packages/emails`. Unset, nothing sends and each feature says email isn't set up. |
| `APP_NAME` | Optional. The product name authenticator apps and passkey prompts show. Defaults to `WithSeismic Starter`. |
| `PWNED_PASSWORD_CHECK` | Optional. `on` (the production default) refuses new passwords found in Have I Been Pwned; `off` skips the check. |
| `ADMIN_PASSKEY_STEP_UP` | Optional. `on` (the default) makes admin changes and impersonation wait for a passkey sign-in in the last 15 minutes; `off` skips the check. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional Google sign-in, offered when both are set. Callback URL: `https://<web domain>/api/auth/callback/google`. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | Optional GitHub sign-in, offered when both are set. Callback URL: `https://<web domain>/api/auth/callback/github`. |
| `POSTHOG_PROJECT_KEY` | PostHog project key for server events. |
| `POSTHOG_HOST` | PostHog ingestion host, for example `https://eu.i.posthog.com`. |
| `STRIPE_SECRET_KEY` | Stripe secret or restricted key. Server only. Test mode (`sk_test_...`) until you go live. |
| `STRIPE_WEBHOOK_SECRET` | Signing secret (`whsec_...`) of the Stripe webhook endpoint `https://<web domain>/api/billing/webhook`. |
| `STRIPE_PRICE_PRO` | Stripe price id for Pro. Comma separate older prices after the current one to keep their subscribers on Pro. |
| `STRIPE_PRICE_TEAM` | Stripe price id for Team, in the same form. |
| `STRIPE_PRICE_PRO_YEARLY`, `STRIPE_PRICE_TEAM_YEARLY` | Optional yearly price ids for Pro and Team, in the same form. Unset sells the plan monthly only. |
| `STRIPE_USAGE_PRICE_PRO`, `STRIPE_USAGE_PRICE_TEAM` | Optional. Each plan's metered prices for usage-based billing, comma separated, one per meter. Checkout adds them to the plan's subscription. See the billing handbook page's Usage section. |
| `STRIPE_PUBLISHABLE_KEY` | Optional. Stripe publishable key (`pk_test_...`), for the store's checkout. The store's checkout stays off without it. |
| `META_DATASET_ID` | Optional. Meta's dataset (pixel) id, digits only, from Events Manager. Turns on the pixel for visitors who accept tracking. Product feeds serve without it. |
| `META_CAPI_ACCESS_TOKEN` | Optional. The dataset's Conversions API access token (Events Manager → the dataset → Settings → Generate access token). Server only. With the dataset id, the server sends events matching the pixel's; with the catalogue id, feed changes go to the catalogue. |
| `META_CATALOG_ID` | Optional. The Commerce Manager catalogue id, digits only. With the token, the feed set to send changes updates the catalogue within minutes. |
| `META_AD_ACCOUNT_ID` | Optional. The ad account Analytics → Ads reads spend from (Ads Manager → the account menu), digits with or without `act_`. With a token that has `ads_read`, spend is imported daily. |
| `META_ADS_ACCESS_TOKEN` | Optional. A system user token with `ads_read` on that ad account (Business settings → System users → Generate new token). Server only. Unset, `META_CAPI_ACCESS_TOKEN` is tried. |
| `META_GRAPH_VERSION` | Optional. The Graph API version Meta's calls use, like `v27.0` (the default). |
| `PINTEREST_AD_ACCOUNT_ID`, `PINTEREST_CONVERSIONS_TOKEN` | Optional. Pinterest's Conversions API: the ad account's id (digits, in Ads Manager's address) and a Conversions API token (Ads Manager → Conversions → Conversions API). With both, the store's events go to Pinterest from the server, behind the same consent as Meta's. Server only. |
| `TIKTOK_PIXEL_CODE`, `TIKTOK_EVENTS_ACCESS_TOKEN` | Optional. TikTok's Events API: the pixel's code and an Events API access token, both from TikTok Events Manager → the pixel → Settings. With both, ecommerce, SaaS, and soft/lead events go to TikTok from the server, behind the same consent. Server only. |
| `GA4_MEASUREMENT_ID`, `GA4_API_SECRET` | Optional. Google Analytics 4 Measurement Protocol (`G-…` Measurement ID + API secret from Data Streams). Enables server-side GA4 conversion forwarding (deduplicated with `window.dataLayer` via shared `event_id`) and the first-party `/api/t/gtag.js` script proxy. Server only. |
| `GTM_CONTAINER_ID` | Optional. Google Tag Manager container ID (`GTM-…`). Enables the first-party `/api/t/gtm.js` script proxy (proxying via `SGTM_ENDPOINT`'s origin when set) and auto-loads GTM for consented visitors. |
| `SGTM_ENDPOINT`, `SGTM_PREVIEW_HEADER` | Optional. Server-Side GTM collector URL (e.g. `https://metrics.example.com/g/collect`) and optional `X-Gtm-Server-Preview` header for GTM Preview debugging. Forwards enriched server-side events with hashed user data and click IDs. Server only. |
| `GOOGLE_MERCHANT_ACCOUNT_ID`, `GOOGLE_MERCHANT_DATA_SOURCE_ID`, `GOOGLE_MERCHANT_SERVICE_ACCOUNT`, `GOOGLE_MERCHANT_FEED_LABEL`, `GOOGLE_MERCHANT_LANGUAGE` | Optional. Google's Merchant API, for the Google feed set to send changes: the Merchant Center account id, an API data source's id, the service account's JSON key (as downloaded, or base64 of it), and the data source's feed label (like `GB`) and language (`en`, the default). See Google's Merchant API below. Server only. |
| `AFFILIATES_READ_TOKEN` | Optional bearer token, at least 32 characters, for the read-only affiliate reports. Unset, the reports accept admin sessions only. |
| `DEMO_EMAIL`, `DEMO_PASSWORD` | Optional shared demo login the sign-in page shows, with a button that signs in. Offered only while that account's role is `viewer`, which can open everything and change nothing. Sign the account up, set its role, then set both. |
| `S3_BUCKET`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION`, `S3_URL_STYLE`, `S3_FORCE_PATH_STYLE` | Where uploads (Admin → Media) are kept. See Uploads. Unset, the site runs but uploads are refused ("Media storage isn't set up"), and the server logs a warning. |
| `S3_PUBLIC_URL` | Optional. The bucket's public address or a CDN in front of it; pages then load WebP sizes and videos from there instead of through the server. Not for a Railway Bucket, which is private. |
| `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` | The email provider (Resend, the default), for account mail and the newsletter. The key (`re_...`) sends; the secret (`whsec_...`) is the signing secret of the Resend webhook at `https://<web domain>/api/newsletter/webhooks/resend`, sent for bounces, complaints and deliveries. Unset, no email sends, and Admin → Setup and Admin → Newsletter → Sending say so. |
| `EMAIL_PROVIDER`, `AWS_SES_REGION`, `AWS_SES_ACCESS_KEY_ID`, `AWS_SES_SECRET_ACCESS_KEY`, `AWS_SES_CONFIGURATION_SET`, `AWS_SES_SNS_TOPIC_ARN` | Optional. Amazon SES instead of Resend, for both account mail and the newsletter: `EMAIL_PROVIDER=ses` (the older `NEWSLETTER_PROVIDER` is still read for one release), keys allowed `ses:SendEmail`, a configuration set whose event destination is the SNS topic, and the topic subscribed to `https://<web domain>/api/newsletter/webhooks/ses`. See the [newsletter page](../docs/handbook/41-newsletter.md). |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Optional. Web push, so the community's notifications reach members' phones and computers. Run `pnpm --filter @repo/server push:keys` once and copy the pair; the subject is `mailto:` or `https:` and an address push services can reach you at. Keep the private key on `server` only, and keep the pair: a new pair stops every browser's subscription. Unset, push is off, the notifications page says it isn't set up, and the server logs a hint. |

## web

| Setting | Value |
| --- | --- |
| Source | GitHub repo `dougwithseismic/react-saas-starter`, branch `main` |
| Root directory | `/` |
| Builder | Dockerfile, from `RAILWAY_DOCKERFILE_PATH` |
| Pre-deploy command | None |
| Start command | Empty. The image runs Caddy with `deploy/Caddyfile`. |
| Healthcheck path | `/`. Caddy answers Railway's checker (`Host: healthcheck.railway.app`) with 200 itself, so the check depends on neither the API nor the site's status: in maintenance mode every page answers 503. `/healthz` answers `ok` the same way for other checkers. |
| Healthcheck timeout | 300 seconds, the default |
| Restart policy | On failure, 10 retries |
| Networking | Public. Generate a Railway domain with target port `8080`. |
| Volumes | None |
| Replicas | 1 |

Watch paths:

```text
/apps/web/**
/packages/ui/**
/packages/contracts/**
/packages/emails/**
/packages/typescript-config/**
/deploy/web.Dockerfile
/deploy/Caddyfile
/package.json
/pnpm-lock.yaml
/pnpm-workspace.yaml
/.dockerignore
```

Variables:

| Variable | Value | Description |
| --- | --- | --- |
| `RAILWAY_DOCKERFILE_PATH` | `deploy/web.Dockerfile` | Dockerfile for the web image. |
| `PORT` | `8080` | Caddy serves plain HTTP here; Railway terminates TLS. |
| `API_UPSTREAM` | `${{server.RAILWAY_PRIVATE_DOMAIN}}:${{server.PORT}}` | Where Caddy proxies `/api`, `/media`, `/docs/api`, `/openapi.json` and `/health`. |
| `TRUSTED_PROXIES` | `0.0.0.0/0 ::/0` | Lets Caddy take the client address from Railway's `X-Real-IP`. See Client addresses. |

Do not set `SITE_ADDRESS` on Railway. When it is unset, Caddy serves plain HTTP on `PORT` for any host name. The Compose deploy sets it to the public host so Caddy obtains certificates.

Optional, added after deploying. Both are compiled into the SPA, so redeploy `web` after changing them:

| Variable | Description |
| --- | --- |
| `VITE_POSTHOG_PROJECT_KEY` | Public PostHog project key for browser events. |
| `VITE_POSTHOG_HOST` | PostHog ingestion host. Defaults to `https://us.i.posthog.com`. |
| `VITE_POSTHOG_PROXY` | Optional. Defaults to `true` (routes browser PostHog traffic through `/api/t/ph/*` first-party). Set `false` to send directly to `VITE_POSTHOG_HOST`. |

## Uploads

The media library (Admin → Media, and Upload in the editor's image fields) needs a bucket on Railway: the container's disk is replaced on every deploy. Until one is set, the server starts and serves the site as usual, but uploads answer 503 "Media storage isn't set up", the Media page says storage needs setting up, and Admin → Setup lists "Media storage" as missing.

Create a Railway Bucket in the project (`railway bucket create media --region ams`, next to the services) and point `server` at it with variable references, so no key is ever copied by hand:

| Variable on `server` | Value |
| --- | --- |
| `S3_BUCKET` | `${{media.BUCKET}}` |
| `S3_ENDPOINT` | `${{media.ENDPOINT}}` |
| `S3_ACCESS_KEY_ID` | `${{media.ACCESS_KEY_ID}}` |
| `S3_SECRET_ACCESS_KEY` | `${{media.SECRET_ACCESS_KEY}}` |
| `S3_REGION` | `${{media.REGION}}` (`auto`) |
| `S3_URL_STYLE` | Leave unset for a new bucket (virtual-hosted). `railway bucket credentials --bucket media --json` shows its `urlStyle`; set `path` only if it says so. `virtual-host` and `virtual-hosted` are both read as `virtual`. |
| `S3_FORCE_PATH_STYLE` | Optional. `true` is the same as `S3_URL_STYLE=path`, for guides that name it so. |

With virtual-hosted addressing (the default) the server reaches files at `https://<bucket>.<endpoint host>/<key>`, for example `https://media-abc123.t3.storageapi.dev/<key>`; with path style, at `<endpoint>/<bucket>/<key>`.

Railway Buckets are private, so files are served through the server at `/media/...`, cached by browsers for a year; leave `S3_PUBLIC_URL` unset. Any S3-compatible store works the same way (S3, R2, MinIO); set `S3_PUBLIC_URL` when it has a public address, and let it serve only `*.webp` files and video originals (SVGs, PDFs and raster originals always go through `/media`). A half-set bucket (`S3_BUCKET` without the endpoint or keys) no longer stops the server: uploads are refused with the missing names instead.

A volume works too: mount one on `server` and set `MEDIA_DIR` to its path. In production, uploads are only kept in a folder when `MEDIA_DIR` names it.

## Client addresses

Rate limits and session records use the client's address, so it has to survive two proxies without being spoofable.

1. Railway's edge terminates TLS and sets `X-Real-IP` to the connecting address, replacing any value the client sent. Railway does not publish the edge's address range, so `web` trusts `X-Real-IP` from any peer (`TRUSTED_PROXIES=0.0.0.0/0 ::/0`). This is safe because `web` can only be reached through the edge or from the project's own private network. Never set it in the Compose deploy, where Caddy is the first hop.
2. Caddy replaces `X-Forwarded-For` with the single address it resolved and proxies to `server`.
3. The server reads `X-Forwarded-For` only when the socket peer is inside `TRUSTED_PROXY_IPS`. Railway assigns private network addresses per deploy and does not publish the range, so the server trusts the private ranges (RFC 1918, `100.64.0.0/10` and IPv6 `fc00::/7`). Only services in the project can reach the server, because it has no public domain. Keep it that way.

The server listens on `::`, so it accepts both IPv4 and IPv6 private traffic, including environments created before 16 October 2025 that are IPv6 only.

## Email, analytics and billing without configuration

The server starts without email, PostHog or Stripe and logs a warning that names the missing email and Stripe variables.

- Sign-up, sign-in, sign-out, sessions and organisations work.
- Password reset answers with the usual "if this account exists" message but sends nothing. The server log shows `Email delivery is not configured`.
- Verification and email change requests return 503 with "Email delivery is not configured. Contact your administrator."
- Invitations are created and their links can be copied from Members in organisation settings, but accepting one needs a verified email, so it cannot complete until email is set up.
- Analytics are off in the server and the browser.
- Billing is switched off. Every organisation is on Free, the billing page says billing is off, and the webhook answers 503.

## Billing

Billing needs both Stripe keys on `server`. In the Stripe dashboard, in the same mode as the key:

1. Create the Pro and Team prices and set `STRIPE_PRICE_PRO` and `STRIPE_PRICE_TEAM` (and the
   yearly ones in `STRIPE_PRICE_PRO_YEARLY` and `STRIPE_PRICE_TEAM_YEARLY`, if you sell them).
2. Add a webhook endpoint at `https://<web domain>/api/billing/webhook` for `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`, `charge.refunded` and `charge.dispute.closed` (plus `checkout.session.expired`, `checkout.session.async_payment_succeeded` and `checkout.session.async_payment_failed` for the store, and `payment_intent.succeeded` and `payment_intent.canceled` for event tickets that need the host's yes), on API version `2026-10-28.endive` (the server's Stripe SDK version). Set its signing secret as `STRIPE_WEBHOOK_SECRET`.
3. In the Customer Portal settings, allow customers to update payment methods, cancel, and switch between the Pro and Team prices.

Redeploy `server`, open an organisation's billing page and subscribe with a [test card](https://docs.stripe.com/testing). The plan shows as active once the webhook arrives; the endpoint's delivery log in Stripe shows each event answered with 200. Going live means repeating these steps with live mode keys, prices and endpoint.

## Affiliate program

The affiliate program works without configuration. Its terms are in `packages/contracts/src/affiliates.ts`, and commissions start once billing is on. To approve applications and record payouts, make a user an admin: open the `Postgres` service's Data tab, or connect with `railway connect Postgres`, and run `UPDATE "user" SET role = 'admin' WHERE email = 'owner@example.com';`. They see Affiliate admin in the sidebar the next time they load the app.

For an agent or a script that reads the reports, set `AFFILIATES_READ_TOKEN` on `server` to the output of `openssl rand -base64 48` and redeploy. It reads affiliates, applications and the month's statement, and nothing else.

## Ad platforms' server events and Google's Merchant API

Pinterest and TikTok need only their two variables each (see the server table). Admin → Store → Feeds → Events shows each platform once they're set, with Pinterest's test mode and TikTok's test event code for checking the first events.

Google's Merchant API takes a one-time setup before the Google feed can send its changes:

1. In a Google Cloud project, enable the Merchant API, create a service account and download a JSON key for it. Set the key's contents (or base64 of them) as `GOOGLE_MERCHANT_SERVICE_ACCOUNT`.
2. In Merchant Center → Settings → People and access, add the service account's email as a user with Admin access. Admin is needed for the next step; once it's done, access that can manage products is enough.
3. Register the Cloud project with the Merchant Center account, which Google requires once per project. As the service account, call `POST https://merchantapi.googleapis.com/accounts/v1/accounts/<account id>/developerRegistration:registerGcp` with `{"developerEmail": "<your own Google account>"}`: for example `gcloud auth activate-service-account --key-file=key.json`, then curl with `Authorization: Bearer $(gcloud auth print-access-token)`. The account needs a verified website, and a test account can't register. Until it's done, Google answers `GCP_NOT_REGISTERED` and the feed's sending waits; five minutes after registering, press Send again on the feed.
4. In Merchant Center → Settings → Data sources, add a product source **Using API**. Its id is the last part of its address: set it as `GOOGLE_MERCHANT_DATA_SOURCE_ID`, with the account's id as `GOOGLE_MERCHANT_ACCOUNT_ID`, and the feed label (the country, like `GB`) and language you want the products under as `GOOGLE_MERCHANT_FEED_LABEL` and `GOOGLE_MERCHANT_LANGUAGE`.
5. Redeploy `server`, switch on **Send changes to Google** on the Google feed, and once it has sent, remove the product source that fetches the feed's address. Rows from both with the same id, label and language overwrite each other.

## Build the template

The reliable route is to build a working project first and generate the template from it.

1. Create an empty project. Add PostgreSQL, keep the name `Postgres` and remove its TCP proxy.
2. Add the GitHub repo as a service named `server`. Apply the settings, watch paths and variables above. Template functions only run in templates, so for this project set `BETTER_AUTH_SECRET` to the output of `openssl rand -base64 48`.
3. Add the same repo again as a service named `web`. Apply its settings, watch paths and variables, then generate a domain with target port `8080`.
4. Deploy and run the checks below.
5. In the project settings, choose Generate Template from Project. In the composer, set `BETTER_AUTH_SECRET` to `${{secret(64)}}` to generate a secret for each deploy. Check each service against the tables above. The generator keeps references, the pre-deploy command, healthchecks, restart policies, volumes and the domain's target port. It leaves all plain variables empty and required, so re-enter their values, including the database's own. Templates omit watch paths; add them to the deployed project to rebuild only the service a push touches.
6. Apply the changes and deploy the template into a new project to run the checks again. Add the template URL to the README button.

## Check a deploy

1. The `server` deploy log shows the pre-deploy step logging `Migrations up to date`, then `API started`.
2. `https://<web domain>/health/ready` returns `{"status":"ready"}`.
3. `https://<web domain>/healthz` returns `ok`, even while the site is in maintenance mode.
4. Sign up at `/sign-up`, sign out, sign in again and create an organisation from the organisation switcher.
5. In the database, `select ip_address from session order by created_at desc limit 1;` returns your own public address. A private address means `X-Real-IP` did not arrive or a trust range is wrong.
6. Redeploy `server`: the pre-deploy step runs again and applies nothing new. Restart it: no migration runs.

## Custom domain

Add the domain to `web` with target port `8080` (`railway domain <domain> -s web -p 8080`) and create the CNAME and `_railway-verify` TXT records it prints. On Cloudflare, keep both DNS only so Railway issues the certificate. Then set `BETTER_AUTH_URL` and `APP_ORIGIN` on `server` to `https://<custom domain>` and redeploy `server`. Sign-in from any other origin is refused.

Optional hosts for the API and the MCP endpoint, added to `web` the same way:

| Service | Variable | Value | Description |
| --- | --- | --- | --- |
| `web` | `API_HOST` | `api.<domain>` | Every path goes to the API; `/` redirects to `/docs/api`. |
| `web` | `MCP_HOST` | `mcp.<domain>` | `/` and `/mcp` reach `/api/mcp`, so agents connect to `https://mcp.<domain>`. |
| `server` | `MCP_URL` | `https://mcp.<domain>` | The address Admin → Agents shows for the MCP endpoint. |

Both hosts are served by `web`, so `server` keeps no public domain and its proxy trust stays safe.
