import type { Database } from "@repo/db";
import { requestSession } from "../lib/request-session.js";
import { adsRoutes } from "../modules/ads/routes.js";
import { analyticsRoutes } from "../modules/analytics/routes.js";
import { createSpeed } from "../modules/analytics/speed.js";
import { answerPages, answerRoutes } from "../modules/answers/routes.js";
import { answersFeedRoutes } from "../modules/answers/rss.js";
import { createAnswers } from "../modules/answers/service.js";
import { audienceRoutes } from "../modules/audience/routes.js";
import { bookingPages } from "../modules/bookings/routes.js";
import { communityPages } from "../modules/community/routes.js";
import { compareRoutes } from "../modules/compare/routes.js";
import { createCompare } from "../modules/compare/service.js";
import { expandDrafts, expandLive } from "../modules/components/live.js";
import { createComponentPresence } from "../modules/components/presence.js";
import { componentRoutes } from "../modules/components/routes.js";
import { coursePages } from "../modules/courses/routes.js";
import { installSampleCourse } from "../modules/courses/service.js";
import { emailDesignRoutes } from "../modules/email/design-routes.js";
import { createEmailPreviewLinks } from "../modules/email/preview-links.js";
import { eventPages } from "../modules/events/routes.js";
import { experimentRoutes } from "../modules/experiments/routes.js";
import { feedFileRoutes, feedRoutes } from "../modules/feeds/routes.js";
import { formDestinationRoutes } from "../modules/forms/destination-routes.js";
import { formRoutes } from "../modules/forms/routes.js";
import {
  installShowcaseFormsFor,
  showcasePagesHeld,
} from "../modules/forms/showcases.js";
import { glossaryEmbedRoutes } from "../modules/glossary/embed.js";
import { glossaryImportRoutes } from "../modules/glossary/import-routes.js";
import { createGlossaryImports } from "../modules/glossary/imports.js";
import { glossaryPages, glossaryRoutes } from "../modules/glossary/routes.js";
import { createGlossary } from "../modules/glossary/service.js";
import { glossaryTranslationRoutes } from "../modules/glossary/translation-routes.js";
import { mediaRoutes } from "../modules/media/routes.js";
import { memberProfilePage } from "../modules/members/profiles.js";
import { membersHomePages } from "../modules/members/routes.js";
import { membersHomeReady } from "../modules/members/service.js";
import { translatedNewsletterPages } from "../modules/newsletter/reach-routes.js";
import { newsletterPages } from "../modules/newsletter/routes.js";
import { overlayRoutes } from "../modules/overlays/routes.js";
import { pageCommentRoutes } from "../modules/pages/comment-routes.js";
import { designPageSlugFor } from "../modules/pages/designs.js";
import { pageEditRoutes } from "../modules/pages/edit-routes.js";
import { previewRoutes } from "../modules/pages/preview-routes.js";
import { pageRoutes } from "../modules/pages/routes.js";
import { scheduleRoutes } from "../modules/pages/schedule-routes.js";
import { pageTemplateRoutes } from "../modules/pages/template-routes.js";
import { installTemplateCommunity } from "../modules/pages/template-samples.js";
import { translationRoutes } from "../modules/pages/translation-routes.js";
import { pageVersionRoutes } from "../modules/pages/version-routes.js";
import { answerTarget } from "../modules/paywalls/readers.js";
import { paywallRoutes } from "../modules/paywalls/routes.js";
import { pageRuleRoutes } from "../modules/personalisation/routes.js";
import { reviewedPages } from "../modules/reviews/routes.js";
import { robotsTxt } from "../modules/seo/files.js";
import { redirectRoutes } from "../modules/seo/redirect-routes.js";
import { siteSearchRoutes } from "../modules/seo/search-routes.js";
import { siteSettingsRoutes } from "../modules/seo/settings-routes.js";
import { siteFilesRoutes } from "../modules/seo/site-files-routes.js";
import { siteExportRoutes } from "../modules/site-export/routes.js";
import { createSiteExport } from "../modules/site-export/service.js";
import { siteStatusRoutes } from "../modules/site-status/routes.js";
import { siteStylesRoutes } from "../modules/site-styles/routes.js";
import { createStyleUsage } from "../modules/site-styles/usage.js";
import { storePages } from "../modules/store/routes.js";
import { createLiveChat } from "../modules/support/hello.js";
import { trackingProxyStatus } from "../modules/tracking-proxy/proxy.js";
import { trackingProxyRoutes } from "../modules/tracking-proxy/routes.js";
import type { ResolvedApiContext } from "./services.js";
import type { RouteRegistrar } from "./types.js";

/**
 * Site builder, content, SEO, analytics, experiments, feeds, tracking proxy,
 * paywalls, forms, and media routes.
 */
export const mountSiteRoutes: RouteRegistrar<ResolvedApiContext> = (
  app,
  ctx,
) => {
  const {
    db,
    auth,
    env,
    logger,
    media,
    pageRules,
    countryHeader,
    access,
    paywalls,
    components,
    pages,
    site,
    follow,
    glossary,
    courses,
    store,
    pageTemplates,
    forms,
    gate,
    courseTranslations,
    siteSettings,
    reviews,
    newsletter,
    postTranslations,
    community,
    publicEvents,
    siteBookings,
    answers,
    viewers,
    readers,
    feeds,
    meta,
    ads,
    formBudget,
    siteStatus,
    siteStyles,
    googleFonts,
    pageVersions,
    previewLinks,
    comments,
    presence,
    emailAccounts,
    emailDesigns,
    emailVersions,
    pageSchedules,
    overlays,
    translations,
    pageEdits,
    siteRedirects,
    siteFiles,
    siteSearch,
    glossaryEmbedSite,
    experiments,
    opportunities,
    events,
    metrics,
    attribution,
    hellos,
    supportCookies,
    audience,
    destinations,
  } = ctx;

  app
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
        onTemplateInstall: async (actorId) => {
          await db.transaction(async (tx) => {
            const within = tx as unknown as Database;
            await createAnswers(within).installTemplate(actorId);
            await createGlossary(within).installTemplate(actorId);
            await installSampleCourse(tx, { actorId });
            await installShowcaseFormsFor(tx, actorId);
          });
          glossary.forget();
          courses.lessons.forget();
          await store.installSamples(actorId).catch((error: unknown) => {
            logger.warn({ err: error }, "Adding the sample products failed");
          });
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
          (courseId) => store.publicCourseSale(courseId),
        ),
        reviews: reviewedPages(reviews, auth),
        newsletter: translatedNewsletterPages(
          newsletterPages(newsletter.posts, auth, (c, accessRule) =>
            paywalls.lockCheck(c, accessRule),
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
            language,
          ),
      }),
    )
    .route("/api", siteExportRoutes(auth, createSiteExport(db)))
    .route(
      "/api",
      feedRoutes(auth, feeds, meta, { proxy: trackingProxyStatus(env) }),
    )
    .route("/api", trackingProxyRoutes({ env, auth, meta, logger }))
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
    .route(
      "/api",
      previewRoutes(auth, previewLinks, {
        media: (site) => media.siteManifest(site),
        seal: async (c, preview) =>
          expandDrafts(await paywalls.sealPreview(c, preview), components),
        terms: (content) => glossary.termsFor({ pages: [content] }),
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
          aiCrawlers: ctx.aiCrawlers,
          robotsText: async () =>
            robotsTxt(env.APP_ORIGIN, await site.identity()),
        },
      ),
    )
    .route("/api", audienceRoutes(auth, audience, formBudget))
    .route("/api", formRoutes(auth, forms, { countryHeader }))
    .route("/api", formDestinationRoutes(auth, destinations));
};
