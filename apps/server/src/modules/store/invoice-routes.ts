import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminOrderInvoiceSchema,
  invoiceBuyerSchema,
  type StoreInvoice,
  storeInvoiceSchema,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { type Privacy, privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import { type Invoices, invoiceOrderOf, invoiceUrl } from "./invoices.js";

const tags = ["Store"];
const orderParams = z.object({ orderId: z.string().min(1).max(100) });
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse(
    "Only admins can open the admin panel; viewers can't change orders",
  ),
  404: errorResponse("That order has no invoice: it isn't paid in one payment"),
};
const noInvoice = () =>
  new HTTPException(404, {
    message: "That order has no invoice: it isn't paid in one payment",
  });

/** The buyer's details as a read-only account sees them. */
function invoiceShown(invoice: StoreInvoice, privacy: Privacy): StoreInvoice {
  if (!privacy.masks) return invoice;
  return {
    ...invoice,
    buyer: {
      name: privacy.name(invoice.buyer.name),
      email: privacy.email(invoice.buyer.email),
      company: privacy.text(invoice.buyer.company),
      taxId: privacy.text(invoice.buyer.taxId),
      address: privacy.text(invoice.buyer.address),
    },
  };
}

/**
 * An order's invoice (PRD 147, part C3): its page at the signed link from
 * the confirmation email and the order pages, and an admin's correction of
 * the buyer's business details on it.
 */
export function invoiceRoutes(
  auth: Auth,
  invoices: Invoices,
  links: { origin: string; secret: string },
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/store/orders/:orderId/invoice", requireAdmin(auth));
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/store/invoices/{token}",
        tags,
        request: {
          params: z.object({ token: z.string().min(1).max(300) }),
        },
        responses: {
          200: {
            description:
              "An order's invoice, by the signed link from the confirmation email, Account → Orders or Admin → Store → Orders. The first open issues it: its number, and the seller and buyer as they stand then",
            content: json(storeInvoiceSchema),
          },
          404: errorResponse(
            "The link isn't valid, or the order has no invoice",
          ),
        },
      }),
      async (c) => {
        const orderId = invoiceOrderOf(
          links.secret,
          c.req.valid("param").token,
        );
        if (!orderId)
          throw new HTTPException(404, {
            message: "This invoice link isn't valid",
          });
        const invoice = await invoices.view(orderId);
        if (!invoice) throw noInvoice();
        c.header("Cache-Control", "private, no-store");
        c.header("Referrer-Policy", "no-referrer");
        c.header("X-Robots-Tag", "noindex");
        return c.json(invoice, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/store/orders/{orderId}/invoice",
        tags,
        security: signedIn,
        request: { params: orderParams },
        responses: {
          200: {
            description:
              "An order's invoice and its link, issued now if it hasn't been. A read-only account gets the invoice if it's been issued, with the buyer hidden, and no link",
            content: json(adminOrderInvoiceSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const { orderId } = c.req.valid("param");
        const privacy = privacyOf(c);
        // A read-only account issues nothing: only what's there.
        const invoice = privacy.masks
          ? await invoices.issued(orderId)
          : await invoices.view(orderId);
        if (!invoice && !privacy.masks) throw noInvoice();
        c.header("Cache-Control", "private, no-store");
        return c.json(
          {
            url: privacy.masks
              ? null
              : invoiceUrl(links.origin, links.secret, orderId),
            invoice: invoice && invoiceShown(invoice, privacy),
          },
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/store/orders/{orderId}/invoice",
        tags,
        security: signedIn,
        request: {
          params: orderParams,
          body: { required: true, content: json(invoiceBuyerSchema) },
        },
        responses: {
          200: {
            description:
              "Corrects the buyer's company, VAT number and address on an order's invoice, which then says it was amended. Admins only",
            content: json(adminOrderInvoiceSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const { orderId } = c.req.valid("param");
        const invoice = await invoices.amend(orderId, c.req.valid("json"));
        if (!invoice) throw noInvoice();
        return c.json(
          { url: invoiceUrl(links.origin, links.secret, orderId), invoice },
          200,
        );
      },
    );
}
