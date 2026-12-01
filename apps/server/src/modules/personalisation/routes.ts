import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  deviceClass,
  opensAdmin,
  type PageContent,
  pagePersonaliseRequestSchema,
  pagePersonaliseSchema,
  pageRuleCreateSchema,
  pageRuleListQuerySchema,
  pageRuleListSchema,
  type SitePaywall,
} from "@repo/contracts";
import type { Context } from "hono";
import { z } from "zod";
import type { Environment } from "../../config/env.js";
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
import { type CountryHeader, visitorCountry } from "../experiments/country.js";
import { publicLimit } from "../experiments/routes.js";
import { ensureVisitor } from "../experiments/visitor.js";
import type { PageAccess } from "../pages/gate.js";
import type { PageRules } from "./service.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Pages"];

export function pageRuleRoutes(
  auth: Auth,
  rules: PageRules,
  env: Pick<Environment, "NODE_ENV">,
  limits: { limit: number; windowMs: number } = publicLimit,
  // The proxy's country header named in Site settings (PRD 61).
  countryHeader?: CountryHeader,
  // Who may see a password-protected page (PRD 80).
  access?: PageAccess,
  // Members-only content (PRD 94): an audience's content is sealed as its
  // page is, with the paywalls its locks show.
  seal?: (
    c: Context<AppEnv>,
    slug: string,
    content: PageContent,
  ) => Promise<{ content: PageContent; paywalls: SitePaywall[] }>,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/page-rules", requireAdmin(auth));
  app.use("/admin/page-rules/*", requireAdmin(auth));
  app.use("/site/personalise", rateLimit(limits));
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/page-rules",
        tags,
        security: signedIn,
        request: { query: pageRuleListQuerySchema },
        responses: {
          200: {
            description:
              "The audiences shown a variant instead of the page, newest first, for a page or a test",
            content: json(pageRuleListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await rules.list(c.req.valid("query")), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/page-rules",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(pageRuleCreateSchema) },
        },
        responses: {
          200: {
            description:
              "Shows a finished page test's variant to one device, source or country, replacing any rule for that audience; returns the test's rules",
            content: json(pageRuleListSchema),
          },
          400: errorResponse("The test or variant can't be shown this way"),
          404: errorResponse("The test or variant doesn't exist"),
          409: errorResponse("The test hasn't finished, or is sample data"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await rules.create(c.req.valid("json"), c.get("session").user.id),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/page-rules/{ruleId}",
        tags,
        security: signedIn,
        request: {
          params: z.object({ ruleId: z.string().min(1).max(200) }),
        },
        responses: {
          204: { description: "The audience gets the published page again" },
          404: errorResponse("The rule doesn't exist"),
          ...adminErrors,
        },
      }),
      async (c) => {
        await rules.remove(c.req.valid("param").ruleId);
        return c.body(null, 204);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/site/personalise",
        tags,
        request: {
          body: { required: true, content: json(pagePersonaliseRequestSchema) },
        },
        responses: {
          200: {
            description:
              "The content this visitor's audience is shown on a page, or null for the page as published. Bots and admins always get null. Public.",
            content: json(pagePersonaliseSchema),
          },
          429: errorResponse("Too many requests from this address"),
        },
      }),
      async (c) => {
        const body = c.req.valid("json");
        const headers = c.req.raw.headers;
        const who = ensureVisitor(c, env.NODE_ENV === "production");
        // Shared with the password check, so it's looked up once.
        const session = await requestSession(c, auth);
        c.header("Cache-Control", "no-store");
        const matched = await rules.match({
          slug: body.slug,
          allows: access && ((gate) => access.allows(c, gate)),
          visitorId: who.id,
          bot: who.bot,
          admin: opensAdmin(session?.user.role),
          device: deviceClass(headers.get("user-agent")),
          referrer: body.referrer,
          country: await visitorCountry(headers, countryHeader),
        });
        if (!matched.content || !seal) return c.json(matched, 200);
        const sealed = await seal(c, body.slug, matched.content);
        return c.json(
          {
            ...matched,
            content: sealed.content,
            ...(sealed.paywalls.length ? { paywalls: sealed.paywalls } : {}),
          },
          200,
        );
      },
    );
}
