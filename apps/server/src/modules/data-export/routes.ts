import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { dataExportStateSchema, siteZipPath } from "@repo/contracts";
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
import { requireAdmin } from "../../middleware/admin.js";
import { authenticated } from "../../middleware/authenticated.js";
import type { Auth } from "../auth/auth.js";
import type { DataExports } from "./service.js";

const organizationParams = z.object({
  organizationId: z.string().min(1).max(200),
});
const asked = {
  202: {
    description: "Queued; it's built off the request, then emailed",
    content: json(dataExportStateSchema),
  },
  401: errorResponse("Sign in to continue"),
  409: errorResponse("An export is already being built"),
  429: errorResponse("That's today's exports"),
};

/** The site's export of everything, under the /api mount. */
const siteZipRoute = siteZipPath.replace(/^\/api/, "");

/**
 * Export your data (PRD 71): a person's own data from Account → Privacy, an
 * organisation's records for its owners, an admin's support export of every
 * conversation (PRD 143), the site's export of everything for its admins
 * (PRD 134, part B), and the download.
 */
export function dataExportRoutes(auth: Auth, exports: DataExports) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/account/data-export", authenticated(auth));
  app.use("/organizations/:organizationId/data-export", authenticated(auth));
  app.use("/data-exports/:id/download", authenticated(auth));
  // Support is the site's, not an organisation's: only an admin may have
  // it. The read-only demo is refused both (it's in `csvExports.people`).
  app.use("/admin/support/export", requireAdmin(auth));
  const supportExport = (c: Context<AppEnv>) => ({
    userId: c.get("session").user.id,
    organizationId: null,
    kind: "support" as const,
  });
  // Everything the site owns, likewise: admins only, and refused to the
  // read-only demo (`csvExports.people`). It's every admin's, so each sees
  // the newest and any of them downloads it.
  app.use(siteZipRoute, requireAdmin(auth));
  const siteExport = (c: Context<AppEnv>) => ({
    userId: c.get("session").user.id,
    organizationId: null,
    kind: "site" as const,
  });

  // Asking and downloading are refused while impersonating
  // (admin-security.ts); asking is audited by its rule (audit/actions.ts).
  async function owner(c: Context<AppEnv>, organizationId: string) {
    if (!(await exports.owns(organizationId, c.get("session").user.id)))
      throw new HTTPException(403, {
        message: "Only the organisation's owners can export it",
      });
    return { userId: c.get("session").user.id, organizationId };
  }

  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/account/data-export",
        tags: ["Account"],
        security: signedIn,
        responses: {
          200: {
            description: "Your newest export of your data, if any",
            content: json(dataExportStateSchema),
          },
          401: errorResponse("Sign in to continue"),
        },
      }),
      async (c) =>
        c.json(
          await exports.state({
            userId: c.get("session").user.id,
            organizationId: null,
          }),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/account/data-export",
        tags: ["Account"],
        security: signedIn,
        responses: asked,
      }),
      async (c) => {
        const state = await exports.request({
          userId: c.get("session").user.id,
          organizationId: null,
        });
        c.set("auditDetails", { exportId: state.export?.id });
        return c.json(state, 202);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/organizations/{organizationId}/data-export",
        tags: ["Organisations"],
        security: signedIn,
        request: { params: organizationParams },
        responses: {
          200: {
            description: "The organisation's newest export, if any",
            content: json(dataExportStateSchema),
          },
          401: errorResponse("Sign in to continue"),
          403: errorResponse("Not an owner of the organisation"),
        },
      }),
      async (c) => {
        const { organizationId } = c.req.valid("param");
        return c.json(await exports.state(await owner(c, organizationId)), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/organizations/{organizationId}/data-export",
        tags: ["Organisations"],
        security: signedIn,
        request: { params: organizationParams },
        responses: {
          ...asked,
          403: errorResponse("Not an owner of the organisation"),
        },
      }),
      async (c) => {
        const { organizationId } = c.req.valid("param");
        const state = await exports.request(await owner(c, organizationId));
        c.set("auditDetails", { exportId: state.export?.id });
        return c.json(state, 202);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/support/export",
        tags: ["Admin"],
        security: signedIn,
        responses: {
          200: {
            description: "Your newest support export, if any",
            content: json(dataExportStateSchema),
          },
          401: errorResponse("Sign in to continue"),
          403: errorResponse("Only admins can export support"),
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        return c.json(await exports.state(supportExport(c)), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/support/export",
        tags: ["Admin"],
        security: signedIn,
        responses: {
          ...asked,
          202: {
            description:
              "Queued: every conversation, built off the request, then emailed",
            content: json(dataExportStateSchema),
          },
          403: errorResponse("Only admins can export support"),
        },
      }),
      async (c) => {
        const state = await exports.request(supportExport(c));
        // Counts only, never what's in it.
        c.set("auditDetails", {
          exportId: state.export?.id,
          conversations: await exports.supportConversations(),
        });
        return c.json(state, 202);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: siteZipRoute,
        tags: ["Admin: Exports"],
        security: signedIn,
        responses: {
          200: {
            description:
              "The site's newest export of everything, if any (whichever admin asked), and how many more may be asked for today",
            content: json(dataExportStateSchema),
          },
          401: errorResponse("Sign in to continue"),
          403: errorResponse("Only admins can export everything"),
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        return c.json(await exports.state(siteExport(c)), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: siteZipRoute,
        tags: ["Admin: Exports"],
        security: signedIn,
        responses: {
          ...asked,
          202: {
            description:
              "Queued: one zip of the orders, customers, students and members lists, products, courses with their lessons' words, pages, the newsletter's posts and subscribers, affiliates and commissions, the community's posts and support; built off the request, then emailed to the admin who asked",
            content: json(dataExportStateSchema),
          },
          403: errorResponse("Only admins can export everything"),
          409: errorResponse(
            "An export of everything is already being built, by this admin or another",
          ),
          429: errorResponse("That's the site's three exports today"),
        },
      }),
      async (c) => {
        const state = await exports.request(siteExport(c));
        c.set("auditDetails", { exportId: state.export?.id });
        return c.json(state, 202);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/data-exports/{id}/download",
        tags: ["Account"],
        security: signedIn,
        request: { params: z.object({ id: z.string().min(1).max(100) }) },
        responses: {
          200: {
            description:
              "The zip, for the person who asked, the organisation's owners, or any admin for the site's export of everything",
            content: {
              "application/zip": {
                schema: { type: "string" as const, format: "binary" },
              },
            },
          },
          401: errorResponse("Sign in to continue"),
          404: errorResponse("No such export, or it has expired"),
        },
      }),
      async (c) => {
        const found = await exports.download(
          c.req.valid("param").id,
          c.get("session").user.id,
        );
        if (!found)
          throw new HTTPException(404, {
            message:
              "That export has expired or isn't yours. Ask for a new one.",
          });
        const { file } = found;
        const body = new Uint8Array(
          file.buffer as ArrayBuffer,
          file.byteOffset,
          file.byteLength,
        );
        return c.body(body, 200, {
          "Content-Type": "application/zip",
          "Content-Disposition": `attachment; filename="${found.fileName}"`,
          "Cache-Control": "no-store",
        });
      },
    );
}
