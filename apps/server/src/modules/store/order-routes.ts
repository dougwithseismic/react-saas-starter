import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  accountOrderListSchema,
  accountOrderSchema,
  adminOrderListQuerySchema,
  adminOrderListSchema,
  adminOrderSchema,
  orderCancelSchema,
  orderChangeSchema,
  orderFulfilSchema,
  orderNoteSchema,
  orderRefundSchema,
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
import { requireAdmin } from "../../middleware/admin.js";
import { authenticated } from "../../middleware/authenticated.js";
import type { Auth } from "../auth/auth.js";
import type { OrderAdmin } from "./order-admin.js";
import { orderRecoveryShown, orderRowShown, orderShown } from "./privacy.js";

const tags = ["Store"];
const orderParams = z.object({ orderId: z.string().min(1).max(100) });
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse(
    "Only admins can open the admin panel; viewers can't change orders",
  ),
  404: errorResponse("That order doesn't exist"),
};
const noStore = "private, no-store";
const binary = {
  "application/octet-stream": {
    schema: { type: "string" as const, format: "binary" },
  },
};

/**
 * Admin → Store → Orders (PRD 93, part C), the buyer's Account → Orders,
 * and digital items' downloads. Payment is never written here: a refund
 * asks Stripe, and Stripe's webhook marks the order refunded.
 */
export function orderRoutes(auth: Auth, orders: OrderAdmin) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/store/orders", requireAdmin(auth));
  app.use("/admin/store/orders/*", requireAdmin(auth));
  app.use("/account/orders", authenticated(auth));
  app.use("/account/orders/*", authenticated(auth));
  const change = (description: string) => ({
    200: { description, content: json(orderChangeSchema) },
    ...adminErrors,
    409: errorResponse("The order can't do that now (already fulfilled, say)"),
  });
  return (
    app
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/store/orders",
          tags,
          security: signedIn,
          request: { query: adminOrderListQuerySchema },
          responses: {
            200: {
              description:
                "Orders that got as far as payment, newest first, 25 a page, with how many each filter holds. `q` matches the number, email, name or id; `status` is paid (to fulfil), fulfilled, refunded or cancelled",
              content: json(adminOrderListSchema),
            },
            401: adminErrors[401],
            403: adminErrors[403],
          },
        }),
        async (c) => {
          const privacy = privacyOf(c);
          const query = c.req.valid("query");
          const list = await orders.list({
            ...query,
            sampleOnly: privacy.limitsSearch(query.q),
          });
          return c.json(
            {
              ...list,
              items: list.items.map((row) => orderRowShown(row, privacy)),
              ...(list.recovery
                ? { recovery: orderRecoveryShown(list.recovery, privacy) }
                : {}),
            },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/store/orders/{orderId}",
          tags,
          security: signedIn,
          request: { params: orderParams },
          responses: {
            200: {
              description:
                "An order: its items, customer, address, payment, timeline and notes, and what can be done with it",
              content: json(adminOrderSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            orderShown(
              await orders.get(c.req.valid("param").orderId),
              privacyOf(c),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/store/orders/{orderId}/fulfil",
          tags,
          security: signedIn,
          request: {
            params: orderParams,
            body: { required: true, content: json(orderFulfilSchema) },
          },
          responses: change(
            "Marked fulfilled, with any tracking number and link; raises `order.fulfilled` and, with `notify`, emails the buyer that it's on its way. Admins only",
          ),
        }),
        async (c) =>
          c.json(
            await orders.fulfil(
              c.get("session").user.id,
              c.req.valid("param").orderId,
              c.req.valid("json"),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/store/orders/{orderId}/cancel",
          tags,
          security: signedIn,
          request: {
            params: orderParams,
            body: { required: true, content: json(orderCancelSchema) },
          },
          responses: {
            ...change(
              "Cancelled: with `refund`, Stripe is asked to refund what's left first (the order shows it once Stripe's webhook confirms); with `restock`, tracked items go back in stock. Raises `order.cancelled`. Admins only",
            ),
            400: errorResponse(
              "Stripe refused the refund; the order is as it was",
            ),
            502: errorResponse(
              "Stripe turned the request down, or didn't answer (then whether it refunded isn't known, and trying again is safe); the order is as it was",
            ),
            503: errorResponse("Stripe isn't connected, so it can't refund"),
          },
        }),
        async (c) => {
          const { revoked, ...change } = await orders.cancel(
            c.get("session").user.id,
            c.req.valid("param").orderId,
            c.req.valid("json"),
          );
          // What its bundles granted, taken back (part D1).
          if (revoked) c.set("auditDetails", { revoked });
          return c.json(change, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/store/orders/{orderId}/refund",
          tags,
          security: signedIn,
          request: {
            params: orderParams,
            body: { required: true, content: json(orderRefundSchema) },
          },
          responses: {
            ...change(
              "Asks Stripe to refund part or all of what's left, less refunds Stripe hasn't confirmed yet, in the smallest unit. The order is marked refunded when Stripe's webhook confirms, never here. The same `key` again is the same refund, recorded once. Admins only",
            ),
            400: errorResponse(
              "More than is left to refund, or Stripe refused it",
            ),
            409: errorResponse(
              "Stripe is already handling this refund, or a different one under the same key",
            ),
            502: errorResponse(
              "Stripe turned the request down, or didn't answer (then whether it refunded isn't known, and trying again with the same key is safe)",
            ),
            503: errorResponse("Stripe isn't connected, so it can't refund"),
          },
        }),
        async (c) => {
          const { repeated, revoked, ...change } = await orders.refund(
            c.get("session").user.id,
            c.req.valid("param").orderId,
            c.req.valid("json"),
          );
          // The same refund again changed nothing: no second audit entry.
          // Grants it took back (part D1) are always recorded.
          if (revoked.length) c.set("auditDetails", { revoked });
          else if (repeated) c.set("auditSkip", true);
          return c.json(change, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/store/orders/{orderId}/downloads",
          tags,
          security: signedIn,
          request: { params: orderParams },
          responses: {
            ...change(
              "Emails the buyer fresh download links for its digital items, through the order email: for a buyer who checked out signed out, whose links have expired. Admins only",
            ),
            502: errorResponse("The email didn't send"),
            503: errorResponse("Order emails aren't set up"),
          },
        }),
        async (c) =>
          c.json(
            await orders.resendDownloads(
              c.get("session").user.id,
              c.req.valid("param").orderId,
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/store/orders/{orderId}/notes",
          tags,
          security: signedIn,
          request: {
            params: orderParams,
            body: { required: true, content: json(orderNoteSchema) },
          },
          responses: {
            200: {
              description:
                "A note on the order's timeline, for the team: the buyer never sees it. Admins only",
              content: json(orderChangeSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await orders.note(
              c.get("session").user.id,
              c.req.valid("param").orderId,
              c.req.valid("json").note,
            ),
            200,
          ),
      )
      // --- Account → Orders ---------------------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/account/orders",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "The signed-in buyer's own orders, newest first. Orders placed signed out, with the same email, aren't included",
              content: json(accountOrderListSchema),
            },
            401: errorResponse("Sign in to continue"),
          },
        }),
        async (c) => {
          c.header("Cache-Control", noStore);
          return c.json(await orders.mine(c.get("session").user.id), 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/account/orders/{orderId}",
          tags,
          security: signedIn,
          request: { params: orderParams },
          responses: {
            200: {
              description:
                "One of the buyer's own orders, with its tracking and fresh download links for its digital items",
              content: json(accountOrderSchema),
            },
            401: errorResponse("Sign in to continue"),
            404: errorResponse("Not one of your orders"),
          },
        }),
        async (c) => {
          c.header("Cache-Control", noStore);
          c.header("Referrer-Policy", "no-referrer");
          return c.json(
            await orders.mineOne(
              c.get("session").user.id,
              c.req.valid("param").orderId,
            ),
            200,
          );
        },
      )
      // --- Downloads ----------------------------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/store/downloads/{token}",
          tags,
          request: {
            params: z.object({ token: z.string().min(1).max(500) }),
          },
          responses: {
            200: {
              description:
                "A digital item's file, by the signed, expiring link from the confirmation email or Account → Orders. The order is checked on every download",
              content: binary,
            },
            404: errorResponse("The link isn't valid"),
            410: errorResponse(
              "The link has expired, or the order was cancelled or refunded",
            ),
          },
        }),
        async (c) => {
          const file = await orders.download(c.req.valid("param").token);
          const headers = {
            "Content-Type": file.mime,
            "Content-Length": String(file.size),
            "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
            "Cache-Control": noStore,
            "Referrer-Policy": "no-referrer",
            "X-Robots-Tag": "noindex",
          };
          // Hono answers HEAD with this handler: no need to open the file.
          if (c.req.method === "HEAD") return c.body(null, 200, headers);
          return c.body(await file.open(), 200, headers);
        },
      )
  );
}
