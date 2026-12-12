import { OpenAPIHono } from "@hono/zod-openapi";
import type { Database } from "@repo/db";
import { type Environment, environmentSchema } from "../config/env.js";
import type { AppEnv } from "../lib/context.js";
import { createLogger, type Logger } from "../lib/logger.js";
import { requestSession } from "../lib/request-session.js";
import type { TaskScheduler } from "../lib/scheduler.js";
import { accountRoutes } from "../modules/account/routes.js";
import { adminRoutes } from "../modules/admin/routes.js";
import { createAdmin } from "../modules/admin/service.js";
import { adminSearchRoutes } from "../modules/admin-search/routes.js";
import { createAdminSearch } from "../modules/admin-search/service.js";
import { adsFromEnv } from "../modules/ads/index.js";
import { adsRoutes } from "../modules/ads/routes.js";
import type { Ads } from "../modules/ads/service.js";
import {
  affiliateRoutes,
  shortLinkRoutes,
} from "../modules/affiliates/routes.js";
import type { Affiliates } from "../modules/affiliates/service.js";
import { agentJobRoutes } from "../modules/agent-jobs/routes.js";
import { createAgentJobs } from "../modules/agent-jobs/service.js";
import { agentToolRoutes } from "../modules/agent-tools/routes.js";
import { createAgentTools } from "../modules/agent-tools/service.js";
import { alertPageEdit, alertProposal } from "../modules/alerts/producers.js";
import { alertRoutes } from "../modules/alerts/routes.js";
import { type Alerts, createAlerts } from "../modules/alerts/service.js";
import {
  type Attribution,
  createAttribution,
} from "../modules/analytics/attribution.js";
import { createMetrics } from "../modules/analytics/metrics.js";
import { analyticsRoutes } from "../modules/analytics/routes.js";
import { createSpeed } from "../modules/analytics/speed.js";
import {
  createEventStore,
  type EventStore,
} from "../modules/analytics/store.js";
import { annotationRoutes } from "../modules/annotations/routes.js";
import {
  type Annotations,
  createAnnotations,
} from "../modules/annotations/service.js";
import { answerPages, answerRoutes } from "../modules/answers/routes.js";
import { answersFeedRoutes } from "../modules/answers/rss.js";
import { answersSource } from "../modules/answers/seo.js";
import { type Answers, createAnswers } from "../modules/answers/service.js";
import { audienceRoutes, publicForms } from "../modules/audience/routes.js";
import { type Audience, createAudience } from "../modules/audience/service.js";
import { auditAgentToolWrites } from "../modules/audit/agent-tools.js";
import { auditRoutes } from "../modules/audit/routes.js";
import { type Audit, createAudit } from "../modules/audit/service.js";
import { workspaceAuditRoutes } from "../modules/audit/workspace.js";
import type { Auth } from "../modules/auth/auth.js";
import {
  createEmailSender,
  createTemplateEmail,
  emailConfigured,
  emailSetupHint,
} from "../modules/auth/email.js";
import { authMethodsRoutes } from "../modules/auth/methods.js";
import { authRoutes } from "../modules/auth/routes.js";
import { automationFlowRoutes } from "../modules/automations/flow-routes.js";
import {
  type AutomationFlows,
  createAutomationFlows,
} from "../modules/automations/flows.js";
import { automationRoutes } from "../modules/automations/routes.js";
import { peopleSegmentRoutes } from "../modules/automations/segment-routes.js";
import { createPeopleSegments } from "../modules/automations/segments.js";
import {
  type Automations,
  createAutomations,
} from "../modules/automations/service.js";
import { missingStoreCheckoutSettings } from "../modules/billing/config.js";
import { giftRoutes } from "../modules/billing/gift-routes.js";
import { billingRoutes } from "../modules/billing/routes.js";
import type { Billing } from "../modules/billing/service.js";
import { bookingPages, bookingRoutes } from "../modules/bookings/routes.js";
import { createSiteBookings } from "../modules/bookings/site.js";
import { commentsRoutes } from "../modules/comments/routes.js";
import {
  type CommentsService,
  createComments,
} from "../modules/comments/service.js";
import { createCommunityBelonging } from "../modules/community/belong.js";
import { communityBelongRoutes } from "../modules/community/belong-routes.js";
import { communityEventRoutes } from "../modules/community/event-routes.js";
import {
  type CommunityEventsService,
  createCommunityEvents,
} from "../modules/community/events.js";
import { levelOfUser } from "../modules/community/points.js";
import {
  type CommunityPush,
  createCommunityPush,
  pushKeysFrom,
} from "../modules/community/push.js";
import { communityPushRoutes } from "../modules/community/push-routes.js";
import { createEventRoom } from "../modules/community/room.js";
import { eventRoomRoutes } from "../modules/community/room-routes.js";
import {
  communityPages,
  communityRoutes,
} from "../modules/community/routes.js";
import {
  type Community,
  createCommunity,
} from "../modules/community/service.js";
import { compareRoutes } from "../modules/compare/routes.js";
import { createCompare } from "../modules/compare/service.js";
import {
  expandDrafts,
  expandLive,
  withLiveComponents,
} from "../modules/components/live.js";
import { createComponentPresence } from "../modules/components/presence.js";
import { componentRoutes } from "../modules/components/routes.js";
import {
  type Components,
  createComponents,
} from "../modules/components/service.js";
import { consentGate } from "../modules/consent/gate.js";
import { consentRoutes } from "../modules/consent/routes.js";
import { courseImportRoutes } from "../modules/courses/import-routes.js";
import {
  type CourseImports,
  createCourseImports,
} from "../modules/courses/imports.js";
import { coursePages, courseRoutes } from "../modules/courses/routes.js";
import {
  type Courses,
  createCourses,
  installSampleCourse,
} from "../modules/courses/service.js";
import { courseSources } from "../modules/courses/sources.js";
import { courseTranslationRoutes } from "../modules/courses/translation-routes.js";
import {
  type CourseTranslations,
  createCourseTranslations,
} from "../modules/courses/translations.js";
import { dataExportRoutes } from "../modules/data-export/routes.js";
import {
  type DataExports,
  dataExportsFromEnv,
} from "../modules/data-export/service.js";
import { demoRoutes } from "../modules/demo/routes.js";
import { createDesignManifest } from "../modules/design/manifest.js";
import { designRoutes } from "../modules/design/routes.js";
import { createDesign, type Design } from "../modules/design/service.js";
import { designTaskRoutes } from "../modules/design-tasks/routes.js";
import {
  createDesignTasks,
  type DesignTasks,
} from "../modules/design-tasks/service.js";
import { docsAdminRoutes } from "../modules/docs/admin-routes.js";
import { createDocsCoverage } from "../modules/docs/coverage.js";
import type { PublicDocs } from "../modules/docs/service.js";
import { createAccountDesigns } from "../modules/email/account-designs.js";
import { emailDesignRoutes } from "../modules/email/design-routes.js";
import { createEmailDesigns } from "../modules/email/designs.js";
import { createEmailLibrary } from "../modules/email/library.js";
import { createEmailPreviewLinks } from "../modules/email/preview-links.js";
import { createEmailTemplates } from "../modules/email/templates.js";
import {
  createEmailVersions,
  emailHistory,
} from "../modules/email/versions.js";
import { doorRoutes } from "../modules/events/door-routes.js";
import { eventMessageRoutes } from "../modules/events/message-routes.js";
import { createPublicEvents } from "../modules/events/public.js";
import { eventReportRoutes } from "../modules/events/report-routes.js";
import { createEventReports } from "../modules/events/reports.js";
import { eventPages, eventRoutes } from "../modules/events/routes.js";
import type { Events } from "../modules/events/service.js";
import { eventSources } from "../modules/events/sources.js";
import { createOpportunities } from "../modules/experiments/opportunities.js";
import { experimentRoutes } from "../modules/experiments/routes.js";
import {
  createExperiments,
  type Experiments,
} from "../modules/experiments/service.js";
import type { MetaEventsService } from "../modules/feeds/events.js";
import { feedsFor, metaEventsFromEnv } from "../modules/feeds/index.js";
import { feedFileRoutes, feedRoutes } from "../modules/feeds/routes.js";
import type { Feeds } from "../modules/feeds/service.js";
import { flagRoutes } from "../modules/flags/routes.js";
import { createFlags, type Flags } from "../modules/flags/service.js";
import { formDestinationRoutes } from "../modules/forms/destination-routes.js";
import {
  createDestinations,
  type Destinations,
} from "../modules/forms/destinations.js";
import { createFormFiles, signFileLinks } from "../modules/forms/files.js";
import { formRoutes } from "../modules/forms/routes.js";
import { createForms, type Forms } from "../modules/forms/service.js";
import {
  installShowcaseFormsFor,
  showcasePagesHeld,
} from "../modules/forms/showcases.js";
import { glossaryEmbedRoutes } from "../modules/glossary/embed.js";
import { glossaryImportRoutes } from "../modules/glossary/import-routes.js";
import { createGlossaryImports } from "../modules/glossary/imports.js";
import { glossaryPages, glossaryRoutes } from "../modules/glossary/routes.js";
import { glossarySource } from "../modules/glossary/seo.js";
import { createGlossary, type Glossary } from "../modules/glossary/service.js";
import { glossaryLinkSources } from "../modules/glossary/sources.js";
import { glossaryTranslationRoutes } from "../modules/glossary/translation-routes.js";
import type { OpenApiLike } from "../modules/handbook/reference.js";
import type { Handbook } from "../modules/handbook/service.js";
import { healthRoutes } from "../modules/health/routes.js";
import { hookRoutes } from "../modules/hooks/routes.js";
import { type AppEvents, createAppEvents } from "../modules/hooks/service.js";
import { licenseRoutes } from "../modules/licenses/routes.js";
import { createLicenses } from "../modules/licenses/service.js";
import { createLinkBulk } from "../modules/links/bulk.js";
import {
  createQrCodes,
  type QrCodes,
  siteQrBrand,
} from "../modules/links/codes.js";
import {
  createShortDomain,
  type ShortDomainService,
  shortDomainAdaptersFromEnv,
} from "../modules/links/domain.js";
import {
  affiliateLinkVisits,
  goRoutes,
  linkAdminRoutes,
} from "../modules/links/routes.js";
import { createLinks, type Links } from "../modules/links/service.js";
import { createLinkSwitch, type LinkSwitch } from "../modules/links/switch.js";
import {
  type McpAnalytics,
  mcpAnalyticsFromEnv,
} from "../modules/mcp-analytics/index.js";
import { mcpAnalyticsRoutes } from "../modules/mcp-analytics/routes.js";
import { mediaRoutes } from "../modules/media/routes.js";
import { createMedia, type Media } from "../modules/media/service.js";
import { storageFromEnv } from "../modules/media/storage.js";
import { memberProfileRoutes } from "../modules/members/profile-routes.js";
import {
  createProfiles,
  memberProfilePage,
  type Profiles,
} from "../modules/members/profiles.js";
import { membersHomePages, membersRoutes } from "../modules/members/routes.js";
import {
  createMembersHome,
  membersHomeReady,
} from "../modules/members/service.js";
import { messageRoutes } from "../modules/messages/routes.js";
import { createMessages, type Messages } from "../modules/messages/service.js";
import { campaignRoutes } from "../modules/newsletter/campaign-routes.js";
import { createCampaigns } from "../modules/newsletter/campaigns.js";
import { newsletterImportRoutes } from "../modules/newsletter/import-routes.js";
import { createNewsletterImports } from "../modules/newsletter/imports.js";
import {
  createNewsletter,
  type Newsletter,
} from "../modules/newsletter/index.js";
import { createPodcast } from "../modules/newsletter/podcast.js";
import {
  podcastFileRoutes,
  podcastRoutes,
} from "../modules/newsletter/podcast-routes.js";
import {
  newsletterReachRoutes,
  translatedNewsletterPages,
} from "../modules/newsletter/reach-routes.js";
import { createRecommendations } from "../modules/newsletter/recommendations.js";
import {
  newsletterPages,
  newsletterRoutes,
  newsletterTrackingRoutes,
} from "../modules/newsletter/routes.js";
import { newsletterFeedRoutes } from "../modules/newsletter/rss.js";
import { newsletterSources } from "../modules/newsletter/sources.js";
import {
  createPostTranslations,
  type PostTranslations,
} from "../modules/newsletter/translations.js";
import { notificationRoutes } from "../modules/notifications/routes.js";
import {
  createNotifications,
  type Notifications,
} from "../modules/notifications/service.js";
import { createOrgApiKeys, type OrgApiKeys } from "../modules/org-api/keys.js";
import { orgApiRoutes } from "../modules/org-api/routes.js";
import {
  createOrgWebhooks,
  type OrgWebhooks,
} from "../modules/org-api/webhooks.js";
import { createOrganizationLogos } from "../modules/organizations/logo.js";
import { organizationRoutes } from "../modules/organizations/routes.js";
import { overlayRoutes } from "../modules/overlays/routes.js";
import { createOverlays } from "../modules/overlays/service.js";
import type { SiteFacts } from "../modules/overlays/site.js";
import { pageCommentRoutes } from "../modules/pages/comment-routes.js";
import {
  createPageComments,
  type PageComments,
} from "../modules/pages/comments.js";
import { designPageSlugFor } from "../modules/pages/designs.js";
import { pageEditRoutes } from "../modules/pages/edit-routes.js";
import { createPageEdits } from "../modules/pages/edits.js";
import { type PageAccess, pageAccess } from "../modules/pages/gate.js";
import {
  createPagePresence,
  type PagePresenceStore,
} from "../modules/pages/presence.js";
import { createPreviewLinks } from "../modules/pages/preview-links.js";
import { previewRoutes } from "../modules/pages/preview-routes.js";
import { pageRoutes } from "../modules/pages/routes.js";
import { scheduleRoutes } from "../modules/pages/schedule-routes.js";
import {
  createPageSchedules,
  type PageSchedulesService,
} from "../modules/pages/schedules.js";
import { createPages, type Pages } from "../modules/pages/service.js";
import { pageTemplateRoutes } from "../modules/pages/template-routes.js";
import { installTemplateCommunity } from "../modules/pages/template-samples.js";
import { createPageTemplates } from "../modules/pages/templates.js";
import { translationRoutes } from "../modules/pages/translation-routes.js";
import { createPageTranslations } from "../modules/pages/translations.js";
import { pageVersionRoutes } from "../modules/pages/version-routes.js";
import { createPageVersions } from "../modules/pages/versions.js";
import { createViewers } from "../modules/paywalls/access.js";
import {
  answerTarget,
  createReaders,
  type Readers,
} from "../modules/paywalls/readers.js";
import { paywallRoutes } from "../modules/paywalls/routes.js";
import { createPaywalls } from "../modules/paywalls/service.js";
import { pageRuleRoutes } from "../modules/personalisation/routes.js";
import {
  createPageRules,
  type PageRules,
} from "../modules/personalisation/service.js";
import { createRealtime, type Realtime } from "../modules/realtime/hub.js";
import { realtimeRoutes } from "../modules/realtime/routes.js";
import { reviewedPages, reviewsRoutes } from "../modules/reviews/routes.js";
import { createReviews } from "../modules/reviews/service.js";
import { communityStanding } from "../modules/reviews/standing.js";
import { roadmapRoutes } from "../modules/roadmap/routes.js";
import {
  createRoadmap,
  type RoadmapService,
} from "../modules/roadmap/service.js";
import { pathsOf, type SeoSource } from "../modules/seo/files.js";
import { redirectRoutes } from "../modules/seo/redirect-routes.js";
import {
  createSiteRedirects,
  type SiteRedirects,
} from "../modules/seo/redirects.js";
import { createSiteSearch, type SiteSearch } from "../modules/seo/search.js";
import { siteSearchRoutes } from "../modules/seo/search-routes.js";
import {
  createSiteSettings,
  type SiteSettingsStore,
} from "../modules/seo/settings.js";
import { siteSettingsRoutes } from "../modules/seo/settings-routes.js";
import { createSiteFiles, type SiteFiles } from "../modules/seo/site-files.js";
import { siteFilesRoutes } from "../modules/seo/site-files-routes.js";
import {
  pagesSource,
  publishedPages,
  publishedRedirects,
  type SiteInfo,
  siteInfo,
  toolsSource,
} from "../modules/seo/sources.js";
import { setupRoutes } from "../modules/setup/routes.js";
import { createSetup } from "../modules/setup/service.js";
import { shipRoutes } from "../modules/ship/routes.js";
import { createShip, type Ship } from "../modules/ship/service.js";
import { siteExportRoutes } from "../modules/site-export/routes.js";
import { createSiteExport } from "../modules/site-export/service.js";
import { type SiteGate, siteGate } from "../modules/site-status/gate.js";
import { siteStatusRoutes } from "../modules/site-status/routes.js";
import {
  createSiteStatus,
  type SiteStatusService,
} from "../modules/site-status/service.js";
import {
  createGoogleFonts,
  type GoogleFonts,
} from "../modules/site-styles/google-fonts.js";
import { siteStylesRoutes } from "../modules/site-styles/routes.js";
import {
  createSiteStyles,
  type SiteStylesStore,
} from "../modules/site-styles/service.js";
import { createStyleUsage } from "../modules/site-styles/usage.js";
import { ssoRoutes } from "../modules/sso/routes.js";
import { createSso } from "../modules/sso/service.js";
import { statusRoutes } from "../modules/status/routes.js";
import { createStatus, type StatusService } from "../modules/status/service.js";
import { createCart } from "../modules/store/cart.js";
import { createCheckout } from "../modules/store/checkout.js";
import { checkoutRoutes } from "../modules/store/checkout-routes.js";
import { invoiceRoutes } from "../modules/store/invoice-routes.js";
import { createInvoices } from "../modules/store/invoices.js";
import { createOrderAdmin } from "../modules/store/order-admin.js";
import { orderRoutes } from "../modules/store/order-routes.js";
import { ownedProducts } from "../modules/store/owned.js";
import { createStockAlerts } from "../modules/store/promos.js";
import { createRecovery } from "../modules/store/recovery.js";
import { recoveryRoutes } from "../modules/store/recovery-routes.js";
import { storePages, storeRoutes } from "../modules/store/routes.js";
import {
  checkoutOn,
  createStore,
  type Store,
} from "../modules/store/service.js";
import { storeSources } from "../modules/store/sources.js";
import { createSupportAgent } from "../modules/support/agent.js";
import { supportAgentRoutes } from "../modules/support/agent-routes.js";
import { supportFileRoutes } from "../modules/support/file-routes.js";
import { createSupportFiles } from "../modules/support/files.js";
import {
  createHellos,
  createLiveChat,
  createTeamPresence,
} from "../modules/support/hello.js";
import { supportHelloRoutes } from "../modules/support/hello-routes.js";
import { supportGuest, supportRoutes } from "../modules/support/routes.js";
import {
  createSupport,
  type Support,
  supportSettingsOf,
} from "../modules/support/service.js";
import { supportTeamRoutes } from "../modules/support/team-routes.js";
import { trackingProxyStatus } from "../modules/tracking-proxy/proxy.js";
import { trackingProxyRoutes } from "../modules/tracking-proxy/routes.js";
import { videoRoutes } from "../modules/videos/routes.js";
import { createVideos, type Videos } from "../modules/videos/service.js";
import { webhookRoutes } from "../modules/webhooks/routes.js";
import { createWebhooks, type Webhooks } from "../modules/webhooks/service.js";
export function apiRoutes(
  db: Database,
  auth: Auth,
  env: Environment,
  billing: Billing,
  affiliates: Affiliates,
  experiments: Experiments = createExperiments(db),
  {
    logger = createLogger(env),
    siteSettings = createSiteSettings(db),
    siteStyles = createSiteStyles(db),
    components = createComponents(db),
    pages = withLiveComponents(
      createPages(db, { languages: () => siteSettings.current() }),
      components,
    ),
    handbook,
    publicDocs,
    openApi,
    events = createEventStore(db),
    audit = createAudit(db),
    // Export your data (PRD 71). The server's sweeps its queue every minute.
    dataExports = dataExportsFromEnv(db, env, {
      billing,
      audit,
      logger,
    }),
    site = siteInfo(publishedPages(pages), siteSettings, siteStyles, () =>
      supportSettingsOf(db),
    ),
    answers = createAnswers(db, { languages: () => siteSettings.current() }),
    glossary = createGlossary(db, {
      sources: glossaryLinkSources({
        pages: publishedPages(pages, 0),
      }),
      languages: () => siteSettings.current(),
    }),
    redirects = publishedRedirects([pages, answers, glossary]),
    audience = createAudience(db, env, { logger }),
    attribution = createAttribution(db),
    alerts = createAlerts(db, { appOrigin: env.APP_ORIGIN }),
    pageRules = createPageRules(db, { gateFor: pages.gateFor }),
    webhooks = createWebhooks(db, { beforeSend: signFileLinks(env) }),
    forms = createForms(db, {
      events,
      files: createFormFiles(db, {
        ...storageFromEnv(env),
        secret: env.BETTER_AUTH_SECRET,
        origin: env.APP_ORIGIN,
      }),
    }),
    media = createMedia(db, {
      ...storageFromEnv(env),
      secret: env.BETTER_AUTH_SECRET,
      publicUrl: env.S3_PUBLIC_URL,
      logger,
      components,
    }),
    destinations = createDestinations(db, env, { webhooks, audience, alerts }),
    automations = createAutomations(db, env, { alerts }),
    comments = createPageComments(db, env, { logger }),
    presence = createPagePresence(db),
    siteRedirects: givenRedirects,
    siteFiles = createSiteFiles(db),
    siteSearch: givenSearch,
    access = pageAccess({
      auth,
      secret: env.BETTER_AUTH_SECRET,
      secure: env.NODE_ENV === "production",
    }),
    seoSources = [],
    pageSchedules = createPageSchedules(db, { pages, components, audit }),
    siteStatus = createSiteStatus(db, {
      audit,
      timeZone: () => siteSettings.current().then((saved) => saved.timeZone),
    }),
    siteGate: givenGate,
    store = createStore(db, {
      manifestOf: (ids) => media.manifestOf(ids),
      checkout: () => checkoutOn(billing, env),
    }),
    courses = createCourses(db, {
      pages,
      lessons: pages.lessons,
      events,
      subscribe: (input) => audience.subscribe(input),
    }),
    courseTranslations = createCourseTranslations(db, {
      languages: () => siteSettings.current(),
    }),
    postTranslations = createPostTranslations(db, {
      languages: () => siteSettings.current(),
    }),
    courseImports = createCourseImports(db, {
      auth,
      invitesReady: emailConfigured(env),
      emailSetup: emailSetupHint(env),
      appOrigin: env.APP_ORIGIN,
      siteName: () =>
        siteSettings.current().then((saved) => saved.name || env.APP_NAME),
      logger,
    }),
    googleFonts = createGoogleFonts({ media }),
    newsletter: givenNewsletter,
    publicEvents: givenPublicEvents,
    automationFlows: givenAutomationFlows,
    support: givenSupport,
    appEvents = createAppEvents(db, { events }),
    meta = metaEventsFromEnv(db, env, logger),
    feeds = feedsFor(db, env, meta, {
      siteName: () =>
        siteSettings.current().then((saved) => saved.name || env.APP_NAME),
      logger,
    }),
    ads = adsFromEnv(db, env, logger),
    readers = createReaders(db, {
      auth,
      secret: env.BETTER_AUTH_SECRET,
      secure: env.NODE_ENV === "production",
      timeZone: () => siteSettings.current().then((saved) => saved.timeZone),
      audience,
    }),
    design = createDesign(db, {
      pages,
      manifest: createDesignManifest({
        file: env.DESIGN_MANIFEST,
        rebuild: env.NODE_ENV === "development",
        logger,
      }),
      media: (site) => media.siteManifest(site),
      expand: (value) => expandDrafts(value, components),
    }),
    designTasks = createDesignTasks(db, {
      ...storageFromEnv(env),
      components,
      design,
    }),
    annotations = createAnnotations(db, { comments, tasks: designTasks }),
    // Video analytics (PRD 132): views, curves and markers.
    videos = createVideos(db),
    ship = createShip(db, {
      ...storageFromEnv(env),
      pages,
      components,
      styles: siteStyles,
      tasks: designTasks,
    }),
    // Member profiles (PRD 101, part A2), which the community shows.
    profiles = createProfiles(db, { media, logger }),
    community = createCommunity(db, {
      profiles,
      membersHomePath: () =>
        siteSettings.current().then((saved) => saved.membersHome.path),
    }),
    // Comments on lessons and posts (PRD 101, part B). A held one tells
    // Admin's alert channels.
    memberComments = createComments(db, {
      profiles,
      released: (lessonId, userId) => courses.lessonReleased(lessonId, userId),
      onHeld: (held) =>
        alerts.enqueue("comment.held", {
          key: `comment.held:${held.id}`,
          title: "A comment is waiting for approval",
          body: `On the ${held.target.kind} "${held.target.title}".`,
          url: "/admin/comments",
        }),
    }),
    // Events (PRD 102, part B), whose replays become course lessons.
    communityEvents = createCommunityEvents(db, {
      community,
      courses,
      pages,
      origin: env.APP_ORIGIN,
      siteName: env.APP_NAME,
      secret: env.BETTER_AUTH_SECRET,
      timeZone: () => siteSettings.current().then((saved) => saved.timeZone),
    }),
    // Web push (PRD 102, part D): only the routes here; the server's
    // ticker sends. Tests give one with their own sender.
    communityPush = createCommunityPush(db, {
      community,
      keys: pushKeysFrom(env),
    }),
    // The real-time channel (PRD 118, part A). The server's is closed at
    // shutdown and its old events pruned; tests close their own.
    realtime = createRealtime(db, {
      url: env.DATABASE_URL,
      logger,
    }),
    // Direct messages (PRD 118, part A), live on the real-time channel.
    messages = createMessages(db, { community, profiles, realtime }),
    // Unified app-wide notification center (PRD 168, Part A).
    notifications = createNotifications(db, {
      realtime,
      templateEmail: emailConfigured(env) ? createTemplateEmail(env) : null,
      appUrl: env.APP_ORIGIN,
      logger,
    }),
    mcpAnalytics = mcpAnalyticsFromEnv(db, env, {
      logger,
      beforeSend: appEvents.app.analytics.beforeSend,
    }),
    status = createStatus(db),
    roadmap = createRoadmap(db, env, { logger }),
    // Short links and QR codes (PRD 148). The server's applies swaps every
    // minute and checks destinations daily; the app gives it the site's
    // pages.
    // Part C: the site's own short domain, added at the host (Railway's API
    // when it's connected) and live once it answers as this site; and links
    // read from another tool's API for an import. Tests give fakes.
    shortDomain = createShortDomain(db, {
      origin: env.APP_ORIGIN,
      secret: env.BETTER_AUTH_SECRET,
      adapters: shortDomainAdaptersFromEnv(env),
    }),
    linkSwitch = createLinkSwitch(),
    links = createLinks(db, {
      origin: env.APP_ORIGIN,
      logger,
      shortHost: shortDomain.live,
    }),
    qrCodes = createQrCodes(
      env.APP_ORIGIN,
      siteQrBrand({ siteStyles, siteSettings, media }),
      shortDomain.live,
    ),
    siteFacts,
    onSiteChange,
    scheduler,
    flags = createFlags(db, {
      cacheMs: env.NODE_ENV === "test" ? 0 : 15_000,
    }),
    orgWebhooks: givenOrgWebhooks,
    orgApiKeys: givenOrgApiKeys,
  }: {
    // Shared logger for every module mounted below (one Pino instance per app).
    logger?: Logger;
    // Reusable components (PRD 78); `pages` expands their instances.
    components?: Components;
    pages?: Pages;
    handbook?: Handbook;
    // The public docs (PRD 40) and the API's OpenAPI document, for the
    // docs' coverage (PRD 117): Admin → Docs and the docs_coverage tool.
    publicDocs?: PublicDocs;
    openApi?: () => Promise<OpenApiLike>;
    events?: EventStore;
    audit?: Audit;
    dataExports?: DataExports;
    siteSettings?: SiteSettingsStore;
    // Site styles (PRD 77, part B); shared with the public site's info.
    siteStyles?: SiteStylesStore;
    site?: SiteInfo;
    redirects?: (path: string) => Promise<string | null>;
    answers?: Answers;
    // The glossary (PRD 96).
    glossary?: Glossary;
    audience?: Audience;
    attribution?: Attribution;
    alerts?: Alerts;
    pageRules?: PageRules;
    webhooks?: Webhooks;
    forms?: Forms;
    // The media library (PRD 75).
    media?: Media;
    destinations?: Destinations;
    // Automations (PRD 82).
    automations?: Automations;
    // Comments and presence in the page editor (PRD 83).
    comments?: PageComments;
    presence?: PagePresenceStore;
    // Redirects admins add (PRD 80); shared with the page renderer.
    siteRedirects?: SiteRedirects;
    // Files at fixed addresses (PRD 80, part E); shared with the SEO routes.
    siteFiles?: SiteFiles;
    // The site's own search (PRD 80, part F); cleared with the renderer.
    siteSearch?: SiteSearch;
    // Who may see a password-protected page (PRD 80); shared with the page
    // renderer.
    access?: PageAccess;
    // Public content listed outside these routes (the docs), so agents'
    // drafts may link to it.
    seoSources?: SeoSource[];
    // Scheduled publishing (PRD 81, part B); the server runs it every
    // minute and clears the rendered pages after.
    pageSchedules?: PageSchedulesService;
    // Coming soon and maintenance mode (PRD 92); shared with the page
    // renderer, which clears its pages when the status changes.
    siteStatus?: SiteStatusService;
    siteGate?: SiteGate;
    // The store's catalogue (PRD 93).
    store?: Store;
    // Courses (PRD 99), sharing the pages' lesson locks.
    courses?: Courses;
    // Courses in the site's other languages (PRD 99, part C2).
    courseTranslations?: CourseTranslations;
    // Course import from Kajabi and Teachable (PRD 99, part C2); tests
    // give one that does fewer rows in the request.
    courseImports?: CourseImports;
    // Google families copied into the library (PRD 77); tests stub Google.
    googleFonts?: GoogleFonts;
    // The newsletter (PRD 100); the server's sends from its ticker.
    newsletter?: Newsletter;
    // Automations for people (PRD 123, part A); the server ticks them.
    automationFlows?: AutomationFlows;
    // Support chat (PRD 140); the server's emails unread replies.
    support?: Support;
    // The short domain and links read from other tools (PRD 148, part C);
    // tests give ones with a fake host, probe and fetch.
    shortDomain?: ShortDomainService;
    linkSwitch?: LinkSwitch;
    // Short links (PRD 148); the server ticks swaps and health checks.
    links?: Links;
    // QR codes in the site's brand (PRD 148); tests give their own.
    qrCodes?: QrCodes;
    // Posts in the site's other languages (PRD 100, part C2), shared with
    // the sitemap and search.
    postTranslations?: PostTranslations;
    // Hooks and guards from apps/server/src/app (PRD 105).
    appEvents?: AppEvents;
    // Meta's pixel and Conversions API events (PRD 103); its Purchase
    // listener is on billing, so the app and the server share one.
    meta?: MetaEventsService;
    // Product feeds (PRD 103); the server builds them on a schedule.
    feeds?: Feeds;
    // Ad spend and return on ad spend (PRD 103, part B); the app's records
    // its Meta visits, and the server imports spend daily.
    ads?: Ads;
    // Free reads and "Free with your email" (PRD 94, part B); shared with
    // the page renderer, which counts a metered page's render.
    readers?: Readers;
    // Admin → Design (PRD 107): the design manifest and the site's pages.
    design?: Design;
    // Explore's design tasks (PRD 109); tests give one with their own storage.
    designTasks?: DesignTasks;
    // Notes on components (PRD 111), sent to the agent as design tasks.
    annotations?: Annotations;
    // Video analytics (PRD 132); tests give one with their own clock.
    videos?: Videos;
    profiles?: Profiles;
    // Ship's change sets, review boards and Publish (PRD 112).
    ship?: Ship;
    // The community (PRD 102); tests give one with their own link previews.
    community?: Community;
    memberComments?: CommentsService;
    communityEvents?: CommunityEventsService;
    // Events for anyone (PRD 147); tests give one with their own sender.
    publicEvents?: Events;
    communityPush?: CommunityPush;
    realtime?: Realtime;
    messages?: Messages;
    notifications?: Notifications;
    // MCP analytics (PRD 113); tests give a fake PostHog client.
    mcpAnalytics?: McpAnalytics;
    // The status page (PRD 72); the server's ticker runs its checks.
    status?: StatusService;
    // Public roadmap & MRR-weighted feature voting board (PRD 167).
    roadmap?: RoadmapService;
    // The changelog's newest date and the Social proof counts (PRD 95,
    // part B), as the pages read them, for an overlay opened by link.
    siteFacts?: SiteFacts;
    // Hears of caches in here to clear with the rendered pages after a
    // change to the site (the overlays visitors are shown).
    onSiteChange?: (clear: () => void) => void;
    // Periodic server background task scheduler, for live health inspection (PRD 163).
    scheduler?: Pick<TaskScheduler, "snapshot">;
    // Runtime feature flags & gradual rollouts (PRD 166).
    flags?: Flags;
    // Organisation-scoped API keys and self-serve org webhooks (PRD 164).
    orgWebhooks?: OrgWebhooks;
    orgApiKeys?: OrgApiKeys;
  } = {},
) {
  const gate =
    givenGate ??
    siteGate({
      status: siteStatus,
      auth,
      address: pages.address,
      secure: env.NODE_ENV === "production",
    });
  // The public forms' one budget per address (an IPv6 /64 as one): the
  // audience's and a paywall's "Free with your email".
  const formBudget = publicForms();
  // The newsletter (PRD 100).
  const newsletter: Newsletter =
    givenNewsletter ??
    createNewsletter(db, env, {
      logger,
      audience,
      audit,
    });
  // The newsletters it recommends (PRD 100, part C2).
  const recommendations = createRecommendations(db);
  // Campaigns (PRD 145, part C): newsletter posts to a segment of people.
  const campaigns = createCampaigns(db, { posts: newsletter.posts });
  // Community email (PRD 102, part A2) goes by the newsletter's sending.
  const mailReady = async () =>
    !!newsletter.provider.transport && !(await newsletter.sending.block());
  // Organisation-scoped API keys & self-serve org webhooks (PRD 164).
  const orgWebhooks = givenOrgWebhooks ?? createOrgWebhooks(db, { logger });
  const orgApiKeys =
    givenOrgApiKeys ??
    createOrgApiKeys(db, {
      production: env.NODE_ENV === "production",
      logger,
      onEvent: (organizationId, event, data) => {
        void orgWebhooks.dispatch(organizationId, event, data);
      },
    });
  // Chat spaces (PRD 118, part B) go live on the real-time channel.
  community.connect({ mailReady, realtime });
  // An event's live room (PRD 118, part C), on the same channel.
  const eventRoom = createEventRoom(db, {
    community,
    events: communityEvents,
    realtime,
  });
  // Events for anyone (PRD 147): /events, free registration and its
  // emails (the server's ticker sends the reminders).
  const publicEvents =
    givenPublicEvents ??
    createPublicEvents(db, env, {
      subscribe: (input) => audience.subscribe(input),
      logger,
      // Paid tickets (part B) on the store's Stripe checkout.
      gateway: () => billing.storeGateway,
      siteTitle: () =>
        siteSettings.current().then((saved) => saved.name || env.APP_NAME),
      community,
      // Messages to an event's attendees (part C2) go as the newsletter does.
      newsletter: {
        transport: () => newsletter.provider.transport,
        block: () => newsletter.sending.block(),
      },
    });

  // Automations for people (PRD 123, part A) send through it too.
  const automationFlows =
    givenAutomationFlows ??
    createAutomationFlows(db, env, {
      transport: () => newsletter.provider.transport,
      block: () => newsletter.sending.block(),
      // An abandoned checkout's code (PRD 151) is a store discount.
      storeGateway: () => billing.storeGateway,
      logger,
    });
  // Jobs automations and schedules leave for the site's agent (PRD 152):
  // the database only, so the tick in src/index.ts has its own.
  const agentJobs = createAgentJobs(db);
  // Bookings (PRD 153): the routes' own, and the agent tools' (part B).
  const siteBookings = createSiteBookings(db, env, {
    gateway: () => billing.storeGateway,
    siteTitle: () =>
      siteSettings.current().then((saved) => saved.name || env.APP_NAME),
    logger: createLogger(env),
    // The host on a type's page (PRD 156, part D).
    profiles,
  });
  // Support chat (PRD 140), live on the same channel, with its files
  // (part B2) in media storage and team replies pushed.
  const supportFiles =
    givenSupport?.files ??
    createSupportFiles(db, {
      ...storageFromEnv(env),
      logger,
    });
  // Support from Admin → Live (PRD 141, part B): the team's presence for
  // the bubble, and hellos waiting for a visitor's tab.
  const team = createTeamPresence();
  const hellos = createHellos();
  // Support chat (PRD 140), live on the same channel.
  const support =
    givenSupport ??
    createSupport(db, {
      files: supportFiles,
      push: communityPush.send,
      realtime,
      sendEmail: createEmailSender(env),
      emailReady: emailConfigured(env),
      origin: env.APP_ORIGIN,
      teamName: () =>
        siteSettings.current().then((saved) => saved.name || env.APP_NAME),
      logger,
      teamHere: team.here,
    });
  const supportCookies = {
    secret: env.BETTER_AUTH_SECRET,
    secure: env.NODE_ENV === "production",
  };
  // Your agent answers support (PRD 142), through the tools below.
  const supportAgent = createSupportAgent(db, { realtime, answers });
  // Saved segments of people (part B), which sends and automations check.
  const peopleSegments = createPeopleSegments(db, {
    options: () => automationFlows.options(),
  });
  // Comment emails go the same way (PRD 101, part B).
  memberComments.connect({ mailReady });
  // Every published address, read fresh for each agent draft (PRD 59).
  const addressSources = [
    pagesSource(publishedPages(pages, 0)),
    toolsSource(),
    answersSource(answers),
    ...storeSources(store),
    glossarySource(glossary),
    ...courseSources(courses),
    ...newsletterSources(newsletter.posts, postTranslations),
    ...eventSources(publicEvents),
    ...seoSources,
  ];
  const siteAddresses = async (): Promise<Set<string>> =>
    new Set([...(await pathsOf(addressSources)), "/sign-up", "/sign-in"]);
  // The pre-send check finds links that go nowhere against the same
  // addresses an agent's draft is checked against.
  newsletter.readsAddresses(siteAddresses);
  const siteRedirects =
    givenRedirects ??
    createSiteRedirects(db, {
      pagePaths: () => pathsOf(addressSources),
      fallback: redirects,
    });
  const siteSearch =
    givenSearch ??
    createSiteSearch({
      sources: addressSources,
      languages: () => siteSettings.current().then((saved) => saved.languages),
    });
  // A link inside the app to an old address follows the redirect an admin
  // added first, then a renamed page's.
  const follow = (path: string) =>
    siteRedirects.resolve(path).then((moved) => moved?.location ?? null);
  // Country targeting (PRD 61): the header named in Site settings.
  const countryHeader = () =>
    siteSettings.current().then((saved) => saved.countryHeader);
  const translations = createPageTranslations(db, {
    languages: () => siteSettings.current(),
    components,
  });
  // Pages saved to start new pages from (PRD 80, part H).
  const pageTemplates = createPageTemplates(db);
  // Every publish, kept (PRD 81), and compared (PRD 110).
  const pageVersions = createPageVersions(db, pages, { media });
  // Links to a page's draft (PRD 81) or to two sides of it (PRD 110).
  const previewLinks = createPreviewLinks(db);
  // Copy edits agents propose, reviewed in the editor (PRD 58).
  const pageEdits = createPageEdits(db, pages, {
    onPropose: (edit) => alertPageEdit(alerts, edit),
  });
  // Overlays (PRD 79, 88), for the admin and agents alike.
  const overlays = createOverlays(db, {
    pages,
    forms,
    settings: siteSettings,
    experiments,
    destinations,
    siteFacts,
  });
  onSiteChange?.(overlays.forget);
  // What to test next (PRD 65): one service for the admin route and the
  // agent tool, so both return the same list.
  const opportunities = createOpportunities(db);
  // Cookie consent (PRD 80, part D): with opt-in on, no API route sees or
  // hands out a visitor id until the visitor says yes.
  const consent = consentGate({
    consent: () => siteSettings.current().then((saved) => saved.consent),
    countryHeader,
  });
  const tracking = consent.middleware();
  // Members-only content (PRD 94): who a visitor is to a lock, and the
  // paywalls, for the page answers and the admin alike.
  // Belonging in the community (PRD 102, part C): the directory, levels
  // and points.
  const communityBelonging = createCommunityBelonging(db, {
    community,
    profiles,
  });
  const viewers = createViewers(db, auth, {
    courses: (user) => courses.grantsOf(user),
    // When each course's clock started for them (PRD 99, part B1), for
    // lessons that open on a timer.
    clocks: (userId) => courses.clocksOf(userId),
    // What they bought from the store (PRD 94, part C), for "Bought a
    // product" locks and pages they unlocked.
    products: (user) => ownedProducts(db, user),
    subscriber: (c, user) => readers.subscriber(c, user),
    level: (userId) => levelOfUser(db, userId),
  });
  // A quiz passed completes the lessons it's set to complete (part B1).
  forms.onQuizScored(async (scored) => {
    if (scored.passed) await courses.quizPassed(scored.formId, scored.userId);
  });
  // A lesson's quiz opens with the lesson: its questions can't be read or
  // taken before then (admins excepted).
  forms.gateQuizzes((formId, userId) => courses.quizOpenTo(formId, userId));
  const paywalls = createPaywalls(db, {
    pages,
    viewers,
    billing,
    readers,
    // "Unlock this page" is priced in the store's currency (PRD 94, part C).
    storeCurrency: () => store.settings().then((saved) => saved.currency),
  });
  // Podcasts (PRD 122, part A): episodes are newsletter posts; a member's
  // private feed is signed like the calendar feed and reads their plan on
  // every fetch.
  const podcast = createPodcast(db, {
    posts: newsletter.posts,
    media,
    viewers,
    origin: env.APP_ORIGIN,
    siteName: () =>
      siteSettings.current().then((saved) => saved.name || env.APP_NAME),
    secret: env.BETTER_AUTH_SECRET,
  });
  // The store's cart and checkout (PRD 93, part B), on billing's Stripe.
  const cart = createCart(db, {
    settings: () => store.settings(),
    checkout: () => checkoutOn(billing, env),
  });
  const checkout = createCheckout(db, {
    cart,
    settings: () => store.settings(),
    gateway: billing.storeGateway,
    // A bundle that starts a plan's subscription (part D2).
    storeSubscription: billing.storeSubscription,
    publishableKey: env.STRIPE_PUBLISHABLE_KEY,
    missing: missingStoreCheckoutSettings(env),
    appOrigin: env.APP_ORIGIN,
    siteName: () =>
      siteSettings.current().then((saved) => saved.name || env.APP_NAME),
    logger: createLogger(env),
    secret: env.BETTER_AUTH_SECRET,
  });
  // Running the orders (PRD 93, part C): Admin → Store → Orders, the
  // buyer's Account → Orders and downloads. Refunds go to Stripe; its
  // webhook marks the order refunded.
  // Back in stock (PRD 95, part C): a product's save sends its emails.
  const stockAlerts = createStockAlerts(db, {
    products: store,
    appOrigin: env.APP_ORIGIN,
    sendEmail: createEmailSender(env),
    emailReady: emailConfigured(env),
    logger: createLogger(env),
  });
  // Abandoned checkouts won back (PRD 151): their resume links, and the
  // Orders page's Recovered numbers.
  const recovery = createRecovery(db, {
    secret: env.BETTER_AUTH_SECRET,
    origin: env.APP_ORIGIN,
    gateway: () => billing.storeGateway ?? null,
  });
  // Event reports (PRD 147, part C3): the Report tab, Analytics → Events
  // and the agents' event tools.
  const eventReports = createEventReports(db);
  const storeOrders = createOrderAdmin(db, {
    gateway: billing.storeGateway,
    recovery,
    appOrigin: env.APP_ORIGIN,
    secret: env.BETTER_AUTH_SECRET,
    stripeLive: env.STRIPE_SECRET_KEY?.startsWith("sk_live_") ?? false,
    sendEmail: createEmailSender(env),
    emailReady: emailConfigured(env),
    emailSetup: emailSetupHint(env),
    logger: createLogger(env),
    media,
    onFulfilled: appEvents.orderFulfilled,
    onCancelled: appEvents.orderCancelled,
  });
  // Members' home (PRD 101): each member's own page, read from the parts
  // that own each thing.
  const membersHome = createMembersHome(db, {
    courses,
    orders: storeOrders,
    store,
    billing,
    posts: newsletter.posts,
    audience,
    settings: siteSettings,
    paywalls,
    origin: env.APP_ORIGIN,
    secret: env.BETTER_AUTH_SECRET,
    communityPath: () => community.settings().then((saved) => saved.path),
  });
  // Verified reviews (PRD 129): who may review is read from the store, the
  // courses and the community each time.
  const reviews = createReviews(db, {
    community: communityStanding(db, community),
    communityPath: () => community.settings().then((saved) => saved.path),
  });
  // License keys (PRD 150): its routes and agents' tools, raising its
  // events (part B) through the app's events.
  const licenses = createLicenses(db, { events: appEvents });
  // Term of the day and the embed card (PRD 96, part B) read the site's
  // name, time zone and language.
  const glossaryEmbedSite = async () => {
    const [saved, identity] = await Promise.all([
      siteSettings.current(),
      site.identity(),
    ]);
    return {
      name: identity.name,
      timeZone: saved.timeZone,
      language: saved.defaultLanguage,
    };
  };
  // What the public docs cover and which have fallen behind (PRD 117),
  // against the registries the code has: the agent tools' among them.
  const docsCoverage =
    publicDocs && openApi
      ? createDocsCoverage({
          docs: publicDocs,
          openApi,
          environment: environmentSchema,
          tools: () => agentTools.registry.all,
          manifest: () => design.manifest(),
        })
      : undefined;
  // Admin → Analytics' numbers; Revenue says when Stripe's keys aren't set.
  const metrics = createMetrics(db, undefined, () => billing.enabled);
  const admin = createAdmin(db);
  // Emails on the canvas (PRD 146, part C): account mail's drafts, and
  // every email's history, comments and share links, by its key.
  const emailVersions = createEmailVersions(db);
  const emailAccounts = createAccountDesigns(
    db,
    env,
    createEmailTemplates(db, env),
    emailVersions,
  );
  const emailDesigns = createEmailDesigns({
    newsletter,
    library: createEmailLibrary({ db, siteName: env.APP_NAME, newsletter }),
    flows: automationFlows,
    accounts: emailAccounts,
    versions: emailVersions,
    send: createEmailSender(env),
  });
  const agentTools = createAgentTools(
    db,
    {
      auth,
      admin,
      affiliates,
      billing,
      experiments,
      opportunities,
      pages,
      translations,
      pageEdits,
      pageRules,
      handbook,
      answers,
      glossary,
      components,
      media,
      forms,
      automations,
      automationFlows,
      peopleSegments,
      siteAddresses,
      siteStatus,
      origin: env.APP_ORIGIN,
      overlays,
      paywalls,
      courses,
      courseTranslations,
      courseImports,
      newsletter,
      postTranslations,
      community,
      memberComments,
      communityEvents,
      eventReports,
      eventDesigns: publicEvents.designs,
      communityBelonging,
      messages,
      appEvents,
      feeds,
      meta,
      links,
      qrCodes,
      licenses,
      ads,
      revenue: metrics.revenue,
      store,
      storeOrders,
      design,
      mcpAnalytics,
      designTasks,
      annotations,
      siteStyles,
      status,
      ship,
      docsCoverage,
      support,
      supportAgent,
      publicDocs,
      emailDesigns,
      agentJobs,
      bookings: siteBookings,
    },
    {
      logger,
      mcpUrl: env.MCP_URL,
      analytics: mcpAnalytics,
      onWrite: (call) => {
        // An agent's page or test write changes where components
        // show (PRD 78): the list counts again.
        components.forgetUsage();
        return auditAgentToolWrites(audit)(call);
      },
      onProposal: (proposal) => alertProposal(alerts, proposal),
    },
  );
  // An affiliate's link's visit, kept with the short links once /r/ has
  // answered (PRD 148 part C2).
  const affiliateVisits = affiliateLinkVisits(auth, links, {
    origin: env.APP_ORIGIN,
    secret: env.BETTER_AUTH_SECRET,
    secure: env.NODE_ENV === "production",
    tracking,
    countryHeader,
  });
  return new OpenAPIHono<AppEnv>()
    .use("/api/*", tracking)
    .route("/api", consentRoutes(consent, env.NODE_ENV === "production"))
    .route("/api/auth", authRoutes(auth))
    .route("/api", accountRoutes(auth))
    .route("/api", dataExportRoutes(auth, dataExports))
    .route("/api", demoRoutes(db, env))
    .route("/api", authMethodsRoutes(env))
    .route("/api", billingRoutes(auth, billing))
    .route("/api", giftRoutes(auth, billing.gifts))
    .route("/api", ssoRoutes(auth, createSso(db, auth)))
    .route(
      "/api",
      organizationRoutes(
        auth,
        createOrganizationLogos(db, auth, {
          ...storageFromEnv(env),
          secret: env.BETTER_AUTH_SECRET,
          logger,
        }),
      ),
    )
    .route("/api", affiliateRoutes(auth, affiliates, env))
    .use("/r/*", affiliateVisits)
    .route("/", shortLinkRoutes(affiliates, env))
    .route(
      "/",
      goRoutes(auth, links, {
        origin: env.APP_ORIGIN,
        secret: env.BETTER_AUTH_SECRET,
        secure: env.NODE_ENV === "production",
        tracking,
        countryHeader,
        siteName: () => site.identity().then((identity) => identity.name),
        shortHost: shortDomain.live,
      }),
    )
    .route(
      "/api",
      linkAdminRoutes(auth, links, qrCodes, {
        bulk: createLinkBulk(db, links),
        domain: shortDomain,
        switcher: linkSwitch,
      }),
    )
    .route("/api", adminRoutes(auth, admin))
    .route(
      "/api",
      adminSearchRoutes(
        auth,
        createAdminSearch(
          db,
          {
            admin,
            store,
            orders: storeOrders,
            community,
          },
          { logger },
        ),
        community,
      ),
    )
    .route("/api", auditRoutes(auth, audit))
    .route("/api", workspaceAuditRoutes(auth, audit, billing))
    .route("/api", orgApiRoutes(db, auth, billing, orgApiKeys, orgWebhooks))
    .route("/api", setupRoutes(auth, createSetup(db, env)))
    .route("/api", alertRoutes(auth, alerts))
    .route("/api", statusRoutes(auth, status))
    .route("/api", roadmapRoutes(auth, roadmap))
    .route(
      "/api",
      automationFlowRoutes(auth, automationFlows, emailHistory(emailVersions)),
    )
    .route("/api", peopleSegmentRoutes(auth, peopleSegments))
    .route("/api", automationRoutes(auth, automations))
    .route("/api", webhookRoutes(auth, webhooks))
    .route("/api", hookRoutes(auth, appEvents, scheduler))
    .route("/", mediaRoutes(auth, media))
    .route(
      "/api",
      pageRuleRoutes(
        auth,
        pageRules,
        env,
        undefined,
        countryHeader,
        access,
        async (c, slug, content) =>
          expandLive(await paywalls.seal(c, { slug }, content), components),
      ),
    )
    .route(
      "/api",
      pageRoutes(auth, pages, site, follow, {
        // The template's answers library and glossary install with its
        // pages, the glossary after the answers it links to, then the
        // sample course (whose teacher is one of its authors), in one
        // transaction: a failure leaves none of them there. Then its sample
        // products, on a store with nothing in it yet (PRD 98). They're
        // extras: a failure there is logged, and the install, its pages
        // already in, still succeeds and is recorded.
        onTemplateInstall: async (actorId) => {
          await db.transaction(async (tx) => {
            const within = tx as unknown as Database;
            await createAnswers(within).installTemplate(actorId);
            await createGlossary(within).installTemplate(actorId);
            await installSampleCourse(tx, { actorId });
            // The forms the showcases use (PRD 106), beside their pages,
            // in the audit log as the admin who installed them.
            await installShowcaseFormsFor(tx, actorId);
          });
          glossary.forget();
          courses.lessons.forget();
          await store.installSamples(actorId).catch((error: unknown) => {
            logger.warn({ err: error }, "Adding the sample products failed");
          });
          // The sample community, events and polls and the first newsletter
          // issue, extras like the products, so /community and the
          // newsletter aren't empty on a fresh install.
          await installTemplateCommunity(db, actorId).catch(
            (error: unknown) => {
              logger.warn(
                { err: error },
                "Adding the sample community and newsletter failed",
              );
            },
          );
        },
        heldTemplatePages: () => showcasePagesHeld(db),
        media: (site) => media.siteManifest(site),
        access,
        templates: pageTemplates,
        forms,
        components,
        siteGate: gate,
        store: storePages(store, auth),
        course: coursePages(
          courses,
          auth,
          {
            translations: courseTranslations,
            languages: () => siteSettings.current(),
          },
          // Its price fields (PRD 156, part C1).
          (courseId) => store.publicCourseSale(courseId),
        ),
        // A product's and a course's page with a Reviews block carry their
        // verified reviews (PRD 129), for the rating in their structured
        // data.
        reviews: reviewedPages(reviews, auth),
        newsletter: translatedNewsletterPages(
          newsletterPages(newsletter.posts, auth, (c, access) =>
            paywalls.lockCheck(c, access),
          ),
          {
            translations: postTranslations,
            languages: () => siteSettings.current(),
          },
        ),
        members: membersHomePages(siteSettings, () => membersHomeReady(db)),
        profile: memberProfilePage,
        community: communityPages(community),
        events: eventPages(publicEvents, auth),
        bookings: bookingPages(siteBookings, pages, auth),
        answers: answerPages(answers, pages, {
          reader: (c) => ({
            viewer: (needs) => viewers.of(c, needs),
            meter: (id) => readers.meter(c, answerTarget(id), { use: true }),
            paywall: (id, rule) => paywalls.paywallFor(id, rule),
          }),
        }),
        glossary: glossaryPages(glossary, pages),
        unlockSlug: (path) =>
          designPageSlugFor(path, {
            store: store.designs,
            events: publicEvents.designs,
            courses: courses.designs,
            languages: () =>
              siteSettings.current().then((saved) => saved.languages),
          }),
        viewer: (c, needs) => viewers.of(c, needs),
        meter: (c, target) => readers.meter(c, target, { use: true }),
        reader: (c) => readers.holds(c),
        // The glossary terms the page, its tests' variants and its
        // audiences' content mention (PRD 96).
        terms: async (shown, language) =>
          glossary.termsFor(
            {
              pages: [
                shown.page.content,
                ...(shown.experiments?.length || shown.personalised
                  ? await pages.alternateContents(
                      shown.page.slug,
                      shown.experiments ?? [],
                    )
                  : []),
              ],
              // A newsletter post's, answer's or glossary term's words:
              // the part this visitor gets.
              markdown: [
                ...(shown.newsletter?.kind === "post"
                  ? [
                      shown.newsletter.post.body,
                      shown.newsletter.post.paidBody ?? "",
                    ]
                  : []),
                ...(shown.answer?.answer.body
                  ? [shown.answer.answer.body]
                  : []),
                ...(shown.term?.term.body ? [shown.term.term.body] : []),
              ],
            },
            // A translation links the terms translated into its language
            // (part B).
            language,
          ),
      }),
    )
    .route("/api", storeRoutes(auth, store, pages, { stockAlerts, reviews }))
    .route("/api", orderRoutes(auth, storeOrders))
    .route(
      "/api",
      invoiceRoutes(
        auth,
        createInvoices(db, {
          siteName: () =>
            siteSettings.current().then((saved) => saved.name || env.APP_NAME),
        }),
        { origin: env.APP_ORIGIN, secret: env.BETTER_AUTH_SECRET },
      ),
    )
    .route("/api", licenseRoutes(auth, licenses))
    .route("/api", bookingRoutes(auth, siteBookings))
    .route("/api", siteExportRoutes(auth, createSiteExport(db)))
    .route("/api", membersRoutes(auth, membersHome, viewers, siteSettings))
    .route("/api", memberProfileRoutes(auth, profiles))
    .route(
      "/api",
      courseRoutes(
        auth,
        courses,
        pages,
        viewers,
        env.BETTER_AUTH_SECRET,
        {
          origin: env.APP_ORIGIN,
          name: () => site.identity().then((identity) => identity.name),
        },
        (courseId) => store.publicCourseSale(courseId),
      ),
    )
    .route("/api", courseTranslationRoutes(auth, courseTranslations))
    .route("/api", courseImportRoutes(auth, courseImports))
    .route(
      "/api",
      checkoutRoutes(auth, cart, checkout, {
        secret: env.BETTER_AUTH_SECRET,
        secure: env.NODE_ENV === "production",
        countryHeader,
        events,
      }),
    )
    .route(
      "/api",
      recoveryRoutes(auth, recovery, checkout, {
        secret: env.BETTER_AUTH_SECRET,
        secure: env.NODE_ENV === "production",
      }),
    )
    .route(
      "/api",
      newsletterImportRoutes(
        auth,
        createNewsletterImports(db, { audience, claims: billing.claims }),
      ),
    )
    .route(
      "/api",
      newsletterRoutes(auth, newsletter, {
        pages,
        audience,
        env,
        logger,
        history: emailHistory(emailVersions),
        paywallFor: (access) =>
          paywalls.paywallFor(access.paywall, access.rule),
      }),
    )
    .route("/api", campaignRoutes(auth, campaigns))
    .route(
      "/api",
      newsletterReachRoutes(auth, {
        translations: postTranslations,
        recommendations,
        posts: newsletter.posts,
        languages: () => siteSettings.current(),
      }),
    )
    .route(
      "/api",
      communityRoutes(auth, community, {
        audit,
        media,
        pages,
        secret: env.BETTER_AUTH_SECRET,
      }),
    )
    .route(
      "/api",
      communityEventRoutes(auth, community, communityEvents, (ids, options) =>
        publicEvents.tickets.eventCancelled(ids, options),
      ),
    )
    .route("/api", eventRoutes(auth, publicEvents, pages))
    .route("/api", doorRoutes(auth, publicEvents))
    .route("/api", eventReportRoutes(auth, eventReports))
    .route("/api", eventMessageRoutes(auth, publicEvents))
    .route("/api", eventRoomRoutes(auth, community, eventRoom))
    .route("/api", communityBelongRoutes(auth, community, communityBelonging))
    .route("/api", communityPushRoutes(auth, community, communityPush))
    .route("/api", messageRoutes(auth, community, messages))
    .route("/api", supportRoutes(auth, support, supportCookies, supportAgent))
    .route(
      "/api",
      supportHelloRoutes(auth, db, {
        support,
        hellos,
        team,
        cookies: supportCookies,
      }),
    )
    .route(
      "/api",
      supportAgentRoutes(auth, support, supportAgent, supportCookies),
    )
    .route("/api", supportFileRoutes(auth, supportFiles, supportCookies))
    .route("/api", supportTeamRoutes(auth, support, supportCookies, db))
    .route(
      "/api",
      realtimeRoutes(auth, realtime, {
        guest: supportGuest(support, supportCookies),
      }),
    )
    .route("/api", notificationRoutes(auth, notifications, realtime))
    .route(
      "/",
      newsletterFeedRoutes(newsletter.posts, {
        origin: env.APP_ORIGIN,
        siteName: env.APP_NAME,
      }),
    )
    .route(
      "/",
      podcastFileRoutes(podcast, media, (c, access) =>
        paywalls.lockCheck(c, access),
      ),
    )
    .route("/api", podcastRoutes(auth, podcast))
    .route("/", newsletterTrackingRoutes(newsletter.sending))
    .route(
      "/api",
      feedRoutes(auth, feeds, meta, { proxy: trackingProxyStatus(env) }),
    )
    .route(
      "/api",
      trackingProxyRoutes({
        env,
        auth,
        meta,
        logger,
      }),
    )
    .route("/api", adsRoutes(auth, ads))
    .route("/", feedFileRoutes(feeds))
    .route(
      "/api",
      paywallRoutes(auth, paywalls, pages, readers, { forms: formBudget }),
    )
    .route(
      "/api",
      siteStatusRoutes(auth, siteStatus, gate, {
        rendering: Boolean(env.WEB_TEMPLATE_URL),
      }),
    )
    .route(
      "/api",
      siteStylesRoutes(auth, siteStyles, googleFonts, createStyleUsage(db)),
    )
    .route(
      "/api",
      componentRoutes(auth, components, createComponentPresence(db), {
        forms,
        media,
      }),
    )
    .route("/api", pageTemplateRoutes(auth, pageTemplates))
    .route("/api", pageVersionRoutes(auth, pageVersions))
    .route(
      "/api",
      compareRoutes(
        auth,
        createCompare(db, {
          versions: pageVersions,
          styles: siteStyles,
          media: (site) => media.siteManifest(site),
          terms: (content) => glossary.termsFor({ pages: [content] }),
          expand: (value, drafts) =>
            drafts
              ? expandDrafts(value, components)
              : expandLive(value, components),
          components,
          productStore: (productId) => store.productStore(productId),
        }),
        {
          links: previewLinks,
          seal: (c, side) => paywalls.sealPreview(c, side),
        },
      ),
    )
    .route("/api", pageCommentRoutes(auth, comments, presence))
    .route("/api", commentsRoutes(auth, memberComments))
    .route("/api", reviewsRoutes(auth, reviews, env.BETTER_AUTH_SECRET))
    .route(
      "/api",
      previewRoutes(auth, previewLinks, {
        media: (site) => media.siteManifest(site),
        // A preview shows the components' drafts too (PRD 78).
        seal: async (c, preview) =>
          expandDrafts(await paywalls.sealPreview(c, preview), components),
        terms: (content) => glossary.termsFor({ pages: [content] }),
        // And the draft styles, as the editor's canvas does (PRD 77).
        styles: () => siteStyles.draft(),
      }),
    )
    .route(
      "/api",
      emailDesignRoutes(auth, {
        accounts: emailAccounts,
        designs: emailDesigns,
        versions: emailVersions,
        comments,
        links: createEmailPreviewLinks(db, emailDesigns),
        env,
      }),
    )
    .route("/api", scheduleRoutes(auth, pageSchedules))
    .route("/api", overlayRoutes(auth, overlays, { countryHeader, components }))
    .route("/api", translationRoutes(auth, translations))
    .route("/api", pageEditRoutes(auth, pageEdits))
    .route(
      "/api",
      siteSettingsRoutes(auth, siteSettings, site, pages, [
        pages,
        answers,
        glossary,
      ]),
    )
    .route("/api", redirectRoutes(auth, siteRedirects))
    .route("/api", siteFilesRoutes(auth, siteSettings, siteFiles))
    .route("/api", siteSearchRoutes(siteSearch))
    .route(
      "/api",
      answerRoutes(auth, answers, {
        terms: (markdown, language) =>
          glossary.termsFor({ markdown: [markdown] }, language),
        // Locks on answers (PRD 94, part B), decided as a page's are.
        reader: (c) => ({
          viewer: (needs) => viewers.of(c, needs),
          meter: (id) => readers.meter(c, answerTarget(id), { use: true }),
          paywall: (id, rule) => paywalls.paywallFor(id, rule),
        }),
        personal: async (c) =>
          readers.holds(c) || (await requestSession(c, auth)) !== null,
      }),
    )
    .route(
      "/api",
      glossaryImportRoutes(auth, createGlossaryImports(db, glossary)),
    )
    .route("/api", glossaryTranslationRoutes(auth, glossary.translations))
    .route(
      "/api",
      glossaryEmbedRoutes(glossary, {
        origin: env.APP_ORIGIN,
        site: glossaryEmbedSite,
      }),
    )
    .route("/api", glossaryRoutes(auth, glossary))
    .route(
      "/",
      answersFeedRoutes(answers, {
        origin: env.APP_ORIGIN,
        siteName: env.APP_NAME,
      }),
    )
    .route(
      "/api",
      experimentRoutes(
        auth,
        experiments,
        env,
        undefined,
        countryHeader,
        opportunities,
        async (c, experimentId, content) =>
          expandLive(
            await paywalls.sealVariant(c, experimentId, content),
            components,
          ),
      ),
    )
    .route(
      "/api",
      analyticsRoutes(
        auth,
        events,
        metrics,
        env,
        attribution,
        createSpeed(db, { logger }),
        {
          countryHeader,
          chat: createLiveChat(db, { hellos, secret: supportCookies.secret }),
        },
      ),
    )
    .route("/api", audienceRoutes(auth, audience, formBudget))
    .route("/api", formRoutes(auth, forms, { countryHeader }))
    .route("/api", formDestinationRoutes(auth, destinations))
    .route("/api", designRoutes(auth, design))
    .route(
      "/api",
      docsCoverage
        ? docsAdminRoutes(auth, docsCoverage)
        : new OpenAPIHono<AppEnv>(),
    )
    .route("/api", mcpAnalyticsRoutes(auth, mcpAnalytics))
    .route("/api", designTaskRoutes(auth, designTasks))
    .route("/api", annotationRoutes(auth, annotations))
    .route("/api", videoRoutes(auth, videos, env))
    .route("/api", shipRoutes(auth, ship))
    .route("/api", agentJobRoutes(auth, agentJobs))
    .route("/api", agentToolRoutes(auth, agentTools, env))
    .route("/api", flagRoutes(auth, flags, db))
    .route("/", healthRoutes(db));
}
