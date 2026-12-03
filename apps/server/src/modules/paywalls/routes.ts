/*
 * Members-only content's routes (PRD 94). Admins set who gets into a page
 * or folder and the default paywall, list what's locked and read a
 * paywall's results; a page's or folder's access is audited as
 * page.access_changed and the default as paywall.default_changed, with
 * the setting before and after (see audit/actions.ts). Visitors start a
 * checkout from a paywall, ask which workspace would pay, and ask whether
 * a page has opened for them after it. Part B: the meter's settings
 * (paywall.meter_changed), an answer's lock (answer.access_changed), the
 * overview of everything locked and what it earns, and "Free with your
 * email" from a paywall.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  analyticsWindowSchema,
  answerAccessInputSchema,
  defaultPaywallInputSchema,
  folderAccessInputSchema,
  lockCheckInputSchema,
  lockCheckSchema,
  lockedPageListSchema,
  meterSettingsSchema,
  pageAccessCheckSchema,
  pageAccessInputSchema,
  pageAccessStateSchema,
  pageUnlockInputSchema,
  pageUnlockSavedSchema,
  pageUnlockStateSchema,
  paywallCheckoutInputSchema,
  paywallEmailInputSchema,
  paywallEmailSchema,
  paywallListSchema,
  paywallOverviewSchema,
  paywallPayerSchema,
  paywallResultsSchema,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import { authenticated } from "../../middleware/authenticated.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import type { publicForms } from "../audience/routes.js";
import type { Auth } from "../auth/auth.js";
import { publicLimit } from "../experiments/routes.js";
import type { Pages } from "../pages/service.js";
import type { Readers } from "./readers.js";
import type { Paywalls } from "./service.js";

const tags = ["Paywalls"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const windowQuery = z.object({
  days: z.string().optional().openapi({ example: "30" }),
});

export function paywallRoutes(
  auth: Auth,
  paywalls: Paywalls,
  pages: Pick<Pages, "get">,
  readers: Pick<Readers, "giveEmail"> | undefined,
  {
    forms,
  }: {
    // The audience's public forms' budget, shared: an address is a signup.
    // Required, so a second mount can't quietly get a budget of its own.
    forms: ReturnType<typeof publicForms>;
  },
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/paywalls", requireAdmin(auth));
  app.use("/admin/paywalls/*", requireAdmin(auth));
  app.use("/admin/pages/:pageId/access", requireAdmin(auth));
  app.use("/admin/pages/:pageId/unlock", requireAdmin(auth));
  app.use("/admin/page-folders/access", requireAdmin(auth));
  app.use("/admin/answers/:answerId/access", requireAdmin(auth));
  // The audience's own budget for its public forms: an address is a signup.
  app.use("/site/paywall-email", forms);
  app.use("/site/paywall-checkout", rateLimit(publicLimit));
  app.use("/site/paywall-checkout", authenticated(auth));
  app.use("/site/paywall-payer", authenticated(auth));
  app.use("/site/page-access", rateLimit(publicLimit));
  app.use("/site/lock-check", rateLimit(publicLimit));
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/paywalls",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Every paywall (an overlay of the kind paywall), oldest first, with which is the site's default and its last 7 days.",
            content: json(paywallListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        return c.json({ paywalls: await paywalls.paywalls() }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/paywalls/locked",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Every page a lock decides (its own access, its folder's, or Locked blocks on its draft), the folders that set access, and the default paywall.",
            content: json(lockedPageListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        return c.json(await paywalls.locked(), 200);
      },
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/paywalls/default",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(defaultPaywallInputSchema) },
        },
        responses: {
          200: {
            description:
              "Chooses the paywall every lock without its own shows, or with null goes back to the first published one.",
            content: json(defaultPaywallInputSchema),
          },
          400: errorResponse("That isn't a paywall"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const change = await paywalls.setDefault(c.req.valid("json").paywall);
        c.set("auditDetails", { before: change.before, after: change.paywall });
        return c.json({ paywall: change.paywall }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/paywalls/overview",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Everything a lock decides (pages and folders, sections with a Locked block, answers) with its rule and lead-ins (free reads, early access), the meter and this month's free reads, the addresses given on paywalls, and what paywalls earned in the last 30 UTC days from their own events.",
            content: json(paywallOverviewSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        return c.json(await paywalls.overview(), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/paywalls/meter",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "How many locked pages and answers a visitor without access may read free each month, on the locks that allow it, for the Access dialogs. 0 is off.",
            content: json(meterSettingsSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        return c.json(await paywalls.meterSettings(), 200);
      },
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/paywalls/meter",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(meterSettingsSchema) },
        },
        responses: {
          200: {
            description:
              "Sets how many locked pages and answers a visitor without access may read free each month, on the locks that allow it. 0 turns free reads off.",
            content: json(meterSettingsSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const change = await paywalls.setMeter(c.req.valid("json"));
        c.set("auditDetails", { before: change.before, after: change.after });
        return c.json(change.after, 200);
      },
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/answers/{answerId}/access",
        tags,
        security: signedIn,
        request: {
          params: z.object({ answerId: z.string().min(1).max(200) }),
          body: { required: true, content: json(answerAccessInputSchema) },
        },
        responses: {
          200: {
            description:
              "Sets who can read an answer's explanation, at once (not a draft change): a rule with its paywall, free reads and early access. Null opens it to everyone. The question and short answer always show.",
            content: json(answerAccessInputSchema),
          },
          400: errorResponse("That isn't a paywall"),
          404: errorResponse("No such answer"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { access } = c.req.valid("json");
        const change = await paywalls.setAnswerAccess(
          c.req.valid("param").answerId,
          access,
        );
        c.set("auditDetails", {
          slug: change.slug,
          before: change.before,
          after: change.after,
        });
        return c.json({ access: change.after }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/paywalls/{paywallId}/results",
        tags,
        security: signedIn,
        request: {
          params: z.object({ paywallId: z.string().min(1).max(200) }),
          query: windowQuery,
        },
        responses: {
          200: {
            description:
              "Its shows, clicks, subscriptions, rate and new monthly revenue over the last 7, 30 or 90 UTC days (30 by default), by day and split by page, plan, device and source. Counted as Admin → Analytics counts.",
            content: json(paywallResultsSchema),
          },
          404: errorResponse("No such paywall"),
          ...adminErrors,
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        const days = analyticsWindowSchema.parse(c.req.valid("query").days);
        return c.json(
          await paywalls.results(c.req.valid("param").paywallId, days),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/pages/{pageId}/access",
        tags,
        security: signedIn,
        request: {
          params: z.object({ pageId: z.string().min(1).max(200) }),
          body: { required: true, content: json(pageAccessInputSchema) },
        },
        responses: {
          200: {
            description:
              "Sets who can see the page, at once (not a draft change): Everyone, or a rule with its paywall and how many sections show above it. Null follows its folder again.",
            content: json(pageAccessStateSchema),
          },
          400: errorResponse(
            "The page can't be locked, or that isn't a paywall",
          ),
          404: errorResponse("No such page"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId } = c.req.valid("param");
        const change = await paywalls.setPageAccess(
          actor(c),
          pageId,
          c.req.valid("json").access,
        );
        c.set("auditDetails", {
          scope: "page",
          slug: change.slug,
          before: change.before,
          after: change.after,
        });
        const page = await pages.get(pageId);
        return c.json(
          {
            access: page.access ?? null,
            accessFolder: page.accessFolder ?? null,
          },
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/pages/{pageId}/unlock",
        tags,
        security: signedIn,
        request: { params: z.object({ pageId: z.string().min(1).max(200) }) },
        responses: {
          200: {
            description:
              "\"Unlock this page\" (part C): the page's own store product, if it has been sold, whether the page is sold now and how many bought it, and the store's currency.",
            content: json(pageUnlockStateSchema),
          },
          404: errorResponse("No such page"),
          ...adminErrors,
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        return c.json(
          await paywalls.pageUnlock(c.req.valid("param").pageId),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/pages/{pageId}/unlock",
        tags,
        security: signedIn,
        request: {
          params: z.object({ pageId: z.string().min(1).max(200) }),
          body: { required: true, content: json(pageUnlockInputSchema) },
        },
        responses: {
          200: {
            description:
              "Sells the page once, at once (not a draft change): makes or prices its own store product (never listed in the shop) and locks the page to people who bought it, with the paywall and what shows above it.",
            content: json(pageUnlockSavedSchema),
          },
          400: errorResponse(
            "The page can't be locked, the price is missing, or that isn't a paywall",
          ),
          404: errorResponse("No such page"),
          409: errorResponse("Every address for the page's product is taken"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId } = c.req.valid("param");
        const change = await paywalls.setPageUnlock(
          actor(c),
          pageId,
          c.req.valid("json"),
        );
        c.set("auditDetails", {
          scope: "page",
          slug: change.slug,
          before: change.before,
          after: change.after,
          productId: change.productId,
          price: change.price,
        });
        const [page, sale] = await Promise.all([
          pages.get(pageId),
          paywalls.pageUnlock(pageId),
        ]);
        return c.json(
          {
            access: page.access ?? null,
            accessFolder: page.accessFolder ?? null,
            ...sale,
          },
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/page-folders/access",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(folderAccessInputSchema) },
        },
        responses: {
          200: {
            description:
              "Sets who can see every page in a folder without its own setting, or removes it with null.",
            content: json(folderAccessInputSchema),
          },
          400: errorResponse("That isn't a paywall"),
          404: errorResponse("No such folder"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { folder, access } = c.req.valid("json");
        const change = await paywalls.setFolderAccess(actor(c), folder, access);
        c.set("auditDetails", {
          scope: "folder",
          folder,
          before: change.before,
          after: change.after,
        });
        return c.json({ folder: change.folder, access: change.after }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/site/paywall-checkout",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(paywallCheckoutInputSchema) },
        },
        responses: {
          200: {
            description:
              "A Stripe Checkout address for the plan, for the workspace /site/paywall-payer names. It comes back to the page with ?paywall=done, and the subscription is credited to the paywall (or to the default, for a lock with none).",
            content: json(z.object({ url: z.string() })),
          },
          400: errorResponse("That isn't a page of this site"),
          401: errorResponse("Sign in to continue"),
          409: errorResponse(
            "The visitor manages no workspace (code NO_WORKSPACE), or every one they manage already has a subscription (code ALREADY_SUBSCRIBED)",
          ),
          429: errorResponse("Too many requests from this address"),
          503: errorResponse("Billing is switched off"),
        },
      }),
      async (c) => {
        c.header("Cache-Control", "no-store");
        return c.json(
          await paywalls.checkout(c.get("session"), c.req.valid("json")),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/site/paywall-email",
        tags,
        request: {
          body: { required: true, content: json(paywallEmailInputSchema) },
        },
        responses: {
          200: {
            description:
              "Free with your email: the address joins the audience through its double opt-in, and the lock opens for this browser session (confirmed: for good). Signed in, it's the account's address; one not verified yet gets state verify and nothing is sent. Public; never kept.",
            content: json(paywallEmailSchema),
          },
          400: errorResponse("Enter a valid email address"),
          429: errorResponse("Too many requests from this address"),
          503: errorResponse("Email signups are off"),
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        if (!readers)
          throw new HTTPException(503, { message: "Email signups are off" });
        return c.json(await readers.giveEmail(c, c.req.valid("json")), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/site/paywall-payer",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Which workspace a paywall's checkout would bill: the first the visitor owns or administers without an open subscription, their active one first. reason says why there's none (no-workspace, or already-subscribed with a link to its billing). Signed in; never kept.",
            content: json(paywallPayerSchema),
          },
          401: errorResponse("Sign in to continue"),
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        return c.json(await paywalls.payer(c.get("session")), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/site/page-access",
        tags,
        request: {
          query: z.object({ path: z.string().max(300).default("/") }),
        },
        responses: {
          200: {
            description:
              "Whether every lock on the page at this address opens for the visitor now. Asked after a paywall's checkout, until the webhook has written the subscription. Public; never kept.",
            content: json(pageAccessCheckSchema),
          },
          429: errorResponse("Too many requests from this address"),
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        return c.json(
          await paywalls.accessCheck(c, c.req.valid("query").path),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/site/lock-check",
        tags,
        request: {
          body: { required: true, content: json(lockCheckInputSchema) },
        },
        responses: {
          200: {
            description:
              "Whether the visitor passes a rule, for <Locked> in a coded page, with the paywall to show when they don't. Public; never kept.",
            content: json(lockCheckSchema),
          },
          429: errorResponse("Too many requests from this address"),
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        return c.json(await paywalls.lockCheck(c, c.req.valid("json")), 200);
      },
    );
}
