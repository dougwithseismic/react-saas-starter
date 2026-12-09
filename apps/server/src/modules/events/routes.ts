/*
 * Events' public routes (PRD 147, part A): the list and an event, free
 * registration without an account, a registration's own page by its
 * signed link (and cancelling it there), and a calendar file. The pages
 * API's hook draws /events and /events/<slug> with the `events/…` system
 * pages. Admin → Events is the community's admin routes
 * (/api/admin/community/events).
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  eventPageSlugList,
  eventPageSlugs,
  eventPagesStatusSchema,
  eventRegisteredSchema,
  eventRegisterResultSchema,
  eventRegistrationInputSchema,
  eventRegistrationSchema,
  eventsAddress,
  eventsListSchema,
  eventsQuerySchema,
  opensAdmin,
  publicEventSchema,
  type SiteEvents,
} from "@repo/contracts";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requestSession } from "../../lib/request-session.js";
import { requireAdmin } from "../../middleware/admin.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import type { Pages } from "../pages/service.js";
import type { Events } from "./service.js";

const tags = ["Events"];
const slugParams = z.object({
  slug: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9-]+$/),
});
const tokenParams = z.object({ token: z.string().min(20).max(200) });
const notFound = errorResponse("No such event, or it isn't published");
const noRegistration = errorResponse(
  "That link isn't a registration, or it's gone",
);

async function seesDrafts(c: Context<AppEnv>, auth: Auth) {
  const session = c.req.header("cookie") ? await requestSession(c, auth) : null;
  return opensAdmin(session?.user.role);
}
async function viewerOf(c: Context<AppEnv>, auth: Auth) {
  const session = c.req.header("cookie") ? await requestSession(c, auth) : null;
  return session
    ? {
        id: session.user.id,
        email: session.user.email,
        emailVerified: session.user.emailVerified,
      }
    : null;
}

/**
 * The pages API's hook: what an events address shows, or null when the
 * address isn't one. A draft is an admin's preview, kept by no one.
 */
export function eventPages(events: Pick<Events, "list" | "page">, auth: Auth) {
  return async (
    path: string,
    c: Context<AppEnv>,
  ): Promise<{
    slug: string;
    path: string;
    private: boolean;
    events: SiteEvents;
  } | null> => {
    const at = eventsAddress(path);
    if (!at) return null;
    // /events comes with its unfiltered list: the page is cached by its
    // path, and a filtered list is the block's own query.
    if (at.kind === "list")
      return {
        slug: eventPageSlugs.list,
        path: "/events",
        private: false,
        events: { kind: "list", list: await events.list() },
      };
    const shown = await events.page(at.slug, {
      admin: await seesDrafts(c, auth),
    });
    return {
      slug: eventPageSlugs.event,
      path: `/events/${at.slug}`,
      private: shown.preview,
      events: shown,
    };
  };
}

/**
 * The server renderer's hook: an admin opening a draft event gets the
 * shell, which loads it with their cookies.
 */
export function eventOpens(events: Pick<Events, "hidden">, auth: Auth) {
  return async (path: string, c: Context<AppEnv>) => {
    const at = eventsAddress(path);
    if (at?.kind !== "event" || !c.req.header("cookie")) return false;
    if (!(await events.hidden(at.slug))) return false;
    return seesDrafts(c, auth);
  };
}

export function eventRoutes(
  auth: Auth,
  events: Events,
  pages: Pick<Pages, "installTemplate">,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/event-pages", requireAdmin(auth));
  const pagesStatus = async () => {
    const live = await events.livePages();
    return {
      event: live.has(eventPageSlugs.event),
      list: live.has(eventPageSlugs.list),
    };
  };
  // Registrations per address in ten minutes: plenty for a household, not
  // for a script.
  app.use(
    "/events/:slug/register",
    rateLimit({ limit: 10, windowMs: 10 * 60 * 1000 }),
  );
  app.use(
    "/event-registrations/*",
    rateLimit({ limit: 60, windowMs: 10 * 60 * 1000 }),
  );

  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/events",
        tags,
        request: { query: eventsQuerySchema },
        responses: {
          200: {
            description:
              "Events anyone can come to: what's coming up (soonest first) and the latest past ones, filtered by category, how it's attended and month. Public.",
            content: json(eventsListSchema),
          },
        },
      }),
      async (c) => {
        c.header("Cache-Control", "public, max-age=60");
        return c.json(await events.list(c.req.valid("query")), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/events/{slug}",
        tags,
        request: { params: slugParams },
        responses: {
          200: {
            description:
              "One event for anyone or unlisted: when and where, its hosts, agenda and questions, places left and whether it takes registrations. Never its online link. Public; a draft for an admin.",
            content: json(publicEventSchema),
          },
          404: notFound,
        },
      }),
      async (c) => {
        const { slug } = c.req.valid("param");
        const shown = await events.page(slug, {
          admin: await seesDrafts(c, auth),
        });
        c.header(
          "Cache-Control",
          shown.preview ? "private, no-store" : "public, max-age=30",
        );
        return c.json(shown.event, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/events/{slug}/register",
        tags,
        request: {
          params: slugParams,
          body: {
            content: json(eventRegistrationInputSchema),
            required: true,
          },
        },
        responses: {
          200: {
            description:
              "Registered (with the registration's page), or that email had registered already and its link went to it again. No account needed; a signed-in member with the same email is linked.",
            content: json(eventRegisterResultSchema),
          },
          404: notFound,
          409: errorResponse("It's cancelled, over or not published"),
          429: errorResponse("Too many registrations from here"),
        },
      }),
      async (c) => {
        const { slug } = c.req.valid("param");
        const result = await events.register(
          slug,
          c.req.valid("json"),
          await viewerOf(c, auth),
        );
        c.header("Cache-Control", "private, no-store");
        return c.json(result, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/events/{slug}/mine",
        tags,
        request: { params: slugParams },
        responses: {
          200: {
            description:
              "The signed-in member's own registration for the event, matched by their account's email; null when there's none or nobody's signed in.",
            content: json(eventRegisteredSchema),
          },
          404: notFound,
        },
      }),
      async (c) => {
        const { slug } = c.req.valid("param");
        c.header("Cache-Control", "private, no-store");
        return c.json(
          {
            registration: await events.mine(slug, await viewerOf(c, auth)),
          },
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/events/{slug}/ics",
        tags,
        request: { params: slugParams },
        responses: {
          200: {
            description: "The event as a calendar file. Never its online link.",
            content: {
              "text/calendar": { schema: { type: "string" as const } },
            },
          },
          404: notFound,
        },
      }),
      async (c) => {
        const { slug } = c.req.valid("param");
        const file = await events.ics(slug);
        return c.body(file, 200, {
          "Content-Type": "text/calendar; charset=utf-8",
          "Content-Disposition": `attachment; filename="${slug}.ics"`,
          "Cache-Control": "public, max-age=60",
          "X-Robots-Tag": "noindex",
        });
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/event-registrations/{token}",
        tags,
        request: { params: tokenParams },
        responses: {
          200: {
            description:
              "A registration by its signed link: who, their place, the event, and the online link from 15 minutes before until the end.",
            content: json(eventRegistrationSchema),
          },
          404: noRegistration,
        },
      }),
      async (c) => {
        const found = await events.registration(c.req.valid("param").token);
        if (!found)
          throw new HTTPException(404, {
            message: "That link isn't a registration",
          });
        c.header("Cache-Control", "private, no-store");
        c.header("X-Robots-Tag", "noindex");
        return c.json(found, 200);
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/event-registrations/{token}",
        tags,
        request: { params: tokenParams },
        responses: {
          200: {
            description:
              "Cancels the registration: its place goes to the next on the waitlist, who's emailed.",
            content: json(eventRegistrationSchema),
          },
          404: noRegistration,
          409: errorResponse("The event is over"),
        },
      }),
      async (c) => {
        const found = await events.cancel(c.req.valid("param").token);
        if (!found)
          throw new HTTPException(404, {
            message: "That link isn't a registration",
          });
        c.header("Cache-Control", "private, no-store");
        return c.json(found, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/event-pages",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Whether the site has the Event and Events pages (published) that show /events/<slug> and /events.",
            content: json(eventPagesStatusSchema),
          },
          401: errorResponse("Sign in to continue"),
          403: errorResponse("Admins only"),
        },
      }),
      async (c) => c.json(await pagesStatus(), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/event-pages",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Adds the Event and Events pages the site doesn't have, published, from the site template. Ones already there are left alone.",
            content: json(eventPagesStatusSchema),
          },
          401: errorResponse("Sign in to continue"),
          403: errorResponse("Admins only"),
        },
      }),
      async (c) => {
        const { created: added } = await pages.installTemplate(
          c.get("session").user.id,
          { only: [...eventPageSlugList] },
        );
        c.set("auditDetails", { added });
        return c.json(await pagesStatus(), 200);
      },
    );
}
