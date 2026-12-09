import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  anyPageSlugSchema,
  deviceClass,
  experimentActionSchema,
  experimentApplyRequestSchema,
  experimentApplySchema,
  experimentAssignRequestSchema,
  experimentAssignResponseSchema,
  experimentAudienceSchema,
  experimentConvertResponseSchema,
  experimentConvertSchema,
  experimentCreateSchema,
  experimentDashboardSchema,
  experimentLinkResultsSchema,
  experimentListSchema,
  experimentRebaseResponseSchema,
  experimentRebaseSchema,
  experimentResultsSchema,
  experimentSchema,
  experimentSegmentResultsSchema,
  experimentUpdateSchema,
  experimentVariantContentSchema,
  growthOpportunitiesSchema,
  isReadOnly,
  type PageContent,
  pageExperimentListSchema,
  type SitePaywall,
} from "@repo/contracts";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { Environment } from "../../config/env.js";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import { readLinkToken } from "../links/token.js";
import { type CountryHeader, visitorCountry } from "./country.js";
import type { Opportunities } from "./opportunities.js";
import type { Experiments } from "./service.js";
import { ensureVisitor } from "./visitor.js";

const experimentParams = z.object({ experimentId: z.string().min(1).max(200) });
const variantParams = experimentParams.extend({
  variantId: z.string().min(1).max(200),
});
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Experiments"];

// Assign and convert are public and write to the database: a visitor's
// browser calls each once or twice per page view.
export const publicLimit = { limit: 120, windowMs: 60_000 };

/**
 * The variant to promote, from an optional body: the editor's older "apply
 * the winner" call sends none, so the body isn't validated by the route.
 */
async function applyVariant(c: Context) {
  const raw = await c.req.text();
  if (!raw.trim()) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new HTTPException(400, { message: "Send JSON" });
  }
  const parsed = experimentApplyRequestSchema.safeParse(value);
  if (!parsed.success)
    throw new HTTPException(400, { message: "variantId must be a variant id" });
  return parsed.data.variantId;
}

export function experimentRoutes(
  auth: Auth,
  experiments: Experiments,
  // The server secret verifies a short link's token (PRD 149); without it
  // tokens are ignored.
  env: Pick<Environment, "NODE_ENV"> &
    Partial<Pick<Environment, "BETTER_AUTH_SECRET">>,
  limits: { limit: number; windowMs: number } = publicLimit,
  // The proxy's country header named in Site settings (PRD 61).
  countryHeader?: CountryHeader,
  // What to test next (PRD 65); the same service get_growth_opportunities
  // calls.
  opportunities?: Pick<Opportunities, "list">,
  // Members-only content (PRD 94): a page test's variant is sealed as its
  // page is, so a locked page's variant never carries what's locked; with
  // the paywalls its locks show.
  sealVariant?: (
    c: Context<AppEnv>,
    experimentId: string,
    content: PageContent,
  ) => Promise<{ content: PageContent; paywalls: SitePaywall[] }>,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  const limited = rateLimit(limits);
  app.use("/experiments/assign", limited);
  app.use("/experiments/convert", limited);
  app.use("/admin/experiments", requireAdmin(auth));
  app.use("/admin/experiments/*", requireAdmin(auth));
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;

  // The visitor's id from the exp_vid cookie, set when missing (not for
  // bots, which are never stored), and whether the request is from an admin
  // or a bot. A read-only account (the shared demo anyone opens from a
  // feature page, PRD 106) is the signed-out visitor it is on the public
  // site: assigned and counted, with no account linked. Only to preview a
  // variant by key, as the admin panel's preview links do, does it look as
  // an admin does, and then it isn't counted.
  async function visitor(c: Context<AppEnv>) {
    const headers = c.req.raw.headers;
    const { id, bot } = ensureVisitor(c, env.NODE_ENV === "production");
    const session = headers.get("cookie")
      ? await auth.api.getSession({ headers })
      : null;
    const role = session?.user.role;
    return {
      id,
      bot,
      admin: role === "admin",
      viewer: isReadOnly(role),
      userId: isReadOnly(role) ? null : (session?.user.id ?? null),
    };
  }

  return app
    .openapi(
      createRoute({
        method: "post",
        path: "/experiments/assign",
        tags,
        request: {
          body: {
            required: true,
            content: json(experimentAssignRequestSchema),
          },
        },
        responses: {
          200: {
            description:
              "The visitor's variant of each running experiment, the same one every time. Sets the exp_vid cookie when missing. Bots and admins are never counted; admins may preview a variant by key. A read-only account is counted as a signed-out visitor, except while it previews. With `linkToken` (the `lt` a short link adds), the assignment keeps the link; a new visitor to a running test the link pins sees the pinned variant and is kept out of the test's results, while someone already assigned keeps their variant. A bad or expired token is ignored. Public.",
            content: json(experimentAssignResponseSchema),
          },
          400: errorResponse("The request is not valid"),
          429: errorResponse("Too many requests from this address"),
        },
      }),
      async (c) => {
        const body = c.req.valid("json");
        const who = await visitor(c);
        const assignments = await experiments.assign({
          experimentIds: body.experimentIds,
          preview: body.preview,
          visitorId: who.id ?? "",
          userId: who.userId,
          bot: who.bot || !who.id,
          admin:
            who.admin ||
            (who.viewer && Object.keys(body.preview ?? {}).length > 0),
          device: deviceClass(c.req.header("user-agent")),
          referrer: body.referrer,
          country: await visitorCountry(c.req.raw.headers, countryHeader),
          // The short link that sent them; a bad or expired token is an
          // ordinary visit.
          link: env.BETTER_AUTH_SECRET
            ? readLinkToken(body.linkToken, env.BETTER_AUTH_SECRET)
            : null,
        });
        if (sealVariant)
          for (const assignment of assignments)
            if (assignment.content) {
              const sealed = await sealVariant(
                c,
                assignment.experimentId,
                assignment.content,
              );
              assignment.content = sealed.content;
              if (sealed.paywalls.length) assignment.paywalls = sealed.paywalls;
            }
        c.header("Cache-Control", "no-store");
        return c.json({ assignments }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/experiments/convert",
        tags,
        request: {
          body: { required: true, content: json(experimentConvertSchema) },
        },
        responses: {
          200: {
            description:
              "Counts a click or visit goal once for the visitor's variant. counted is false when the visitor has no assignment, already converted, or the experiment isn't running with a browser goal. Public.",
            content: json(experimentConvertResponseSchema),
          },
          400: errorResponse("The request is not valid"),
          429: errorResponse("Too many requests from this address"),
        },
      }),
      async (c) => {
        const { experimentId } = c.req.valid("json");
        const who = await visitor(c);
        const counted =
          who.id && !who.bot && !who.admin
            ? await experiments.convert(experimentId, who.id)
            : false;
        c.header("Cache-Control", "no-store");
        return c.json({ counted }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/experiments",
        tags,
        security: signedIn,
        request: {
          query: z.object({ pageId: z.string().min(1).max(200).optional() }),
        },
        responses: {
          200: {
            description:
              "Every experiment, most recently changed first, optionally for one page",
            content: json(experimentListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          { experiments: await experiments.list(c.req.valid("query").pageId) },
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/experiments/on-page",
        tags,
        security: signedIn,
        request: {
          // Any page's address, reserved or not: the store's and the
          // courses' pages (PRDs 93, 99) live under reserved ones.
          query: z.object({ slug: anyPageSlugSchema }),
        },
        responses: {
          200: {
            description:
              "The running, paused and draft tests on a page, and section tests in the site's header and footer, with each variant's name and a page test's content, for the preview bar on the live site (PRD 84)",
            content: json(pageExperimentListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        return c.json(
          { experiments: await experiments.onPage(c.req.valid("query").slug) },
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/experiments/dashboard",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Every experiment with its leader, progress and flags, and activity across experiments over the last 30 days",
            content: json(experimentDashboardSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await experiments.dashboard(), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/experiments/opportunities",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "What to test next and why, best first: published pages with traffic and no test, pages converting well below the site's median, finished tests' winners and leaders not yet on the page, tests worth retrying, and audiences where a variant led. Ranked on the server from the last 30 days of page views and sign-ups and the last 90 days of finished tests; each item has its numbers, a reason, a next step and a prompt for a connected agent. The same list as the get_growth_opportunities agent tool. Reads only.",
            content: json(growthOpportunitiesSchema),
          },
          ...adminErrors,
          503: errorResponse("Opportunities aren't available on this server"),
        },
      }),
      async (c) => {
        if (!opportunities)
          throw new HTTPException(503, {
            message: "Opportunities aren't available on this server",
          });
        return c.json(await opportunities.list(), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/experiments",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(experimentCreateSchema) },
        },
        responses: {
          201: {
            description:
              "A draft experiment with a control and Variant B at 50/50. A page variant starts as a copy of the published page; with a template, Variant B already carries the change (a new headline, a new button label counted by its clicks, or a highlighted pricing plan).",
            content: json(experimentSchema),
          },
          400: errorResponse("The experiment is not valid"),
          404: errorResponse("No such page"),
          422: errorResponse("The page has nothing the template can change"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await experiments.create(actor(c), c.req.valid("json")), 201),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/experiments/{experimentId}",
        tags,
        security: signedIn,
        request: { params: experimentParams },
        responses: {
          200: {
            description: "An experiment with its variants",
            content: json(experimentSchema),
          },
          404: errorResponse("No such experiment"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await experiments.get(c.req.valid("param").experimentId), 200),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/experiments/{experimentId}",
        tags,
        security: signedIn,
        request: {
          params: experimentParams,
          body: { required: true, content: json(experimentUpdateSchema) },
        },
        responses: {
          200: {
            description:
              "The experiment after the change. Variants, goal, allocation, reward and context change only while it is a draft; reward and context are for bandits.",
            content: json(experimentSchema),
          },
          400: errorResponse("The change is not valid"),
          404: errorResponse("No such experiment"),
          409: errorResponse(
            "The test has started, so that is locked, or a variant holds an instance of a component that no longer exists",
          ),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await experiments.update(
            c.req.valid("param").experimentId,
            c.req.valid("json"),
            actor(c),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/experiments/{experimentId}/variants/{variantId}/content",
        tags,
        security: signedIn,
        request: {
          params: variantParams,
          body: {
            required: true,
            content: json(experimentVariantContentSchema),
          },
        },
        responses: {
          200: {
            description:
              "Saves a page variant's tree while the test is a draft, and returns the experiment",
            content: json(experimentSchema),
          },
          400: errorResponse(
            "The tree is not valid, or the variant is the control or in a block test",
          ),
          404: errorResponse("No such experiment or variant"),
          409: errorResponse(
            "The test has started, so variants are locked, or the tree holds an instance of a component that no longer exists",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { experimentId, variantId } = c.req.valid("param");
        return c.json(
          await experiments.setVariantContent(
            experimentId,
            variantId,
            c.req.valid("json").content,
            actor(c),
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/experiments/{experimentId}/variants/{variantId}/rebase",
        tags,
        security: signedIn,
        request: {
          params: variantParams,
          body: { required: true, content: json(experimentRebaseSchema) },
        },
        responses: {
          200: {
            description:
              "Copies a draft page variant onto the page visitors see now. With keepChanges, the variant's own edits are replayed on top, keeping the variant's version wherever both changed the same thing (counted in conflicts); without, the variant starts over as a plain copy.",
            content: json(experimentRebaseResponseSchema),
          },
          400: errorResponse("The variant is the control or in a block test"),
          404: errorResponse("No such experiment or variant"),
          409: errorResponse(
            "The test has started, or the edits can't be replayed on the page",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { experimentId, variantId } = c.req.valid("param");
        return c.json(
          await experiments.rebase(
            experimentId,
            variantId,
            c.req.valid("json").keepChanges,
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/experiments/{experimentId}",
        tags,
        security: signedIn,
        request: { params: experimentParams },
        responses: {
          204: { description: "The experiment and its results are gone" },
          404: errorResponse("No such experiment"),
          409: errorResponse("Only a draft or completed test can be deleted"),
          ...adminErrors,
        },
      }),
      async (c) => {
        await experiments.remove(c.req.valid("param").experimentId);
        return c.body(null, 204);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/experiments/{experimentId}/duplicate",
        tags,
        security: signedIn,
        request: { params: experimentParams },
        responses: {
          201: {
            description:
              'A new draft with the same page, goal, allocation and variants, named "… (copy)". Nothing is counted yet; a block test\'s copy needs its own Split test block on the page.',
            content: json(experimentSchema),
          },
          404: errorResponse("No such experiment"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await experiments.duplicate(
            actor(c),
            c.req.valid("param").experimentId,
          ),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/experiments/{experimentId}/action",
        tags,
        security: signedIn,
        request: {
          params: experimentParams,
          body: { required: true, content: json(experimentActionSchema) },
        },
        responses: {
          200: {
            description:
              "Starts (the page must be published), pauses, resumes or completes the test",
            content: json(experimentSchema),
          },
          400: errorResponse("The action is not valid"),
          404: errorResponse("No such experiment"),
          409: errorResponse("The test can't do that from its current status"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await experiments.act(
            c.req.valid("param").experimentId,
            c.req.valid("json"),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/experiments/{experimentId}/results",
        tags,
        security: signedIn,
        request: { params: experimentParams },
        responses: {
          200: {
            description:
              "Per-variant visitors, conversions, rate with a 95% interval, uplift, chances to beat the control and to be best, traffic share, the daily series and a suggested winner",
            content: json(experimentResultsSchema),
          },
          404: errorResponse("No such experiment"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await experiments.results(c.req.valid("param").experimentId),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/experiments/{experimentId}/segments",
        tags,
        security: signedIn,
        request: {
          params: experimentParams,
          query: z.object({ segment: experimentAudienceSchema }),
        },
        responses: {
          200: {
            description:
              "The results split by device (from the user agent at assignment), by where visitors first came from (search, social, direct, other), by country (from the proxy header named in Site settings; small countries added up as other), or by the short link or QR code that brought them (each link's id, with its name as `label`, most visitors first; `unknown` for visitors no link brought), each group with the same per-variant numbers as the whole test and whether every arm has enough visitors to read",
            content: json(experimentSegmentResultsSchema),
          },
          404: errorResponse("No such experiment"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await experiments.segments(
            c.req.valid("param").experimentId,
            c.req.valid("query").segment,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/experiments/{experimentId}/links",
        tags,
        security: signedIn,
        request: { params: experimentParams },
        responses: {
          200: {
            description:
              "Results by link (PRD 149): for each short link that brought visitors the test assigned, its visitors, conversions and rate per variant, most visitors first; apart, the visitors links pinned to a variant (never in the test's results), by link and variant; and how many of the test's assignments were pinned.",
            content: json(experimentLinkResultsSchema),
          },
          404: errorResponse("No such experiment"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await experiments.linkResults(c.req.valid("param").experimentId),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/experiments/{experimentId}/apply",
        tags,
        security: signedIn,
        // The optional { variantId } body is read by applyVariant.
        request: { params: experimentParams },
        responses: {
          200: {
            description:
              "Writes a variant into the page's draft, ready to publish: its page tree, or its arm in place of the split test block. Without a variantId it's the winner, and a running test applies its suggested winner. A variantId promotes that variant of a completed test, winner or not.",
            content: json(experimentApplySchema),
          },
          404: errorResponse("No such experiment, or no such variant in it"),
          409: errorResponse(
            "The test has no winner yet, isn't completed, or the page has no split test block for it",
          ),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await experiments.apply(
            actor(c),
            c.req.valid("param").experimentId,
            await applyVariant(c),
          ),
          200,
        ),
    );
}
