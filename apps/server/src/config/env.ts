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
  LOOPS_API_KEY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  LOOPS_RESET_PASSWORD_TEMPLATE_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  LOOPS_VERIFY_EMAIL_TEMPLATE_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  LOOPS_INVITATION_TEMPLATE_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  // One template for the affiliate program's notices, showing `subject`,
  // `body`, `url` and `name`. Unset, they're logged in development.
  LOOPS_AFFILIATE_TEMPLATE_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  // Notices to admins, such as the daily email about experiments that need a
  // decision. Shows `subject`, `body`, `url` and `name`; unset, the affiliate
  // template is used, and with neither the notices aren't sent.
  LOOPS_NOTICE_TEMPLATE_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  // Forms (PRD 74): the email to the team about a new answer (shows
  // `subject`, `body`, `url`, `replyTo`; unset, the notice template is used)
  // and the auto-reply to the person who sent it (`subject`, `body`, `name`).
  LOOPS_FORM_NOTIFICATION_TEMPLATE_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  LOOPS_FORM_REPLY_TEMPLATE_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  // The sign-in link email. Unset, the sign-in page doesn't offer it.
  LOOPS_MAGIC_LINK_TEMPLATE_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  // The audience (PRD 35): the double opt-in confirmation, the gated
  // download link and the contact form's notice to the owner. Unset, the
  // link is logged in development and Admin → Audience warns.
  LOOPS_CONFIRM_SUBSCRIPTION_TEMPLATE_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  LOOPS_DOWNLOAD_TEMPLATE_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  // A free tool's result, emailed on request (PRD 42). Unset, the download
  // template is used: both show `title`, `url` and `unsubscribeUrl`.
  LOOPS_TOOL_RESULT_TEMPLATE_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  // "Free with your email" on a paywall (PRD 94, part B): the link that
  // opens a browser for good for an address that's already confirmed. It
  // shows `title`, `url` and `unsubscribeUrl`, and says to ignore it if it
  // wasn't you. Unset, no link is sent (and Admin → Audience says so).
  LOOPS_PAYWALL_LINK_TEMPLATE_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  LOOPS_ENQUIRY_TEMPLATE_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  // The store's order confirmation (PRD 93), showing `subject`, `body`,
  // `html`, `url` and `name`. Unset, confirmations are logged and skipped.
  LOOPS_ORDER_TEMPLATE_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  // Courses' emails to students (PRD 99, part B1): welcome, a lesson
  // opens, a nudge after a quiet week and completion, showing `subject`,
  // `body`, `url` and `name`. Unset, they're skipped.
  LOOPS_COURSE_TEMPLATE_ID: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(1).optional(),
  ),
  // Where contact form enquiries are emailed. Unset, every admin gets them.
  CONTACT_EMAIL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.email().optional(),
  ),
  // Copy confirmed subscribers to the Loops audience (with their signup
  // source as `source`), send Loops a `subscribed` event with the source when
  // they confirm (to start a loop there), and unsubscribe them there when
  // they leave.
  LOOPS_AUDIENCE_SYNC: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.enum(["true", "false"]).default("false"),
  ),
  // The newsletter's sending provider (PRD 100): `resend` or `ses`. Unset,
  // it's `log` outside production (emails are written to the server log,
  // nothing is delivered) and off in production. Sending also waits for the
  // sending domain's SPF, DKIM and DMARC records (Admin → Newsletter).
  NEWSLETTER_PROVIDER: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.enum(["resend", "ses", "log"]).optional(),
  ),
  RESEND_API_KEY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().startsWith("re_", "Use a Resend API key (re_...)").optional(),
  ),
  // The signing secret of the Resend webhook pointed at
  // /api/newsletter/webhooks/resend, for bounces and complaints.
  RESEND_WEBHOOK_SECRET: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .startsWith("whsec_", "Use the webhook signing secret (whsec_...)")
      .optional(),
  ),
  // Amazon SES (SESv2), when NEWSLETTER_PROVIDER is ses. Bounces and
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
    z.string().min(1).default("React SaaS Starter"),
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
  META_GRAPH_VERSION: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^v\d+\.\d+$/, "Use a Graph API version like v27.0")
      .default("v27.0"),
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
