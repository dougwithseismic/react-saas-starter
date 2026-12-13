import { accountRoutes } from "../modules/account/routes.js";
import { adminRoutes } from "../modules/admin/routes.js";
import { adminSearchRoutes } from "../modules/admin-search/routes.js";
import { createAdminSearch } from "../modules/admin-search/service.js";
import {
  affiliateRoutes,
  shortLinkRoutes,
} from "../modules/affiliates/routes.js";
import { alertRoutes } from "../modules/alerts/routes.js";
import { auditRoutes } from "../modules/audit/routes.js";
import { workspaceAuditRoutes } from "../modules/audit/workspace.js";
import { authMethodsRoutes } from "../modules/auth/methods.js";
import { authRoutes } from "../modules/auth/routes.js";
import { automationFlowRoutes } from "../modules/automations/flow-routes.js";
import { automationRoutes } from "../modules/automations/routes.js";
import { peopleSegmentRoutes } from "../modules/automations/segment-routes.js";
import { giftRoutes } from "../modules/billing/gift-routes.js";
import { billingRoutes } from "../modules/billing/routes.js";
import { consentRoutes } from "../modules/consent/routes.js";
import { dataExportRoutes } from "../modules/data-export/routes.js";
import { demoRoutes } from "../modules/demo/routes.js";
import { emailHistory } from "../modules/email/versions.js";
import { flagRoutes } from "../modules/flags/routes.js";
import { customerHealthRoutes } from "../modules/health/routes.js";
import { hookRoutes } from "../modules/hooks/routes.js";
import { createLinkBulk } from "../modules/links/bulk.js";
import { goRoutes, linkAdminRoutes } from "../modules/links/routes.js";
import { storageFromEnv } from "../modules/media/storage.js";
import { notificationRoutes } from "../modules/notifications/routes.js";
import { orgApiRoutes } from "../modules/org-api/routes.js";
import { createOrganizationLogos } from "../modules/organizations/logo.js";
import { organizationRoutes } from "../modules/organizations/routes.js";
import { realtimeRoutes } from "../modules/realtime/routes.js";
import { roadmapRoutes } from "../modules/roadmap/routes.js";
import { setupRoutes } from "../modules/setup/routes.js";
import { createSetup } from "../modules/setup/service.js";
import { ssoRoutes } from "../modules/sso/routes.js";
import { createSso } from "../modules/sso/service.js";
import { statusRoutes } from "../modules/status/routes.js";
import { supportGuest } from "../modules/support/routes.js";
import { webhookRoutes } from "../modules/webhooks/routes.js";
import type { ResolvedApiContext } from "./services.js";
import type { RouteRegistrar } from "./types.js";

/**
 * Core platform routes: auth, account, billing, SSO, organisations, affiliates,
 * short links, admin, audit, org API keys/webhooks, flags, roadmap, notifications,
 * realtime, automations, alerts, status, and developer hooks.
 */
export const mountCoreRoutes: RouteRegistrar<ResolvedApiContext> = (
  app,
  ctx,
) => {
  const {
    db,
    auth,
    env,
    logger,
    billing,
    affiliates,
    site,
    admin,
    store,
    storeOrders,
    community,
    audit,
    dataExports,
    consent,
    tracking,
    countryHeader,
    affiliateVisits,
    links,
    qrCodes,
    shortDomain,
    linkSwitch,
    orgApiKeys,
    orgWebhooks,
    alerts,
    status,
    roadmap,
    automationFlows,
    emailVersions,
    peopleSegments,
    automations,
    webhooks,
    appEvents,
    scheduler,
    realtime,
    support,
    supportCookies,
    notifications,
    flags,
    health,
  } = ctx;

  app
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
    .route("/api", adminRoutes(auth, admin, { demoEmail: env.DEMO_EMAIL }))
    .route(
      "/api",
      adminSearchRoutes(
        auth,
        createAdminSearch(
          db,
          { admin, store, orders: storeOrders, community },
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
    .route(
      "/api",
      realtimeRoutes(auth, realtime, {
        guest: supportGuest(support, supportCookies),
      }),
    )
    .route("/api", notificationRoutes(auth, notifications, realtime))
    .route("/api", flagRoutes(auth, flags, db))
    .route("/api", customerHealthRoutes(db, auth, health));
};
