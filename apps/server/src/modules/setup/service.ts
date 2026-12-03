/*
 * Admin → Setup (PRD 47): read-only checks of the environment and the
 * database that tell a buyer what works and what's left. Secrets are only
 * ever reported as set or not; nothing here calls a third party.
 */
import {
  headingId,
  type SetupChecklist,
  type SetupItem,
} from "@repo/contracts";
import { and, type Database, desc, eq, schema, sql } from "@repo/db";
import type { Environment } from "../../config/env.js";
import { missingStoreCheckoutSettings } from "../billing/config.js";
import { realCalls } from "../mcp-analytics/samples.js";
import { defaultMediaDir, mediaStorageStatus } from "../media/storage.js";

type SetupEnv = Pick<
  Environment,
  | "NODE_ENV"
  | "APP_ORIGIN"
  | "ADMIN_PASSKEY_STEP_UP"
  | "STRIPE_SECRET_KEY"
  | "STRIPE_WEBHOOK_SECRET"
  | "STRIPE_PRICE_PRO"
  | "STRIPE_PRICE_TEAM"
  | "STRIPE_PUBLISHABLE_KEY"
  | "LOOPS_ORDER_TEMPLATE_ID"
  | "LOOPS_API_KEY"
  | "LOOPS_RESET_PASSWORD_TEMPLATE_ID"
  | "LOOPS_VERIFY_EMAIL_TEMPLATE_ID"
  | "LOOPS_INVITATION_TEMPLATE_ID"
  | "LOOPS_MAGIC_LINK_TEMPLATE_ID"
  | "LOOPS_CONFIRM_SUBSCRIPTION_TEMPLATE_ID"
  | "LOOPS_DOWNLOAD_TEMPLATE_ID"
  | "LOOPS_ENQUIRY_TEMPLATE_ID"
  | "CONTACT_EMAIL"
  | "GOOGLE_CLIENT_ID"
  | "GOOGLE_CLIENT_SECRET"
  | "GITHUB_CLIENT_ID"
  | "GITHUB_CLIENT_SECRET"
  | "POSTHOG_PROJECT_KEY"
  | "DEMO_EMAIL"
  | "DEMO_PASSWORD"
  | "MCP_URL"
  | "MEDIA_DIR"
  | "S3_BUCKET"
  | "S3_ENDPOINT"
  | "S3_ACCESS_KEY_ID"
  | "S3_SECRET_ACCESS_KEY"
>;

/** A value is set when it isn't empty (price ids parse to a list). */
const set = (value: unknown) =>
  Array.isArray(value)
    ? value.length > 0
    : value !== undefined && value !== null && value !== "";
const count = (values: unknown[]) => values.filter(set).length;
const guide = (heading: string | null, slug = "getting-started") => ({
  slug,
  heading: heading === null ? null : headingId(heading),
});
const extras = "12. Switch on the extras";

export function createSetup(db: Database, env: SetupEnv) {
  return {
    /** Every item, for whoever is looking (their passkey; viewers make no changes). */
    async checklist(
      userId: string,
      role: string | null = "admin",
    ): Promise<SetupChecklist> {
      const [
        migrations,
        passkeys,
        lastEvent,
        home,
        settings,
        agentToken,
        mcpCall,
        storeSettings,
      ] = await Promise.all([
        db
          .execute<{ n: number }>(
            sql`select count(*)::int as n from drizzle.__drizzle_migrations`,
          )
          .then((result) => Number(result.rows[0]?.n ?? 0))
          .catch(() => null),
        db
          .select({ id: schema.passkey.id })
          .from(schema.passkey)
          .where(eq(schema.passkey.userId, userId))
          .limit(1),
        db
          .select({ type: schema.billingEvents.type })
          .from(schema.billingEvents)
          .orderBy(desc(schema.billingEvents.processedAt))
          .limit(1),
        db
          .select({ publishedAt: schema.pages.publishedAt })
          .from(schema.pages)
          .where(eq(schema.pages.slug, "home"))
          .limit(1),
        db
          .select({
            googleVerification: schema.siteSettings.googleVerification,
            countryHeader: schema.siteSettings.countryHeader,
          })
          .from(schema.siteSettings)
          .where(eq(schema.siteSettings.id, "site"))
          .limit(1),
        // An agent is connected once an admin has an access token, or an
        // agent has called a tool over MCP (calls are kept 30 days); the
        // sample agent activity (PRD 113, part A2) isn't one.
        db
          .select({ id: schema.apikey.id })
          .from(schema.apikey)
          .innerJoin(schema.user, eq(schema.user.id, schema.apikey.referenceId))
          .where(eq(schema.user.role, "admin"))
          .limit(1),
        db
          .select({ id: schema.agentToolCalls.id })
          .from(schema.agentToolCalls)
          .where(and(eq(schema.agentToolCalls.source, "mcp"), realCalls))
          .limit(1),
        // Whether the store shows its checkout preview without Stripe.
        db
          .select({ checkoutPreview: schema.storeSettings.checkoutPreview })
          .from(schema.storeSettings)
          .where(eq(schema.storeSettings.id, "store"))
          .limit(1),
      ]);

      const items: SetupItem[] = [];
      const add = (item: SetupItem) => items.push(item);

      // Basics.
      const production = env.NODE_ENV === "production";
      const https = env.APP_ORIGIN.startsWith("https://");
      add({
        id: "origin",
        group: "Basics",
        title: "Your address",
        status: !production || https ? "done" : "missing",
        detail: env.APP_ORIGIN,
        unlocks: "Secure cookies, passkeys and links in emails point here.",
        step:
          production && !https
            ? "Set APP_ORIGIN and BETTER_AUTH_URL to your https address."
            : null,
        handbook: guide("11. Use your own domain (10 minutes plus DNS)"),
      });
      add({
        id: "database",
        group: "Basics",
        title: "Database",
        status: migrations === null ? "missing" : "done",
        detail:
          migrations === null
            ? "No migrations found"
            : `${migrations} migrations applied`,
        unlocks: "Everything. Migrations run before each deploy.",
        step:
          migrations === null
            ? "Run pnpm db:migrate against DATABASE_URL."
            : null,
        handbook: guide("Migrations", "deployment"),
      });
      const stepUp = env.ADMIN_PASSKEY_STEP_UP !== "off" && role === "admin";
      add({
        id: "passkey",
        group: "Basics",
        title: "Your passkey",
        status: passkeys.length ? "done" : stepUp ? "missing" : "optional",
        detail: passkeys.length
          ? "Added"
          : stepUp
            ? "Admin changes ask for one"
            : role === "admin"
              ? "Not needed: the admin step-up is off"
              : "Not needed: read-only accounts make no changes",
        unlocks:
          "Admin changes are confirmed with a passkey from the last 15 minutes.",
        step: passkeys.length ? null : "Account → Security → Add a passkey.",
        handbook: guide("How it works", "admin-panel"),
      });

      // Payments. Stripe's settings are named to an admin only: the
      // read-only demo account is public, and the store's checkout preview
      // keeps them from it too (PRD 104).
      const stripeStep = (step: string) =>
        role === "admin" ? step : "An admin sets Stripe's keys on the server.";
      const key = env.STRIPE_SECRET_KEY ?? "";
      const live = /^(sk|rk)_live_/.test(key);
      const prices = count([env.STRIPE_PRICE_PRO, env.STRIPE_PRICE_TEAM]);
      add({
        id: "stripe",
        group: "Payments",
        title: "Stripe",
        status: set(key) && prices === 2 ? "done" : "missing",
        detail: !set(key)
          ? "No key: checkout is off"
          : `${live ? "Live" : "Test"} mode · ${prices} of 2 prices`,
        unlocks: "Plans, checkout and the customer portal.",
        step: !set(key)
          ? stripeStep(
              "Set STRIPE_SECRET_KEY (test mode first) and the two price ids.",
            )
          : prices < 2
            ? stripeStep("Set STRIPE_PRICE_PRO and STRIPE_PRICE_TEAM.")
            : live
              ? null
              : "Switch to live keys when you're ready to take money.",
        handbook: guide(extras),
      });
      const webhookSet = set(env.STRIPE_WEBHOOK_SECRET);
      add({
        id: "stripe-webhook",
        group: "Payments",
        title: "Stripe webhook",
        status: webhookSet && lastEvent.length ? "done" : "missing",
        detail: !webhookSet
          ? "No signing secret"
          : lastEvent[0]
            ? `Last event: ${lastEvent[0].type}`
            : "Secret set, no events yet",
        unlocks: "Subscriptions, invoices and affiliate commissions update.",
        step: !webhookSet
          ? stripeStep(
              "Add the endpoint /api/billing/webhook in Stripe and set STRIPE_WEBHOOK_SECRET.",
            )
          : lastEvent.length
            ? null
            : "Send a test event from Stripe, or complete a test checkout.",
        handbook: guide("How it works", "billing"),
      });
      // The store's checkout (PRD 93): the billing keys and the browser's.
      const publishable = env.STRIPE_PUBLISHABLE_KEY ?? "";
      const checkoutMissing = missingStoreCheckoutSettings(env);
      const checkoutOn = checkoutMissing.length === 0;
      const orderEmail =
        set(env.LOOPS_API_KEY) && set(env.LOOPS_ORDER_TEMPLATE_ID);
      add({
        id: "store-checkout",
        group: "Payments",
        title: "Store checkout",
        status: checkoutOn && orderEmail ? "done" : "optional",
        detail: !checkoutOn
          ? (storeSettings[0]?.checkoutPreview ?? true)
            ? "Off: visitors see a checkout preview and can't pay"
            : "Off: Add to cart and Buy now are hidden"
          : `On, ${/^pk_live_/.test(publishable) ? "live" : "test"} mode${orderEmail ? "" : " · no confirmation email"}`,
        unlocks: "Visitors buy from the store with Stripe's form on /checkout.",
        step: !checkoutOn
          ? stripeStep(`Set ${checkoutMissing.join(", ")} (test mode first).`)
          : orderEmail
            ? null
            : "Set LOOPS_ORDER_TEMPLATE_ID to email order confirmations.",
        handbook: guide("Checkout", "store"),
      });

      // Email.
      const loops = set(env.LOOPS_API_KEY);
      const account = count([
        env.LOOPS_RESET_PASSWORD_TEMPLATE_ID,
        env.LOOPS_VERIFY_EMAIL_TEMPLATE_ID,
        env.LOOPS_INVITATION_TEMPLATE_ID,
      ]);
      add({
        id: "email",
        group: "Email",
        title: "Account emails",
        status: loops && account === 3 ? "done" : "missing",
        detail: !loops
          ? "No Loops key: no email goes out"
          : `${account} of 3 templates`,
        unlocks: "Password resets, email verification and invitations.",
        step: !loops
          ? "Set LOOPS_API_KEY, then the reset, verify and invitation template ids."
          : account < 3
            ? "Set the missing reset, verify or invitation template ids."
            : null,
        handbook: guide("Environment", "email"),
      });
      const audience = count([
        env.LOOPS_CONFIRM_SUBSCRIPTION_TEMPLATE_ID,
        env.LOOPS_DOWNLOAD_TEMPLATE_ID,
        env.LOOPS_ENQUIRY_TEMPLATE_ID,
        env.CONTACT_EMAIL,
      ]);
      add({
        id: "audience-email",
        group: "Email",
        title: "Sign-ups, downloads and enquiries",
        status: loops && audience === 4 ? "done" : "optional",
        detail: `${audience} of 4 set`,
        unlocks:
          "Newsletter confirmations, gated downloads and the contact form's emails.",
        step:
          loops && audience === 4
            ? null
            : "Set the confirm, download and enquiry template ids and CONTACT_EMAIL.",
        handbook: guide("Environment", "email"),
      });
      add({
        id: "magic-link",
        group: "Email",
        title: "Sign-in by emailed link",
        status:
          loops && set(env.LOOPS_MAGIC_LINK_TEMPLATE_ID) ? "done" : "optional",
        detail: loops && set(env.LOOPS_MAGIC_LINK_TEMPLATE_ID) ? "On" : "Off",
        unlocks: "People sign in from a link instead of a password.",
        step:
          loops && set(env.LOOPS_MAGIC_LINK_TEMPLATE_ID)
            ? null
            : "Set LOOPS_MAGIC_LINK_TEMPLATE_ID.",
        handbook: guide("Environment", "email"),
      });

      // Sign-in.
      const providers = [
        ["Google", env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET],
        ["GitHub", env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET],
      ] as const;
      const social = providers
        .filter(([, id, secret]) => set(id) && set(secret))
        .map(([name]) => name);
      add({
        id: "social",
        group: "Sign-in",
        title: "Google and GitHub sign-in",
        status: social.length ? "done" : "optional",
        detail: social.length ? social.join(" and ") : "Off",
        unlocks: "One-click sign-up with an account people already have.",
        step:
          social.length === 2
            ? null
            : "Set a provider's client id and secret, with the callback /api/auth/callback/<provider>.",
        handbook: guide("Add a social provider", "auth-and-organisations"),
      });
      const demo = set(env.DEMO_EMAIL) && set(env.DEMO_PASSWORD);
      add({
        id: "demo",
        group: "Sign-in",
        title: "Public demo login",
        status: demo ? "done" : "optional",
        detail: demo ? "Shown on the sign-in page" : "Off",
        unlocks: "Visitors try the app without signing up, as a viewer.",
        step: demo
          ? null
          : "Set DEMO_EMAIL and DEMO_PASSWORD for an account whose role is viewer.",
        handbook: guide(extras),
      });

      // Site.
      const published = home[0]?.publishedAt ?? null;
      add({
        id: "site",
        group: "Site",
        title: "Marketing site",
        status: published ? "done" : "missing",
        detail: !home.length
          ? "Not installed"
          : published
            ? "Home page published"
            : "Home page not published",
        unlocks: "Your home, pricing, answers, tools and changelog pages.",
        step: !home.length
          ? "Admin → Pages → Install the site template."
          : published
            ? null
            : "Publish the home page in Admin → Pages.",
        handbook: guide("7. Install the marketing site (2 minutes)"),
      });
      // Where uploads are kept (PRD 75). In production the server's own
      // disk is wiped on every deploy, so uploads wait for a bucket or a
      // folder on a volume.
      const media = mediaStorageStatus(env);
      const keptOnVolume = media.kind === "disk" && set(env.MEDIA_DIR);
      add({
        id: "media",
        group: "Site",
        title: "Media storage",
        status: !media.ready
          ? "missing"
          : media.kind === "s3" || keptOnVolume
            ? "done"
            : "optional",
        detail: !media.ready
          ? "Not set up: uploads are refused"
          : media.kind === "s3"
            ? "In a bucket"
            : keptOnVolume
              ? "In MEDIA_DIR"
              : `On this computer's disk (${defaultMediaDir})`,
        unlocks:
          "Uploading your own images, PDFs and videos in Admin → Media and the editor.",
        step: !media.ready
          ? media.problem
          : media.kind === "s3" || keptOnVolume
            ? null
            : "Before going live, set S3_BUCKET, S3_ENDPOINT, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY for a bucket (a Railway Bucket, S3 or R2), or MEDIA_DIR for a folder on a persistent volume.",
        handbook: guide("Set up storage", "media"),
      });
      const verified = set(settings[0]?.googleVerification);
      add({
        id: "search-console",
        group: "Site",
        title: "Google Search Console",
        status: verified ? "done" : "optional",
        detail: verified ? "Verification tag set" : "No tag (DNS works too)",
        unlocks: "Search clicks and queries, and faster indexing of new pages.",
        step: verified
          ? null
          : "Paste the verification tag in Admin → Site settings, or verify by DNS.",
        handbook: guide("1. Search Console", "content-roadmap"),
      });
      // Country targeting (PRD 61): done once a country header is named.
      const countryHeader = settings[0]?.countryHeader ?? "";
      add({
        id: "country",
        group: "Site",
        title: "Country targeting",
        status: countryHeader ? "done" : "optional",
        detail: countryHeader
          ? `Reading ${countryHeader}`
          : "Off: visitors' country isn't recorded",
        unlocks:
          "Results by country, variants shown to a country, and bandits that learn per country.",
        step: countryHeader
          ? null
          : "Name your host's country header in Admin → Site settings → Countries: cf-ipcountry on Cloudflare, x-vercel-ip-country on Vercel, cloudfront-viewer-country on CloudFront. Railway's edge sends none, so put Cloudflare's proxy in front of a Railway domain first.",
        handbook: guide("Turn on country targeting", "experiments"),
      });
      add({
        id: "analytics",
        group: "Site",
        title: "Product analytics",
        status: set(env.POSTHOG_PROJECT_KEY) ? "done" : "optional",
        detail: set(env.POSTHOG_PROJECT_KEY)
          ? "Also sent to PostHog"
          : "Kept in your database only",
        unlocks:
          "Funnels and session replays in PostHog, on top of Admin → Analytics.",
        step: set(env.POSTHOG_PROJECT_KEY)
          ? null
          : "Set POSTHOG_PROJECT_KEY and POSTHOG_HOST, and VITE_POSTHOG_* on web.",
        handbook: guide(extras),
      });

      // Agents.
      add({
        id: "mcp",
        group: "Agents",
        title: "MCP address",
        status: set(env.MCP_URL) ? "done" : "optional",
        detail: env.MCP_URL ?? "At /api/mcp on your API",
        unlocks:
          "A short address for Claude Code and Cursor in the access-token snippets.",
        step: set(env.MCP_URL)
          ? null
          : "Point a subdomain at the web service and set MCP_URL.",
        handbook: guide("Connect an MCP client", "agent-tools"),
      });
      const connected = agentToken.length > 0 || mcpCall.length > 0;
      add({
        id: "agent",
        group: "Agents",
        title: "Connect an agent",
        status: connected ? "done" : "optional",
        detail: connected
          ? mcpCall.length
            ? "An agent has called a tool"
            : "An admin has an access token"
          : "No agent yet",
        unlocks:
          "Your own agent, such as Claude Code, writes test variants and translations for you to review.",
        step: connected
          ? null
          : "Create a token in Account → Tokens and add the MCP server to your agent.",
        handbook: guide("Connect an MCP client", "agent-tools"),
      });

      return {
        items,
        done: items.filter((item) => item.status === "done").length,
        missing: items.filter((item) => item.status === "missing").length,
      };
    },
  };
}
export type Setup = ReturnType<typeof createSetup>;
