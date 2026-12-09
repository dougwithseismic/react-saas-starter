/*
 * Admin → Emails (PRD 145, part A): the list of every email with a live
 * render and a test to yourself, and Emails → Design, the brand every email
 * is drawn in. Viewers (the demo login) read and preview; only admins save
 * or send, and every write is in the audit log.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  emailCardLookupResultSchema,
  emailCardLookupSchema,
  emailCatalogIdSchema,
  emailCatalogSchema,
  emailDesignPreviewSchema,
  emailDesignSaveSchema,
  emailDesignStateSchema,
  emailRenderedSchema,
  emailTemplateTestResultSchema,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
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
import type { Auth } from "../auth/auth.js";
import type { EmailBrandStore } from "./brand.js";
import { emailCardsLookup } from "./cards.js";
import type { EmailCatalog } from "./catalog.js";
import { spendEmailPreview } from "./preview-limit.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Email"];
const idParams = z.object({ id: emailCatalogIdSchema });

export function emailCatalogRoutes(
  auth: Auth,
  catalog: EmailCatalog,
  brand: EmailBrandStore,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/email/*", requireAdmin(auth));
  // Who last saved the email look, by their initials to a read-only account.
  app.use(
    "/admin/email/design",
    maskedJson((body, privacy) => privacy.who(body)),
  );
  const person = (c: {
    get(key: "session"): AppEnv["Variables"]["session"];
  }) => {
    const { id, email, name } = c.get("session").user;
    return { id, email, name };
  };
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/email/catalog",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Every email the product sends, by stream: who it goes to, what sends it, whether it's on (or why not) and the page that owns it",
            content: json(emailCatalogSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await catalog.list(), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/email/catalog/{id}/preview",
        tags,
        security: signedIn,
        request: { params: idParams },
        responses: {
          200: {
            description:
              "The email with sample values, drawn in the brand, and its size against Gmail's clip",
            content: json(emailRenderedSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await catalog.preview(c.req.valid("param").id, person(c)), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/email/catalog/{id}/test",
        tags,
        security: signedIn,
        request: { params: idParams },
        responses: {
          200: {
            description: "Sent to your own address alone, with sample values",
            content: json(emailTemplateTestResultSchema),
          },
          409: errorResponse(
            "Email isn't set up (the message names what to add)",
          ),
          502: errorResponse("The email provider refused the test email"),
          ...adminErrors,
        },
      }),
      async (c) => {
        try {
          return c.json(
            await catalog.test(c.req.valid("param").id, person(c)),
            200,
          );
        } catch (error) {
          if (error instanceof HTTPException) throw error;
          throw new HTTPException(502, {
            message:
              "The email provider refused the test email. Admin → Setup shows what it needs.",
          });
        }
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/email/design",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The design every email is drawn in, what the site's styles make (the starting point, and Reset's) and who saved it last",
            content: json(emailDesignStateSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await brand.state(), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/email/design",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(emailDesignSaveSchema) },
        },
        responses: {
          200: {
            description:
              "Saved: the next email of every kind is drawn in it. The postal address is the newsletter's too: send it only to change it; left out, it stays.",
            content: json(emailDesignStateSchema),
          },
          400: errorResponse(
            "A colour fails contrast, or a field isn't valid (the message says which)",
          ),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await brand.save(person(c).id, c.req.valid("json")), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/email/design/reset",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Back to following the site's styles; the postal address stays",
            content: json(emailDesignStateSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await brand.reset(), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/email/design/preview",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(emailDesignPreviewSchema) },
        },
        responses: {
          200: {
            description:
              "An email drawn in a design that isn't saved: a sign-in link unless another is asked for. Saves nothing.",
            content: json(emailRenderedSchema),
          },
          429: errorResponse("Too many previews in a minute"),
          ...adminErrors,
        },
      }),
      async (c) => {
        spendEmailPreview(c, person(c).id);
        const { design, sample } = c.req.valid("json");
        return c.json(
          await catalog.preview(
            sample ?? "account.magicLink",
            person(c),
            design,
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/email/cards",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(emailCardLookupSchema) },
        },
        responses: {
          200: {
            description:
              "What each card shows in an email (PRD 146), by `kind:ref`, as a send would draw it: a published post or a product on sale. One that isn't there is left out. For the email editor's canvas.",
            content: json(emailCardLookupResultSchema),
          },
          503: errorResponse("The cards couldn't be looked up just now"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { cards } = c.req.valid("json");
        const found = await emailCardsLookup(cards);
        if (!found)
          throw new HTTPException(503, {
            message: "The cards couldn't be looked up just now. Try again.",
          });
        return c.json({ cards: found }, 200);
      },
    );
}
