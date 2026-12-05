import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminGiftListSchema,
  adminListQuerySchema,
  giftCheckoutInputSchema,
  giftCheckoutSchema,
  giftOffersSchema,
  giftPurchaseListSchema,
  giftRedeemedSchema,
  giftRedeemInputSchema,
  giftViewSchema,
} from "@repo/contracts";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requestSession } from "../../lib/request-session.js";
import { requireAdmin } from "../../middleware/admin.js";
import { authenticated } from "../../middleware/authenticated.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import type { Gifts } from "./gifts.js";

const tags = ["Gifts"];
const tokenParams = z.object({ token: z.string().min(1).max(200) });
const noStore = "private, no-store";

/**
 * Gift memberships (PRD 121): what can be given, buying one, the giver's
 * list, a gift's link and redeeming it; and Admin → Gifts.
 */
export function giftRoutes(auth: Auth, gifts: Gifts) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  // Pricing pages ask for the offers; a link is looked up by its token.
  app.use("/gifts/offers", rateLimit({ limit: 120, windowMs: 60_000 }));
  app.use("/gifts/redeem/*", rateLimit({ limit: 60, windowMs: 60_000 }));
  app.use("/gifts/checkout", authenticated(auth));
  app.use("/gifts/checkout", rateLimit({ limit: 20, windowMs: 60_000 }));
  app.use("/gifts/mine", authenticated(auth));
  app.on("POST", "/gifts/redeem", authenticated(auth));
  app.on("POST", "/gifts/redeem", rateLimit({ limit: 30, windowMs: 60_000 }));
  app.use("/admin/gifts", requireAdmin(auth));

  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/gifts/offers",
        tags,
        responses: {
          200: {
            description:
              "The plans that can be given and each term's price (the plan's monthly price times the months). `enabled` is false while billing is switched off; `emails` says whether recipients are emailed or the giver sends the link",
            content: json(giftOffersSchema),
          },
          429: errorResponse("Too many requests"),
        },
      }),
      async (c) => {
        c.header("Cache-Control", "public, max-age=60");
        return c.json(await gifts.offers(), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/gifts/checkout",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(giftCheckoutInputSchema) },
        },
        responses: {
          200: {
            description:
              "Stripe Checkout's URL for one payment. The gift is paid once Stripe's webhook says so, never here",
            content: json(giftCheckoutSchema),
          },
          400: errorResponse(
            "A plan that can't be given, or a send date more than a year away",
          ),
          401: errorResponse("Authentication required"),
          409: errorResponse("The plan's price isn't set up at Stripe"),
          429: errorResponse("Too many requests"),
          502: errorResponse("Stripe didn't answer"),
          503: errorResponse("Billing is switched off"),
        },
      }),
      async (c) => {
        const { user } = c.get("session");
        const url = await gifts.checkout(
          { id: user.id, email: user.email },
          c.req.valid("json"),
        );
        return c.json({ url }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/gifts/mine",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The gifts the signed-in person bought, newest first, each paid one with its link to send",
            content: json(giftPurchaseListSchema),
          },
          401: errorResponse("Authentication required"),
        },
      }),
      async (c) => {
        c.header("Cache-Control", noStore);
        return c.json(await gifts.mine(c.get("session").user.id), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/gifts/redeem/{token}",
        tags,
        request: { params: tokenParams },
        responses: {
          200: {
            description:
              "A gift as its link shows it: who it's from, their message, and whether it's ready, redeemed or refunded",
            content: json(giftViewSchema),
          },
          404: errorResponse("The link doesn't hold, or the gift isn't paid"),
          429: errorResponse("Too many requests"),
        },
      }),
      async (c) => {
        c.header("Cache-Control", noStore);
        const session = await requestSession(c, auth);
        return c.json(
          await gifts.view(
            c.req.valid("param").token,
            session
              ? {
                  id: session.user.id,
                  activeOrganizationId: (
                    session.session as { activeOrganizationId?: string | null }
                  ).activeOrganizationId,
                }
              : null,
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/gifts/redeem",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(giftRedeemInputSchema) },
        },
        responses: {
          200: {
            description:
              "Redeemed for the workspace chosen (or the only one the person manages with no subscription): its plan for the gift's months, from now or after a running term of the plan. Again by the same person, where it went",
            content: json(giftRedeemedSchema),
          },
          401: errorResponse("Authentication required"),
          403: errorResponse(
            "The chosen workspace isn't one the person owns or administers",
          ),
          404: errorResponse("The link doesn't hold, or the gift isn't paid"),
          409: errorResponse(
            "Redeemed by someone else (GIFT_REDEEMED), refunded (GIFT_REFUNDED), no workspace to take it (NO_WORKSPACE, ALREADY_SUBSCRIBED), or more than one and none chosen (CHOOSE_WORKSPACE)",
          ),
          429: errorResponse("Too many requests"),
        },
      }),
      async (c) => {
        const session = c.get("session");
        const { token, organizationId } = c.req.valid("json");
        return c.json(
          await gifts.redeem(
            token,
            { id: session.user.id },
            {
              organizationId,
              activeOrganizationId: (
                session.session as { activeOrganizationId?: string | null }
              ).activeOrganizationId,
            },
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/gifts",
        tags,
        security: signedIn,
        request: { query: adminListQuerySchema },
        responses: {
          200: {
            description:
              "Admin → Gifts: paid gifts, newest first, with how many were sold, redeemed, waiting and refunded. Admins, and the read-only demo with people masked",
            content: json(adminGiftListSchema),
          },
          401: errorResponse("Authentication required"),
          403: errorResponse("Admins only"),
        },
      }),
      async (c) => {
        return c.json(
          await gifts.adminList(c.req.valid("query"), privacyOf(c)),
          200,
        );
      },
    );
}
