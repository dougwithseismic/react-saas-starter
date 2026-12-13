import { platformModules as defaultPlatformModules } from "@repo/contracts";
import { appTables, type Database, listAppTables } from "@repo/db";
import { type Environment, environmentSchema } from "../config/env.js";
import { createLogger } from "../lib/logger.js";
import { createAdmin } from "../modules/admin/service.js";
import { createAdminApiKeys } from "../modules/admin-api/service.js";
import { adsFromEnv } from "../modules/ads/index.js";
import type { Affiliates } from "../modules/affiliates/service.js";
import { createAgentJobs } from "../modules/agent-jobs/service.js";
import { createAgentTools } from "../modules/agent-tools/service.js";
import { alertPageEdit, alertProposal } from "../modules/alerts/producers.js";
import { createAlerts } from "../modules/alerts/service.js";
import { createAiCrawlerTracker } from "../modules/analytics/ai-crawlers.js";
import { createAttribution } from "../modules/analytics/attribution.js";
import { createMetrics } from "../modules/analytics/metrics.js";
import { createEventStore } from "../modules/analytics/store.js";
import { createAnnotations } from "../modules/annotations/service.js";
import { answersSource } from "../modules/answers/seo.js";
import { createAnswers } from "../modules/answers/service.js";
import { createApiSecurity } from "../modules/api-security/service.js";
import { publicForms } from "../modules/audience/routes.js";
import { createAudience } from "../modules/audience/service.js";
import { auditAgentToolWrites } from "../modules/audit/agent-tools.js";
import { createAudit } from "../modules/audit/service.js";
import type { Auth } from "../modules/auth/auth.js";
import {
  createEmailSender,
  createTemplateEmail,
  emailConfigured,
  emailSetupHint,
} from "../modules/auth/email.js";
import { createAutomationFlows } from "../modules/automations/flows.js";
import { createPeopleSegments } from "../modules/automations/segments.js";
import { createAutomations } from "../modules/automations/service.js";
import { missingStoreCheckoutSettings } from "../modules/billing/config.js";
import type { Billing } from "../modules/billing/service.js";
import { createSiteBookings } from "../modules/bookings/site.js";
import { createComments } from "../modules/comments/service.js";
import { createCommunityBelonging } from "../modules/community/belong.js";
import { createCommunityEvents } from "../modules/community/events.js";
import { levelOfUser } from "../modules/community/points.js";
import {
  createCommunityPush,
  pushKeysFrom,
} from "../modules/community/push.js";
import { createEventRoom } from "../modules/community/room.js";
import { createCommunity } from "../modules/community/service.js";
import {
  expandDrafts,
  withLiveComponents,
} from "../modules/components/live.js";
import { createComponents } from "../modules/components/service.js";
import { consentGate } from "../modules/consent/gate.js";
import { createCourseImports } from "../modules/courses/imports.js";
import { createCourses } from "../modules/courses/service.js";
import { courseSources } from "../modules/courses/sources.js";
import { createCourseTranslations } from "../modules/courses/translations.js";
import { createCredits } from "../modules/credits/service.js";
import { dataExportsFromEnv } from "../modules/data-export/service.js";
import { createDesignManifest } from "../modules/design/manifest.js";
import { createDesign } from "../modules/design/service.js";
import { createDesignTasks } from "../modules/design-tasks/service.js";
import { createDocsCoverage } from "../modules/docs/coverage.js";
import { createAccountDesigns } from "../modules/email/account-designs.js";
import { createEmailDesigns } from "../modules/email/designs.js";
import { createEmailLibrary } from "../modules/email/library.js";
import { createEmailTemplates } from "../modules/email/templates.js";
import { createEmailVersions } from "../modules/email/versions.js";
import { createPublicEvents } from "../modules/events/public.js";
import { createEventReports } from "../modules/events/reports.js";
import { eventSources } from "../modules/events/sources.js";
import { createOpportunities } from "../modules/experiments/opportunities.js";
import type { Experiments } from "../modules/experiments/service.js";
import { feedsFor, metaEventsFromEnv } from "../modules/feeds/index.js";
import { createFlags } from "../modules/flags/service.js";
import { createDestinations } from "../modules/forms/destinations.js";
import { createFormFiles, signFileLinks } from "../modules/forms/files.js";
import { createForms } from "../modules/forms/service.js";
import { glossarySource } from "../modules/glossary/seo.js";
import { createGlossary } from "../modules/glossary/service.js";
import { glossaryLinkSources } from "../modules/glossary/sources.js";
import { createHealth } from "../modules/health/service.js";
import { createAppEvents } from "../modules/hooks/service.js";
import { createLicenses } from "../modules/licenses/service.js";
import { createQrCodes, siteQrBrand } from "../modules/links/codes.js";
import {
  createShortDomain,
  shortDomainAdaptersFromEnv,
} from "../modules/links/domain.js";
import { affiliateLinkVisits } from "../modules/links/routes.js";
import { createLinks } from "../modules/links/service.js";
import { createLinkSwitch } from "../modules/links/switch.js";
import { mcpAnalyticsFromEnv } from "../modules/mcp-analytics/index.js";
import { createMedia } from "../modules/media/service.js";
import { storageFromEnv } from "../modules/media/storage.js";
import { createProfiles } from "../modules/members/profiles.js";
import { createMembersHome } from "../modules/members/service.js";
import { createMessages } from "../modules/messages/service.js";
import { createCampaigns } from "../modules/newsletter/campaigns.js";
import {
  createNewsletter,
  type Newsletter,
} from "../modules/newsletter/index.js";
import { createPodcast } from "../modules/newsletter/podcast.js";
import { createRecommendations } from "../modules/newsletter/recommendations.js";
import { newsletterSources } from "../modules/newsletter/sources.js";
import { createPostTranslations } from "../modules/newsletter/translations.js";
import { createNotifications } from "../modules/notifications/service.js";
import { createOrgApiKeys } from "../modules/org-api/keys.js";
import { createOrgWebhooks } from "../modules/org-api/webhooks.js";
import { createOverlays } from "../modules/overlays/service.js";
import { createPageComments } from "../modules/pages/comments.js";
import { createPageEdits } from "../modules/pages/edits.js";
import { pageAccess } from "../modules/pages/gate.js";
import { createPagePresence } from "../modules/pages/presence.js";
import { createPreviewLinks } from "../modules/pages/preview-links.js";
import { createPageSchedules } from "../modules/pages/schedules.js";
import { createPages } from "../modules/pages/service.js";
import { createPageTemplates } from "../modules/pages/templates.js";
import { createPageTranslations } from "../modules/pages/translations.js";
import { createPageVersions } from "../modules/pages/versions.js";
import { createViewers } from "../modules/paywalls/access.js";
import { createReaders } from "../modules/paywalls/readers.js";
import { createPaywalls } from "../modules/paywalls/service.js";
import { createPageRules } from "../modules/personalisation/service.js";
import { createPlatform } from "../modules/platform/service.js";
import { createRealtime } from "../modules/realtime/hub.js";
import { createReviews } from "../modules/reviews/service.js";
import { communityStanding } from "../modules/reviews/standing.js";
import { createRoadmap } from "../modules/roadmap/service.js";
import { pathsOf, robotsTxt } from "../modules/seo/files.js";
import { createSiteRedirects } from "../modules/seo/redirects.js";
import { createSiteSearch } from "../modules/seo/search.js";
import { createSiteSettings } from "../modules/seo/settings.js";
import { createSiteFiles } from "../modules/seo/site-files.js";
import {
  pagesSource,
  publishedPages,
  publishedRedirects,
  siteInfo,
  toolsSource,
} from "../modules/seo/sources.js";
import { createShip } from "../modules/ship/service.js";
import { siteGate } from "../modules/site-status/gate.js";
import { createSiteStatus } from "../modules/site-status/service.js";
import { createGoogleFonts } from "../modules/site-styles/google-fonts.js";
import { createSiteStyles } from "../modules/site-styles/service.js";
import { createStatus } from "../modules/status/service.js";
import { createCart } from "../modules/store/cart.js";
import { createCheckout } from "../modules/store/checkout.js";
import { createOrderAdmin } from "../modules/store/order-admin.js";
import { ownedProducts } from "../modules/store/owned.js";
import { createStockAlerts } from "../modules/store/promos.js";
import { createRecovery } from "../modules/store/recovery.js";
import { checkoutOn, createStore } from "../modules/store/service.js";
import { storeSources } from "../modules/store/sources.js";
import { createSupportAgent } from "../modules/support/agent.js";
import { createSupportFiles } from "../modules/support/files.js";
import { createHellos, createTeamPresence } from "../modules/support/hello.js";
import {
  createSupport,
  supportSettingsOf,
} from "../modules/support/service.js";
import { createVideos } from "../modules/videos/service.js";
import { createWebhooks } from "../modules/webhooks/service.js";
import type { ApiRoutesOptions } from "./types.js";

/** Resolves all default services and cross-module connections shared across route registrars. */
export function resolveApiContext(
  db: Database,
  auth: Auth,
  env: Environment,
  billing: Billing,
  affiliates: Affiliates,
  experiments: Experiments,
  options: ApiRoutesOptions = {},
) {
  const {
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
    aiCrawlers = createAiCrawlerTracker(db, { logger }),
    audit = createAudit(db),
    dataExports = dataExportsFromEnv(db, env, { billing, audit, logger }),
    site = siteInfo(publishedPages(pages), siteSettings, siteStyles, () =>
      supportSettingsOf(db),
    ),
    answers = createAnswers(db, { languages: () => siteSettings.current() }),
    glossary = createGlossary(db, {
      sources: glossaryLinkSources({ pages: publishedPages(pages, 0) }),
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
    videos = createVideos(db),
    ship = createShip(db, {
      ...storageFromEnv(env),
      pages,
      components,
      styles: siteStyles,
      tasks: designTasks,
    }),
    profiles = createProfiles(db, { media, logger }),
    community = createCommunity(db, {
      profiles,
      membersHomePath: () =>
        siteSettings.current().then((saved) => saved.membersHome.path),
    }),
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
    communityEvents = createCommunityEvents(db, {
      community,
      courses,
      pages,
      origin: env.APP_ORIGIN,
      siteName: env.APP_NAME,
      secret: env.BETTER_AUTH_SECRET,
      timeZone: () => siteSettings.current().then((saved) => saved.timeZone),
    }),
    communityPush = createCommunityPush(db, {
      community,
      keys: pushKeysFrom(env),
    }),
    realtime = createRealtime(db, { url: env.DATABASE_URL, logger }),
    messages = createMessages(db, { community, profiles, realtime }),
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
    health: givenHealth,
    credits: givenCredits,
    adminApiKeys: givenAdminApiKeys,
    apiSecurity: givenApiSecurity,
  } = options;

  const gate =
    givenGate ??
    siteGate({
      status: siteStatus,
      auth,
      address: pages.address,
      secure: env.NODE_ENV === "production",
    });
  const formBudget = publicForms();
  const newsletter: Newsletter =
    givenNewsletter ?? createNewsletter(db, env, { logger, audience, audit });
  const recommendations = createRecommendations(db);
  const campaigns = createCampaigns(db, { posts: newsletter.posts });
  const mailReady = async () =>
    !!newsletter.provider.transport && !(await newsletter.sending.block());
  const orgWebhooks = givenOrgWebhooks ?? createOrgWebhooks(db, { logger });
  const health = givenHealth ?? createHealth(db, { notifications, logger });
  const credits =
    givenCredits ??
    createCredits(db, {
      logger,
      notify: notifications.notify,
      topUpConfigured: () => billing.topUpCheckoutEnabled(),
      startTopUpCheckout: (input) => billing.startCreditTopUpCheckout(input),
    });
  const orgApiKeys =
    givenOrgApiKeys ??
    createOrgApiKeys(db, {
      production: env.NODE_ENV === "production",
      logger,
      onEvent: (organizationId, event, data) => {
        void orgWebhooks.dispatch(organizationId, event, data);
      },
    });
  const adminApiKeys =
    givenAdminApiKeys ??
    createAdminApiKeys(db, {
      production: env.NODE_ENV === "production",
      logger,
    });
  const apiSecurity =
    givenApiSecurity ??
    createApiSecurity(db, {
      logger,
      cacheMs: env.NODE_ENV === "test" ? 0 : 5_000,
      ipHashSalt: env.BETTER_AUTH_SECRET,
    });
  community.connect({ mailReady, realtime });
  const eventRoom = createEventRoom(db, {
    community,
    events: communityEvents,
    realtime,
  });
  const publicEvents =
    givenPublicEvents ??
    createPublicEvents(db, env, {
      subscribe: (input) => audience.subscribe(input),
      logger,
      gateway: () => billing.storeGateway,
      siteTitle: () =>
        siteSettings.current().then((saved) => saved.name || env.APP_NAME),
      community,
      newsletter: {
        transport: () => newsletter.provider.transport,
        block: () => newsletter.sending.block(),
      },
    });
  const automationFlows =
    givenAutomationFlows ??
    createAutomationFlows(db, env, {
      transport: () => newsletter.provider.transport,
      block: () => newsletter.sending.block(),
      storeGateway: () => billing.storeGateway,
      logger,
    });
  const agentJobs = createAgentJobs(db);
  const siteBookings = createSiteBookings(db, env, {
    gateway: () => billing.storeGateway,
    siteTitle: () =>
      siteSettings.current().then((saved) => saved.name || env.APP_NAME),
    logger,
    profiles,
  });
  const supportFiles =
    givenSupport?.files ??
    createSupportFiles(db, { ...storageFromEnv(env), logger });
  const team = createTeamPresence();
  const hellos = createHellos();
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
  const supportAgent = createSupportAgent(db, { realtime, answers });
  const peopleSegments = createPeopleSegments(db, {
    options: () => automationFlows.options(),
  });
  memberComments.connect({ mailReady });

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
  const follow = (path: string) =>
    siteRedirects.resolve(path).then((moved) => moved?.location ?? null);
  const countryHeader = () =>
    siteSettings.current().then((saved) => saved.countryHeader);
  const translations = createPageTranslations(db, {
    languages: () => siteSettings.current(),
    components,
  });
  const pageTemplates = createPageTemplates(db);
  const pageVersions = createPageVersions(db, pages, { media });
  const previewLinks = createPreviewLinks(db);
  const pageEdits = createPageEdits(db, pages, {
    onPropose: (edit) => alertPageEdit(alerts, edit),
  });
  const overlays = createOverlays(db, {
    pages,
    forms,
    settings: siteSettings,
    experiments,
    destinations,
    siteFacts,
  });
  onSiteChange?.(overlays.forget);
  const opportunities = createOpportunities(db);
  const consent = consentGate({
    consent: () => siteSettings.current().then((saved) => saved.consent),
    countryHeader,
  });
  const tracking = consent.middleware();
  const communityBelonging = createCommunityBelonging(db, {
    community,
    profiles,
  });
  const viewers = createViewers(db, auth, {
    courses: (user) => courses.grantsOf(user),
    clocks: (userId) => courses.clocksOf(userId),
    products: (user) => ownedProducts(db, user),
    subscriber: (c, user) => readers.subscriber(c, user),
    level: (userId) => levelOfUser(db, userId),
  });
  forms.onQuizScored(async (scored) => {
    if (scored.passed) await courses.quizPassed(scored.formId, scored.userId);
  });
  forms.gateQuizzes((formId, userId) => courses.quizOpenTo(formId, userId));
  const paywalls = createPaywalls(db, {
    pages,
    viewers,
    billing,
    readers,
    storeCurrency: () => store.settings().then((saved) => saved.currency),
  });
  const podcast = createPodcast(db, {
    posts: newsletter.posts,
    media,
    viewers,
    origin: env.APP_ORIGIN,
    siteName: () =>
      siteSettings.current().then((saved) => saved.name || env.APP_NAME),
    secret: env.BETTER_AUTH_SECRET,
  });
  const cart = createCart(db, {
    settings: () => store.settings(),
    checkout: () => checkoutOn(billing, env),
  });
  const checkout = createCheckout(db, {
    cart,
    settings: () => store.settings(),
    gateway: billing.storeGateway,
    storeSubscription: billing.storeSubscription,
    publishableKey: env.STRIPE_PUBLISHABLE_KEY,
    missing: missingStoreCheckoutSettings(env),
    appOrigin: env.APP_ORIGIN,
    siteName: () =>
      siteSettings.current().then((saved) => saved.name || env.APP_NAME),
    logger,
    secret: env.BETTER_AUTH_SECRET,
    managedPaymentsEnabled: billing.providers.managedPaymentsEnabled,
    hostedCheckout: Boolean(
      billing.providers.activeMorAdapter()?.isConfigured() &&
        billing.storeGateway,
    ),
    provider: billing.providers.activeProvider,
  });
  const stockAlerts = createStockAlerts(db, {
    products: store,
    appOrigin: env.APP_ORIGIN,
    sendEmail: createEmailSender(env),
    emailReady: emailConfigured(env),
    logger,
  });
  const recovery = createRecovery(db, {
    secret: env.BETTER_AUTH_SECRET,
    origin: env.APP_ORIGIN,
    gateway: () => billing.storeGateway ?? null,
  });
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
    logger,
    media,
    onFulfilled: appEvents.orderFulfilled,
    onCancelled: appEvents.orderCancelled,
  });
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
  const reviews = createReviews(db, {
    community: communityStanding(db, community),
    communityPath: () => community.settings().then((saved) => saved.path),
  });
  const licenses = createLicenses(db, { events: appEvents });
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
  const metrics = createMetrics(db, undefined, () => billing.enabled);
  const admin = createAdmin(db);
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
  const activeModules = options.modules ?? defaultPlatformModules;
  const platform =
    options.platform ??
    createPlatform({
      modules: activeModules,
      appTables: () => listAppTables(appTables),
    });
  const agentTools = createAgentTools(
    db,
    {
      auth,
      admin,
      affiliates,
      billing,
      credits,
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
      aiAgents: async (query) =>
        aiCrawlers.report(query, {
          robotsText: robotsTxt(env.APP_ORIGIN, await site.identity()),
        }),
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
      security: apiSecurity,
      modules: activeModules,
      onWrite: (call) => {
        components.forgetUsage();
        return auditAgentToolWrites(audit)(call);
      },
      onProposal: (proposal) => alertProposal(alerts, proposal),
    },
  );
  const affiliateVisits = affiliateLinkVisits(auth, links, {
    origin: env.APP_ORIGIN,
    secret: env.BETTER_AUTH_SECRET,
    secure: env.NODE_ENV === "production",
    tracking,
    countryHeader,
  });

  return {
    db,
    auth,
    env,
    logger,
    billing,
    affiliates,
    experiments,
    siteSettings,
    siteStyles,
    components,
    pages,
    events,
    audit,
    dataExports,
    site,
    answers,
    glossary,
    audience,
    attribution,
    alerts,
    pageRules,
    webhooks,
    forms,
    media,
    destinations,
    automations,
    comments,
    presence,
    siteFiles,
    access,
    pageSchedules,
    siteStatus,
    store,
    courses,
    courseTranslations,
    postTranslations,
    courseImports,
    googleFonts,
    appEvents,
    meta,
    feeds,
    ads,
    readers,
    design,
    designTasks,
    annotations,
    videos,
    ship,
    profiles,
    community,
    memberComments,
    communityEvents,
    communityPush,
    realtime,
    messages,
    notifications,
    mcpAnalytics,
    status,
    roadmap,
    shortDomain,
    linkSwitch,
    links,
    qrCodes,
    scheduler,
    flags,
    gate,
    formBudget,
    newsletter,
    recommendations,
    campaigns,
    orgWebhooks,
    orgApiKeys,
    health,
    credits,
    adminApiKeys,
    apiSecurity,
    eventRoom,
    publicEvents,
    automationFlows,
    agentJobs,
    siteBookings,
    supportFiles,
    team,
    hellos,
    support,
    supportCookies,
    supportAgent,
    peopleSegments,
    siteRedirects,
    siteSearch,
    follow,
    countryHeader,
    translations,
    pageTemplates,
    pageVersions,
    previewLinks,
    pageEdits,
    overlays,
    opportunities,
    consent,
    tracking,
    communityBelonging,
    viewers,
    paywalls,
    podcast,
    cart,
    checkout,
    stockAlerts,
    recovery,
    eventReports,
    storeOrders,
    membersHome,
    reviews,
    licenses,
    glossaryEmbedSite,
    docsCoverage,
    metrics,
    admin,
    emailVersions,
    emailAccounts,
    emailDesigns,
    agentTools,
    affiliateVisits,
    platform,
    aiCrawlers,
  };
}

export type ResolvedApiContext = ReturnType<typeof resolveApiContext>;
