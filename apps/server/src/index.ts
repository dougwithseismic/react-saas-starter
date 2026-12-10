import { serve } from "@hono/node-server";
import { jobLimits } from "@repo/contracts";
import { createDatabase } from "@repo/db";
import buyerApp from "./app/index.js";
import { createApp } from "./app.js";
import { readEnvironment } from "./config/env.js";
import { withClientIp } from "./lib/client-ip.js";
import { createLogger } from "./lib/logger.js";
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
import { createAnalytics } from "./modules/analytics/analytics.js";
import { createAttribution } from "./modules/analytics/attribution.js";
import { windowDays } from "./modules/analytics/metrics.js";
import { createSpeed } from "./modules/analytics/speed.js";
import { createEventStore } from "./modules/analytics/store.js";
import { createNotesDigest } from "./modules/annotations/digest.js";
import { createAnnotations } from "./modules/annotations/service.js";
import { createAudience } from "./modules/audience/service.js";
import { auditBillingHooks } from "./modules/audit/billing.js";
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
import { missingBillingSettings } from "./modules/billing/config.js";
import { combineHooks } from "./modules/billing/hooks.js";
import { createBilling } from "./modules/billing/service.js";
import type { StoreCheckoutGateway } from "./modules/billing/stripe.js";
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
import { courseOrderGrants } from "./modules/courses/service.js";
import { dataExportsFromEnv } from "./modules/data-export/service.js";
import { createSampleProposalRefresh } from "./modules/demo/sample-data.js";
import { createDesignTasks } from "./modules/design-tasks/service.js";
import { createPublicDocs } from "./modules/docs/service.js";
import { createPublicEvents } from "./modules/events/public.js";
import { createTickets } from "./modules/events/tickets.js";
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
import { storeOrderHooks } from "./modules/store/orders.js";
import { createStockAlerts } from "./modules/store/promos.js";
import { createStore } from "./modules/store/service.js";
import { createSupportFiles } from "./modules/support/files.js";
import { createSupport } from "./modules/support/service.js";
import { createVideos } from "./modules/videos/service.js";
import { localWebhooksAllowed } from "./modules/webhooks/address.js";
import { createWebhooks } from "./modules/webhooks/service.js";

const env = readEnvironment();
const { db, pool } = createDatabase(env.DATABASE_URL);
const logger = createLogger(env);
pool.on("error", (error) => {
  const code =
    "code" in error && typeof error.code === "string" ? error.code : undefined;
  logger.error(
    { errorName: error.name, errorCode: code },
    "Idle database connection failed",
  );
});
const events = createEventStore(db, { logger });
const analytics = createAnalytics(env, logger, events);
// Admin alerts (PRD 48) to Slack or a webhook, raised by the work below.
const alerts = createAlerts(db, { appOrigin: env.APP_ORIGIN, logger });
// Outbound webhooks (PRD 67) to the endpoints in Admin → Integrations.
const webhooks = createWebhooks(db, {
  logger,
  allowLocal: localWebhooksAllowed(env),
  beforeSend: signFileLinks(env),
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
const scheduledComponents = createComponents(db, {
  logger,
  audit: createAudit(db, { logger }),
});
// Scheduled page publishes and unpublishes (PRD 81, part B), run below; the
// app clears its rendered pages after each that changes something.
const pageSchedules = createPageSchedules(db, {
  // Publishing raises page.published (PRD 105) through appEvents, below.
  pages: createPages(db, {
    onPublished: (...args) => appEvents.pagePublished(...args),
  }),
  components: scheduledComponents,
  audit: createAudit(db, { logger }),
  logger,
});
// Coming soon and maintenance mode (PRD 92); a launch time is checked for
// below, every minute.
const siteStatusSettings = createSiteSettings(db);
const siteStatus = createSiteStatus(db, {
  audit: createAudit(db, { logger }),
  timeZone: () => siteStatusSettings.current().then((saved) => saved.timeZone),
});
// The newsletter (PRD 100): due schedules, the send queue and its
// batches, ticked below.
const newsletter = createNewsletter(db, env, {
  logger,
  audience,
  audit: createAudit(db, { logger }),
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
// as it happens. It runs on the jobs runner, so one server does it and
// Admin → Developers shows its runs. Each file costs a read of every
// source, so a run takes 100 files and has the longest time a job may;
// a large bin drains over the next runs. In production only, like the
// sweep below: a development MEDIA_DIR can be shared by several databases,
// and a demo clip has the same id (and files) in each of them.
const binDocs = createPublicDocs({ logger });
const binFiles = createMedia(db, {
  ...storageFromEnv(env),
  secret: env.BETTER_AUTH_SECRET,
  logger,
  docVideos: (how) => binDocs.videoUses(how),
});
const binAudit = createAudit(db, { logger });
const purgeMediaBin: Job = {
  cron: "17 * * * *",
  timeoutMs: jobLimits.maxTimeoutMs,
  async run({ logger: log, signal }) {
    const by = { actorId: "media-bin", actorEmail: "Media bin" };
    const { purged, restored, errors, left, failed } = await binFiles.purgeBin({
      limit: 100,
      signal,
      onPurged: (file) =>
        binAudit.record({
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
        return binAudit.record({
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
    // A file it couldn't handle is skipped, and said: the rest still went.
    for (const error of errors)
      log.error(error, "The media bin couldn't remove or restore a file");
    // What was done is recorded; the run itself is marked as failed.
    if (failed) throw failed;
  },
};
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
  country: (headers) =>
    visitorCountry(headers, () =>
      siteStatusSettings.current().then((saved) => saved.countryHeader),
    ),
});
// Meta's pixel and Conversions API events (PRD 103), sent from the queue
// below; its Purchase listener is on billing's webhook.
const meta = metaEventsFromEnv(db, env, logger);
// License keys (PRD 150): an order's and a plan's, with their events.
const licenses = createLicenses(db, { events: appEvents });
const billing = createBilling(db, env, {
  analytics,
  logger,
  hooks: combineHooks(
    experiments.hooks,
    attribution.hooks,
    alerts.hooks,
    automations.hooks,
    appEvents.hooks,
    auditBillingHooks(createAudit(db, { logger })),
    // The store's order writer (PRD 93): paid, expired and refunded orders.
    storeOrderHooks({
      appOrigin: env.APP_ORIGIN,
      events,
      sendEmail: createEmailSender(env),
      emailReady: emailConfigured(env),
      experiments,
      logger,
      onPaid: appEvents.orderPaid,
      onRefunded: appEvents.orderRefunded,
      onFulfilled: appEvents.orderFulfilled,
      downloadSecret: env.BETTER_AUTH_SECRET,
      // Courses in a bundle (PRD 93, part D1) or sold alone (PRD 99, part C1).
      enrolCourses: courseOrderGrants({
        events,
        onMoment: (moment, userId, properties) =>
          appEvents.courseMoment(moment, userId, properties),
      }),
      // An event's tickets (PRD 147, part B): valid once paid.
      tickets: createTickets(db, {
        origin: env.APP_ORIGIN,
        secret: env.BETTER_AUTH_SECRET,
        sendEmail: createEmailSender(env),
        emailReady: emailConfigured(env),
        gateway: (): StoreCheckoutGateway | null | undefined =>
          billing.storeGateway,
        logger,
      }).orderSide,
      // License keys (PRD 150): made when it's paid, revoked by a full refund.
      licenses: licenses.orderSide,
      // Bookings (PRD 153): a paid session confirmed, or refunded when its
      // slot went first.
      bookings: createSiteBookings(db, env, {
        gateway: (): StoreCheckoutGateway | null | undefined =>
          billing.storeGateway,
        logger,
      }).orderSide,
      db,
      // A refund or lost chargeback of a bundle that started a subscription
      // (part D2) ends it at Stripe, after the webhook's transaction.
      cancelSubscription: (input): Promise<void> =>
        billing.storeGateway?.cancelSubscription?.(input) ??
        Promise.reject(new Error("Stripe isn't set up")),
      // A payment plan stopped short (PRD 126) has its open invoices voided.
      voidInvoice: (input): Promise<void> =>
        billing.storeGateway?.voidInvoice?.(input) ??
        Promise.reject(new Error("Stripe isn't set up")),
    }),
    // A plan's license key (PRD 150, part B): made when the workspace gets a
    // plan that gives one, and said to stop when it ends.
    licenses.hooks,
    // Meta's Purchase (PRD 103), once the order writer has marked it paid.
    meta.hooks,
    // The affiliate program's last (PRD 138): a commission under a cap takes
    // a lock per affiliate, and taking it after every other listener's locks
    // keeps two webhooks for one buyer (a course sale and an invoice) from
    // deadlocking. Then commissions on courses sold alone (PRD 99, part C1),
    // from the order the writer above has just marked paid or refunded.
    affiliates.hooks,
    affiliates.orderHooks,
  ),
});
// Product feeds (PRD 103): one for the schedule below and the admin's
// routes, so a save's rebuild and the schedule's share one queue.
const feedSettings = createSiteSettings(db);
const feeds = feedsFor(db, env, meta, {
  siteName: () =>
    feedSettings.current().then((saved) => saved.name || env.APP_NAME),
  logger,
});
// Ad spend (PRD 103, part B): imported from Meta daily, below; the app
// records its Meta visits with the same service.
const ads = adsFromEnv(db, env, logger);
// MCP analytics (PRD 113): its listing counts and PostHog queue are flushed
// on shutdown.
const mcpAnalytics = mcpAnalyticsFromEnv(db, env, {
  logger,
  beforeSend: buyerApp.analytics.beforeSend,
});
const auth = createAuth(db, env, analytics, logger, [], {
  seats: billing.seats,
  appEvents,
  claims: billing.claims,
});
// Export your data (PRD 71): the API's requests and the sweep below share it.
const dataExports = dataExportsFromEnv(db, env, {
  billing,
  audit: createAudit(db, { logger }),
  logger,
});
// The status page (PRD 72): its checks run below, every minute.
const status = createStatus(db, {
  checks: statusChecksFor(db, env),
  logger,
});
// The real-time channel (PRD 118, part A): its streams end at shutdown, and
// events older than an hour go every ten minutes.
const realtime = createRealtime(db, { url: env.DATABASE_URL, logger });
async function pruneRealtime() {
  try {
    await realtime.prune();
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Pruning real-time events failed; the next run retries",
    );
  }
}
const realtimePruning = setInterval(() => void pruneRealtime(), 10 * 60 * 1000);
realtimePruning.unref();
// Support chat (PRD 140): a reply unread for a few minutes is emailed, and
// (part B2) pushed to a signed-in customer's browsers after a few seconds.
// Its files wait in media storage until a message sends them; files never
// sent, or whose message went, are swept hourly.
const supportFiles = createSupportFiles(db, {
  ...storageFromEnv(env),
  logger,
});
const support = createSupport(db, {
  files: supportFiles,
  push: (userId, message) => communityPush.send(userId, message),
  realtime,
  sendEmail: createEmailSender(env),
  emailReady: emailConfigured(env),
  origin: env.APP_ORIGIN,
  teamName: () =>
    feedSettings.current().then((saved) => saved.name || env.APP_NAME),
  logger,
});
// Snoozes and reply and waiting emails, every minute (PRD 143).
const supportEmails = setInterval(() => void support.tick(), 60 * 1000);
supportEmails.unref();
let pushingSupport = false;
async function pushSupportReplies() {
  if (pushingSupport) return;
  pushingSupport = true;
  try {
    await support.pushReplies();
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Pushing support replies failed; the next run retries",
    );
  } finally {
    pushingSupport = false;
  }
}
const supportPushes = setInterval(() => void pushSupportReplies(), 10 * 1000);
supportPushes.unref();
const supportFileSweep = setInterval(
  () => void supportFiles.sweep(),
  60 * 60 * 1000,
);
supportFileSweep.unref();
// The community as the server's ticks read it: its mail below, and who
// reads a space for a members' event ticket. Made with no options, it
// starts no timers.
const mailCommunity = createCommunity(db);
// Events for anyone (PRD 147): registrations' emails (reminders, a
// waitlist place, a cancellation, a new time) every minute. The community
// mail tick below claims the reminders; this sends them. The app serves
// this one, so it's made as the app's would be.
const publicEvents = createPublicEvents(db, env, {
  subscribe: (input) => audience.subscribe(input),
  logger,
  // Paid tickets (part B) on the store's Stripe checkout; the tick ends
  // lapsed checkouts and sends the tickets' emails.
  gateway: (): StoreCheckoutGateway | null | undefined => billing.storeGateway,
  siteTitle: () =>
    feedSettings.current().then((saved) => saved.name || env.APP_NAME),
  // A members' tier for a space's members (part B2b).
  community: mailCommunity,
  // Messages to an event's attendees (part C2) go as the newsletter does.
  newsletter: {
    transport: () => newsletter.provider.transport,
    block: () => newsletter.sending.block(),
  },
});
let eventMailTicking = false;
async function tickEventMail() {
  if (eventMailTicking) return;
  eventMailTicking = true;
  try {
    await publicEvents.tick();
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Sending events' emails failed; the next run retries",
    );
  } finally {
    eventMailTicking = false;
  }
}
const eventMailTicks = setInterval(() => void tickEventMail(), 60 * 1000);
eventMailTicks.unref();
// Bookings (PRD 153): lapsed checkouts ended and their slots given back,
// and emails that failed tried again, every minute.
const siteBookings = createSiteBookings(db, env, {
  gateway: (): StoreCheckoutGateway | null | undefined => billing.storeGateway,
  siteTitle: () =>
    feedSettings.current().then((saved) => saved.name || env.APP_NAME),
  logger,
});
let bookingsTicking = false;
async function tickBookings() {
  if (bookingsTicking) return;
  bookingsTicking = true;
  try {
    await siteBookings.tick();
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Bookings' tick failed; the next run retries",
    );
  } finally {
    bookingsTicking = false;
  }
}
const bookingTicks = setInterval(() => void tickBookings(), 60 * 1000);
bookingTicks.unref();
// Short links (PRD 148): swaps every minute, destinations checked daily.
const links = createLinks(db, { origin: env.APP_ORIGIN, logger });
const linkJobs = createLinkJobs(db, links, {
  probe: createLinkProbe({ allowLocal: localWebhooksAllowed(env) }),
  alerts,
  logger,
});
const linkTicks = setInterval(() => void linkJobs.tick(), 60 * 1000);
linkTicks.unref();
const app = createApp(
  db,
  auth,
  env,
  logger,
  billing,
  affiliates,
  experiments,
  events,
  audience,
  attribution,
  alerts,
  webhooks,
  undefined,
  destinations,
  automations,
  pageSchedules,
  undefined,
  siteStatus,
  newsletter,
  appEvents,
  meta,
  feeds,
  mcpAnalytics,
  status,
  dataExports,
  ads,
  realtime,
  automationFlows,
  support,
  publicEvents,
  links,
);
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
const missingBilling = missingBillingSettings(env);
if (missingBilling.length)
  logger.warn(
    { missing: missingBilling },
    "Billing is switched off; set the Stripe keys to take payments",
  );
else if (
  env.NODE_ENV !== "production" &&
  /^(sk|rk)_live_/.test(env.STRIPE_SECRET_KEY ?? "")
)
  logger.warn("A live Stripe key is set outside production");
// Approve commissions whose refund window has passed, so the table is
// current for anything that reads it directly. Reads through the API do this
// too.
async function approveCommissions() {
  try {
    await affiliates.approveDue();
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Approving due affiliate commissions failed; the next run retries",
    );
  }
}
void approveCommissions();
const approvals = setInterval(approveCommissions, 60 * 60 * 1000);
approvals.unref();
const speed = createSpeed(db, { logger });
const videos = createVideos(db);
// Analytics events and speed samples past their retention windows are
// deleted once a day, as are free reads from before last month, expired
// readers (PRD 94, part B) and newsletter visits as old as the events.
async function pruneEvents() {
  try {
    await events.prune();
    await speed.prune();
    // Video views past their retention window (PRD 132).
    await videos.prune();
    // Course emails' claims past 180 days (PRD 99, part B1).
    await pruneCourseEmails(db);
    await prunePaywallReaders(db);
    // Newsletter visits, kept as long as the page views they came from
    // (PRD 100, part B).
    await pruneVisits(db);
    // Usage events settled more than 90 days ago (PRD 70).
    await billing.usage.prune();
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Pruning old analytics events failed; the next run retries",
    );
  }
}
void pruneEvents();
const pruning = setInterval(pruneEvents, 24 * 60 * 60 * 1000);
pruning.unref();
// The daily email to admins about experiments that need a decision. Checked
// every hour; it goes once a day, from 08:00 UTC.
const flagDigest = createFlagDigest(db, env, {
  experiments,
  sendEmail: createEmailSender(env),
  logger,
});
// The daily notes email to each admin (PRD 111, part B): unread mentions
// and notes ready to review, from 08:00 UTC, when something moved.
const notesDigest = createNotesDigest(db, env, {
  annotations: createAnnotations(db, {
    comments: createPageComments(db, env, { logger }),
    tasks: createDesignTasks(db, storageFromEnv(env)),
  }),
  sendEmail: createEmailSender(env),
  logger,
});
async function sendDigests() {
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
}
void sendDigests();
const digests = setInterval(sendDigests, 60 * 60 * 1000);
digests.unref();
// The demo tour's sample proposal (PRD 56), once the seed has been applied,
// gets a fresh created time once a day so it never reads as expired.
// Checked every hour; does nothing where the seed was never applied.
const sampleProposal = createSampleProposalRefresh(db);
async function refreshSampleProposal() {
  try {
    await sampleProposal.run();
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Refreshing the sample proposal failed; the next run retries",
    );
  }
}
void refreshSampleProposal();
const sampleRefresh = setInterval(refreshSampleProposal, 60 * 60 * 1000);
sampleRefresh.unref();
// Scheduled starts and stops (PRD 43), every five minutes.
async function runSchedule() {
  try {
    const { stoppedTests, ...done } = await experiments.runSchedule();
    if (done.started || done.stopped)
      logger.info(done, "Experiment schedule applied");
    await alertStoppedTests(
      alerts,
      stoppedTests,
      new Date().toISOString().slice(0, 10),
    );
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "The experiment schedule failed",
    );
  }
}
void runSchedule();
const schedule = setInterval(runSchedule, 5 * 60 * 1000);
schedule.unref();
// Coupon codes of affiliates no longer approved are turned off in Stripe
// (PRD 45). A decision does this at once; this catches account deletions
// and calls Stripe refused.
async function sweepCoupons() {
  try {
    const done = await affiliates.sweepCoupons();
    if (done) logger.info({ done }, "Turned off coupon codes");
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Turning off coupon codes failed; the next run retries",
    );
  }
}
void sweepCoupons();
const sweeps = setInterval(sweepCoupons, 5 * 60 * 1000);
sweeps.unref();
// Back in stock (PRD 95, part C): whoever's waiting for a product that's
// come back, however it came back (a save, a cancelled order), is emailed.
// Each address is taken by one send, so instances never send it twice.
const stockAlerts = createStockAlerts(db, {
  products: createStore(db),
  appOrigin: env.APP_ORIGIN,
  sendEmail: createEmailSender(env),
  emailReady: emailConfigured(env),
  logger,
});
async function sweepStockAlerts() {
  try {
    const sent = await stockAlerts.sweep();
    if (sent) logger.info({ sent }, "Sent back in stock emails");
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Sending back in stock emails failed; the next run retries",
    );
  }
}
void sweepStockAlerts();
const stockAlertSweeps = setInterval(sweepStockAlerts, 5 * 60 * 1000);
stockAlertSweeps.unref();
// Subscriptions whose paid seats are off get the count again (PRD 63):
// changes Stripe refused, members who went with their account, plans
// switched in the portal. One sweep runs at a time across instances, and an
// overlapping run returns at once.
async function reconcileSeats() {
  try {
    const sent = await billing.seats.reconcile();
    if (sent) logger.info({ sent }, "Sent seat counts to Stripe");
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Reconciling seats failed; the next run retries",
    );
  }
}
void reconcileSeats();
const seatSweeps = setInterval(reconcileSeats, 15 * 60 * 1000);
seatSweeps.unref();
// Subscriptions moved from a newsletter platform (PRD 100, part C3): every
// 15 minutes, those whose person now has a verified account and a
// workspace, and failed requests due again, are asked of Stripe. It never
// throws.
async function linkMovedSubscriptions() {
  const linked = await billing.claims.sweep();
  if (linked) logger.info({ linked }, "Linked moved subscriptions");
}
const claimSweeps = setInterval(linkMovedSubscriptions, 15 * 60 * 1000);
claimSweeps.unref();
// Metered usage (PRD 70): every minute, send what organisations used to
// Stripe as meter events (retried with backoff until Stripe takes them) and
// email owners their 80% and 100% warnings.
async function reportUsage() {
  try {
    const reported = await billing.usage.report();
    if (reported) logger.info({ reported }, "Reported usage to Stripe");
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Reporting usage failed; the next run retries",
    );
  }
}
const usageReports = setInterval(reportUsage, 60 * 1000);
usageReports.unref();
// Gift memberships (PRD 121): every minute, email paid gifts whose day has
// come (retried with backoff), and invite recipients whose gift ends within
// a week to subscribe. Without email nothing is sent: givers send the link.
async function sendGifts() {
  try {
    const sent = await billing.gifts.sendDue();
    const reminded = await billing.gifts.remindEnding();
    if (sent || reminded) logger.info({ sent, reminded }, "Sent gift emails");
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Sending gift emails failed; the next run retries",
    );
  }
}
const giftSends = setInterval(sendGifts, 60 * 1000);
giftSends.unref();
// Monthly or yearly (PRD 125): every hour, offer the yearly price to
// monthly subscribers renewing within a week, at most once a term, and
// email their owners when email is set up.
async function offerYearly() {
  try {
    const made = await billing.yearly.sweep();
    if (made) logger.info({ made }, "Made yearly offers");
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Making yearly offers failed; the next run retries",
    );
  }
}
const yearlyOffers = setInterval(offerYearly, 60 * 60 * 1000);
yearlyOffers.unref();
// Admin alerts: post what's due (retries included) every minute, and look
// for tests ready to call every hour.
async function deliverAlerts() {
  try {
    await alerts.deliver();
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Delivering admin alerts failed; the next run retries",
    );
  }
}
const alertDelivery = setInterval(deliverAlerts, 60 * 1000);
alertDelivery.unref();
// Outbound webhooks: new events go out at once; this sends retries as they
// fall due (and anything a restart interrupted), through the same one-run-
// at-a-time worker. The prune claims its day in job_runs, so checking
// hourly runs it once a day on one replica.
const webhookDelivery = setInterval(() => webhooks.kick(), 30 * 1000);
webhookDelivery.unref();
// Hooks (PRD 105): events start their runs at once; this runs retries as
// they fall due, and anything a restart interrupted. The
// prune claims its day in job_runs, like the webhooks'.
const hookRuns = setInterval(() => appEvents.kick(), 30 * 1000);
hookRuns.unref();
// The buyer's scheduled jobs (PRD 105, part B): every server looks every
// 15 seconds and one claims each due time. Looking at start runs a job
// whose due time passed while every server was down, once. With no jobs
// it does nothing.
appEvents.jobs.tick();
const jobChecks = setInterval(
  () => appEvents.jobs.tick(),
  jobLimits.checkEveryMs,
);
jobChecks.unref();
async function pruneHooks() {
  try {
    await appEvents.prune();
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Pruning the hook log failed; the next run retries",
    );
  }
}
void pruneHooks();
const hookPruning = setInterval(pruneHooks, 60 * 60 * 1000);
hookPruning.unref();
// Form destinations: new answers go out at once; this sends retries as they
// fall due, and anything a restart interrupted.
const formDelivery = setInterval(() => void destinations.kick(), 60 * 1000);
formDelivery.unref();
// Automations: the weekly report when it's due (claimed in job_runs, so one
// replica sends it) and new publishes from the audit log (a cursor moved by
// compare-and-set, so one replica sends each batch).
const automationTicks = setInterval(() => void automations.tick(), 60 * 1000);
automationTicks.unref();
// Files sent to forms' file fields (PRD 75): uploads never sent, and files
// whose submission or form was deleted another way, go after a day.
const formFiles = createFormFiles(db, {
  ...storageFromEnv(env),
  secret: env.BETTER_AUTH_SECRET,
  origin: env.APP_ORIGIN,
  logger,
});
const formFileSweep = setInterval(() => void formFiles.sweep(), 60 * 60 * 1000);
formFileSweep.unref();
// Replaced library files a restart kept from going (PRD 75): at start and
// every six hours, in production only, where the bucket or MEDIA_DIR
// belongs to this database alone (a development folder can be shared by
// several).
const mediaFiles = createMedia(db, {
  ...storageFromEnv(env),
  secret: env.BETTER_AUTH_SECRET,
  logger,
});
async function sweepMedia() {
  try {
    await mediaFiles.sweep();
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Sweeping replaced media files failed; the next run retries",
    );
  }
}
const mediaSweep =
  env.NODE_ENV === "production"
    ? setInterval(() => void sweepMedia(), 6 * 60 * 60 * 1000)
    : undefined;
if (mediaSweep) {
  void sweepMedia();
  mediaSweep.unref();
}
async function pruneWebhooks() {
  try {
    await webhooks.prune();
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Pruning the webhook log failed; the next run retries",
    );
  }
}
void pruneWebhooks();
const webhookPruning = setInterval(pruneWebhooks, 60 * 60 * 1000);
webhookPruning.unref();
// Agent tool calls (PRD 113): finished days roll up for MCP analytics, a
// day at a time, then calls and proposals older than 30 days go. Never in
// a request. The job claims its hour in job_runs, so checking hourly runs
// it once an hour on one replica.
async function pruneAgentToolLog() {
  try {
    await pruneAgentToolsHourly(db, mcpAnalytics);
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Pruning the agent tool log failed; the next run retries",
    );
  }
}
void pruneAgentToolLog();
const agentToolPruning = setInterval(pruneAgentToolLog, 60 * 60 * 1000);
agentToolPruning.unref();
// Page versions beyond the newest 100 per page (PRD 81, part A). The prune
// claims its week in job_runs, so checking hourly runs it once a week on
// one replica. Preview links that stopped opening a month ago (part B) go
// too; deleting them is the same on every replica. So do components
// deleted a week ago that nothing holds any more (PRD 78), once pruning
// has let go of the last page version holding one: ten at most a run, one
// run at a time across replicas (an advisory lock), and one found still
// held is looked at again a day later.
async function prunePageHistory() {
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
    const links = await prunePreviewLinks(db);
    if (links) logger.info({ links }, "Pruned closed preview links");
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
}
void prunePageHistory();
const pageVersionPruning = setInterval(prunePageHistory, 60 * 60 * 1000);
pageVersionPruning.unref();
// Scheduled page publishes and unpublishes (PRD 81, part B), every minute.
// Each due one is claimed with a row lock, so one replica runs it. Each one
// that's refused or hits an error is logged with its page and action by
// the service; an error here is the check itself (the database away).
async function runPageSchedules() {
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
  // A coming soon site's launch time (PRD 92). Taken live with a check on
  // the time it read, so one replica does it.
  try {
    if (await siteStatus.launchDue())
      logger.info("The site went live at its launch time");
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "The launch time check failed; the next run retries",
    );
  }
}
void runPageSchedules();
const pageScheduleRuns = setInterval(runPageSchedules, 60 * 1000);
pageScheduleRuns.unref();
// The newsletter's queue (PRD 100), every 20 seconds: scheduled posts that
// are due, new sends, due batches (within the warm-up's daily cap) and
// finished sends. Claims skip rows another replica holds, so two never
// send the same email.
let newsletterTicking = false;
async function tickNewsletter() {
  if (newsletterTicking) return;
  newsletterTicking = true;
  try {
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
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "The newsletter queue failed; the next run retries",
    );
  } finally {
    newsletterTicking = false;
  }
}
const newsletterTicks = setInterval(tickNewsletter, 20 * 1000);
newsletterTicks.unref();
// Courses' emails to students (PRD 99, part B1), every five minutes:
// welcomes, lessons that opened on their timer, a nudge after a quiet
// week and completions. Each is claimed on a unique row before it's sent,
// so a second replica, or an overlapping run, sends none of them again.
// Without account email set up it does nothing.
const courseMail = createCourseMail(db, {
  send: createEmailSender(env),
  ready: emailConfigured(env),
  appOrigin: env.APP_ORIGIN,
  secret: env.BETTER_AUTH_SECRET,
  logger,
});
let courseMailTicking = false;
async function tickCourseMail() {
  if (courseMailTicking) return;
  courseMailTicking = true;
  try {
    const done = await courseMail.tick();
    if (done.sent || done.failed) logger.info(done, "Course emails ran");
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Course emails failed; the next run retries",
    );
  } finally {
    courseMailTicking = false;
  }
}
const courseMailTicks = setInterval(tickCourseMail, 5 * 60 * 1000);
courseMailTicks.unref();
// Review emails (PRD 129), every five minutes: the ask to a buyer some
// days after their order and to a student who finished a course, once per
// person per thing (claimed on a unique row first), and the note to a
// reviewer whose review a moderator hid. Without account email set up it
// does nothing.
const mailReviews = createReviews(db);
const reviewMail = createReviewMail(db, {
  send: createEmailSender(env),
  ready: emailConfigured(env),
  appOrigin: env.APP_ORIGIN,
  secret: env.BETTER_AUTH_SECRET,
  settings: () => mailReviews.settings(),
  logger,
});
let reviewMailTicking = false;
async function tickReviewMail() {
  if (reviewMailTicking) return;
  reviewMailTicking = true;
  try {
    const done = await reviewMail.tick();
    if (done.sent || done.failed) logger.info(done, "Review emails ran");
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Review emails failed; the next run retries",
    );
  } finally {
    reviewMailTicking = false;
  }
}
const reviewMailTicks = setInterval(tickReviewMail, 5 * 60 * 1000);
reviewMailTicks.unref();
// Community email (PRD 102, part A2), every minute: mentions, replies and
// followed spaces' new posts, events' reminders and changes (part B), the
// daily and weekly digests, and reports that waited too long, by the
// newsletter's sending. Each is claimed on a
// unique row first; while sending is blocked (no provider) none is.
const communityMail = createCommunityMail(db, {
  community: mailCommunity,
  // Events' reminders (PRD 102, part B), made each tick for the bell and
  // then emailed.
  events: createCommunityEvents(db, { community: mailCommunity }),
  transport: () => newsletter.provider.transport,
  block: () => newsletter.sending.block(),
  origin: env.APP_ORIGIN,
  siteName: env.APP_NAME,
  secret: env.BETTER_AUTH_SECRET,
  membersHome: () =>
    siteStatusSettings.current().then((saved) => saved.membersHome.path),
  // Replies to comments and comments on lessons and posts (PRD 101, part B).
  comments: createComments(db),
  logger,
});
let communityMailTicking = false;
async function tickCommunityMail() {
  if (communityMailTicking) return;
  communityMailTicking = true;
  try {
    const done = await communityMail.tick();
    if (done.sent || done.failed) logger.info(done, "Community emails ran");
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Community emails failed; the next run retries",
    );
  } finally {
    communityMailTicking = false;
  }
}
const communityMailTicks = setInterval(tickCommunityMail, 60 * 1000);
communityMailTicks.unref();
let automationFlowsTicking = false;
async function tickAutomationFlows() {
  if (automationFlowsTicking) return;
  automationFlowsTicking = true;
  try {
    const done = await automationFlows.tick();
    if (done.started || done.moved)
      logger.info(done, "Automations for people ran");
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Automations for people failed; the next run retries",
    );
  } finally {
    automationFlowsTicking = false;
  }
}
const automationFlowTicks = setInterval(tickAutomationFlows, 60 * 1000);
automationFlowTicks.unref();
// Jobs for your agent (PRD 152), every minute: due schedules leave their
// jobs (each time moved by compare-and-set, so one server leaves it),
// claims that lapsed three times fail and jobs nobody finished in 14 days
// expire. Finished jobs are pruned with the agent tool log, hourly.
const agentJobs = createAgentJobs(db);
let agentJobsTicking = false;
async function tickAgentJobs() {
  if (agentJobsTicking) return;
  agentJobsTicking = true;
  try {
    const done = await agentJobs.tick();
    if (done.left || done.failed || done.released || done.expired)
      logger.info(done, "Jobs for your agent moved on");
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Jobs for your agent failed to move on; the next run retries",
    );
  } finally {
    agentJobsTicking = false;
  }
}
const agentJobTicks = setInterval(tickAgentJobs, 60 * 1000);
agentJobTicks.unref();
// Web push (PRD 102, part D), every minute: the bell's new notifications to
// the browsers members turned notifications on in. Without VAPID keys it
// does nothing, and the app says push isn't set up.
const communityPush = createCommunityPush(db, {
  community: mailCommunity,
  keys: pushKeysFrom(env),
  logger,
});
if (env.NODE_ENV === "production" && !pushKeysFrom(env))
  logger.info(pushSetupHint);
let communityPushTicking = false;
async function tickCommunityPush() {
  if (communityPushTicking) return;
  communityPushTicking = true;
  try {
    const done = await communityPush.tick();
    if (done.sent || done.failed || done.removed)
      logger.info(done, "Web pushes ran");
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Web pushes failed; the next run looks again",
    );
  } finally {
    communityPushTicking = false;
  }
}
const communityPushTicks = setInterval(tickCommunityPush, 60 * 1000);
communityPushTicks.unref();
// Direct messages' pushes (PRD 118, part A), every ten seconds: each
// conversation's unread messages, once they've waited unread a moment.
let messagePushTicking = false;
async function tickMessagePush() {
  if (messagePushTicking) return;
  messagePushTicking = true;
  try {
    const done = await communityPush.messages();
    if (done.sent || done.failed || done.removed)
      logger.info(done, "Message pushes ran");
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Message pushes failed; the next run looks again",
    );
  } finally {
    messagePushTicking = false;
  }
}
const messagePushTicks = setInterval(tickMessagePush, 10 * 1000);
messagePushTicks.unref();
// Student imports (PRD 99, part C2) too large for their request, and any a
// restart cut short, every minute. Each is held by one worker at a time.
const courseImports = createCourseImports(db, {
  auth,
  invitesReady: emailConfigured(env),
  emailSetup: emailSetupHint(env),
  appOrigin: env.APP_ORIGIN,
  siteName: () =>
    feedSettings.current().then((saved) => saved.name || env.APP_NAME),
  logger,
});
const courseImportTicks = setInterval(courseImports.kick, 60 * 1000);
courseImportTicks.unref();
async function watchReadyTests() {
  try {
    await alertReadyTests(alerts, experiments);
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Checking for tests ready to call failed",
    );
  }
}
void watchReadyTests();
const readyTests = setInterval(watchReadyTests, 60 * 60 * 1000);
readyTests.unref();
// Pages that turned Poor for real visitors (PRD 69), yesterday or today.
async function watchSlowPages() {
  try {
    await alertSlowPages(alerts, speed, windowDays(2));
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Checking for slow pages failed",
    );
  }
}
void watchSlowPages();
const slowPages = setInterval(watchSlowPages, 60 * 60 * 1000);
slowPages.unref();
// Meta (PRD 103): what's still unset, said once; without it nothing is sent.
const missingMeta = missingMetaSettings(metaConfig(env));
if (missingMeta.length)
  logger.info(
    { missing: missingMeta },
    "Meta isn't fully set up; the pixel, Conversions API events or catalogue pushes stay off until these are set (product feeds still serve)",
  );
// Pinterest, TikTok and Google (PRD 103, part C2): said only when some of a
// platform's variables are set and some aren't, as that one stays off.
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
// Product feeds (PRD 103): built every two minutes when the catalogue
// changed (an unchanged feed's time moves on hourly), pushing changed rows
// to Meta's catalogue when it's connected. Meta's queued events go every
// half minute, and old ones are pruned daily.
async function buildFeeds() {
  try {
    await feeds.tick();
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Building the product feeds failed; the next run retries",
    );
  }
}
void buildFeeds();
const feedBuilds = setInterval(buildFeeds, 2 * 60 * 1000);
feedBuilds.unref();
const metaDelivery = setInterval(() => void meta.kick(), 30 * 1000);
metaDelivery.unref();
const metaPruning = setInterval(
  () =>
    void meta.prune().catch((error: unknown) => {
      logger.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Pruning old Meta events failed; the next run retries",
      );
    }),
  24 * 60 * 60 * 1000,
);
metaPruning.unref();
// Ad spend (PRD 103, part B): the last 28 days from Meta's Insights, once
// a day from 04:00 UTC. The day is claimed in job_runs, so checking hourly
// imports it once, on one replica. Off without an ad account and token.
async function importAdSpend() {
  try {
    await ads.tick();
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "The ad spend import check failed; the next run retries",
    );
  }
}
void importAdSpend();
const adImports = setInterval(importAdSpend, 60 * 60 * 1000);
adImports.unref();
// The status page's checks (PRD 72). Looked at every 15 seconds so a
// minute is never skipped; the minute is claimed in job_runs, so one
// replica checks it, and two failures in a row show as degraded.
let statusTicking = false;
async function checkStatus() {
  if (statusTicking) return;
  statusTicking = true;
  try {
    await status.tick();
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "The status checks failed; the next run retries",
    );
  } finally {
    statusTicking = false;
  }
}
const statusChecks = setInterval(checkStatus, 15 * 1000);
statusChecks.unref();
// Data exports (PRD 71), every minute: builds any still queued (a request
// starts its own build; this takes over one a stopped server left) and
// deletes those past their 24 hours. The deleting doesn't wait for the
// building, which can take minutes (the site's zip, PRD 134), so an
// expired export is always gone on time.
async function sweepDataExports() {
  void dataExports.kick();
  try {
    const pruned = await dataExports.prune();
    if (pruned) logger.info({ pruned }, "Deleted expired data exports");
  } catch (error) {
    logger.warn(
      { errorName: error instanceof Error ? error.name : "Error" },
      "Deleting expired data exports failed; the next run retries",
    );
  }
}
const dataExportSweeps = setInterval(() => void sweepDataExports(), 60 * 1000);
dataExportSweeps.unref();
let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  clearInterval(linkTicks);
  clearInterval(approvals);
  clearInterval(pruning);
  clearInterval(digests);
  clearInterval(sampleRefresh);
  clearInterval(schedule);
  clearInterval(sweeps);
  clearInterval(stockAlertSweeps);
  clearInterval(seatSweeps);
  clearInterval(claimSweeps);
  clearInterval(usageReports);
  clearInterval(alertDelivery);
  clearInterval(webhookDelivery);
  clearInterval(hookRuns);
  clearInterval(jobChecks);
  clearInterval(hookPruning);
  clearInterval(formDelivery);
  clearInterval(automationTicks);
  clearInterval(mediaSweep);
  clearInterval(webhookPruning);
  clearInterval(agentToolPruning);
  clearInterval(pageVersionPruning);
  clearInterval(pageScheduleRuns);
  clearInterval(courseMailTicks);
  clearInterval(reviewMailTicks);
  clearInterval(communityMailTicks);
  clearInterval(eventMailTicks);
  clearInterval(bookingTicks);
  clearInterval(automationFlowTicks);
  clearInterval(communityPushTicks);
  clearInterval(messagePushTicks);
  clearInterval(courseImportTicks);
  clearInterval(readyTests);
  clearInterval(slowPages);
  clearInterval(feedBuilds);
  clearInterval(metaDelivery);
  clearInterval(metaPruning);
  clearInterval(adImports);
  clearInterval(statusChecks);
  clearInterval(dataExportSweeps);
  clearInterval(realtimePruning);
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
      mcpAnalytics.shutdown(),
    ]);
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
