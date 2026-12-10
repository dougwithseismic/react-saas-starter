/*
 * An abandoned checkout's resume link (PRD 151): /checkout/resume/<token>
 * reads what it would bring back (never taking it: mail scanners open
 * links), then the shopper's click takes it, fills their cart and the page
 * goes on to checkout.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { checkoutResumedSchema, checkoutResumeSchema } from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { errorResponse, invalidRequest, json } from "../../lib/openapi.js";
import type { Auth } from "../auth/auth.js";
import type { Checkout } from "./checkout.js";
import {
  type CheckoutRouteOptions,
  cartOwnerOf,
  rememberCart,
} from "./checkout-routes.js";
import type { Recovery } from "./recovery.js";

const tags = ["Store"];
const tokenParams = z.object({ token: z.string().min(1).max(200) });
const gone = {
  used: "That link has been used: it opens your cart once.",
  expired: "That link has expired.",
  missing: "That link isn't one of ours.",
  bought: "You've ordered since, so that link has closed.",
} as const;

export function recoveryRoutes(
  auth: Auth,
  recovery: Recovery,
  checkout: Pick<Checkout, "restart">,
  options: Pick<CheckoutRouteOptions, "secret" | "secure">,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/store/checkout/resume/{token}",
        tags,
        request: { params: tokenParams },
        responses: {
          200: {
            description:
              "What an abandoned checkout's resume link would put back in the cart: each line at today's price, with why one won't come back as it was, and the code it brings. Or that it was used, has expired, isn't one, or that they've ordered since. Reading never takes the link.",
            content: json(checkoutResumeSchema),
          },
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        return c.json(await recovery.view(c.req.valid("param").token), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/store/checkout/resume/{token}",
        tags,
        request: { params: tokenParams },
        responses: {
          200: {
            description:
              "Taken, once: the visitor's cart holds the order's lines again at today's prices and stock (one already in it isn't doubled), with the link's code on it. `notices` says what didn't come back. Checkout opens from the cart.",
            content: json(checkoutResumedSchema),
          },
          404: errorResponse("Not a resume link"),
          410: errorResponse("Used already, expired, or they've ordered since"),
        },
      }),
      async (c) => {
        const taken = await recovery.claim(c.req.valid("param").token);
        if (taken.status !== "ready")
          throw new HTTPException(taken.status === "missing" ? 404 : 410, {
            message: gone[taken.status],
          });
        try {
          const filled = await checkout.restart(
            await cartOwnerOf(c, auth, options.secret),
            taken.lines,
            { id: taken.linkId, code: taken.code },
          );
          await rememberCart(c, filled, options);
          return c.json({ notices: filled.notices }, 200);
        } catch (error) {
          // Not filled: the link can be tried again.
          await recovery.release(taken.linkId);
          throw error;
        }
      },
    );
}
