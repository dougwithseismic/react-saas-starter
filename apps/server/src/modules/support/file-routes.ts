/*
 * Support chat's files (PRD 140, part B2): uploading one to send with a
 * message, and opening a sent one, for the customer under /api/support and
 * the team under /api/admin/support. See files.ts for who may open what.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { supportFileLimits, supportUploadSchema } from "@repo/contracts";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import { fixedWindow } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import { fileOwner, type SupportFiles } from "./files.js";
import { whoOf } from "./routes.js";

const tags = ["Support"];
const adminTags = ["Admin: Support"];
const binary = {
  "application/octet-stream": {
    schema: { type: "string" as const, format: "binary" },
  },
};
const fileParams = z.object({ fileId: z.string().regex(/^[0-9a-f]{32}$/) });
const fileQuery = z.object({ size: z.enum(["thumb"]).optional() });
const uploadQuery = z.object({ name: z.string().max(300).default("file") });
const uploadErrors = {
  400: errorResponse("The file is empty"),
  413: errorResponse("Larger than 10 MB"),
  415: errorResponse("Not an image (JPEG, PNG, WebP, GIF or AVIF) or a PDF"),
  422: errorResponse("An image that couldn't be read"),
  503: errorResponse("File storage isn't set up, or busy"),
};
const opened = {
  200: { description: "The file", content: binary },
  404: errorResponse("No such file, or not yours"),
};

/** Sends a stored file, or 404 when its bytes are gone. */
async function send(
  c: Context<AppEnv>,
  file: Awaited<ReturnType<SupportFiles["forTeam"]>>,
) {
  const headers = { ...file.headers, "Cache-Control": "private, no-store" };
  if (c.req.method === "HEAD") return c.body(null, 200, headers);
  const body = await file.read();
  if (!body) throw new HTTPException(404, { message: "No such file" });
  return c.body(body, 200, headers);
}

export function supportFileRoutes(
  auth: Auth,
  files: SupportFiles,
  cookies: { secret: string; secure: boolean },
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/support/attachments", requireAdmin(auth));
  app.use("/admin/support/attachments/*", requireAdmin(auth));

  // Per server, in memory, by account, visitor or address.
  const uploads = fixedWindow({
    limit: supportFileLimits.perTenMinutes,
    windowMs: 10 * 60_000,
  });
  function spend(c: Context<AppEnv>, key: string) {
    const taken = uploads.take(key);
    if (taken.ok) return;
    c.header("Retry-After", String(taken.retryAfter));
    throw new HTTPException(429, {
      message: "That's a lot of files at once. Wait a little and try again.",
    });
  }

  return app
    .openapi(
      createRoute({
        method: "post",
        path: "/support/attachments",
        tags,
        request: {
          query: uploadQuery,
          body: { required: true, content: binary },
        },
        responses: {
          201: {
            description:
              "A file to send with a message: an image or a PDF of up to 10 MB, the bytes as the body. Send its id with the message within a day.",
            content: json(supportUploadSchema),
          },
          ...uploadErrors,
          429: errorResponse("Too many files at once"),
        },
      }),
      async (c) => {
        const who = await whoOf(c, auth, cookies);
        spend(
          c,
          who.userId ??
            who.visitorId ??
            c.req.header(CLIENT_IP_HEADER) ??
            "unknown",
        );
        const file = await files.store(
          fileOwner.customer(who),
          c.req.valid("query").name,
          c.req.raw,
        );
        return c.json(file, 201);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/support/attachments/{fileId}",
        tags,
        request: { params: fileParams, query: fileQuery },
        responses: opened,
      }),
      async (c) =>
        send(
          c,
          await files.forCustomer(
            c.req.valid("param").fileId,
            await whoOf(c, auth, cookies),
            c.req.valid("query").size === "thumb",
          ),
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/support/attachments",
        tags: adminTags,
        security: signedIn,
        request: {
          query: uploadQuery,
          body: { required: true, content: binary },
        },
        responses: {
          201: {
            description:
              "A file for a reply or a note: an image or a PDF of up to 10 MB, the bytes as the body.",
            content: json(supportUploadSchema),
          },
          ...uploadErrors,
        },
      }),
      async (c) => {
        const session = c.get("session");
        if (!session) throw new HTTPException(401, { message: "Sign in" });
        const file = await files.store(
          fileOwner.team(session.user.id),
          c.req.valid("query").name,
          c.req.raw,
        );
        return c.json(file, 201);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/support/attachments/{fileId}",
        tags: adminTags,
        security: signedIn,
        request: { params: fileParams, query: fileQuery },
        responses: opened,
      }),
      async (c) =>
        send(
          c,
          await files.forTeam(
            c.req.valid("param").fileId,
            c.req.valid("query").size === "thumb",
          ),
        ),
    );
}
