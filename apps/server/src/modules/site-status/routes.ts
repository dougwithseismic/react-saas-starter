/*
 * Coming soon and maintenance mode (PRD 92): Admin → Site settings → Site
 * status, whole-site preview links, Keep open on a page, and what the
 * public site asks. Owners and admins change the status; the read-only
 * demo sees it (requireAdmin refuses its writes).
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  pageKeepOpenInputSchema,
  pageKeepOpenSchema,
  publicSiteStatusSchema,
  sitePreviewLinkCreatedSchema,
  sitePreviewLinksSchema,
  siteStatusInputSchema,
  siteStatusSchema,
} from "@repo/contracts";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { maskedJson } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import type { SiteGate } from "./gate.js";
import { type SiteStatusService, stateDetails } from "./service.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Site status"];
const noStore = "private, no-store";

export function siteStatusRoutes(
  auth: Auth,
  status: SiteStatusService,
  gate: SiteGate,
  /** Whether the server renders pages (`WEB_TEMPLATE_URL` is set). */
  { rendering = false }: { rendering?: boolean } = {},
) {
  const admin = async () => ({ ...(await status.admin()), rendering });
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/site/status", requireAdmin(auth));
  app.use("/admin/site/preview-links", requireAdmin(auth));
  app.use("/admin/site/preview-links/*", requireAdmin(auth));
  // Who changed it and who made each link, masked for a read-only account.
  for (const path of ["/admin/site/status", "/admin/site/preview-links"])
    app.use(
      path,
      maskedJson((body, privacy) => privacy.who(body)),
    );
  app.use("/admin/pages/:pageId/keep-open", requireAdmin(auth));
  // Guessing tokens gets nowhere fast.
  app.use("/site/preview/*", rateLimit({ limit: 30, windowMs: 10 * 60_000 }));
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/site/status",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Whether the site is live, coming soon or in maintenance, with its launch or back-by time, who changed it last, the two system pages and the pages that stay open",
            content: json(siteStatusSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await admin(), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/site/status",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(siteStatusInputSchema) },
        },
        responses: {
          200: {
            description:
              "Switches the site's status; the next request to any page sees it",
            content: json(siteStatusSchema),
          },
          400: errorResponse("A launch or back-by time isn't valid"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { from, to } = await status.set(actor(c), c.req.valid("json"));
        c.set("auditDetails", {
          from: from.mode,
          to: to.mode,
          ...stateDetails(to),
        });
        return c.json(await admin(), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/site/preview-links",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The live whole-site preview links, newest first: when each expires and who made it. Their addresses are never shown again.",
            content: json(sitePreviewLinksSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json({ links: await status.links() }, 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/site/preview-links",
        tags,
        security: signedIn,
        responses: {
          201: {
            description:
              "A link that shows anyone the whole site for 7 days while it isn't live. Its address is sent this once.",
            content: json(sitePreviewLinkCreatedSchema),
          },
          409: errorResponse("There are as many live links as there may be"),
          ...adminErrors,
        },
      }),
      async (c) => c.json(await status.createLink(actor(c)), 201),
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/site/preview-links/{linkId}",
        tags,
        security: signedIn,
        request: { params: z.object({ linkId: z.string().max(100) }) },
        responses: {
          204: {
            description:
              "The link no longer opens the site; whoever used it sees the system page",
          },
          404: errorResponse("No such link"),
          ...adminErrors,
        },
      }),
      async (c) => {
        await status.revokeLink(c.req.valid("param").linkId);
        return c.body(null, 204);
      },
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/pages/{pageId}/keep-open",
        tags,
        security: signedIn,
        request: {
          params: z.object({ pageId: z.string().max(100) }),
          body: { required: true, content: json(pageKeepOpenInputSchema) },
        },
        responses: {
          200: {
            description:
              "Keeps the page open while the site is in coming soon or maintenance mode, or stops. It takes effect at once.",
            content: json(pageKeepOpenSchema),
          },
          400: errorResponse("The page has no address of its own"),
          404: errorResponse("No such page"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId } = c.req.valid("param");
        const { keepOpen } = c.req.valid("json");
        const result = await status.setKeepOpen(actor(c), pageId, keepOpen);
        c.set("auditDetails", { keepOpen });
        return c.json(result, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/site/status",
        tags,
        responses: {
          200: {
            description:
              "Whether the site is live, and whether this visitor sees the coming soon or maintenance page instead of it. Public; never cached.",
            content: json(publicSiteStatusSchema),
          },
        },
      }),
      async (c) => {
        const { mode } = await status.current();
        c.header("Cache-Control", noStore);
        return c.json(
          {
            mode,
            closed: mode !== "live" && !(await gate.seesRealSite(c)),
          },
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/site/preview/{token}",
        tags,
        request: { params: z.object({ token: z.string().max(100) }) },
        responses: {
          302: {
            description:
              "Opens a whole-site preview link: a cookie lets this browser see the site until the link expires, then the home page. A link that doesn't open goes to the home page without one.",
          },
        },
      }),
      async (c) => {
        const { token } = c.req.valid("param");
        const expires = await status.openLink(token);
        if (expires) gate.admit(c, token, expires);
        c.header("Cache-Control", noStore);
        c.header("Referrer-Policy", "no-referrer");
        c.header("X-Robots-Tag", "noindex, nofollow");
        return c.redirect("/", 302);
      },
    );
}
