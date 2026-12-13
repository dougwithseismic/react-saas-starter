import { OpenAPIHono } from "@hono/zod-openapi";
import {
  answersFeedPath,
  atMembersHome,
  changelogFeedPath,
  customerApiV1DocsPath,
  customerApiV1Prefix,
  platformModules as defaultPlatformModules,
  designSourceIds,
  docsChangesFeedPath,
  isLicenseApiPath,
  latestChangelogDate,
  newsletterAddress,
  newsletterFeedPath,
  type ResolvedPlatformModules,
  statusFeedPath,
} from "@repo/contracts";
import type { Database } from "@repo/db";
import type { Context, MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import { type Environment, environmentSchema } from "./config/env.js";
import { CLIENT_IP_HEADER } from "./lib/client-ip.js";
import type { AppEnv } from "./lib/context.js";
import { createLogger, type Logger } from "./lib/logger.js";
import {
  anyAsync,
  createCacheRegistry,
  matchAnyPath,
  matchAnyRequest,
} from "./lib/registries.js";
import { requestSession } from "./lib/request-session.js";
import type { TaskScheduler } from "./lib/scheduler.js";
import {
  impersonationGuard,
  requirePasskeyStepUp,
} from "./middleware/admin-security.js";
import { contentEditorGuard } from "./middleware/content-editor.js";
import { errorHandler } from "./middleware/error-handler.js";
import { fixedWindow } from "./middleware/rate-limit.js";
import {
  readOnlyAccounts,
  readOnlyAuthReads,
  readOnlySessions,
} from "./middleware/read-only.js";
import { requestLog } from "./middleware/request-log.js";
import { adminApiKeyAuth } from "./modules/admin-api/middleware.js";
import {
  type AdminApiKeys,
  createAdminApiKeys,
} from "./modules/admin-api/service.js";
import { adsFromEnv } from "./modules/ads/index.js";
import type { Ads } from "./modules/ads/service.js";
import {
  type Affiliates,
  createAffiliates,
} from "./modules/affiliates/service.js";
import { appTools } from "./modules/agent-tools/app-tools.js";
import { createRegistry } from "./modules/agent-tools/registry.js";
import {
  type AgentToolServices,
  startingTools,
} from "./modules/agent-tools/tools.js";
import { type Alerts, createAlerts } from "./modules/alerts/service.js";
import {
  type AiCrawlerTracker,
  createAiCrawlerTracker,
} from "./modules/analytics/ai-crawlers.js";
import {
  type Attribution,
  createAttribution,
} from "./modules/analytics/attribution.js";
import {
  createEventStore,
  type EventStore,
} from "./modules/analytics/store.js";
import { annotationPaths } from "./modules/annotations/routes.js";
import { answersSource } from "./modules/answers/seo.js";
import { createAnswers } from "./modules/answers/service.js";
import { customerSurfaceKillSwitch } from "./modules/api-security/middleware.js";
import {
  type ApiSecurityService,
  createApiSecurity,
} from "./modules/api-security/service.js";
import { type Audience, createAudience } from "./modules/audience/service.js";
import { auditChanges } from "./modules/audit/middleware.js";
import { createAudit } from "./modules/audit/service.js";
import type { Auth } from "./modules/auth/auth.js";
import {
  createEmailSender,
  createTemplateEmail,
  emailConfigured,
} from "./modules/auth/email.js";
import type { AutomationFlows } from "./modules/automations/flows.js";
import {
  type Automations,
  createAutomations,
} from "./modules/automations/service.js";
import type { Billing } from "./modules/billing/service.js";
import type { StoreCheckoutGateway } from "./modules/billing/stripe.js";
import { createWiredBilling } from "./modules/billing/wiring.js";
import { bookingDrawn } from "./modules/bookings/routes.js";
import type { Bookings } from "./modules/bookings/service.js";
import { createSiteBookings } from "./modules/bookings/site.js";
import { changelogRoutes } from "./modules/changelog/routes.js";
import { changelogFeedRoutes } from "./modules/changelog/rss.js";
import { createChangelog } from "./modules/changelog/service.js";
import { isCommunityUpload } from "./modules/community/routes.js";
import { createCommunity } from "./modules/community/service.js";
import { withLiveComponents } from "./modules/components/live.js";
import { componentPresencePaths } from "./modules/components/routes.js";
import { createComponents } from "./modules/components/service.js";
import { isCourseImportUpload } from "./modules/courses/import-routes.js";
import { courseOpens } from "./modules/courses/routes.js";
import { createCourses } from "./modules/courses/service.js";
import { courseSources } from "./modules/courses/sources.js";
import { type Credits, createCredits } from "./modules/credits/service.js";
import {
  customerApiV1Docs,
  customerApiV1Routes,
} from "./modules/customer-api/routes.js";
import type { DataExports } from "./modules/data-export/service.js";
import { designMainRoutes } from "./modules/design/main-build.js";
import { designSourceRoutes } from "./modules/design/source.js";
import { isDesignTaskUpload } from "./modules/design-tasks/routes.js";
import { docsSource, publicDocsRoutes } from "./modules/docs/public-routes.js";
import {
  openApiDocument,
  registerDocumentation,
} from "./modules/docs/routes.js";
import { docsChangesFeedRoutes } from "./modules/docs/rss.js";
import { createPublicDocs } from "./modules/docs/service.js";
import { createEmailBrand, setEmailDesign } from "./modules/email/brand.js";
import { setEmailCards } from "./modules/email/cards.js";
import { createEmailCatalog } from "./modules/email/catalog.js";
import { emailCatalogRoutes } from "./modules/email/catalog-routes.js";
import { emailDesignPaths } from "./modules/email/design-routes.js";
import { setTemplateEdits } from "./modules/email/edits.js";
import { emailFontRoutes, isEmailFont } from "./modules/email/fonts.js";
import { createEmailLibrary } from "./modules/email/library.js";
import { emailLibraryRoutes } from "./modules/email/library-routes.js";
import { createEmailList } from "./modules/email/list.js";
import { emailListRoutes } from "./modules/email/list-routes.js";
import { emailTemplateRoutes } from "./modules/email/routes.js";
import { createEmailTemplates } from "./modules/email/templates.js";
import { createEmailVersions, emailHistory } from "./modules/email/versions.js";
import { createPublicEvents } from "./modules/events/public.js";
import { eventOpens } from "./modules/events/routes.js";
import type { Events } from "./modules/events/service.js";
import { eventSources } from "./modules/events/sources.js";
import {
  createExperiments,
  type Experiments,
} from "./modules/experiments/service.js";
import { isBot } from "./modules/experiments/visitor.js";
import type { MetaEventsService } from "./modules/feeds/events.js";
import { metaEventsFromEnv } from "./modules/feeds/index.js";
import type { Feeds } from "./modules/feeds/service.js";
import { createFlags, type Flags } from "./modules/flags/service.js";
import {
  createDestinations,
  type Destinations,
  submittedForm,
} from "./modules/forms/destinations.js";
import {
  createFormFiles,
  isFormUpload,
  signFileLinks,
  signHookFileLinks,
} from "./modules/forms/files.js";
import { createForms, type Forms } from "./modules/forms/service.js";
import { isGlossaryEmbed } from "./modules/glossary/embed.js";
import { isGlossaryImportUpload } from "./modules/glossary/import-routes.js";
import { glossarySource } from "./modules/glossary/seo.js";
import { createGlossary } from "./modules/glossary/service.js";
import { glossaryLinkSources } from "./modules/glossary/sources.js";
import { referenceMarkdown } from "./modules/handbook/reference.js";
import { handbookRoutes } from "./modules/handbook/routes.js";
import { createHandbook } from "./modules/handbook/service.js";
import { createHealth, type HealthService } from "./modules/health/service.js";
import { appRoutes } from "./modules/hooks/app-routes.js";
import { type AppEvents, createAppEvents } from "./modules/hooks/service.js";
import { createLicenses } from "./modules/licenses/service.js";
import {
  createShortDomain,
  type ShortDomainAdapters,
  shortDomainAdaptersFromEnv,
  shortDomainRouter,
} from "./modules/links/domain.js";
import { createLinks, type Links } from "./modules/links/service.js";
import { createLinkSwitch } from "./modules/links/switch.js";
import type { McpAnalytics } from "./modules/mcp-analytics/index.js";
import { isMediaFile, isUpload } from "./modules/media/routes.js";
import { createMedia } from "./modules/media/service.js";
import { storageFromEnv } from "./modules/media/storage.js";
import { createProfiles } from "./modules/members/profiles.js";
import { membersHomeReady } from "./modules/members/service.js";
import { isNewsletterImportUpload } from "./modules/newsletter/import-routes.js";
import {
  createNewsletter,
  type Newsletter,
} from "./modules/newsletter/index.js";
import { isPodcastFile } from "./modules/newsletter/podcast-routes.js";
import { newsletterOpens } from "./modules/newsletter/routes.js";
import { newsletterSources } from "./modules/newsletter/sources.js";
import { createPostTranslations } from "./modules/newsletter/translations.js";
import {
  createNotifications,
  type Notifications,
} from "./modules/notifications/service.js";
import { createOrgApiKeys, type OrgApiKeys } from "./modules/org-api/keys.js";
import {
  createOrgWebhooks,
  type OrgWebhooks,
} from "./modules/org-api/webhooks.js";
import { commentPaths } from "./modules/pages/comment-routes.js";
import {
  createPageComments,
  type PageComments,
} from "./modules/pages/comments.js";
import { designPageSlugFor } from "./modules/pages/designs.js";
import { pageAccess } from "./modules/pages/gate.js";
import {
  createPageSchedules,
  type PageSchedulesService,
} from "./modules/pages/schedules.js";
import { createPages } from "./modules/pages/service.js";
import { createReaders } from "./modules/paywalls/readers.js";
import { moduleGuard } from "./modules/platform/middleware.js";
import { socialProofRoutes } from "./modules/proof/routes.js";
import { createSocialProof } from "./modules/proof/service.js";
import { createRealtime, type Realtime } from "./modules/realtime/hub.js";
import {
  createRoadmap,
  type RoadmapService,
} from "./modules/roadmap/service.js";
import { pathsOf } from "./modules/seo/files.js";
import { appIconOf, siteColor, webManifest } from "./modules/seo/manifest.js";
import { createSiteRedirects } from "./modules/seo/redirects.js";
import { createRenderer } from "./modules/seo/renderer.js";
import { seoRoutes } from "./modules/seo/routes.js";
import { createSiteSearch } from "./modules/seo/search.js";
import { createSiteSettings } from "./modules/seo/settings.js";
import { createSiteFiles, siteHeaders } from "./modules/seo/site-files.js";
import {
  pagesSource,
  publishedPages,
  publishedRedirects,
  siteInfo,
  toolsSource,
} from "./modules/seo/sources.js";
import {
  isReviewShotsUpload,
  reviewBoardPaths,
} from "./modules/ship/routes.js";
import { siteGate } from "./modules/site-status/gate.js";
import {
  createSiteStatus,
  type SiteStatusService,
} from "./modules/site-status/service.js";
import { createSiteStyles } from "./modules/site-styles/service.js";
import { statusFeedRoutes } from "./modules/status/rss.js";
import { createStatus, type StatusService } from "./modules/status/service.js";
import { storeOpens } from "./modules/store/routes.js";
import { checkoutOn, createStore } from "./modules/store/service.js";
import { storeSources } from "./modules/store/sources.js";
import { isSupportUpload } from "./modules/support/files.js";
import { type Support, supportSettingsOf } from "./modules/support/service.js";
import { isSupportImportUpload } from "./modules/support/team-routes.js";
import { localWebhooksAllowed } from "./modules/webhooks/address.js";
import { createWebhooks, type Webhooks } from "./modules/webhooks/service.js";
import { apiRoutes } from "./routes/index.js";
export type AppOptions = {
  logger?: Logger;
  /** Without one, billing is wired with every starter listener in lock-safe order. */
  billing?: Billing;
  affiliates?: Affiliates;
  experiments?: Experiments;
  events?: EventStore;
  audience?: Audience;
  attribution?: Attribution;
  alerts?: Alerts;
  webhooks?: Webhooks;
  forms?: Forms;
  destinations?: Destinations;
  automations?: Automations;
  pageSchedules?: PageSchedulesService;
  comments?: PageComments;
  siteStatus?: SiteStatusService;
  newsletter?: Newsletter;
  appEvents?: AppEvents;
  meta?: MetaEventsService;
  feeds?: Feeds;
  mcpAnalytics?: McpAnalytics;
  status?: StatusService;
  roadmap?: RoadmapService;
  dataExports?: DataExports;
  ads?: Ads;
  realtime?: Realtime;
  automationFlows?: AutomationFlows;
  support?: Support;
  publicEvents?: Events;
  links?: Links;
  bookings?: Bookings;
  flags?: Flags;
  orgApiKeys?: OrgApiKeys;
  orgWebhooks?: OrgWebhooks;
  adminApiKeys?: AdminApiKeys;
  apiSecurity?: ApiSecurityService;
  notifications?: Notifications;
  health?: HealthService;
  credits?: Credits;
  modules?: ResolvedPlatformModules;
  scheduler?: Pick<TaskScheduler, "snapshot">;
  linkAdapters?: {
    domain?: ShortDomainAdapters;
    fetch?: typeof globalThis.fetch;
  };
  /** Server-side AI crawler & agent tracking (PRD 185). */
  aiCrawlers?: AiCrawlerTracker;
};

// Routes that accept larger uploads than the global 1 MB JSON body limit.
const isUploadRequest = matchAnyRequest([
  isUpload,
  isFormUpload,
  isCommunityUpload,
  isCourseImportUpload,
  isNewsletterImportUpload,
  isDesignTaskUpload,
  isReviewShotsUpload,
  isGlossaryImportUpload,
  isSupportUpload,
  isSupportImportUpload,
]);

// Paths that serve public assets allowed to be embedded cross-origin.
const isCrossOriginMedia = matchAnyPath([
  isMediaFile,
  isPodcastFile,
  isEmailFont,
]);

// Public RSS/Atom feeds gated while the site is in coming-soon or maintenance mode.
const rssFeedPaths = [
  answersFeedPath,
  changelogFeedPath,
  newsletterFeedPath,
  statusFeedPath,
  docsChangesFeedPath,
] as const;

function isLogger(value: unknown): value is Logger {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { info?: unknown }).info === "function" &&
    typeof (value as { warn?: unknown }).warn === "function"
  );
}

function positionalToAppOptions(
  logger: Logger | undefined,
  rest: unknown[],
): AppOptions {
  return {
    logger,
    billing: rest[0] as Billing | undefined,
    affiliates: rest[1] as Affiliates | undefined,
    experiments: rest[2] as Experiments | undefined,
    events: rest[3] as EventStore | undefined,
    audience: rest[4] as Audience | undefined,
    attribution: rest[5] as Attribution | undefined,
    alerts: rest[6] as Alerts | undefined,
    webhooks: rest[7] as Webhooks | undefined,
    forms: rest[8] as Forms | undefined,
    destinations: rest[9] as Destinations | undefined,
    automations: rest[10] as Automations | undefined,
    pageSchedules: rest[11] as PageSchedulesService | undefined,
    comments: rest[12] as PageComments | undefined,
    siteStatus: rest[13] as SiteStatusService | undefined,
    newsletter: rest[14] as Newsletter | undefined,
    appEvents: rest[15] as AppEvents | undefined,
    meta: rest[16] as MetaEventsService | undefined,
    feeds: rest[17] as Feeds | undefined,
    mcpAnalytics: rest[18] as McpAnalytics | undefined,
    status: rest[19] as StatusService | undefined,
    dataExports: rest[20] as DataExports | undefined,
    ads: rest[21] as Ads | undefined,
    realtime: rest[22] as Realtime | undefined,
    automationFlows: rest[23] as AutomationFlows | undefined,
    support: rest[24] as Support | undefined,
    publicEvents: rest[25] as Events | undefined,
    links: rest[26] as Links | undefined,
    linkAdapters: rest[27] as AppOptions["linkAdapters"],
  };
}

export function createApp(
  db: Database,
  auth: Auth,
  env: Environment,
  options?: AppOptions,
): ReturnType<typeof buildApp>;
export function createApp(
  db: Database,
  auth: Auth,
  env: Environment,
  logger?: Logger,
  givenBilling?: Billing,
  affiliates?: Affiliates,
  experiments?: Experiments,
  events?: EventStore,
  audience?: Audience,
  attribution?: Attribution,
  alerts?: Alerts,
  webhooks?: Webhooks,
  forms?: Forms,
  destinations?: Destinations,
  automations?: Automations,
  givenPageSchedules?: PageSchedulesService,
  comments?: PageComments,
  givenSiteStatus?: SiteStatusService,
  givenNewsletter?: Newsletter,
  givenAppEvents?: AppEvents,
  meta?: MetaEventsService,
  givenFeeds?: Feeds,
  givenMcpAnalytics?: McpAnalytics,
  status?: StatusService,
  givenDataExports?: DataExports,
  ads?: Ads,
  givenRealtime?: Realtime,
  givenAutomationFlows?: AutomationFlows,
  givenSupport?: Support,
  givenPublicEvents?: Events,
  givenLinks?: Links,
  linkAdapters?: AppOptions["linkAdapters"],
): ReturnType<typeof buildApp>;
export function createApp(
  db: Database,
  auth: Auth,
  env: Environment,
  loggerOrOptions?: Logger | AppOptions,
  ...positional: unknown[]
) {
  const options: AppOptions =
    positional.length === 0 &&
    loggerOrOptions !== undefined &&
    !isLogger(loggerOrOptions)
      ? loggerOrOptions
      : positionalToAppOptions(
          loggerOrOptions as Logger | undefined,
          positional,
        );
  return buildApp(db, auth, env, options);
}

function buildApp(
  db: Database,
  auth: Auth,
  env: Environment,
  options: AppOptions,
) {
  const logger = options.logger ?? createLogger(env);
  const givenBilling = options.billing;
  const affiliates =
    options.affiliates ?? createAffiliates(db, env, { logger });
  const experiments =
    options.experiments ??
    createExperiments(db, {
      logger,
      appOrigin: env.APP_ORIGIN,
    });
  const events = options.events ?? createEventStore(db, { logger });
  const aiCrawlers =
    options.aiCrawlers ?? createAiCrawlerTracker(db, { logger });
  const audience = options.audience ?? createAudience(db, env, { logger });
  const attribution = options.attribution ?? createAttribution(db, { logger });
  const alerts =
    options.alerts ?? createAlerts(db, { appOrigin: env.APP_ORIGIN, logger });
  // Outbound webhooks (PRD 67), one of the event outbox's readers (PRD 105).
  const webhooks =
    options.webhooks ??
    createWebhooks(db, {
      logger,
      allowLocal: localWebhooksAllowed(env),
      beforeSend: signFileLinks(env),
    });
  // Organisation-scoped API keys & self-serve org webhooks (PRD 164).
  const orgWebhooks =
    options.orgWebhooks ??
    createOrgWebhooks(db, {
      logger,
      allowLocal: localWebhooksAllowed(env),
    });
  const orgApiKeys =
    options.orgApiKeys ??
    createOrgApiKeys(db, {
      production: env.NODE_ENV === "production",
      logger,
      onEvent: (organizationId, event, data) => {
        void orgWebhooks.dispatch(organizationId, event, data);
      },
    });
  const adminApiKeys =
    options.adminApiKeys ??
    createAdminApiKeys(db, {
      production: env.NODE_ENV === "production",
      logger,
    });
  const apiSecurity =
    options.apiSecurity ??
    createApiSecurity(db, {
      logger,
      cacheMs: env.NODE_ENV === "test" ? 0 : 5_000,
      ipHashSalt: env.BETTER_AUTH_SECRET,
    });
  // Forms (PRD 73). Submissions are stored events for experiment goals.
  const forms =
    options.forms ??
    createForms(db, {
      events,
      logger,
      ownHost: new URL(env.APP_ORIGIN).hostname.replace(/^www\./, ""),
      turnstile:
        env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY
          ? {
              siteKey: env.TURNSTILE_SITE_KEY,
              secretKey: env.TURNSTILE_SECRET_KEY,
            }
          : undefined,
      files: createFormFiles(db, {
        ...storageFromEnv(env),
        secret: env.BETTER_AUTH_SECRET,
        origin: env.APP_ORIGIN,
        logger,
      }),
    });
  // Where each answer goes (PRD 74): email, Slack, auto-replies, the
  // newsletter, and the form's webhooks.
  const destinations =
    options.destinations ??
    createDestinations(db, env, {
      webhooks,
      audience,
      alerts,
      logger,
      policy: { allowLocal: localWebhooksAllowed(env) },
    });
  // Automations (PRD 82): the weekly report and the publish notification.
  // Paid invoices reach it through billing, for the report's revenue.
  const automations =
    options.automations ??
    createAutomations(db, env, {
      alerts,
      logger,
      policy: { allowLocal: localWebhooksAllowed(env) },
    });
  // Scheduled publishing (PRD 81, part B). The server's runs it every
  // minute; without one, the app makes its own, which nothing runs.
  const givenPageSchedules = options.pageSchedules;
  // Comments in the page editor (PRD 83): mentions email admins.
  const comments = options.comments ?? createPageComments(db, env, { logger });
  // Coming soon and maintenance mode (PRD 92). The server's checks for a
  // launch time every minute; without one, the app makes its own.
  const givenSiteStatus = options.siteStatus;
  // The newsletter (PRD 100). The server's sends from its ticker; without
  // one, the app makes its own, which nothing ticks.
  const givenNewsletter = options.newsletter;
  // The buyer's hooks and guards (PRD 105). The server's runs the code in
  // apps/server/src/app/ and is shared with createAuth; without one, the
  // app makes its own with none, and events still reach the outbox.
  const givenAppEvents = options.appEvents;
  // Meta's events (PRD 103): Purchase from billing's webhook, the rest from
  // the browser. The server's sends what's queued every half minute.
  const meta = options.meta ?? metaEventsFromEnv(db, env, logger);
  // Product feeds (PRD 103). The server's builds on its schedule; without
  // one, the routes make their own.
  const givenFeeds = options.feeds;
  // MCP analytics (PRD 113): the call log, its rollups and PostHog. Tests
  // give one with a fake PostHog client; without one, the routes make
  // their own from the environment, with the buyer's beforeSend.
  const givenMcpAnalytics = options.mcpAnalytics;
  // The status page (PRD 72). The server's runs the checks every minute;
  // without one, the app makes its own, which nothing ticks.
  const status = options.status ?? createStatus(db, { logger });
  const roadmap = options.roadmap ?? createRoadmap(db, env, { logger });
  // Export your data (PRD 71): the server's, whose queue it sweeps.
  const givenDataExports = options.dataExports;
  // Ad spend and return on ad spend (PRD 103, part B). The server's imports
  // from Meta daily; without one, the app makes its own from the
  // environment, which nothing ticks.
  const ads = options.ads ?? adsFromEnv(db, env, logger);
  // The real-time channel (PRD 118, part A). The server's is closed at
  // shutdown, which ends its streams; without one, the app creates one so
  // notifications and realtime routes share the same hub.
  const realtime =
    options.realtime ?? createRealtime(db, { url: env.DATABASE_URL, logger });
  // Unified app-wide notification center (PRD 168, Part A).
  const notifications =
    options.notifications ??
    createNotifications(db, {
      realtime,
      templateEmail: emailConfigured(env) ? createTemplateEmail(env) : null,
      appUrl: env.APP_ORIGIN,
      logger,
    });
  // Activation checklist, customer health radar & in-app NPS (PRD 170).
  const health = options.health ?? createHealth(db, { notifications, logger });
  // Automations for people (PRD 123, part A). The server's is ticked every
  // minute; without one, the routes make their own, which nothing ticks.
  const givenAutomationFlows = options.automationFlows;
  // Support chat (PRD 140). The server's emails unread replies every
  // minute; without one, the routes make their own.
  const givenSupport = options.support;
  // Events for anyone (PRD 147). The server's emails registrations'
  // reminders every minute; without one, the app makes its own.
  const givenPublicEvents = options.publicEvents;
  // Short links and QR codes (PRD 148). The server's applies swaps every
  // minute and checks destinations daily; without one, the app makes its
  // own, which nothing ticks.
  const givenLinks = options.links;
  const linkAdapters = options.linkAdapters ?? {};
  // Runtime feature flags & gradual rollouts (PRD 166).
  const flags =
    options.flags ??
    createFlags(db, { cacheMs: env.NODE_ENV === "test" ? 0 : 15_000 });
  // Stored events count experiments' event goals (PRD 32) and keep each
  // visitor's first touch (PRD 38).
  events.onRecorded(experiments.recordEvent);
  events.onRecorded(attribution.recordEvent);
  forms.onSubmitted(destinations.submitted);
  // Answers to questions like "Which best describes you?" go on the
  // visitor's audience record (PRD 95, part B).
  forms.onSubmitted(audience.properties.answered);
  forms.onRemoved(webhooks.formRemoved);
  // Credit / token wallet & prepaid top-up packs (PRD 169).
  const credits: Credits =
    options.credits ??
    createCredits(db, {
      logger,
      notify: notifications.notify,
      topUpConfigured: (): boolean => billing.topUpCheckoutEnabled(),
      startTopUpCheckout: (input) => billing.startCreditTopUpCheckout(input),
    });
  // The app's events (PRD 105) go to its outbox, which the buyer's hooks
  // and outbound webhooks read (part B2).
  const appEvents: AppEvents =
    givenAppEvents ??
    createAppEvents(db, {
      logger,
      events,
      beforeRun: signHookFileLinks(env),
      entitlements: (organizationId) => billing.entitlements(organizationId),
      notify: notifications.notify,
      credits: credits.client,
    });
  appEvents.addConsumer(webhooks.outbox);
  // License keys (PRD 150): an order's and a plan's, with their events.
  const licenses = createLicenses(db, { events: appEvents });
  experiments.onFinished(appEvents.experimentFinished);
  audience.onEnquiry(appEvents.enquiryReceived);
  affiliates.onApproved(appEvents.affiliateApproved);
  forms.onSubmitted((event) => appEvents.formSubmitted(submittedForm(event)));
  const audit = createAudit(db, { logger });
  // Bookings (PRD 153): the store's order writer's side, and whether a
  // type's page is drawn by the editor (PRD 156, part D).
  const bookings =
    options.bookings ??
    createSiteBookings(db, env, {
      gateway: (): StoreCheckoutGateway | null | undefined =>
        billing.storeGateway,
      logger,
      analytics: events.sink,
    });
  const billing: Billing =
    givenBilling ??
    createWiredBilling(db, env, {
      logger,
      experiments,
      attribution,
      alerts,
      automations,
      audit,
      events,
      appEvents,
      licenses,
      bookings,
      meta,
      affiliates,
      welcome: () => newsletter.welcome,
      orgWebhooks,
      credits,
    });
  const app = new OpenAPIHono<AppEnv>();
  app.use("*", requestId());
  app.use("*", requestLog(logger));
  // The short domain (PRD 148, part C): on it, /<key> goes on to the link
  // on the site's own domain before anything else answers.
  const shortDomain = createShortDomain(db, {
    origin: env.APP_ORIGIN,
    secret: env.BETTER_AUTH_SECRET,
    adapters: linkAdapters.domain ?? shortDomainAdaptersFromEnv(env),
    reserved: env.MCP_URL ? [new URL(env.MCP_URL).hostname] : [],
  });
  app.use("*", shortDomainRouter(shortDomain, env.APP_ORIGIN));
  // The admin's response headers (PRD 80, part E) on the site's pages and
  // files: before the secure defaults below, so it runs after them and a
  // rule can replace one. Read when a request comes, once settings exist.
  app.use(
    "*",
    siteHeaders(() => siteSettings.current().then((saved) => saved.headers)),
  );
  // Library files (PRD 75) may be shown on other sites (a newsletter, a
  // partner's page), so they allow cross-origin embedding, as do podcast
  // audio and artwork (PRD 122) for players on other sites, and the
  // template's faces for emails (PRD 146), which mail clients fetch.
  const pageHeaders = secureHeaders();
  const mediaHeaders = secureHeaders({
    crossOriginResourcePolicy: "cross-origin",
  });
  // A glossary term's embed card (PRD 96, part B) is made for an iframe on
  // a partner's site: the one address other origins may frame. It has no
  // script, forms or session. Everything else keeps SAMEORIGIN.
  const glossaryEmbedHeaders = secureHeaders({
    xFrameOptions: false,
    crossOriginResourcePolicy: "cross-origin",
    referrerPolicy: "strict-origin-when-cross-origin",
  });
  app.use("*", (c, next) =>
    (isGlossaryEmbed(c.req.path)
      ? glossaryEmbedHeaders
      : isCrossOriginMedia(c.req.path)
        ? mediaHeaders
        : pageHeaders)(c, next),
  );
  const appCors = cors({
    origin: env.APP_ORIGIN,
    credentials: true,
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    // X-Agent-Client: the site's own agent clients name themselves for
    // MCP analytics (PRD 113).
    allowHeaders: [
      "Content-Type",
      "Authorization",
      "X-Agent-Client",
      "Idempotency-Key",
    ],
    exposeHeaders: [
      "X-Request-Id",
      "X-RateLimit-Limit",
      "X-RateLimit-Remaining",
      "X-RateLimit-Reset",
      "Idempotency-Replayed",
    ],
  });
  // The license checks (PRD 150) answer any origin, so a seller's desktop
  // or browser app can call them: no cookie goes, and the key is the
  // secret.
  const licenseCors = cors({
    origin: "*",
    allowMethods: ["POST", "OPTIONS"],
    allowHeaders: ["Content-Type"],
    exposeHeaders: ["X-Request-Id", "Retry-After"],
    maxAge: 86_400,
  });
  app.use("*", (c, next) =>
    (isLicenseApiPath(c.req.path) ? licenseCors : appCors)(c, next),
  );
  const smallBodies = bodyLimit({
    maxSize: 1024 * 1024,
    onError: (c) =>
      c.json(
        {
          error: {
            code: "PAYLOAD_TOO_LARGE",
            message: "Request exceeds 1 MB",
            requestId: c.get("requestId"),
          },
        },
        413,
      ),
  });
  // Uploads to the media library, to forms' file fields and community posts'
  // images, course, newsletter and glossary imports' files, design tasks' images (PRD
  // 109) and review boards' screenshots (PRD 112) carry their own, larger
  // limits.
  app.use("*", (c, next) =>
    isUploadRequest(c.req.method, c.req.path) ? next() : smallBodies(c, next),
  );
  app.onError(errorHandler(logger));
  // Server-side AI agent & crawler visit capture (PRD 185): runs after the
  // response is computed, never slows or fails a request, ignores API/admin/assets.
  app.use("*", async (c, next) => {
    await next();
    aiCrawlers.captureRequest({
      method: c.req.method,
      path: c.req.path,
      userAgent: c.req.header("user-agent"),
      statusCode: c.res.status,
    });
  });
  // Declarative module manifest guard (PRD 182): disabled optional modules
  // answer 404 MODULE_DISABLED before auth/admin/module handlers run.
  const activeModules = options.modules ?? defaultPlatformModules;
  app.use("/api/*", moduleGuard(activeModules));
  app.use("/api/*", readOnlyAccounts(auth));
  app.use("/api/auth/list-sessions", readOnlySessions(auth));
  app.use("/api/auth/organization/*", readOnlyAuthReads(auth));
  app.use("/api/auth/admin/*", readOnlyAuthReads(auth));
  // Scoped Admin API key dual-auth (PRD 172): authenticates Bearer
  // `adm_live_` / `adm_test_` tokens on `/api/admin/*` with IP CIDR, rate
  // limit, and domain/destructive scope enforcement before admin guards and
  // audit middleware run.
  app.use("/api/admin/*", adminApiKeyAuth(adminApiKeys, apiSecurity));
  // A content editor (PRD 83, part B) opens only the admin routes listed
  // in middleware/content-editor.ts; every other one is refused here.
  app.use("/api/*", contentEditorGuard(auth));
  // Admin changes: an impersonation can't touch sign-in, billing or
  // deletion; admin writes need a recent passkey; every change that goes
  // through is recorded in the audit log.
  app.use("/api/*", impersonationGuard(auth));
  app.use("/api/*", requirePasskeyStepUp(auth, db, env));
  app.use("/api/*", auditChanges(auth, audit));
  // Public pages rendered on the server (PRD 33), cached for a minute. Any
  // admin change (a publish, a test started) clears them, so it shows at once.
  const siteSettings = createSiteSettings(db);
  // Site styles (PRD 77, part B): every public page's info carries them.
  const siteStyles = createSiteStyles(db);
  const renderer = createRenderer({
    origin: env.APP_ORIGIN,
    templateUrl: env.WEB_TEMPLATE_URL,
    entry: env.WEB_SSR_ENTRY,
    logger,
    site: () =>
      Promise.all([siteSettings.current(), siteStyles.published()]).then(
        ([saved, styles]) => ({
          ...saved.code,
          favicon: saved.favicon,
          appIcon: saved.appIcon,
          themeColor: siteColor(styles, "primary"),
          consent: saved.consent,
        }),
      ),
    // Signed out on purpose: a rendered page never holds anyone's data.
    // A members-only page for a signed-in visitor (PRD 94) is rendered
    // with their cookie, and never kept. The render's own method, body and
    // headers go through (a coded page's lock check is a POST), never a
    // cookie of its own; the visitor's address goes with it, so the API's
    // per-address limits count their render as theirs.
    fetchApi: (path, { cookie, clientIp, userAgent, ...init } = {}) => {
      const headers = new Headers(init.headers);
      headers.delete("cookie");
      headers.delete(CLIENT_IP_HEADER);
      headers.delete("user-agent");
      headers.set("Accept", "application/json");
      if (cookie) headers.set("cookie", cookie);
      if (clientIp) headers.set(CLIENT_IP_HEADER, clientIp);
      // A personal render's visitor's browser (PRD 94, part B), so the
      // meter tells a crawler from a reader. A shared render sends none,
      // and so uses nobody's free reads.
      if (cookie && userAgent) headers.set("user-agent", userAgent);
      return Promise.resolve(
        app.request(path, { method: init.method, body: init.body, headers }),
      );
    },
  });
  // A personal render (PRD 94) runs the page's API calls with the visitor's
  // cookie and is never kept, so each signed-in visitor gets a few a
  // minute; past that they're sent the shared, locked render, and the
  // browser asks for their own after it loads.
  const personalRenders = fixedWindow({ limit: 30, windowMs: 60_000 });
  // Reusable components (PRD 78): every public answer from pages has their
  // instances expanded into plain layers.
  const components = createComponents(db, { logger });
  // The changelog and the Social proof counts, also read by pages and by
  // overlays opened by link, for the overlays that show them (PRD 95,
  // part B).
  const socialProof = createSocialProof(db);
  const changelog = createChangelog({
    reload: env.NODE_ENV === "development",
    logger,
  });
  const siteFacts = {
    newestChange: async () => latestChangelogDate(await changelog.get()),
    socialProof: () => socialProof.get(),
  };
  const pages = withLiveComponents(
    createPages(db, {
      languages: () => siteSettings.current(),
      onPublished: appEvents.pagePublished,
      siteFacts,
    }),
    components,
  );
  const published = publishedPages(pages);
  /** The published page at an address, in any language, from the cached list. */
  const publishedAt = async (path: string) => {
    const at = await pages.address(path);
    return at
      ? (await published()).find((page) => page.slug === at.slug)
      : undefined;
  };
  const answers = createAnswers(db, {
    languages: () => siteSettings.current(),
    // Library videos in an answer's body (PRD 97 part B).
    media: { manifestOf: (ids) => media.manifestOf(ids) },
  });
  // The glossary (PRD 96). A term's results read the pages and docs that
  // link to it.
  const glossary = createGlossary(db, {
    sources: glossaryLinkSources({
      pages: () => published(),
      docs: () => publicDocs,
    }),
    // Its translations follow Site settings' languages (part B).
    languages: () => siteSettings.current(),
  });
  // Courses (PRD 99), sharing the pages' lesson locks.
  const courses = createCourses(db, {
    pages,
    lessons: pages.lessons,
    events,
    subscribe: (input) => audience.subscribe(input),
    onMoment: appEvents.courseMoment,
  });
  // Free reads and "Free with your email" (PRD 94, part B), shared by the
  // API and the page renderer: a metered page's personal render gives a
  // browser its reader.
  const readers = createReaders(db, {
    auth,
    secret: env.BETTER_AUTH_SECRET,
    secure: env.NODE_ENV === "production",
    timeZone: () => siteSettings.current().then((saved) => saved.timeZone),
    audience,
    title: async (path) => (await publishedAt(path))?.title || null,
  });
  // A confirm link from a paywall's "Free with your email" opens the
  // browser it names for good.
  audience.onOpen((token, subscriber) => readers.openFor(token, subscriber));
  // A published answer's lock, from its address (`/answers/<slug>`, in
  // any language), for its personal render and its early access: read
  // once a request, which asks for both.
  const answerLocks = new WeakMap<
    Context<AppEnv>,
    ReturnType<typeof answers.lockAt> | Promise<undefined>
  >();
  const answerLockAt = (path: string, c: Context<AppEnv>) => {
    let found = answerLocks.get(c);
    if (!found) {
      const slug = answerAddress.exec(path)?.[1];
      found = slug ? answers.lockAt(slug) : Promise.resolve(undefined);
      answerLocks.set(c, found);
    }
    return found;
  };
  // A course's old address follows its new one, as a page's does.
  const redirects = publishedRedirects([pages, answers, glossary, courses]);
  const site = siteInfo(published, siteSettings, siteStyles, () =>
    supportSettingsOf(db),
  );
  // Coming soon and maintenance mode (PRD 92): a change of status shows on
  // the next request, rendered or not.
  const siteStatus =
    givenSiteStatus ??
    createSiteStatus(db, {
      audit,
      timeZone: () => siteSettings.current().then((saved) => saved.timeZone),
    });
  const gate = siteGate({
    status: siteStatus,
    auth,
    address: pages.address,
    secure: env.NODE_ENV === "production",
  });
  // Site-wide cache registry: every public page/navigation cache registers
  // here so any publish, schedule or admin write invalidates them together.
  const siteCaches = createCacheRegistry([
    () => renderer.clear(),
    () => published.clear(),
    () => redirects.clear(),
    () => siteRedirects.clear(),
    () => siteFiles.clear(),
    () => siteSearch.clear(),
    () => pages.forgetFolderPasswords(),
    () => pages.folderAccess.forget(),
    () => pages.lessons.forget(),
    // A component published or deleted inside a page's publish, or by a
    // schedule, shows on the next render.
    () => components.forget(),
    // A page renamed or kept open changes what stays open.
    () => siteStatus.forget(),
  ]);
  const clearSite = () => siteCaches.clearAll();
  const clearRendered: MiddlewareHandler = async (c, next) => {
    await next();
    if (c.req.method !== "GET" && c.res.ok) clearSite();
  };
  // A scheduled publish changes the site as a click does.
  const pageSchedules =
    givenPageSchedules ??
    createPageSchedules(db, { pages, components, audit, logger });
  pageSchedules.onRun(clearSite);
  siteStatus.onChange(clearSite);
  // A component going degraded or back up shows in the footer's dot: only
  // the rendered pages hold it.
  status.onChange(() => renderer.clear());
  // A change of status is news to hooks and the publish notification.
  siteStatus.onStatusChanged(appEvents.siteStatusChanged);
  // The newsletter (PRD 100): an unsubscribe from any email stops the next
  // send, and a scheduled post going live changes the site.
  const newsletter =
    givenNewsletter ??
    createNewsletter(db, env, {
      logger,
      audience,
      audit,
      analytics: events.sink,
    });
  // Posts in the site's other languages (PRD 100, part C2), in the
  // sitemap and search as well as at their own addresses.
  const postTranslations = createPostTranslations(db, {
    languages: () => siteSettings.current(),
  });
  audience.onUnsubscribed(newsletter.sending.unsubscribed);
  newsletter.onPublished(clearSite);
  // Growing it (part B): a confirmation starts the welcome emails and counts
  // a referral; newsletter visits are kept for revenue per post.
  audience.onSubscribed(newsletter.referrals.subscribed);
  audience.onConfirmed(newsletter.referrals.confirmed);
  audience.onConfirmed(newsletter.welcome.confirmed);
  events.onRecorded(newsletter.recordVisit);
  // Visits from Meta's ads, for return on ad spend (PRD 103, part B).
  events.onRecorded(ads.recordVisit);
  events.onRecorded(meta.recordServerEvent);
  newsletter.referrals.enrolsWith(courses.enrolStudent);
  // Admin screens and the agent tools are where pages and tests change.
  app.use("/api/admin/*", (c, next) =>
    // Comments and presence (PRD 83), notes (PRD 111) and review boards
    // (PRD 112) change nothing visitors see; Ship's publish does.
    commentPaths.test(c.req.path) ||
    // An email's history and comments change nothing visitors see, but
    // restoring a published post's version changes its page.
    (emailDesignPaths.test(c.req.path) && !/\/restore$/.test(c.req.path)) ||
    componentPresencePaths.test(c.req.path) ||
    annotationPaths.test(c.req.path) ||
    reviewBoardPaths.test(c.req.path)
      ? next()
      : clearRendered(c, next),
  );
  app.use("/api/mcp", clearRendered);
  // An agent locking a page or an answer, or changing the free reads
  // (PRD 94), changes what visitors see at once.
  app.use("/api/agent/tools/set_page_access", clearRendered);
  app.use("/api/agent/tools/set_answer_access", clearRendered);
  app.use("/api/agent/tools/set_free_reads", clearRendered);
  // An agent changing a published post's design changes its page, as does
  // choosing an event's, a product's or a category's (PRD 155, 156).
  for (const tool of ["insert", "update", "remove"])
    app.use(`/api/agent/tools/${tool}_email_block`, clearRendered);
  for (const source of designSourceIds)
    app.use(`/api/agent/tools/choose_${source}_design`, clearRendered);
  // The RSS feeds are the site's while it isn't live (PRD 92), not the API's.
  for (const feedPath of rssFeedPaths) app.use(feedPath, gate.feed);
  // Admin → Docs. Files are re-read on each request in development, so an
  // edit to `docs/handbook` shows on the next page load.
  const handbook = createHandbook({
    dir: env.HANDBOOK_DIR,
    reload: env.NODE_ENV === "development",
    logger,
    generated: [
      {
        slug: "reference",
        title: "Reference",
        summary:
          "API routes, environment variables and page blocks, generated from the code.",
        area: "Reference",
        order: 90,
        build: async () => {
          const starter = createRegistry(
            startingTools({} as AgentToolServices),
          ).all;
          return referenceMarkdown({
            document: await openApiDocument(app, auth),
            environment: environmentSchema,
            // With the tools in apps/server/src/app/index.ts (PRD 105, C1).
            tools: [...starter, ...appTools(appEvents.app, { db }, starter)],
          });
        },
      },
    ],
  });
  // Public docs at /docs (PRD 40), from `docs/public`.
  const publicDocs = createPublicDocs({
    reload: env.NODE_ENV === "development",
    logger,
    // Translations in `docs/public/<code>/` show for the offered languages.
    languages: () => siteSettings.current(),
    // The library videos docs play (PRD 89).
    media: { manifestOf: (ids) => media.manifestOf(ids) },
  });
  // The media library (PRD 75), which counts the docs' videos as uses.
  const media = createMedia(db, {
    ...storageFromEnv(env),
    secret: env.BETTER_AUTH_SECRET,
    publicUrl: env.S3_PUBLIC_URL,
    logger,
    docVideos: (how) => publicDocs.videoUses(how),
    components,
    // Tests change the database and look straight away.
    usageCacheMs: env.NODE_ENV === "test" ? 0 : undefined,
  });
  // Read which files are used now, so the first look at the library
  // doesn't wait for it.
  if (env.NODE_ENV !== "test") media.warmUses();
  // The store's catalogue (PRD 93), with its images' sizes for the lists.
  const store = createStore(db, {
    manifestOf: (ids) => media.manifestOf(ids),
    checkout: () => checkoutOn(billing, env),
  });
  const openStore = storeOpens(store, auth);
  const openCourse = courseOpens(courses, auth);
  const openPost = newsletterOpens(newsletter.posts, auth);
  // Member profiles and the community (PRD 101, 102), made once: the API's
  // routes use them, and a members' event ticket asks who reads a space.
  const profiles = createProfiles(db, { media, logger });
  const community = createCommunity(db, {
    profiles,
    membersHomePath: () =>
      siteSettings.current().then((saved) => saved.membersHome.path),
    analytics: events.sink,
  });
  // Events for anyone (PRD 147): /events, registration and its emails.
  const publicEvents =
    givenPublicEvents ??
    createPublicEvents(db, env, {
      subscribe: (input) => audience.subscribe(input),
      logger,
      // Paid tickets (part B) on the store's Stripe checkout.
      gateway: (): StoreCheckoutGateway | null | undefined =>
        billing.storeGateway,
      siteTitle: () =>
        siteSettings.current().then((saved) => saved.name || env.APP_NAME),
      // A members' tier for a space's members (part B2b).
      community,
      // Messages to an event's attendees (part C2) go as the newsletter does.
      newsletter: {
        transport: () => newsletter.provider.transport,
        block: () => newsletter.sending.block(),
      },
      analytics: events.sink,
    });
  const openEvent = eventOpens(publicEvents, auth);
  // Admin preview openers for unpublished store items, courses, posts and events.
  const adminPreviewOpened = anyAsync([
    openStore,
    openCourse,
    openPost,
    openEvent,
  ]);
  // Every public address, which an admin's redirect never shadows.
  const siteSources = [
    pagesSource(published),
    toolsSource(),
    answersSource(answers),
    glossarySource(glossary),
    docsSource(publicDocs),
    ...storeSources(store),
    ...courseSources(courses),
    ...newsletterSources(newsletter.posts, postTranslations),
    ...eventSources(publicEvents),
  ];
  // Redirects admins add (PRD 80), then renamed pages'; hits are saved
  // once a minute.
  const siteRedirects = createSiteRedirects(db, {
    pagePaths: () => pathsOf(siteSources),
    fallback: redirects,
    logger,
  });
  // Files at fixed addresses (PRD 80, part E), served before redirects.
  const siteFiles = createSiteFiles(db);
  // The site's own search (PRD 80, part F), over the same sources.
  const siteSearch = createSiteSearch({
    sources: siteSources,
    languages: () => siteSettings.current().then((saved) => saved.languages),
  });
  // Short links (PRD 148): the destination picker and the health check read
  // the same public pages; a path an admin redirected still opens.
  const links =
    givenLinks ?? createLinks(db, { origin: env.APP_ORIGIN, logger });
  links.readsSite(siteSources, (path) =>
    siteRedirects.resolve(path).then(Boolean),
  );
  // Links show and encode the short domain once it's live (part C).
  links.usesShortDomain(shortDomain.live);
  // Password-protected pages (PRD 80, part C): who may see one.
  const access = pageAccess({
    auth,
    secret: env.BETTER_AUTH_SECRET,
    secure: env.NODE_ENV === "production",
  });
  const routes = app.route(
    "/",
    apiRoutes(db, auth, env, billing, affiliates, experiments, {
      logger,
      seoSources: [docsSource(publicDocs)],
      handbook,
      publicDocs,
      openApi: () => openApiDocument(app, auth),
      events,
      aiCrawlers,
      audit,
      components,
      pages,
      siteSettings,
      siteStyles,
      site,
      redirects,
      answers,
      glossary,
      audience,
      attribution,
      alerts,
      webhooks,
      forms,
      destinations,
      automations,
      comments,
      siteRedirects,
      siteFiles,
      siteSearch,
      access,
      pageSchedules,
      media,
      siteStatus,
      siteGate: gate,
      store,
      courses,
      newsletter,
      postTranslations,
      appEvents,
      meta,
      feeds: givenFeeds,
      ads,
      readers,
      mcpAnalytics: givenMcpAnalytics,
      status,
      roadmap,
      dataExports: givenDataExports,
      realtime,
      notifications,
      automationFlows: givenAutomationFlows,
      support: givenSupport,
      publicEvents,
      profiles,
      community,
      links,
      shortDomain,
      linkSwitch: createLinkSwitch({ fetch: linkAdapters.fetch }),
      siteFacts,
      onSiteChange: (clear) => siteCaches.register(clear),
      scheduler: options.scheduler,
      flags,
      orgWebhooks,
      orgApiKeys,
      health,
      credits,
      adminApiKeys,
      apiSecurity,
      modules: activeModules,
    }),
  );
  // The buyer's own routes (PRD 105, part B) under /api/app, if any.
  const buyerRoutes = appRoutes(appEvents.app, {
    auth,
    db,
    env,
    logger,
    entitlements: (organizationId) => billing.entitlements(organizationId),
    recordUsage: billing.recordUsage,
    flags,
    authenticateApiKey: orgApiKeys.authenticateKey,
    notify: notifications.notify,
    credits: credits.client,
  });
  if (buyerRoutes) app.route("/api/app", buyerRoutes);
  // Public Customer REST API v1 & Customer MCP Server (`/api/v1/*`, PRD 173 + PRD 174)
  // with master kill switch (PRD 175).
  app.use(`${customerApiV1Prefix}/*`, customerSurfaceKillSwitch(apiSecurity));
  app.route(
    customerApiV1Prefix,
    customerApiV1Routes({
      db,
      keys: orgApiKeys,
      billing,
      credits,
      flags,
      roadmap,
      webhooks: orgWebhooks,
      logger,
      appOrigin: env.APP_ORIGIN,
    }),
  );
  app.get(customerApiV1DocsPath, customerApiV1Docs());
  app.route("/api", handbookRoutes(auth, handbook));
  // The workshop's code dock (PRD 108, part B) and compare with main (PRD
  // 110, part B), on a development server only. The production build
  // defines SERVER_BUILD, which drops this branch and the modules with it
  // (tsdown.config.ts checks).
  if (
    process.env.SERVER_BUILD !== "production" &&
    env.NODE_ENV !== "production"
  ) {
    app.route("/api", designSourceRoutes(auth));
    app.route("/api", designMainRoutes(auth));
  }
  app.route("/api", changelogRoutes(changelog));
  app.route("/api", socialProofRoutes(socialProof));
  // Account emails edited in the admin (PRD 116, part B): every sender in
  // the server sends a kind's saved edit in place of its template in code.
  const emailTemplates = createEmailTemplates(db, env);
  setTemplateEdits(emailTemplates.current, (message) => logger.warn(message));
  app.route(
    "/api",
    emailTemplateRoutes(auth, emailTemplates, env, createEmailSender(env)),
  );
  // Email cards (PRD 145, part B): a post's or an automation email's cards
  // show a published post or a product in the shop, looked up when drawn.
  setEmailCards(
    {
      posts: (slugs) => newsletter.posts.cardsBySlug(slugs),
      product: async (slug) => {
        try {
          const { product, currency } = await store.publicProduct(slug);
          const image = product.media[0];
          return {
            title: product.title,
            slug: product.slug,
            image: image ? { src: image.src, alt: image.alt } : null,
            price: product.price,
            currency,
          };
        } catch (error) {
          // Not on sale is missing; anything else is a failed lookup.
          if (error instanceof HTTPException && error.status === 404)
            return null;
          throw error;
        }
      },
    },
    (message) => logger.warn(message),
  );
  // The template's faces for emails (PRD 146), on the site's origin.
  app.route("/", emailFontRoutes());
  // The email brand (PRD 145, part A): every email is drawn in it, and
  // Admin → Emails lists them all.
  const emailBrand = createEmailBrand(db);
  setEmailDesign(emailBrand.current, (message) => logger.warn(message));
  const emailCatalog = createEmailCatalog({
    db,
    env,
    templates: emailTemplates,
    send: createEmailSender(env),
    newsletter,
    automations,
  });
  app.route("/api", emailCatalogRoutes(auth, emailCatalog, emailBrand));
  // Templates for posts and automation emails (PRD 145, part B).
  const emailLibrary = createEmailLibrary({
    db,
    siteName: env.APP_NAME,
    newsletter,
  });
  app.route(
    "/api",
    emailLibraryRoutes(
      auth,
      emailLibrary,
      emailHistory(createEmailVersions(db)),
    ),
  );
  // Every email in one list, each drawn as it sends (PRD 146, part B).
  app.route(
    "/api",
    emailListRoutes(
      auth,
      createEmailList({
        db,
        env,
        catalog: emailCatalog,
        library: emailLibrary,
        templates: emailTemplates,
        newsletter,
      }),
    ),
  );
  app.route(
    "/api",
    publicDocsRoutes(publicDocs, {
      terms: (markdown, language) =>
        glossary.termsFor({ markdown: [markdown] }, language),
    }),
  );
  app.route(
    "/",
    changelogFeedRoutes(changelog, {
      origin: env.APP_ORIGIN,
      siteName: env.APP_NAME,
    }),
  );
  app.route(
    "/",
    docsChangesFeedRoutes(publicDocs, {
      origin: env.APP_ORIGIN,
      siteName: env.APP_NAME,
    }),
  );
  app.route(
    "/",
    statusFeedRoutes(status, {
      origin: env.APP_ORIGIN,
      siteName: env.APP_NAME,
    }),
  );
  app.openAPIRegistry.registerComponent("securitySchemes", "sessionCookie", {
    type: "apiKey",
    in: "cookie",
    name:
      env.NODE_ENV === "production"
        ? "__Secure-better-auth.session_token"
        : "better-auth.session_token",
  });
  app.openAPIRegistry.registerComponent(
    "securitySchemes",
    "affiliatesReadToken",
    {
      type: "http",
      scheme: "bearer",
      description:
        "AFFILIATES_READ_TOKEN, for reading affiliate reports from a script or an agent",
    },
  );
  app.openAPIRegistry.registerComponent("securitySchemes", "adminApiKey", {
    type: "http",
    scheme: "bearer",
    bearerFormat: "adm_live_...",
    description:
      "Scoped Admin API key (adm_live_... / adm_test_...) created in Admin → Developers → API Keys. Supports fine-grained domain scopes, optional IP CIDR allowlists, per-key rate limits, and scoped Admin MCP access.",
  });
  registerDocumentation(app, auth);
  // Public pages as HTML, and the files crawlers read (PRD 33). Last, so
  // every API route matches first.
  app.route(
    "/",
    seoRoutes({
      origin: env.APP_ORIGIN,
      sources: siteSources,
      identity: site.identity,
      // Installing the site as an app (PRD 102, part D).
      // It opens on the members' home, or the dashboard until that's
      // published, as the phone tab bar's Home does.
      manifest: async () => {
        const [identity, styles, ready, saved] = await Promise.all([
          site.identity(),
          siteStyles.published(),
          membersHomeReady(db),
          siteSettings.current().then(async (settings) => ({
            home: settings.membersHome.path,
            icon: await appIconOf(db, env.APP_ORIGIN, settings.appIcon),
          })),
        ]);
        return webManifest({
          name: identity.name,
          summary: identity.summary,
          start: ready ? saved.home : "/dashboard",
          styles,
          icon: saved.icon,
        });
      },
      redirects: siteRedirects.resolve,
      files: siteFiles.serve,
      // A page published at an address the app took since (/login, /signup).
      published: async (path) => !!(await publishedAt(path)),
      // An open booking type's page, once the site has its Booking type
      // page (PRD 156, part D); until then the app's own.
      drawn: bookingDrawn(bookings, pages),
      renderer,
      logger,
      siteStatus: {
        mode: () => siteStatus.current().then((state) => state.mode),
        view: (path, c) => gate.viewAt(c, path),
      },
      opened: async (path, c) => {
        if (await adminPreviewOpened(path, c)) return true;
        if (!access.mayAllow(c)) return false;
        // Most pages ask for nothing: the cached list says so without a
        // query, and only a protected one reads its password's hash. For an
        // item drawn with a design page, check that design's password too.
        const listed = await publishedAt(path);
        const slug = listed
          ? listed.asksForPassword
            ? listed.slug
            : null
          : await designPageSlugFor(path, {
              store: store.designs,
              events: publicEvents.designs,
              courses: courses.designs,
              languages: () =>
                siteSettings.current().then((saved) => saved.languages),
            });
        const gate = slug && (await pages.gate(slug));
        return gate ? access.allows(c, gate) : false;
      },
      // A members-only page (PRD 94) for a signed-in visitor: rendered with
      // what they may see, for them alone. `coded` is a coded page whose
      // shared render asked about a `<Locked>`. A metered page or answer
      // (part B) is rendered for anyone who isn't a bot, so its free read
      // is counted and drawn: with the browser's reader, a new one for a
      // browser without (its cookie set on this answer). So is a locked one
      // for a browser holding a reader's cookies, an address given.
      personal: async (path, c, { coded = false } = {}) => {
        // Members' home (PRD 101) is each member's own page: always theirs.
        // Signed out, everyone gets the same sign-in prompt. Until its page
        // is ready, the address shows what it did before (at /home, the
        // home page).
        if (
          atMembersHome((await siteSettings.current()).membersHome, path) &&
          (await membersHomeReady(db))
        ) {
          if (!c.req.header("cookie")) return false;
          const session = await requestSession(c, auth);
          return session !== null && personalRenders.take(session.user.id).ok;
        }
        let metered = false;
        // A newsletter post with a part below its break (PRD 100).
        const post = newsletterAddress(path);
        const answer =
          coded || post?.kind === "post"
            ? undefined
            : await answerLockAt(path, c);
        if (post?.kind === "post") {
          if (!c.req.header("cookie")) return false;
          if (!(await newsletter.posts.sealedAt(post.slug))) return false;
        } else if (answer !== undefined) {
          if (!answer) return false;
          metered = answer.meter === true;
        } else if (!coded) {
          const listed = await publishedAt(path);
          if (!listed?.locked) return false;
          metered = listed.metered === true;
        }
        if (metered && !isBot(c.req.header("user-agent"))) {
          if (!personalRenders.take(readers.renderKey(c)).ok) return false;
          const cookie = await readers.renderCookie(c);
          if (cookie !== null) return { cookie };
        }
        if (!c.req.header("cookie")) return false;
        if (readers.holds(c))
          return personalRenders.take(readers.renderKey(c)).ok;
        const session = await requestSession(c, auth);
        return session !== null && personalRenders.take(session.user.id).ok;
      },
      // A page rendered for a signed-in visitor says so, for its header.
      signedIn: async (c) => (await requestSession(c, auth)) !== null,
      // When an early-access lock on the page or answer lifts (part B): its
      // shared render is kept no longer.
      lifts: async (path, c) => {
        const answer = await answerLockAt(path, c);
        if (answer !== undefined) return answer?.opensAt ?? null;
        return (await publishedAt(path))?.lifts ?? null;
      },
    }),
  );
  app.notFound((c) =>
    c.json(
      {
        error: {
          code: "NOT_FOUND",
          message: "Route not found",
          requestId: c.get("requestId"),
        },
      },
      404,
    ),
  );
  return routes;
}
export type AppType = ReturnType<typeof createApp>;

/** `/answers/<slug>`, or a translation's `/<language>/answers/<slug>`. */
const answerAddress =
  /^\/(?:[a-z]{2,3}(?:-[a-z0-9]{2,8})?\/)?answers\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/;
