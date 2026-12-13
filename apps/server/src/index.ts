import { serve } from "@hono/node-server";
import { jobLimits, platformModules } from "@repo/contracts";
import { createDatabase } from "@repo/db";
import buyerApp from "./app/index.js";
import { createApp } from "./app.js";
import { readEnvironment } from "./config/env.js";
import { withClientIp } from "./lib/client-ip.js";
import { createLogger } from "./lib/logger.js";
import { createTaskScheduler } from "./lib/scheduler.js";
import { adsFromEnv } from "./modules/ads/index.js";
import { createAffiliates } from "./modules/affiliates/service.js";
import { createAgentJobs } from "./modules/agent-jobs/service.js";
import { pruneAgentToolsHourly } from "./modules/agent-tools/prune.js";
import {
  alertReadyTests,
  alertSlowPages,
  alertStoppedTests,
} from "./modules/alerts/producers.js";
import { createAlerts } from "./modules/alerts/service.js";
import { createAiCrawlerTracker } from "./modules/analytics/ai-crawlers.js";
import { createAnalytics } from "./modules/analytics/analytics.js";
import { createAttribution } from "./modules/analytics/attribution.js";
import { windowDays } from "./modules/analytics/metrics.js";
import { createSpeed } from "./modules/analytics/speed.js";
import { createEventStore } from "./modules/analytics/store.js";
import { createNotesDigest } from "./modules/annotations/digest.js";
import { createAnnotations } from "./modules/annotations/service.js";
import { createApiSecurity } from "./modules/api-security/service.js";
import { createAudience } from "./modules/audience/service.js";
import { createAudit } from "./modules/audit/service.js";
import { createAuth } from "./modules/auth/auth.js";
import {
  createEmailSender,
  createTemplateEmail,
  emailConfigured,
  emailSetupHint,
  missingEmailSettings,
} from "./modules/auth/email.js";
import { createAutomationFlows } from "./modules/automations/flows.js";
import { createLinkProbe } from "./modules/automations/links.js";
import { createAutomations } from "./modules/automations/service.js";
import {
  activePaymentProvider,
  missingActivePaymentSettings,
} from "./modules/billing/config.js";
import type { Billing } from "./modules/billing/service.js";
import type { StoreCheckoutGateway } from "./modules/billing/stripe.js";
import { createWiredBilling } from "./modules/billing/wiring.js";
import { createSiteBookings } from "./modules/bookings/site.js";
import { createComments } from "./modules/comments/service.js";
import { createCommunityEvents } from "./modules/community/events.js";
import { createCommunityMail } from "./modules/community/mail.js";
import {
  createCommunityPush,
  pushKeysFrom,
  pushSetupHint,
} from "./modules/community/push.js";
import { createCommunity } from "./modules/community/service.js";
import { createComponents } from "./modules/components/service.js";
import { createCourseImports } from "./modules/courses/imports.js";
import { createCourseMail, pruneCourseEmails } from "./modules/courses/mail.js";
import { type Credits, createCredits } from "./modules/credits/service.js";
import { dataExportsFromEnv } from "./modules/data-export/service.js";
import { createSampleProposalRefresh } from "./modules/demo/sample-data.js";
import { createDesignTasks } from "./modules/design-tasks/service.js";
import { createPublicDocs } from "./modules/docs/service.js";
import { createPublicEvents } from "./modules/events/public.js";
import { visitorCountry } from "./modules/experiments/country.js";
import { createFlagDigest } from "./modules/experiments/digest.js";
import { createExperiments } from "./modules/experiments/service.js";
import {
  merchantConfig,
  missingMerchantSettings,
} from "./modules/feeds/google.js";
import { feedsFor, metaEventsFromEnv } from "./modules/feeds/index.js";
import { metaConfig, missingMetaSettings } from "./modules/feeds/meta.js";
import {
  missingPinterestSettings,
  pinterestConfig,
} from "./modules/feeds/pinterest.js";
import { missingTiktokSettings, tiktokConfig } from "./modules/feeds/tiktok.js";
import { createDestinations } from "./modules/forms/destinations.js";
import {
  createFormFiles,
  signFileLinks,
  signHookFileLinks,
} from "./modules/forms/files.js";
import { createHealth } from "./modules/health/service.js";
import { type Job, withStarterJobs } from "./modules/hooks/define.js";
import { createAppEvents } from "./modules/hooks/service.js";
import { createLicenses } from "./modules/licenses/service.js";
import { createLinkJobs } from "./modules/links/health.js";
import { createLinks } from "./modules/links/service.js";
import { mcpAnalyticsFromEnv } from "./modules/mcp-analytics/index.js";
import { createMedia } from "./modules/media/service.js";
import { mediaStorageStatus, storageFromEnv } from "./modules/media/storage.js";
import { createNewsletter } from "./modules/newsletter/index.js";
import { pruneVisits } from "./modules/newsletter/revenue.js";
import { createNotifications } from "./modules/notifications/service.js";
import { createOrgApiKeys } from "./modules/org-api/keys.js";
import { createOrgWebhooks } from "./modules/org-api/webhooks.js";
import { createPageComments } from "./modules/pages/comments.js";
import { prunePreviewLinks } from "./modules/pages/preview-links.js";
import { createPageSchedules } from "./modules/pages/schedules.js";
import { createPages } from "./modules/pages/service.js";
import { prunePageVersions } from "./modules/pages/versions.js";
import { prunePaywallReaders } from "./modules/paywalls/readers.js";
import { createRealtime } from "./modules/realtime/hub.js";
import { createReviewMail } from "./modules/reviews/mail.js";
import { createReviews } from "./modules/reviews/service.js";
import { createSiteSettings } from "./modules/seo/settings.js";
import { createSiteStatus } from "./modules/site-status/service.js";
import { createStatus, statusChecksFor } from "./modules/status/service.js";
import { createStockAlerts } from "./modules/store/promos.js";
import { createStore } from "./modules/store/service.js";
import { createSupportFiles } from "./modules/support/files.js";
import { createSupport } from "./modules/support/service.js";
import { createVideos } from "./modules/videos/service.js";
import { localWebhooksAllowed } from "./modules/webhooks/address.js";
import { createWebhooks } from "./modules/webhooks/service.js";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const env = readEnvironment();
const { db, pool } = createDatabase(env.DATABASE_URL);
const logger = createLogger(env);
const scheduler = createTaskScheduler(logger, { modules: platformModules });
const audit = createAudit(db, { logger });
const siteSettings = createSiteSettings(db);
const siteTitle = () =>
  siteSettings.current().then((saved) => saved.name || env.APP_NAME);
const sendEmail = createEmailSender(env);
const emailReady = emailConfigured(env);

pool.on("error", (error) => {
  const code =
    "code" in error && typeof error.code === "string" ? error.code : undefined;
  logger.error(
    { errorName: error.name, errorCode: code },
    "Idle database connection failed",
  );
});

const events = createEventStore(db, { logger });
const aiCrawlers = createAiCrawlerTracker(db, { logger });
const analytics = createAnalytics(env, logger, events);
// Admin alerts (PRD 48) to Slack or a webhook, raised by the work below.
const alerts = createAlerts(db, { appOrigin: env.APP_ORIGIN, logger });
// Outbound webhooks (PRD 67) to the endpoints in Admin → Integrations.
const webhooks = createWebhooks(db, {
  logger,
  allowLocal: localWebhooksAllowed(env),
  beforeSend: signFileLinks(env),
});
// Organisation-scoped API keys & self-serve org webhooks (PRD 164).
const orgWebhooks = createOrgWebhooks(db, {
  logger,
  allowLocal: localWebhooksAllowed(env),
});
const orgApiKeys = createOrgApiKeys(db, {
  production: env.NODE_ENV === "production",
  logger,
  onEvent: (organizationId, event, data) => {
    void orgWebhooks.dispatch(organizationId, event, data);
  },
});
const audience = createAudience(db, env, { logger });
// Where each form answer goes (PRD 74); retried below.
const destinations = createDestinations(db, env, {
  webhooks,
  audience,
  alerts,
  logger,
  policy: { allowLocal: localWebhooksAllowed(env) },
});
// Automations (PRD 82): the weekly report and the publish notification,
// checked every minute below.
const automations = createAutomations(db, env, {
  alerts,
  logger,
  policy: { allowLocal: localWebhooksAllowed(env) },
});
const affiliates = createAffiliates(db, env, {
  analytics,
  logger,
  onApplication: ({ affiliateId, name }) =>
    void alerts.enqueue("affiliate.applied", {
      key: `affiliate.applied:${affiliateId}:${Date.now()}`,
      title: `${name} applied to be an affiliate`,
      body: "Their application is waiting for your decision.",
      url: "/admin/affiliates?tab=applications",
    }),
});
const experiments = createExperiments(db, {
  logger,
  appOrigin: env.APP_ORIGIN,
});
const attribution = createAttribution(db, { logger });
// The components a publish was scheduled with (PRD 78), and the hourly
// purge of deleted ones nothing holds any more, below.
const scheduledComponents = createComponents(db, { logger, audit });
// Scheduled page publishes and unpublishes (PRD 81, part B), run below; the
// app clears its rendered pages after each that changes something.
const pageSchedules = createPageSchedules(db, {
  // Publishing raises page.published (PRD 105) through appEvents, below.
  pages: createPages(db, {
    onPublished: (...args) => appEvents.pagePublished(...args),
  }),
  components: scheduledComponents,
  audit,
  logger,
});
// Coming soon and maintenance mode (PRD 92); a launch time is checked for
// below, every minute.
const siteStatus = createSiteStatus(db, {
  audit,
  timeZone: () => siteSettings.current().then((saved) => saved.timeZone),
});
// The newsletter (PRD 100): due schedules, the send queue and its
// batches, ticked below.
const newsletter = createNewsletter(db, env, {
  logger,
  audience,
  audit,
});
if (env.NODE_ENV === "production" && newsletter.provider.problem)
  logger.warn(newsletter.provider.problem);
// Automations for people (PRD 123, part A), every minute below: what
// happened starts people, and steps that are due run, by the newsletter's
// sending. Each step is claimed first, so a restart or a second server
// runs it once.
const automationFlows = createAutomationFlows(db, env, {
  transport: () => newsletter.provider.transport,
  block: () => newsletter.sending.block(),
  // An abandoned checkout's code (PRD 151): billing is made further down.
  storeGateway: () => billing.storeGateway,
  logger,
});
// The media bin (PRD 131): a bulk delete puts files there, still served.
// Every hour, the ones binned over 30 days ago are removed for good, one at
// a time through the single delete, which reads usage first: a file found
// in use goes back to the library instead, and that's logged and audited
// as it happens. In production only, like the sweep below: a development
// MEDIA_DIR can be shared by several databases.
const binDocs = createPublicDocs({ logger });
const binFiles = createMedia(db, {
  ...storageFromEnv(env),
  secret: env.BETTER_AUTH_SECRET,
  logger,
  docVideos: (how) => binDocs.videoUses(how),
});
const purgeMediaBin: Job = {
  cron: "17 * * * *",
  timeoutMs: jobLimits.maxTimeoutMs,
  async run({ logger: log, signal }) {
    const by = { actorId: "media-bin", actorEmail: "Media bin" };
    const { purged, restored, errors, left, failed } = await binFiles.purgeBin({
      limit: 100,
      signal,
      onPurged: (file) =>
        audit.record({
          ...by,
          action: "media.purged",
          targetType: "media",
          targetId: file.id,
          targetLabel: file.filename,
          details: { filename: file.filename },
        }),
      onRestored: (file) => {
        log.warn(
          { id: file.id, places: file.usedOn.length, with: file.with.length },
          "A binned file was in use when its 30 days were up; it's back in the library",
        );
        return audit.record({
          ...by,
          action: "media.restored",
          targetType: "media",
          targetId: file.id,
          targetLabel: file.filename,
          details: {
            filename: file.filename,
            usedOn: file.usedOn.map((usage) => usage.title),
            with: file.with,
          },
        });
      },
    });
    if (purged.length || restored.length || left)
      log.info(
        { purged: purged.length, restored: restored.length, left },
        "Emptied the media bin of files binned over 30 days ago",
      );
    for (const error of errors)
      log.error(error, "The media bin couldn't remove or restore a file");
    if (failed) throw failed;
  },
};
// The real-time channel (PRD 118, part A): its streams end at shutdown, and
// events older than an hour go every ten minutes.
const realtime = createRealtime(db, { url: env.DATABASE_URL, logger });
// Unified app-wide notification center (PRD 168, Part A).
const notifications = createNotifications(db, {
  realtime,
  templateEmail: emailReady ? createTemplateEmail(env) : null,
  appUrl: env.APP_ORIGIN,
  logger,
});
// Activation checklist, customer health radar & in-app NPS (PRD 170).
const health = createHealth(db, { notifications, logger });
// Credit / token wallet & prepaid top-up packs (PRD 169).
const credits: Credits = createCredits(db, {
  logger,
  notify: notifications.notify,
  topUpConfigured: (): boolean => billing.topUpCheckoutEnabled(),
  startTopUpCheckout: (input) => billing.startCreditTopUpCheckout(input),
});
// The buyer's hooks and guards (PRD 105), from apps/server/src/app/. Events
// reach the outbox from the listeners and auth; due runs go out below.
const appEvents = createAppEvents(db, {
  app: withStarterJobs(
    buyerApp,
    env.NODE_ENV === "production" ? { "media.purge-bin": purgeMediaBin } : {},
  ),
  logger,
  events,
  email: createTemplateEmail(env),
  beforeRun: signHookFileLinks(env),
  entitlements: (organizationId) => billing.entitlements(organizationId),
  notify: notifications.notify,
  credits: credits.client,
  country: (headers) =>
    visitorCountry(headers, () =>
      siteSettings.current().then((saved) => saved.countryHeader),
    ),
});
// Meta's pixel and Conversions API events (PRD 103), sent from the queue
// below; its Purchase listener is on billing's webhook.
const meta = metaEventsFromEnv(db, env, logger);
// License keys (PRD 150): an order's and a plan's, with their events.
const licenses = createLicenses(db, { events: appEvents });
// Bookings (PRD 153): shared by billing's order writer, the app, and the tick.
const siteBookings = createSiteBookings(db, env, {
  gateway: (): StoreCheckoutGateway | null | undefined => billing.storeGateway,
  siteTitle,
  logger,
  analytics: events.sink,
});
// Billing wired through the canonical hook builder (shared with app.ts).
const billing: Billing = createWiredBilling(db, env, {
  analytics,
  logger,
  experiments,
  attribution,
  alerts,
  automations,
  audit,
  events,
  appEvents,
  licenses,
  bookings: siteBookings,
  meta,
  affiliates,
  welcome: () => newsletter.welcome,
  orgWebhooks,
  credits,
});
// Product feeds (PRD 103): one for the schedule below and the admin's
// routes, so a save's rebuild and the schedule's share one queue.
const feeds = feedsFor(db, env, meta, { siteName: siteTitle, logger });
// Ad spend (PRD 103, part B): imported from Meta daily, below; the app
// records its Meta visits with the same service.
const ads = adsFromEnv(db, env, logger);
// MCP analytics (PRD 113): its listing counts and PostHog queue are flushed
// on shutdown.
const mcpAnalytics = mcpAnalyticsFromEnv(db, env, {
  logger,
  beforeSend: buyerApp.analytics.beforeSend,
});
const apiSecurity = createApiSecurity(db, {
  logger,
  ipHashSalt: env.BETTER_AUTH_SECRET,
});
const auth = createAuth(db, env, analytics, logger, [], {
  seats: billing.seats,
  appEvents,
  claims: billing.claims,
  orgWebhooks,
});
// Export your data (PRD 71): the API's requests and the sweep below share it.
const dataExports = dataExportsFromEnv(db, env, { billing, audit, logger });
// The status page (PRD 72): its checks run below, every 15 seconds.
const status = createStatus(db, {
  checks: statusChecksFor(db, env),
  logger,
});
// Support chat (PRD 140): a reply unread for a few minutes is emailed, and
// (part B2) pushed to a signed-in customer's browsers after a few seconds.
const supportFiles = createSupportFiles(db, {
  ...storageFromEnv(env),
  logger,
});
const support = createSupport(db, {
  files: supportFiles,
  push: (userId, message) => communityPush.send(userId, message),
  realtime,
  sendEmail,
  emailReady,
  origin: env.APP_ORIGIN,
  teamName: siteTitle,
  logger,
});
// The community as the server's ticks read it: its mail below, and who
// reads a space for a members' event ticket. Made with no options, it
// starts no timers.
const mailCommunity = createCommunity(db);
// Events for anyone (PRD 147): registrations' emails every minute.
const publicEvents = createPublicEvents(db, env, {
  subscribe: (input) => audience.subscribe(input),
  logger,
  gateway: (): StoreCheckoutGateway | null | undefined => billing.storeGateway,
  siteTitle,
  community: mailCommunity,
  newsletter: {
    transport: () => newsletter.provider.transport,
    block: () => newsletter.sending.block(),
  },
  analytics: events.sink,
});
// Short links (PRD 148): swaps every minute, destinations checked daily.
const links = createLinks(db, { origin: env.APP_ORIGIN, logger });
const linkJobs = createLinkJobs(db, links, {
  probe: createLinkProbe({ allowLocal: localWebhooksAllowed(env) }),
  alerts,
  logger,
});

const app = createApp(db, auth, env, {
  logger,
  billing,
  affiliates,
  experiments,
  events,
  aiCrawlers,
  audience,
  attribution,
  alerts,
  webhooks,
  destinations,
  automations,
  pageSchedules,
  siteStatus,
  newsletter,
  appEvents,
  meta,
  feeds,
  mcpAnalytics,
  apiSecurity,
  status,
  dataExports,
  ads,
  realtime,
  notifications,
  health,
  credits,
  automationFlows,
  support,
  publicEvents,
  links,
  bookings: siteBookings,
  orgApiKeys,
  orgWebhooks,
  scheduler,
});

const server = serve({
  fetch: (request, bindings) =>
    app.fetch(
      withClientIp(
        request,
        bindings.incoming.socket.remoteAddress,
        env.TRUSTED_PROXY_IPS,
      ),
    ),
  port: env.PORT,
});
logger.info({ port: env.PORT }, "API started");

// Startup configuration hints (logged once, never blocking boot).
const missingEmail = missingEmailSettings(env);
if (missingEmail.length)
  logger.warn(
    { missing: missingEmail },
    "Email isn't set up: account emails (password resets, verification, invitations, orders and the rest) won't send",
  );
const mediaStorage = mediaStorageStatus(env);
if (!mediaStorage.ready)
  logger.warn(
    { problem: mediaStorage.problem },
    "Media storage isn't set up; uploads are refused until it is",
  );
else if (env.NODE_ENV === "production" && mediaStorage.kind === "disk")
  logger.info(
    { mediaDir: env.MEDIA_DIR },
    "Uploads are kept in MEDIA_DIR; it must be a persistent volume",
  );
const activeProvider = activePaymentProvider(env);
const missingBilling = missingActivePaymentSettings(env);
if (missingBilling.length)
  logger.warn(
    { provider: activeProvider, missing: missingBilling },
    "Billing is switched off; set the active payment provider keys to take payments",
  );
else if (
  (activeProvider === "stripe" || activeProvider === "stripe_managed") &&
  env.NODE_ENV !== "production" &&
  /^(sk|rk)_live_/.test(env.STRIPE_SECRET_KEY ?? "")
)
  logger.warn("A live Stripe key is set outside production");
if (env.NODE_ENV === "production" && !pushKeysFrom(env))
  logger.info(pushSetupHint);
const missingMeta = missingMetaSettings(metaConfig(env));
if (missingMeta.length)
  logger.info(
    { missing: missingMeta },
    "Meta isn't fully set up; the pixel, Conversions API events or catalogue pushes stay off until these are set (product feeds still serve)",
  );
for (const [name, missing, all] of [
  [
    "Pinterest's Conversions API",
    missingPinterestSettings(pinterestConfig(env)),
    2,
  ],
  ["TikTok's Events API", missingTiktokSettings(tiktokConfig(env)), 2],
  ["Google's Merchant API", missingMerchantSettings(merchantConfig(env)), 4],
] as const)
  if (missing.length && missing.length < all)
    logger.info(
      { missing },
      `${name} isn't fully set up; it stays off until these are set`,
    );

// Background workers and periodic sweeps. Every task registered on `scheduler`
// is automatically `.unref()`ed, overlap-guarded, error-logged, and stopped on
// graceful shutdown.
const speed = createSpeed(db, { logger });
const videos = createVideos(db);
const flagDigest = createFlagDigest(db, env, {
  experiments,
  sendEmail,
  logger,
});
const notesDigest = createNotesDigest(db, env, {
  annotations: createAnnotations(db, {
    comments: createPageComments(db, env, { logger }),
    tasks: createDesignTasks(db, storageFromEnv(env)),
  }),
  sendEmail,
  logger,
});
const sampleProposal = createSampleProposalRefresh(db);
const stockAlerts = createStockAlerts(db, {
  products: createStore(db),
  appOrigin: env.APP_ORIGIN,
  sendEmail,
  emailReady,
  logger,
});
const formFiles = createFormFiles(db, {
  ...storageFromEnv(env),
  secret: env.BETTER_AUTH_SECRET,
  origin: env.APP_ORIGIN,
  logger,
});
const mediaFiles = createMedia(db, {
  ...storageFromEnv(env),
  secret: env.BETTER_AUTH_SECRET,
  logger,
});
const courseMail = createCourseMail(db, {
  send: sendEmail,
  ready: emailReady,
  appOrigin: env.APP_ORIGIN,
  secret: env.BETTER_AUTH_SECRET,
  logger,
});
const mailReviews = createReviews(db);
const reviewMail = createReviewMail(db, {
  send: sendEmail,
  ready: emailReady,
  appOrigin: env.APP_ORIGIN,
  secret: env.BETTER_AUTH_SECRET,
  settings: () => mailReviews.settings(),
  logger,
});
const communityMail = createCommunityMail(db, {
  community: mailCommunity,
  events: createCommunityEvents(db, { community: mailCommunity }),
  transport: () => newsletter.provider.transport,
  block: () => newsletter.sending.block(),
  origin: env.APP_ORIGIN,
  siteName: env.APP_NAME,
  secret: env.BETTER_AUTH_SECRET,
  membersHome: () =>
    siteSettings.current().then((saved) => saved.membersHome.path),
  comments: createComments(db),
  logger,
});
const agentJobs = createAgentJobs(db);
const communityPush = createCommunityPush(db, {
  community: mailCommunity,
  keys: pushKeysFrom(env),
  logger,
});
const courseImports = createCourseImports(db, {
  auth,
  invitesReady: emailReady,
  emailSetup: emailSetupHint(env),
  appOrigin: env.APP_ORIGIN,
  siteName: siteTitle,
  logger,
});

// Real-time & support
scheduler.every("realtime.prune", 10 * MINUTE, () => realtime.prune(), {
  errorMessage: "Pruning real-time events failed; the next run retries",
});
scheduler.every("support.tick", MINUTE, () => support.tick(), {
  errorMessage: "Support emails tick failed; the next run retries",
});
scheduler.every(
  "support.push-replies",
  10 * SECOND,
  () => support.pushReplies(),
  {
    errorMessage: "Pushing support replies failed; the next run retries",
  },
);
scheduler.every("support.sweep-files", HOUR, () => supportFiles.sweep(), {
  errorMessage: "Sweeping support files failed; the next run retries",
});

// Events, bookings & short links
scheduler.every("events.tick", MINUTE, () => publicEvents.tick(), {
  errorMessage: "Sending events' emails failed; the next run retries",
});
scheduler.every("bookings.tick", MINUTE, () => siteBookings.tick(), {
  errorMessage: "Bookings' tick failed; the next run retries",
});
scheduler.every("links.tick", MINUTE, () => linkJobs.tick(), {
  errorMessage: "Short links tick failed; the next run retries",
});

// Affiliates, billing & store
scheduler.every("affiliates.approve-due", HOUR, () => affiliates.approveDue(), {
  immediate: true,
  errorMessage:
    "Approving due affiliate commissions failed; the next run retries",
});
scheduler.every(
  "affiliates.sweep-coupons",
  5 * MINUTE,
  async () => {
    const done = await affiliates.sweepCoupons();
    if (done) logger.info({ done }, "Turned off coupon codes");
  },
  {
    immediate: true,
    errorMessage: "Turning off coupon codes failed; the next run retries",
  },
);
scheduler.every(
  "store.stock-alerts",
  5 * MINUTE,
  async () => {
    const sent = await stockAlerts.sweep();
    if (sent) logger.info({ sent }, "Sent back in stock emails");
  },
  {
    immediate: true,
    errorMessage: "Sending back in stock emails failed; the next run retries",
  },
);
scheduler.every(
  "billing.reconcile-seats",
  15 * MINUTE,
  async () => {
    const sent = await billing.seats.reconcile();
    if (sent) logger.info({ sent }, "Sent seat counts to Stripe");
  },
  {
    immediate: true,
    errorMessage: "Reconciling seats failed; the next run retries",
  },
);
scheduler.every("billing.claims-sweep", 15 * MINUTE, async () => {
  const linked = await billing.claims.sweep();
  if (linked) logger.info({ linked }, "Linked moved subscriptions");
});
scheduler.every(
  "billing.report-usage",
  MINUTE,
  async () => {
    const reported = await billing.usage.report();
    if (reported) logger.info({ reported }, "Reported usage to Stripe");
  },
  { errorMessage: "Reporting usage failed; the next run retries" },
);
scheduler.every(
  "billing.gifts",
  MINUTE,
  async () => {
    const sent = await billing.gifts.sendDue();
    const reminded = await billing.gifts.remindEnding();
    if (sent || reminded) logger.info({ sent, reminded }, "Sent gift emails");
  },
  { errorMessage: "Sending gift emails failed; the next run retries" },
);
scheduler.every(
  "billing.yearly-offers",
  HOUR,
  async () => {
    const made = await billing.yearly.sweep();
    if (made) logger.info({ made }, "Made yearly offers");
  },
  { errorMessage: "Making yearly offers failed; the next run retries" },
);
scheduler.every(
  "billing.dunning",
  5 * MINUTE,
  async () => {
    const done = await billing.dunning.tick();
    if (done.sent || done.failed) logger.info(done, "Dunning emails ran");
  },
  {
    errorMessage:
      "Sending failed-payment dunning emails failed; the next run retries",
  },
);

// Analytics, retention & digests
scheduler.every(
  "analytics.prune",
  DAY,
  async () => {
    await events.prune();
    await aiCrawlers.prune();
    await speed.prune();
    await videos.prune();
    await pruneCourseEmails(db);
    await prunePaywallReaders(db);
    await pruneVisits(db);
    await billing.usage.prune();
  },
  {
    immediate: true,
    errorMessage: "Pruning old analytics events failed; the next run retries",
  },
);
scheduler.every(
  "digests.send",
  HOUR,
  async () => {
    for (const [digest, what] of [
      [flagDigest, "The experiment flags email"],
      [notesDigest, "The notes email"],
    ] as const) {
      try {
        await digest.run();
      } catch (error) {
        logger.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          `${what} failed`,
        );
      }
    }
  },
  { immediate: true },
);
scheduler.every("demo.refresh-proposal", HOUR, () => sampleProposal.run(), {
  immediate: true,
  errorMessage: "Refreshing the sample proposal failed; the next run retries",
});
scheduler.every(
  "experiments.schedule",
  5 * MINUTE,
  async () => {
    const { stoppedTests, ...done } = await experiments.runSchedule();
    if (done.started || done.stopped)
      logger.info(done, "Experiment schedule applied");
    await alertStoppedTests(
      alerts,
      stoppedTests,
      new Date().toISOString().slice(0, 10),
    );
  },
  { immediate: true, errorMessage: "The experiment schedule failed" },
);
scheduler.every(
  "alerts.ready-tests",
  HOUR,
  () => alertReadyTests(alerts, experiments),
  {
    immediate: true,
    errorMessage: "Checking for tests ready to call failed",
  },
);
scheduler.every(
  "alerts.slow-pages",
  HOUR,
  () => alertSlowPages(alerts, speed, windowDays(2)),
  { immediate: true, errorMessage: "Checking for slow pages failed" },
);

// Alerts, webhooks, hooks, jobs, forms & automations
scheduler.every("alerts.deliver", MINUTE, () => alerts.deliver(), {
  errorMessage: "Delivering admin alerts failed; the next run retries",
});
scheduler.every("webhooks.kick", 30 * SECOND, () => webhooks.kick(), {
  overlap: "allow",
});
scheduler.every("org-webhooks.kick", 30 * SECOND, () => orgWebhooks.kick(), {
  overlap: "allow",
});
scheduler.every("hooks.kick", 30 * SECOND, () => appEvents.kick(), {
  overlap: "allow",
});
scheduler.every(
  "jobs.tick",
  jobLimits.checkEveryMs,
  () => appEvents.jobs.tick(),
  { overlap: "allow", immediate: true },
);
scheduler.every("hooks.prune", HOUR, () => appEvents.prune(), {
  immediate: true,
  errorMessage: "Pruning the hook log failed; the next run retries",
});
scheduler.every("forms.deliver", MINUTE, () => destinations.kick(), {
  overlap: "allow",
});
scheduler.every("automations.tick", MINUTE, () => automations.tick());
scheduler.every("forms.sweep-files", HOUR, () => formFiles.sweep());
scheduler.every("media.sweep", 6 * HOUR, () => mediaFiles.sweep(), {
  immediate: true,
  enabled: env.NODE_ENV === "production",
  errorMessage: "Sweeping replaced media files failed; the next run retries",
});
scheduler.every("webhooks.prune", HOUR, () => webhooks.prune(), {
  immediate: true,
  errorMessage: "Pruning the webhook log failed; the next run retries",
});
scheduler.every(
  "agent-tools.prune",
  HOUR,
  () => pruneAgentToolsHourly(db, mcpAnalytics),
  {
    immediate: true,
    errorMessage: "Pruning the agent tool log failed; the next run retries",
  },
);
scheduler.every(
  "api-security.prune",
  6 * HOUR,
  () => apiSecurity.pruneOldEvents(),
  {
    immediate: true,
    errorMessage:
      "Pruning old API security events failed; the next run retries",
  },
);

// Pages, schedules & site launch
scheduler.every(
  "pages.prune-history",
  HOUR,
  async () => {
    try {
      const pruned = await prunePageVersions(db);
      if (pruned !== null) logger.info({ pruned }, "Pruned old page versions");
    } catch (error) {
      logger.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Pruning old page versions failed; the next run retries",
      );
    }
    try {
      const prunedLinks = await prunePreviewLinks(db);
      if (prunedLinks)
        logger.info({ links: prunedLinks }, "Pruned closed preview links");
    } catch (error) {
      logger.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Pruning closed preview links failed; the next run retries",
      );
    }
    try {
      const purged = await scheduledComponents.purge();
      if (purged?.length)
        logger.info({ purged: purged.length }, "Purged deleted components");
    } catch (error) {
      logger.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Purging deleted components failed; the next run retries",
      );
    }
  },
  { immediate: true },
);
scheduler.every(
  "pages.schedules",
  MINUTE,
  async () => {
    try {
      const done = await pageSchedules.run();
      if (done.published || done.unpublished || done.failed || done.errors)
        logger.info(done, "Page schedule applied");
    } catch (error) {
      logger.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "The page schedule check failed; the next run retries",
      );
    }
    try {
      if (await siteStatus.launchDue())
        logger.info("The site went live at its launch time");
    } catch (error) {
      logger.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "The launch time check failed; the next run retries",
      );
    }
  },
  { immediate: true },
);

// Newsletter, courses, reviews, community, flows, push & agent jobs
scheduler.every(
  "newsletter.tick",
  20 * SECOND,
  async () => {
    const done = await newsletter.sending.tick();
    if (
      done.published ||
      done.started ||
      done.sent ||
      done.finished ||
      done.decided ||
      done.late
    )
      logger.info(done, "Newsletter queue ran");
  },
  { errorMessage: "The newsletter queue failed; the next run retries" },
);
scheduler.every(
  "courses.mail",
  5 * MINUTE,
  async () => {
    const done = await courseMail.tick();
    if (done.sent || done.failed) logger.info(done, "Course emails ran");
  },
  { errorMessage: "Course emails failed; the next run retries" },
);
scheduler.every(
  "reviews.mail",
  5 * MINUTE,
  async () => {
    const done = await reviewMail.tick();
    if (done.sent || done.failed) logger.info(done, "Review emails ran");
  },
  { errorMessage: "Review emails failed; the next run retries" },
);
scheduler.every(
  "community.mail",
  MINUTE,
  async () => {
    const done = await communityMail.tick();
    if (done.sent || done.failed) logger.info(done, "Community emails ran");
  },
  { errorMessage: "Community emails failed; the next run retries" },
);
scheduler.every(
  "automation-flows.tick",
  MINUTE,
  async () => {
    const done = await automationFlows.tick();
    if (done.started || done.moved)
      logger.info(done, "Automations for people ran");
  },
  { errorMessage: "Automations for people failed; the next run retries" },
);
scheduler.every(
  "agent-jobs.tick",
  MINUTE,
  async () => {
    const done = await agentJobs.tick();
    if (done.left || done.failed || done.released || done.expired)
      logger.info(done, "Jobs for your agent moved on");
  },
  {
    errorMessage: "Jobs for your agent failed to move on; the next run retries",
  },
);
scheduler.every(
  "community.push",
  MINUTE,
  async () => {
    const done = await communityPush.tick();
    if (done.sent || done.failed || done.removed)
      logger.info(done, "Web pushes ran");
  },
  { errorMessage: "Web pushes failed; the next run looks again" },
);
scheduler.every(
  "messages.push",
  10 * SECOND,
  async () => {
    const done = await communityPush.messages();
    if (done.sent || done.failed || done.removed)
      logger.info(done, "Message pushes ran");
  },
  { errorMessage: "Message pushes failed; the next run looks again" },
);
scheduler.every("courses.imports", MINUTE, () => courseImports.kick(), {
  overlap: "allow",
});

// Product feeds, conversion events, ad spend, status & data exports
scheduler.every("feeds.tick", 2 * MINUTE, () => feeds.tick(), {
  immediate: true,
  errorMessage: "Building the product feeds failed; the next run retries",
});
scheduler.every("meta.kick", 30 * SECOND, () => meta.kick(), {
  overlap: "allow",
});
scheduler.every("meta.prune", DAY, () => meta.prune(), {
  errorMessage: "Pruning old Meta events failed; the next run retries",
});
scheduler.every("ads.tick", HOUR, () => ads.tick(), {
  immediate: true,
  errorMessage: "The ad spend import check failed; the next run retries",
});
scheduler.every("status.tick", 15 * SECOND, () => status.tick(), {
  errorMessage: "The status checks failed; the next run retries",
});
scheduler.every(
  "data-exports.sweep",
  MINUTE,
  async () => {
    void dataExports.kick();
    const pruned = await dataExports.prune();
    if (pruned) logger.info({ pruned }, "Deleted expired data exports");
  },
  {
    errorMessage: "Deleting expired data exports failed; the next run retries",
  },
);
scheduler.every(
  "health.refresh",
  15 * MINUTE,
  async () => {
    const result = await health.refreshAllHealthSnapshots();
    if (result.refreshed > 0)
      logger.info(result, "Refreshed customer health snapshots");
  },
  {
    errorMessage:
      "Refreshing customer health snapshots failed; the next run retries",
  },
);

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  scheduler.stopAll();
  // Open streams would hold the server open: end them first.
  await realtime.close();
  server.close(async () => {
    // Hooks and jobs still running get up to 7 s, alongside analytics'
    // flush, inside the 10 s below; a hook that doesn't finish is claimed
    // again once its lease runs out, and a job has its signal aborted and
    // a second more to record that it was cut off.
    await Promise.all([
      appEvents.drain(7_000),
      analytics.shutdown(),
      aiCrawlers.flush(),
      mcpAnalytics.shutdown(),
    ]);
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
