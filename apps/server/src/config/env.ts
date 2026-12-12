import { z } from "zod";
import { parseTrustedProxyIps } from "../lib/client-ip.js";

// Comma-separated Stripe price ids for one plan. Checkout offers the first;
// keep older prices listed while subscribers are still on them.
const priceIds = z
  .string()
  .optional()
  .transform((value, context) => {
    const ids = (value ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
    if (ids.some((id) => !id.startsWith("price_"))) {
      context.addIssue({
        code: "custom",
        message: "Use Stripe price ids (price_...) separated by commas",
      });
      return z.NEVER;
    }
    return ids;
  });
export const environmentSchema = z.object({
  TRUSTED_PROXY_IPS: z.string().default("").transform(parseTrustedProxyIps),
  LOG_LEVEL: z
    .enum(["debug", "info", "warn", "error", "silent"])
    .default("info"),
  // Who account mail is from (PRD 116), on its own subdomain so the
  // newsletter's reputation stays apart: "Acme <hello@mail.acme.com>". With a
  // provider (RESEND_API_KEY, or the AWS_SES_ keys), every kind of account
  // email sends; without either, features say email isn't set up.
  EMAIL_FROM: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(
        /^(?:[^<>@]*<[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>|[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)$/,
        'Use an address, or a name and address: "Acme <hello@mail.acme.com>"',
      )
      .optional(),
  ),
  // Where contact form enquiries are emailed. Unset, every admin gets them.
  CONTACT_EMAIL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.email().optional(),
  ),
  // The sending provider for every email (PRD 116): `resend` or `ses`.
  // Unset, Resend's key chooses Resend and SES's keys choose SES; with
  // neither, the newsletter is written to the server log outside production
  // (nothing is delivered) and account mail isn't sent. The newsletter also
  // waits for its sending domain's SPF, DKIM and DMARC (Admin → Newsletter).
  EMAIL_PROVIDER: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.enum(["resend", "ses"]).optional(),
  ),
  // EMAIL_PROVIDER's old name (PRD 100), still read for one release; `log`
  // keeps the newsletter in the server log.
  NEWSLETTER_PROVIDER: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.enum(["resend", "ses", "log"]).optional(),
  ),
  RESEND_API_KEY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().startsWith("re_", "Use a Resend API key (re_...)").optional(),
  ),
  // The signing secret of the Resend webhook pointed at
  // /api/newsletter/webhooks/resend, for bounces, complaints and
  // suppressions on both streams.
  RESEND_WEBHOOK_SECRET: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .startsWith("whsec_", "Use the webhook signing secret (whsec_...)")
      .optional(),
  ),
  // Amazon SES (SESv2), when EMAIL_PROVIDER is ses. Bounces and
  // complaints come from the configuration set's SNS topic, subscribed to
  // /api/newsletter/webhooks/ses.
  AWS_SES_REGION: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^[a-z]{2}(-[a-z]+)+-\d$/, "Use an AWS region like eu-west-1")
      .optional(),
  ),
  AWS_SES_ACCESS_KEY_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(16).optional(),
  ),
  AWS_SES_SECRET_ACCESS_KEY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(16).optional(),
  ),
  AWS_SES_CONFIGURATION_SET: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).max(64).optional(),
  ),
  // The SNS topic the configuration set publishes bounces and complaints
  // to. Only this topic's messages (and subscription) are accepted.
  AWS_SES_SNS_TOPIC_ARN: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(
        /^arn:aws[a-z-]*:sns:[a-z0-9-]+:\d{12}:[\w-]{1,256}$/,
        "Use the topic's ARN",
      )
      .optional(),
  ),
  // The product's name, shown in authenticator apps (2FA) and passkey prompts.
  APP_NAME: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).default("WithSeismic Starter"),
  ),
  // Refuse new passwords found in Have I Been Pwned's breach corpus. Unset, it
  // is on in production and off elsewhere, so tests and offline development
  // never call the service.
  PWNED_PASSWORD_CHECK: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.enum(["on", "off"]).optional(),
  ),
  // Admin changes need a passkey sign-in in the last 15 minutes. `off` turns
  // the check off for deployments whose admins can't use passkeys; the audit
  // log still records every change.
  ADMIN_PASSKEY_STEP_UP: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.enum(["on", "off"]).default("on"),
  ),
  // Social sign-in. Each provider is offered only when both of its values are
  // set; its callback URL is ${BETTER_AUTH_URL}/api/auth/callback/<provider>.
  GOOGLE_CLIENT_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  GOOGLE_CLIENT_SECRET: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  GITHUB_CLIENT_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  GITHUB_CLIENT_SECRET: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  // Cloudflare Turnstile on forms (PRD 73). Both set turns it on: the Form
  // block shows the widget and the server checks its token.
  TURNSTILE_SITE_KEY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  TURNSTILE_SECRET_KEY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  POSTHOG_PROJECT_KEY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  POSTHOG_HOST: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.url().optional(),
  ),
  STRIPE_SECRET_KEY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^(sk|rk)_(test|live)_/, "Use a Stripe secret or restricted key")
      .optional(),
  ),
  STRIPE_WEBHOOK_SECRET: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .startsWith("whsec_", "Use the webhook signing secret (whsec_...)")
      .optional(),
  ),
  // The store's checkout (PRD 93) mounts Stripe's embedded form in the
  // browser with this key; checkout stays off without it and the two above.
  STRIPE_PUBLISHABLE_KEY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^pk_(test|live)_/, "Use a Stripe publishable key (pk_...)")
      .optional(),
  ),
  STRIPE_PRICE_PRO: priceIds,
  STRIPE_PRICE_TEAM: priceIds,
  // Each plan's yearly prices (PRD 125), the same way: checkout offers the
  // first beside the monthly one. Either list can be empty.
  STRIPE_PRICE_PRO_YEARLY: priceIds,
  STRIPE_PRICE_TEAM_YEARLY: priceIds,
  // Each plan's metered prices for usage-based billing (PRD 70), one per
  // meter, added to its checkout. Without them usage is still counted.
  STRIPE_USAGE_PRICE_PRO: priceIds,
  STRIPE_USAGE_PRICE_TEAM: priceIds,
  // B2B Stripe Tax & VAT/GST ID collection (PRD 168, Part B). Automatic tax
  // defaults to false so test accounts without Stripe Tax enabled still work;
  // VAT/GST ID collection on Checkout defaults to true.
  STRIPE_AUTOMATIC_TAX: z.preprocess((value) => {
    if (value === undefined || value === "") return undefined;
    if (typeof value === "boolean") return value;
    const normalized = String(value).trim().toLowerCase();
    if (normalized === "true" || normalized === "1" || normalized === "on")
      return true;
    if (normalized === "false" || normalized === "0" || normalized === "off")
      return false;
    return value;
  }, z.boolean().default(false)),
  STRIPE_TAX_ID_COLLECTION: z.preprocess((value) => {
    if (value === undefined || value === "") return undefined;
    if (typeof value === "boolean") return value;
    const normalized = String(value).trim().toLowerCase();
    if (normalized === "true" || normalized === "1" || normalized === "on")
      return true;
    if (normalized === "false" || normalized === "0" || normalized === "off")
      return false;
    return value;
  }, z.boolean().default(true)),
  // Pluggable Payment Providers & Merchant of Record (PRD 154 + PRDs 176–178).
  // Defaults to standard Stripe so existing setups work unchanged.
  PAYMENT_PROVIDER: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .enum(["stripe", "stripe_managed", "paddle", "lemonsqueezy", "whop"])
      .default("stripe"),
  ),
  STRIPE_MANAGED_PAYMENTS: z.preprocess((value) => {
    if (value === undefined || value === "") return undefined;
    if (typeof value === "boolean") return value;
    const normalized = String(value).trim().toLowerCase();
    if (normalized === "true" || normalized === "1" || normalized === "on")
      return true;
    if (normalized === "false" || normalized === "0" || normalized === "off")
      return false;
    return value;
  }, z.boolean().default(false)),
  // Paddle Billing (MoR, PRD 177).
  PADDLE_API_KEY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(10).optional(),
  ),
  PADDLE_WEBHOOK_SECRET: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(10).optional(),
  ),
  PADDLE_ENVIRONMENT: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.enum(["sandbox", "production"]).default("sandbox"),
  ),
  PADDLE_PRICE_PRO: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(4).optional(),
  ),
  PADDLE_PRICE_TEAM: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(4).optional(),
  ),
  PADDLE_PRICE_PRO_YEARLY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(4).optional(),
  ),
  PADDLE_PRICE_TEAM_YEARLY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(4).optional(),
  ),
  // Lemon Squeezy (MoR, PRD 177).
  LEMONSQUEEZY_API_KEY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(10).optional(),
  ),
  LEMONSQUEEZY_STORE_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  LEMONSQUEEZY_WEBHOOK_SECRET: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(8).optional(),
  ),
  LEMONSQUEEZY_VARIANT_PRO: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  LEMONSQUEEZY_VARIANT_TEAM: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  LEMONSQUEEZY_VARIANT_PRO_YEARLY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  LEMONSQUEEZY_VARIANT_TEAM_YEARLY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  LEMONSQUEEZY_ONETIME_VARIANT_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  // Whop Payments (MoR, PRD 178).
  WHOP_API_KEY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(10).optional(),
  ),
  WHOP_COMPANY_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  WHOP_WEBHOOK_SECRET: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(8).optional(),
  ),
  WHOP_PLAN_PRO: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  WHOP_PLAN_TEAM: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  WHOP_PLAN_PRO_YEARLY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  WHOP_PLAN_TEAM_YEARLY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  // Meta (PRD 103, part A). The dataset id is the pixel's id: it turns the
  // pixel on. With the access token, the Conversions API sends events; with
  // the catalogue id and the token, changed feed rows reach the catalogue
  // in minutes. Unset, all of it stays off and the feeds still serve.
  META_DATASET_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^\d{5,30}$/, "Use the dataset (pixel) id: digits only")
      .optional(),
  ),
  META_CAPI_ACCESS_TOKEN: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(20).optional(),
  ),
  META_CATALOG_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^\d{5,30}$/, "Use the catalogue id: digits only")
      .optional(),
  ),
  // Ad spend (PRD 103, part B): the ad account to read Insights from, with
  // or without its act_ prefix, and a token with ads_read. Without its own
  // token the Conversions API's is tried (a system user's token can hold
  // both). Unset, Analytics → Ads shows how to connect it.
  META_AD_ACCOUNT_ID: z.preprocess(
    (value) =>
      value === "" ? undefined : String(value).trim().replace(/^act_/, ""),
    z
      .string()
      .regex(/^\d{5,30}$/, "Use the ad account id: digits, or act_ and digits")
      .optional(),
  ),
  META_ADS_ACCESS_TOKEN: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(20).optional(),
  ),
  META_GRAPH_VERSION: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^v\d+\.\d+$/, "Use a Graph API version like v27.0")
      .default("v27.0"),
  ),
  // Pinterest's Conversions API (PRD 103, part C2): with both set, the
  // store's events go to the ad account from the server, behind the same
  // consent as Meta's. Unset, nothing goes to Pinterest.
  PINTEREST_AD_ACCOUNT_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^\d{5,30}$/, "Use the ad account id: digits only")
      .optional(),
  ),
  PINTEREST_CONVERSIONS_TOKEN: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(20).optional(),
  ),
  // TikTok's Events API (part C2): the pixel's code and an Events API
  // access token, both from Events Manager. Unset, nothing goes to TikTok.
  TIKTOK_PIXEL_CODE: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(
        /^[A-Z0-9]{8,40}$/,
        "Use the pixel code from TikTok Events Manager",
      )
      .optional(),
  ),
  TIKTOK_EVENTS_ACCESS_TOKEN: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(20).optional(),
  ),
  // Google Analytics 4 Measurement Protocol & GTM / Server-Side GTM (PRD 162).
  GA4_MEASUREMENT_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^G-[A-Z0-9]{4,20}$/, "Use a GA4 Measurement ID like G-XXXXXXXXXX")
      .optional(),
  ),
  GA4_API_SECRET: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(8).optional(),
  ),
  GTM_CONTAINER_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^GTM-[A-Z0-9]{4,20}$/, "Use a GTM Container ID like GTM-XXXXXXX")
      .optional(),
  ),
  SGTM_ENDPOINT: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .url("Use the full https:// URL of your Server-Side GTM collector")
      .optional(),
  ),
  SGTM_PREVIEW_HEADER: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().max(200).optional(),
  ),
  // Google's Merchant API (part C2): with the Merchant Center account, an
  // API data source and a service account's JSON key (added to the account
  // as a user), the Google feed marked to push sends its changed rows to
  // Merchant Center in minutes instead of waiting for the next fetch.
  GOOGLE_MERCHANT_ACCOUNT_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^\d{5,30}$/, "Use the Merchant Center account id: digits only")
      .optional(),
  ),
  GOOGLE_MERCHANT_DATA_SOURCE_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^\d{3,30}$/, "Use the API data source's id: digits only")
      .optional(),
  ),
  // The service account's JSON key as it downloads, or base64 of it.
  GOOGLE_MERCHANT_SERVICE_ACCOUNT: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(100).optional(),
  ),
  // The data source's feed label (usually the country, like GB) and
  // language: every product pushed goes under them.
  GOOGLE_MERCHANT_FEED_LABEL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^[A-Z0-9_-]{1,20}$/, "Use the data source's feed label, like GB")
      .optional(),
  ),
  GOOGLE_MERCHANT_LANGUAGE: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^[a-z]{2}$/, "Use a two-letter language code, like en")
      .default("en"),
  ),
  // Bearer token for the read-only affiliate reports (for an agent or a
  // script). The reports refuse every token while it is unset.
  AFFILIATES_READ_TOKEN: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(32, "Use at least 32 random characters").optional(),
  ),
  // Where the handbook's Markdown lives. Unset, the server looks for
  // `docs/handbook` above its own folder and the working directory.
  HANDBOOK_DIR: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  // The design manifest Admin → Design reads (PRD 107). Unset, the server
  // looks for the `design-manifest.json` its build writes to its dist folder.
  DESIGN_MANIFEST: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  // The MCP endpoint's public address when it has a host of its own (see
  // deploy/Caddyfile). Admin → Agents shows it; unset, it shows /api/mcp on
  // the app's origin.
  MCP_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.url().optional(),
  ),
  // The short domain (PRD 148, part C): with a Railway token and the web
  // service's id, Admin → Links adds the domain to the web service itself;
  // unset, the buyer adds it there by hand. Railway sets the project and
  // environment ids on every service.
  RAILWAY_API_TOKEN: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  RAILWAY_WEB_SERVICE_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  RAILWAY_PROJECT_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  RAILWAY_ENVIRONMENT_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  // A shared demo login shown on the sign-in page. It's offered only while
  // that account's role is "viewer", so an admin's password is never shown.
  DEMO_EMAIL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.email().optional(),
  ),
  DEMO_PASSWORD: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(12).optional(),
  ),
  // Server-rendered pages (PRD 33). Where the web app's built index.html is
  // served (the web service's private address; it also serves the
  // manifest). Unset, public pages aren't rendered here and the web
  // service answers them with the app shell.
  WEB_TEMPLATE_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.url().optional(),
  ),
  // The web app's server render bundle. Unset, the server looks for
  // apps/web/dist-ssr/entry-server.js above its own folder.
  WEB_SSR_ENTRY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  // Outbound webhooks (PRD 67) go only to public https addresses. `on` also
  // allows http to localhost, to try them against a local receiver; it's
  // ignored in production and unless BETTER_AUTH_URL and APP_ORIGIN are
  // themselves on localhost (see localWebhooksAllowed).
  WEBHOOKS_ALLOW_LOCAL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.enum(["on", "off"]).default("off"),
  ),
  // The media library (PRD 75). With S3_BUCKET set, uploads go to that
  // S3-compatible bucket (Railway Buckets, S3, R2, MinIO) and the four
  // settings before S3_REGION are needed. Unset, they're kept in MEDIA_DIR
  // (.data/media when unset), which only suits development or a server with
  // a persistent volume: in production, uploads are refused until S3_BUCKET
  // or MEDIA_DIR is set (see mediaStorageStatus).
  MEDIA_DIR: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  S3_BUCKET: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  S3_ENDPOINT: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.url().optional(),
  ),
  S3_ACCESS_KEY_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  S3_SECRET_ACCESS_KEY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  S3_REGION: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).default("auto"),
  ),
  // `virtual` (bucket.endpoint/key, AWS's and Railway's default) or `path`
  // (endpoint/bucket/key, for MinIO and some others).
  S3_URL_STYLE: z.preprocess(
    (value) =>
      value === ""
        ? undefined
        : // Railway's credentials say `virtual-host`; some guides `virtual-hosted`.
          value === "virtual-host" || value === "virtual-hosted"
          ? "virtual"
          : value,
    z.enum(["virtual", "path"]).default("virtual"),
  ),
  // The same as S3_URL_STYLE=path, as some providers' guides name it.
  S3_FORCE_PATH_STYLE: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.enum(["true", "false"]).default("false"),
  ),
  // The bucket's public address (a CDN or the bucket's public URL), when it
  // has one: pages then load the WebP sizes and videos from there. SVGs and
  // PDFs always come through the API at /media/..., with its sandboxing
  // headers, as everything does while this is unset.
  S3_PUBLIC_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.url().optional(),
  ),
  // Web push for the community's notifications (PRD 102, part D): the
  // site's VAPID key pair (`pnpm --filter @repo/server push:keys` makes
  // one) and an address push services can reach the owner at, mailto: or
  // https:. With any of the three unset, push isn't set up: the app says
  // so where a member would turn notifications on, and nothing is sent.
  VAPID_PUBLIC_KEY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^[A-Za-z0-9_-]{80,100}$/, "Use the public key push:keys made")
      .optional(),
  ),
  VAPID_PRIVATE_KEY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^[A-Za-z0-9_-]{40,50}$/, "Use the private key push:keys made")
      .optional(),
  ),
  VAPID_SUBJECT: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(
        /^(mailto:\S+@\S+|https:\/\/\S+)$/,
        "Use mailto:you@example.com or an https address",
      )
      .optional(),
  ),
  DATABASE_URL: z.url(),
  BETTER_AUTH_SECRET: z.string().min(32),
  BETTER_AUTH_URL: z.url(),
  APP_ORIGIN: z.url(),
  PORT: z.coerce.number().int().min(1).max(65535).default(4301),
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
});
export function readEnvironment(env: NodeJS.ProcessEnv = process.env) {
  return environmentSchema.parse(env);
}
export type Environment = z.infer<typeof environmentSchema>;
