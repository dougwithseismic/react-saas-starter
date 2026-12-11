import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  type AccessViewer,
  contentEditorCode,
  contentEditorPublishMessage,
  formIdsIn,
  homeSlug,
  importRedirectSchema,
  isContentEditor,
  type LinkTerm,
  type MediaManifest,
  type PageAlternate,
  type PageMeter,
  pageBulkResultSchema,
  pageBulkSchema,
  pageCreateSchema,
  pageFolderPasswordSchema,
  pageListSchema,
  pageMovedSchema,
  pageMoveSchema,
  pagePasswordSchema,
  pagePublishSchema,
  pageSchema,
  pageUnlockSchema,
  pageUpdateSchema,
  type SiteAnswer,
  type SiteBooking,
  type SiteCommunity,
  type SiteCourse,
  type SiteEvents,
  type SiteNewsletter,
  type SitePage,
  type SitePaywall,
  type SiteStore,
  type SiteTerm,
  sitePageSchema,
  templateInstallSchema,
} from "@repo/contracts";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { maskedJson } from "../../lib/demo-privacy.js";
import {
  emptyBodyAsJson,
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requestSession } from "../../lib/request-session.js";
import { requireAdmin } from "../../middleware/admin.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import type { Components } from "../components/service.js";
import type { Forms } from "../forms/service.js";
import type { SiteInfo } from "../seo/sources.js";
import { modePageAnswer, type SiteGate } from "../site-status/gate.js";
import type { PageAccess } from "./gate.js";
import type { Pages, ScheduleCleared } from "./service.js";
import { templatePoint } from "./template-patch.js";
import type { PageTemplates } from "./templates.js";

const pageParams = z.object({ pageId: z.string().min(1).max(200) });
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Pages"];

/**
 * Scheduled publishes or unpublishes a publish or unpublish by hand
 * replaced (PRD 81, part B), for its audit entry.
 */
function noteCleared(
  c: { set(key: "auditDetails", value: Record<string, unknown>): void },
  cleared: Parameters<ScheduleCleared>[0][],
) {
  if (!cleared.length) return;
  c.set("auditDetails", {
    schedulesCleared: cleared.map(({ pageId, action, at, failed }) => ({
      pageId,
      action,
      at,
      ...(failed ? { failed } : {}),
    })),
  });
}

export function pageRoutes(
  auth: Auth,
  pages: Pages,
  site: Pick<SiteInfo, "publicSite">,
  redirects: (path: string) => Promise<string | null>,
  {
    onTemplateInstall,
    heldTemplatePages,
    media,
    access,
    templates,
    forms,
    components,
    siteGate,
    store,
    course,
    reviews,
    newsletter,
    events,
    bookings,
    answers,
    glossary,
    members,
    profile,
    community,
    viewer,
    meter,
    reader,
    terms,
    unlockSlug,
  }: {
    // Other content the template ships (the answers library) installs too.
    onTemplateInstall?: (actorId: string) => Promise<unknown>;
    // Template pages to leave out (PRD 106): a showcase whose form can't
    // be added, so its overlay would show an empty form.
    heldTemplatePages?: () => Promise<{ slug: string }[]>;
    // The library assets a page shows (PRD 75), for srcset and alt text.
    media?: (site: SitePage) => Promise<MediaManifest>;
    // Who may see a password-protected page (PRD 80, part C). Without it,
    // protected pages are always locked.
    access?: PageAccess;
    // Saved templates a new page may start from (PRD 80, part H).
    templates: Pick<PageTemplates, "draft">;
    // Draft forms that publish with a page or overlay (PRD 88, part A).
    forms?: Pick<Forms, "publishWithin">;
    // Components whose changes publish with a page (PRD 78).
    components?: Pick<
      Components,
      "publishWithin" | "drafts" | "live" | "usedOn"
    >;
    // Coming soon and maintenance mode (PRD 92): what this visitor sees
    // while the site isn't live.
    siteGate?: Pick<SiteGate, "viewOf">;
    // A product's or category's address (PRD 93): the store's system page
    // and what it shows. Null for any other address.
    store?: (
      path: string,
      c: Context<AppEnv>,
    ) => Promise<{
      slug: string;
      store: SiteStore;
      path: string;
      private: boolean;
    } | null>;
    // Courses (PRD 99): what a course address shows (the list, or a
    // course's system page), or the course a lesson page is in. Null for
    // any other address.
    course?: (
      path: string,
      c: Context<AppEnv>,
      pageSlug: string | null,
      // The lesson page's language (part C2), when it's a translation.
      pageLanguage?: string | null,
    ) => Promise<{
      slug: string;
      course: SiteCourse;
      path: string;
      private: boolean;
      // A course address in one of the site's other languages (part C2):
      // its system page in that language where it's translated, the
      // default's where it isn't, and the course's own alternates.
      language?: string | null;
      alternates?: PageAlternate[];
    } | null>;
    // Verified reviews (PRD 129): a product's or a course's page as
    // answered, with its rating and newest reviews added when a Reviews
    // block on it shows them; null when nothing is added. `personal`: the
    // reviewers' names were masked for this viewer (a read-only account),
    // so the answer is theirs alone.
    reviews?: (
      page: SitePage,
      c: Context<AppEnv>,
    ) => Promise<{ page: SitePage; personal: boolean } | null>;
    // The newsletter's archive or a post's address (PRD 100): its system
    // page and what it shows, with the post's paywall break sealed for
    // this visitor. Null for any other address. Under one of the site's
    // other languages (part C2), the system page in that language where
    // it's translated, and a post's own alternates.
    newsletter?: (
      path: string,
      c: Context<AppEnv>,
    ) => Promise<{
      slug: string;
      newsletter: SiteNewsletter;
      path: string;
      private: boolean;
      paywalled?: boolean;
      signedIn?: boolean;
      paywalls?: SitePaywall[];
      language?: string | null;
      alternates?: PageAlternate[];
    } | null>;
    // Members' home's address (PRD 101): its system page. Null for any
    // other address. Asked first: "/home" is otherwise the home page's slug.
    members?: (path: string) => Promise<{ slug: string; path: string } | null>;
    // A member's profile, /members/<handle> (PRD 101, part A2): its system
    // page and the handle. Null for any other address. The profile itself
    // is asked for apart, as the visitor may see it.
    profile?: (
      path: string,
    ) => { slug: string; handle: string; path: string } | null;
    // The community's addresses (PRD 102): its system page and what the
    // address shows. Null for any other address.
    community?: (path: string) => Promise<{
      slug: string;
      community: SiteCommunity;
      path: string;
    } | null>;
    // Events for anyone (PRD 147): /events and an event's page, with what
    // they show. A draft is an admin's preview. Null for any other address.
    events?: (
      path: string,
      c: Context<AppEnv>,
    ) => Promise<{
      slug: string;
      events: SiteEvents;
      path: string;
      private: boolean;
    } | null>;
    // A booking type's page (PRD 156, part D): /book/<slug> drawn from its
    // system page, with the type it shows. A hidden type is an admin's
    // preview. Null for any other address.
    bookings?: (
      path: string,
      c: Context<AppEnv>,
    ) => Promise<{
      slug: string;
      booking: SiteBooking;
      path: string;
      private: boolean;
    } | null>;
    // An answer's page (PRD 159, part A): /answers/<slug> (and
    // /<lang>/answers/<slug>) drawn from the published Answer system page.
    answers?: (
      path: string,
      c: Context<AppEnv>,
    ) => Promise<{
      slug: string;
      answer: SiteAnswer;
      path: string;
      language: string | null;
      alternates?: PageAlternate[];
      private: boolean;
      paywalled?: boolean;
      signedIn?: boolean;
      paywalls?: SitePaywall[];
      meter?: PageMeter;
      media?: MediaManifest;
    } | null>;
    // A glossary term's page (PRD 159, part A): /glossary/<slug> (and
    // /<lang>/glossary/<slug>) drawn from the published Glossary term
    // system page.
    glossary?: (path: string) => Promise<{
      slug: string;
      term: SiteTerm;
      path: string;
      language: string | null;
      alternates?: PageAlternate[];
      private: boolean;
    } | null>;
    // Who's looking, for members-only content (PRD 94), with whether a
    // lock asks for an email. Without it, every visitor is seen as signed
    // out.
    viewer?: (
      c: Context<AppEnv>,
      needs?: { email?: boolean },
    ) => Promise<AccessViewer>;
    // Free reads (PRD 94, part B): uses one of this visitor's on the page
    // (its id), or says they're used up; null when the meter doesn't
    // apply. Without it, nobody gets free reads.
    meter?: (c: Context<AppEnv>, target: string) => Promise<PageMeter | null>;
    // Whether the request carries a reader's own cookies (free reads, an
    // address given), so a locked page's answer is theirs alone.
    reader?: (c: Context<AppEnv>) => boolean;
    // The glossary terms a page mentions or links (PRD 96), for its term
    // links and their cards; a translation's are those translated into its
    // language (part B).
    terms?: (site: SitePage, language: string | null) => Promise<LinkTerm[]>;
    // A design or system page's slug for an item address (/events/…,
    // /products/…, /shop/…, /courses/…), so a password-protected design
    // unlocks from the item's address.
    unlockSlug?: (path: string) => Promise<string | null>;
  },
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  // Password guesses per address in ten minutes (PRD 80, part C).
  app.use("/pages/unlock", rateLimit({ limit: 10, windowMs: 10 * 60 * 1000 }));
  app.use("/admin/pages", requireAdmin(auth));
  app.use("/admin/pages/*", requireAdmin(auth));
  app.use("/admin/page-folders/*", requireAdmin(auth));
  // Who last edited a page, masked for a read-only account; the page's
  // content reads in full (PRD 114).
  for (const path of ["/admin/pages", "/admin/pages/:pageId"])
    app.use(
      path,
      maskedJson((body, privacy) => privacy.who(body)),
    );
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  return (
    app
      .openapi(
        createRoute({
          method: "get",
          path: "/pages",
          tags,
          request: {
            query: z.object({ path: z.string().max(300).default("/") }),
          },
          responses: {
            200: {
              description:
                "The published page at a public address, with the site's header and footer. Public.",
              content: json(sitePageSchema),
            },
            404: errorResponse("No published page at that address"),
          },
        }),
        async (c) => {
          const { path } = c.req.valid("query");
          // Members' home (PRD 101): each member's own, kept by no one.
          const home = (await members?.(path)) ?? null;
          const address = home ? null : await pages.address(path);
          // While the site isn't live (PRD 92), every answer differs by
          // visitor and changes when it goes live, so none is kept. Most
          // visitors get its coming soon or maintenance page instead, at
          // an address no page has too.
          const view = (await siteGate?.viewOf(c, address?.slug ?? null)) ?? {
            kind: "live" as const,
          };
          if (view.kind === "closed") {
            const info = await site.publicSite();
            const page = await modePageAnswer(
              (slug) => pages.site(slug),
              view,
              // The home page's address, even before there's a home page.
              address ??
                (path === "/" ? { slug: homeSlug, language: null } : null),
              info?.shareImage,
            );
            const assets = media ? await media(page) : {};
            c.header("Cache-Control", "private, no-store");
            return c.json(
              {
                ...page,
                ...(info ? { site: info } : {}),
                ...(Object.keys(assets).length ? { media: assets } : {}),
              },
              200,
            );
          }
          // A product's or category's address (PRD 93): the store's system
          // page, with what it shows. A draft only an admin sees is kept by
          // no one.
          const shop =
            address || home ? null : ((await store?.(path, c)) ?? null);
          // A course's address, or a lesson's course (PRD 99): a draft
          // course is a preview for staff, kept by no one.
          const learn =
            shop || home
              ? null
              : ((await course?.(
                  path,
                  c,
                  address?.slug ?? null,
                  address?.language ?? null,
                )) ?? null);
          // The newsletter's archive or a post (PRD 100), the same way.
          const letter =
            address || shop || learn || home
              ? null
              : ((await newsletter?.(path, c)) ?? null);
          // The community (PRD 102): one page for every address under it,
          // whose posts the block reads with the member's own session. An
          // owner can move it to an address a page could have (no page has
          // it: Site settings checks), so it's asked even then.
          const talk =
            home || shop || learn || letter
              ? null
              : ((await community?.(path)) ?? null);
          // /events and an event's page (PRD 147): /events is reserved, so
          // no page has the address.
          const happening =
            address || home || shop || learn || letter || talk
              ? null
              : ((await events?.(path, c)) ?? null);
          // A booking type's page (PRD 156, part D): /book/ is the app's,
          // so no page has the address.
          const bookable =
            address || home || shop || learn || letter || talk || happening
              ? null
              : ((await bookings?.(path, c)) ?? null);
          // An answer's page (PRD 159, part A): /answers/ is reserved, so
          // no page has the address.
          const answered =
            address ||
            home ||
            shop ||
            learn ||
            letter ||
            talk ||
            happening ||
            bookable
              ? null
              : ((await answers?.(path, c)) ?? null);
          // A glossary term's page (PRD 159, part A): /glossary/ is
          // reserved, so no page has the address.
          const termed =
            address ||
            home ||
            shop ||
            learn ||
            letter ||
            talk ||
            happening ||
            bookable ||
            answered
              ? null
              : ((await glossary?.(path)) ?? null);
          // A member's profile (PRD 101, part A2): /members/ is the app's,
          // so no page or other system page has the address.
          const member = address ? null : (profile?.(path) ?? null);
          const system =
            home ??
            shop ??
            (address ? null : learn) ??
            letter ??
            talk ??
            happening ??
            bookable ??
            answered ??
            termed ??
            member;
          // No page can have this address (the coming soon and maintenance
          // pages among them: no address reaches site-status/).
          // A course's, newsletter post's, answer's or glossary term's
          // address in another language shows its system page in that
          // language, or the default's where the page isn't translated.
          const systemLanguage =
            system && system === learn
              ? (learn.language ?? null)
              : system && system === letter
                ? (letter.language ?? null)
                : system && system === answered
                  ? (answered.language ?? null)
                  : system && system === termed
                    ? (termed.language ?? null)
                    : null;
          const at = system
            ? { slug: system.slug, language: systemLanguage }
            : address;
          if (!at)
            throw new HTTPException(404, {
              message: "That page doesn't exist",
            });
          // A protected page's answer differs by visitor, so it's never
          // kept: not by the browser, not by anything between.
          let gated =
            view.kind !== "live" ||
            !!home ||
            !!shop?.private ||
            !!learn?.private ||
            !!letter?.private ||
            !!happening?.private ||
            !!bookable?.private ||
            !!answered?.private ||
            !!termed?.private ||
            !!talk;
          const [shown, info] = await Promise.all([
            pages.site(at.slug, {
              language: at.language,
              orDefault: !!systemLanguage,
              allows: async (gate) => {
                gated = true;
                return access ? access.allows(c, gate) : false;
              },
              viewer: viewer && ((needs) => viewer(c, needs)),
              meter: meter && ((target) => meter(c, target)),
              productId: shop?.store.product?.id ?? null,
            }),
            site.publicSite(),
          ]);
          // A password-protected design or system page stays sealed until
          // unlocked: never attach the item's data or reviews to the locked
          // answer.
          const composed = shown.locked
            ? { ...shown, ...(system ? { path: system.path } : {}) }
            : home
              ? { ...shown, path: home.path }
              : shop
                ? { ...shown, store: shop.store, path: shop.path }
                : learn
                  ? {
                      ...shown,
                      course: learn.course,
                      ...(address ? {} : { path: learn.path }),
                      ...(learn.alternates
                        ? { alternates: learn.alternates }
                        : {}),
                    }
                  : letter
                    ? {
                        ...shown,
                        newsletter: letter.newsletter,
                        path: letter.path,
                        // A post's or the archive's own languages (part
                        // C2), never its system page's, whose addresses no
                        // one visits.
                        alternates: letter.alternates,
                        // A post's paid part, sealed: the page's own locks and
                        // the post's break vary by visitor alike.
                        ...(letter.paywalled
                          ? {
                              paywalled: true,
                              signedIn: letter.signedIn ?? shown.signedIn,
                              paywalls: [
                                ...(shown.paywalls ?? []),
                                ...(letter.paywalls ?? []).filter(
                                  (paywall) =>
                                    !shown.paywalls?.some(
                                      (known) => known.id === paywall.id,
                                    ),
                                ),
                              ],
                            }
                          : {}),
                      }
                    : talk
                      ? { ...shown, community: talk.community, path: talk.path }
                      : happening
                        ? {
                            ...shown,
                            events: happening.events,
                            path: happening.path,
                          }
                        : bookable
                          ? {
                              ...shown,
                              booking: bookable.booking,
                              path: bookable.path,
                            }
                          : answered
                            ? {
                                ...shown,
                                answer: answered.answer,
                                path: answered.path,
                                ...(answered.language
                                  ? { language: answered.language }
                                  : {}),
                                ...(answered.alternates
                                  ? { alternates: answered.alternates }
                                  : {}),
                                ...(answered.paywalled
                                  ? {
                                      paywalled: true,
                                      signedIn:
                                        answered.signedIn ?? shown.signedIn,
                                      ...(answered.meter
                                        ? { meter: answered.meter }
                                        : {}),
                                      paywalls: [
                                        ...(shown.paywalls ?? []),
                                        ...(answered.paywalls ?? []).filter(
                                          (paywall) =>
                                            !shown.paywalls?.some(
                                              (known) =>
                                                known.id === paywall.id,
                                            ),
                                        ),
                                      ],
                                    }
                                  : {}),
                              }
                            : termed
                              ? {
                                  ...shown,
                                  term: termed.term,
                                  path: termed.path,
                                  ...(termed.language
                                    ? { language: termed.language }
                                    : {}),
                                  ...(termed.alternates
                                    ? { alternates: termed.alternates }
                                    : {}),
                                }
                              : member
                                ? {
                                    ...shown,
                                    memberProfile: { handle: member.handle },
                                    path: member.path,
                                  }
                                : shown;
          // A product's or a course's rating (PRD 129), when a block shows it.
          const rated =
            !shown.locked && reviews && (shop || learn)
              ? await reviews(composed, c)
              : null;
          const page = rated?.page ?? composed;
          const [pageAssets, mentioned] = await Promise.all([
            media ? media(page) : {},
            // A translation links the terms translated into its language
            // (PRD 96, part B).
            terms && !page.locked ? terms(page, at.language) : undefined,
          ]);
          const assets =
            !shown.locked && answered?.media
              ? { ...answered.media, ...pageAssets }
              : pageAssets;
          // Members-only content (PRD 94): a signed-in visitor's answer is
          // theirs alone, as is one with a free read or an address given
          // (part B); a signed-out one's is the locked page everyone gets,
          // checked again each time so it isn't kept past a sign-in or the
          // early-access date. Either varies by cookie, so no cache mixes
          // them up.
          const personal =
            page.paywalled === true &&
            (!!page.meter ||
              reader?.(c) === true ||
              (await requestSession(c, auth)) !== null);
          // Reviewers' names differ by viewer (a read-only account reads
          // initials), so a rated page varies by cookie too, and a masked
          // answer is kept by no one.
          if (page.paywalled || rated)
            c.header("Vary", "Cookie", { append: true });
          c.header(
            "Cache-Control",
            gated || personal || rated?.personal
              ? "private, no-store"
              : page.paywalled
                ? "public, max-age=0, must-revalidate"
                : "public, max-age=60",
          );
          if (
            home ||
            shop?.private ||
            learn?.private ||
            letter?.private ||
            happening?.private ||
            // Booking pages were never indexed: /book is in robots.txt's
            // Disallow.
            bookable ||
            talk ||
            member
          )
            c.header("X-Robots-Tag", "noindex");
          return c.json(
            {
              ...page,
              ...(info ? { site: info } : {}),
              ...(Object.keys(assets).length ? { media: assets } : {}),
              ...(mentioned?.length ? { terms: mentioned } : {}),
            },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/pages/moved",
          tags,
          request: {
            query: z.object({ path: z.string().max(300) }),
          },
          responses: {
            200: {
              description:
                "Where a renamed published page's old address now goes, or null, so the app can follow it like the server's 301. Public.",
              content: json(pageMovedSchema),
            },
          },
        }),
        async (c) => {
          const path = c.req.valid("query").path.replace(/\/+$/, "") || "/";
          c.header("Cache-Control", "public, max-age=60");
          return c.json({ to: await redirects(path) }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/pages/template",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Adds the site template's pages, published, skipping addresses already in use",
              content: json(templateInstallSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const held = (await heldTemplatePages?.()) ?? [];
          const { components, updated, used, ...installed } =
            await pages.installTemplate(actor(c), {
              actorEmail: c.get("session").user.email,
              leave: held.map((page) => page.slug),
            });
          // Both skip addresses in use, so after a failure here a retry is safe.
          await onTemplateInstall?.(actor(c));
          // Which template the site now has, so the site patch can tell a
          // page deleted here from one a later release adds (PRD 91), and
          // the sample components it added or brought up to the template
          // (PRD 78, part A2; each has its own entry too), and older copies
          // it kept because they're used on the site's own pages. The
          // showcases it held back (PRD 106) weren't added, so the patch
          // adds each once it can rather than take it for deleted.
          c.set("auditDetails", {
            templatePoint,
            ...(held.length ? { held: held.map((page) => page.slug) } : {}),
            ...(components.length ? { components } : {}),
            ...(updated.length ? { componentsUpdated: updated } : {}),
            ...(used.length ? { componentsUsed: used } : {}),
          });
          return c.json(installed, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/pages",
          tags,
          security: signedIn,
          responses: {
            200: {
              description: "Every page, most recently edited first",
              content: json(pageListSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => c.json(await pages.list(), 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/pages",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(pageCreateSchema) },
          },
          responses: {
            201: {
              description:
                "A new draft page with a starter section, or a saved template's content and settings",
              content: json(pageSchema),
            },
            400: errorResponse("The title or address is not valid"),
            404: errorResponse("The template doesn't exist any more"),
            409: errorResponse("Another page uses that address"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { templateId, ...input } = c.req.valid("json");
          const draft = templateId ? await templates.draft(templateId) : {};
          return c.json(await pages.create(actor(c), input, draft), 201);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/pages/move",
          tags,
          security: signedIn,
          request: { body: { required: true, content: json(pageMoveSchema) } },
          responses: {
            200: {
              description:
                "Gives pages new addresses, all or none: into a folder, or a folder renamed. A published page's old address redirects to it.",
              content: json(pageListSchema),
            },
            400: errorResponse(
              "An address isn't valid, a page is listed twice, or it's the header, footer or not-found page",
            ),
            404: errorResponse("No such page"),
            409: errorResponse(
              "Another page uses one of those addresses, or a renamed folder's password would take another's place",
            ),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await pages.move(actor(c), c.req.valid("json")), 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/pages/bulk",
          tags,
          security: signedIn,
          request: { body: { required: true, content: json(pageBulkSchema) } },
          responses: {
            200: {
              description:
                "Publishes, unpublishes or deletes each page on its own: the ones done, and why any others weren't",
              content: json(pageBulkResultSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const cleared: Parameters<ScheduleCleared>[0][] = [];
          const result = await pages.bulk(actor(c), c.req.valid("json"), {
            cleared: (schedule) => cleared.push(schedule),
          });
          noteCleared(c, cleared);
          return c.json(result, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/pages/{pageId}/duplicate",
          tags,
          security: signedIn,
          request: { params: pageParams },
          responses: {
            201: {
              description:
                "A new draft with the page's draft, at the page's address plus -copy, or at the top level when the app has reserved its folder since (shop/sale is copied to sale-copy)",
              content: json(pageSchema),
            },
            400: errorResponse(
              "The header, footer and not-found page can't be copied",
            ),
            404: errorResponse("No such page"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await pages.duplicate(actor(c), c.req.valid("param").pageId),
            201,
          ),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/pages/{pageId}",
          tags,
          security: signedIn,
          request: { params: pageParams },
          responses: {
            200: {
              description: "A page with its draft",
              content: json(pageSchema),
            },
            404: errorResponse("No such page"),
            ...adminErrors,
          },
        }),
        async (c) => c.json(await pages.get(c.req.valid("param").pageId), 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/pages/unlock",
          tags,
          request: {
            body: { required: true, content: json(pageUnlockSchema) },
          },
          responses: {
            204: {
              description:
                "The password is the one the page asks for, its own or its folder's: a cookie lets this browser into the page, or every page that asks for that folder's, for a week. Public, rate limited.",
            },
            400: errorResponse("That password isn't right"),
            429: errorResponse("Too many tries"),
          },
        }),
        async (c) => {
          const { path, password } = c.req.valid("json");
          const address = await pages.address(path);
          const slug = address?.slug ?? (await unlockSlug?.(path));
          const gate = slug && (await pages.unlock(slug, password));
          if (!gate || !access)
            throw new HTTPException(400, {
              message: "That password isn't right. Check it and try again.",
            });
          access.admit(c, gate);
          c.header("Cache-Control", "no-store");
          return c.body(null, 204);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/pages/{pageId}/password",
          tags,
          security: signedIn,
          request: {
            params: pageParams,
            body: { required: true, content: json(pagePasswordSchema) },
          },
          responses: {
            200: {
              description:
                "The page, protected by the password or open again (null). Takes effect at once; changing it signs visitors out.",
              content: json(pageSchema),
            },
            400: errorResponse("The password is too short or too long"),
            404: errorResponse("No such page"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await pages.setPassword(
              actor(c),
              c.req.valid("param").pageId,
              c.req.valid("json").password,
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/page-folders/password",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(pageFolderPasswordSchema) },
          },
          responses: {
            204: {
              description:
                "The folder is protected by the password, or open again (null): every page in it asks for it unless it, or a folder inside, has its own. Takes effect at once; changing it signs visitors out.",
            },
            400: errorResponse("The password is too short or too long"),
            404: errorResponse("No pages are in that folder"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { folder, password } = c.req.valid("json");
          await pages.setFolderPassword(actor(c), folder, password);
          return c.body(null, 204);
        },
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/admin/pages/{pageId}",
          tags,
          security: signedIn,
          request: {
            params: pageParams,
            body: { required: true, content: json(pageUpdateSchema) },
          },
          responses: {
            200: {
              description: "The page with its saved draft",
              content: json(pageSchema),
            },
            400: errorResponse("The change is not valid"),
            404: errorResponse("No such page"),
            409: errorResponse(
              "Another page uses that address, or the draft changed since baseUpdatedAt, or it holds an instance of a component that no longer exists (both CONFLICT)",
            ),
            ...adminErrors,
          },
        }),
        async (c) => {
          // A content editor changes words and pictures only (PRD 83, part
          // B), checked against the draft it replaces.
          const contentOnly = isContentEditor(c.get("session").user.role);
          return c.json(
            await pages.update(
              actor(c),
              c.req.valid("param").pageId,
              c.req.valid("json"),
              {
                // A person's edit: "Drafted by an agent" no longer applies.
                // A content editor's words over an agent's draft leave it
                // an agent's draft, for an admin to publish.
                byPerson: !contentOnly,
                contentOnly,
              },
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/pages/{pageId}/publish",
          tags,
          security: signedIn,
          middleware: [emptyBodyAsJson] as const,
          request: {
            params: pageParams,
            body: { required: false, content: json(pagePublishSchema) },
          },
          responses: {
            200: {
              description:
                "Visitors now see the draft as it is. `forms` names draft forms on it, and `components` components its instances use, to publish in the same transaction: all of them go live with it, or nothing does.",
              content: json(pageSchema),
            },
            400: errorResponse(
              "A form named in `forms`, or a component in `components`, isn't on the page",
            ),
            404: errorResponse(
              "No such page, or a form or component named is gone",
            ),
            409: errorResponse(
              "A case study on the page or a form's screen isn't approved by its client yet",
            ),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { pageId } = c.req.valid("param");
          const body = c.req.valid("json");
          const wanted = body?.forms ?? [];
          const parts = body?.components ?? [];
          // A content editor publishes only when an admin let them, and
          // only the page: its forms and components are an admin's to
          // publish (PRD 83, part B). The service checks the draft is
          // words and pictures away from the live page.
          const { user } = c.get("session");
          const contentOnly = isContentEditor(user.role);
          if (contentOnly) {
            if (!user.canPublish)
              throw new HTTPException(403, {
                message: contentEditorPublishMessage,
                cause: { code: contentEditorCode },
              });
            if (wanted.length || parts.length)
              throw new HTTPException(403, {
                message:
                  "Ask an admin to publish this page's forms and components with it",
                cause: { code: contentEditorCode },
              });
          }
          const published: { id: string; name: string }[] = [];
          const shared: { id: string; name: string }[] = [];
          const page = await pages.publish(actor(c), pageId, {
            cleared: (schedule) => noteCleared(c, [schedule]),
            contentOnly,
            // Locked for writing before anything reads them (PRD 78).
            components: parts,
            alongside:
              wanted.length || parts.length
                ? async (tx, content) => {
                    // Inside its components too (PRD 78 part B2).
                    const on = components
                      ? await components.usedOn(content, tx)
                      : null;
                    const used = on?.used ?? new Set<string>();
                    if (parts.some((id) => !used.has(id)))
                      throw new HTTPException(400, {
                        message:
                          "A component to publish with it isn't on it any more. Reload, then publish again.",
                      });
                    // A form inside a component it shows is on it too. Read
                    // in the transaction: as it sees them, and on its
                    // connection, not more of the pool's while it holds
                    // the page.
                    const drafts = on?.drafts ?? new Map();
                    const live =
                      components && used.size
                        ? await components.live(tx)
                        : new Map();
                    const onIt = formIdsIn([
                      content,
                      ...[...used].flatMap((id) =>
                        [drafts.get(id), live.get(id)].flatMap((data) =>
                          data ? [data.tree] : [],
                        ),
                      ),
                    ]);
                    if (wanted.some((id) => !forms || !onIt.has(id)))
                      throw new HTTPException(400, {
                        message:
                          "A form to publish with it isn't on it any more. Reload, then publish again.",
                      });
                    if (forms && wanted.length)
                      published.push(
                        ...(await forms.publishWithin(tx, wanted)),
                      );
                    // Each with the draft variants the page's instances
                    // show, so they look live as they do in the editor.
                    if (components && on && parts.length)
                      shared.push(
                        ...(await components.publishWithin(
                          tx,
                          actor(c),
                          on.parts(parts),
                        )),
                      );
                  }
                : undefined,
          });
          // Each form's and component's own entry, as its Publish would
          // have written.
          if (published.length || shared.length)
            c.set("auditAlso", [
              ...published.map((form) => ({
                action: "form.published" as const,
                targetType: "form" as const,
                targetId: form.id,
                targetLabel: form.name,
                details: { with: pageId },
              })),
              ...shared.map((part) => ({
                action: "component.published" as const,
                targetType: "component" as const,
                targetId: part.id,
                targetLabel: part.name,
                details: { with: pageId },
              })),
            ]);
          return c.json(page, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/pages/{pageId}/unpublish",
          tags,
          security: signedIn,
          request: { params: pageParams },
          responses: {
            200: {
              description: "The page is a draft again and visitors get a 404",
              content: json(pageSchema),
            },
            404: errorResponse("No such page"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await pages.unpublish(actor(c), c.req.valid("param").pageId, {
              cleared: (schedule) => noteCleared(c, [schedule]),
            }),
            200,
          ),
      )
      // Imported pages (PRD 66): the old site's address answers 301 here.
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/pages/{pageId}/import-redirect",
          tags,
          security: signedIn,
          request: { params: pageParams },
          responses: {
            200: {
              description:
                "The address the page was imported from now redirects to it, once the page is published",
              content: json(importRedirectSchema),
            },
            400: errorResponse("The page wasn't imported"),
            404: errorResponse("No such page"),
            409: errorResponse(
              "The old address is the page's own, another page's or one the app uses",
            ),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await pages.redirectImport(c.req.valid("param").pageId), 200),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/pages/{pageId}",
          tags,
          security: signedIn,
          request: { params: pageParams },
          responses: {
            204: { description: "The page is gone" },
            404: errorResponse("No such page"),
            ...adminErrors,
          },
        }),
        async (c) => {
          await pages.remove(c.req.valid("param").pageId);
          return c.body(null, 204);
        },
      )
  );
}
