import { bookingRoutes } from "../modules/bookings/routes.js";
import { commentsRoutes } from "../modules/comments/routes.js";
import { communityBelongRoutes } from "../modules/community/belong-routes.js";
import { communityEventRoutes } from "../modules/community/event-routes.js";
import { communityPushRoutes } from "../modules/community/push-routes.js";
import { eventRoomRoutes } from "../modules/community/room-routes.js";
import { communityRoutes } from "../modules/community/routes.js";
import { courseImportRoutes } from "../modules/courses/import-routes.js";
import { courseRoutes } from "../modules/courses/routes.js";
import { courseTranslationRoutes } from "../modules/courses/translation-routes.js";
import { creditsRoutes } from "../modules/credits/routes.js";
import { emailHistory } from "../modules/email/versions.js";
import { doorRoutes } from "../modules/events/door-routes.js";
import { eventMessageRoutes } from "../modules/events/message-routes.js";
import { eventReportRoutes } from "../modules/events/report-routes.js";
import { eventRoutes } from "../modules/events/routes.js";
import { licenseRoutes } from "../modules/licenses/routes.js";
import { memberProfileRoutes } from "../modules/members/profile-routes.js";
import { membersRoutes } from "../modules/members/routes.js";
import { messageRoutes } from "../modules/messages/routes.js";
import { campaignRoutes } from "../modules/newsletter/campaign-routes.js";
import { newsletterImportRoutes } from "../modules/newsletter/import-routes.js";
import { createNewsletterImports } from "../modules/newsletter/imports.js";
import {
  podcastFileRoutes,
  podcastRoutes,
} from "../modules/newsletter/podcast-routes.js";
import { newsletterReachRoutes } from "../modules/newsletter/reach-routes.js";
import {
  newsletterRoutes,
  newsletterTrackingRoutes,
} from "../modules/newsletter/routes.js";
import { newsletterFeedRoutes } from "../modules/newsletter/rss.js";
import { reviewsRoutes } from "../modules/reviews/routes.js";
import { checkoutRoutes } from "../modules/store/checkout-routes.js";
import { invoiceRoutes } from "../modules/store/invoice-routes.js";
import { createInvoices } from "../modules/store/invoices.js";
import { orderRoutes } from "../modules/store/order-routes.js";
import { recoveryRoutes } from "../modules/store/recovery-routes.js";
import { storeRoutes } from "../modules/store/routes.js";
import { supportAgentRoutes } from "../modules/support/agent-routes.js";
import { supportFileRoutes } from "../modules/support/file-routes.js";
import { supportHelloRoutes } from "../modules/support/hello-routes.js";
import { supportRoutes } from "../modules/support/routes.js";
import { supportTeamRoutes } from "../modules/support/team-routes.js";
import type { ResolvedApiContext } from "./services.js";
import type { RouteRegistrar } from "./types.js";

/**
 * Commerce, creator, and community routes: store, orders, checkout, invoices,
 * licenses, bookings, courses, newsletter, podcasts, community, events,
 * messages, support chat, comments, and verified reviews.
 */
export const mountCommerceCommunityRoutes: RouteRegistrar<
  ResolvedApiContext
> = (app, ctx) => {
  const {
    db,
    auth,
    env,
    logger,
    store,
    pages,
    stockAlerts,
    reviews,
    storeOrders,
    siteSettings,
    licenses,
    siteBookings,
    membersHome,
    viewers,
    profiles,
    courses,
    site,
    courseTranslations,
    courseImports,
    cart,
    checkout,
    countryHeader,
    events,
    recovery,
    audience,
    billing,
    credits,
    newsletter,
    emailVersions,
    paywalls,
    campaigns,
    postTranslations,
    recommendations,
    community,
    audit,
    media,
    communityEvents,
    publicEvents,
    eventReports,
    eventRoom,
    communityBelonging,
    communityPush,
    messages,
    support,
    supportCookies,
    supportAgent,
    hellos,
    team,
    supportFiles,
    podcast,
    memberComments,
  } = ctx;

  app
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
    .route("/api", commentsRoutes(auth, memberComments))
    .route("/api", reviewsRoutes(auth, reviews, env.BETTER_AUTH_SECRET))
    .route("/api", creditsRoutes(auth, credits));
};
