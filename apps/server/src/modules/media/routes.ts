import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  formatBytes,
  mediaAssetSchema,
  mediaErrorCodes,
  mediaLimits,
  mediaListQuerySchema,
  mediaListSchema,
  mediaManifestQuerySchema,
  mediaManifestSchema,
  mediaReplaceQuerySchema,
  mediaUpdateSchema,
  mediaUploadQuerySchema,
} from "@repo/contracts";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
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
import type { Auth } from "../auth/auth.js";
import type { Media } from "./service.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Admin"];
const idParams = z.object({ id: z.string().max(64) });
const binary = {
  "application/octet-stream": {
    schema: { type: "string" as const, format: "binary" },
  },
};
const fileErrors = {
  413: errorResponse(
    `Larger than its kind allows (images ${formatBytes(mediaLimits.bytes.image)}, PDFs ${formatBytes(mediaLimits.bytes.document)}, video ${formatBytes(mediaLimits.bytes.video)})`,
  ),
  415: errorResponse(
    "Not a type the library takes, judged by the file's bytes, or an SVG with scripts or outside links",
  ),
  422: errorResponse("An image that couldn't be read"),
};

/**
 * Uploads send the file itself as the body (so the browser can report
 * progress), which is why app.ts skips its 1 MB limit for exactly these.
 */
export function isUpload(method: string, path: string) {
  return (
    (method === "POST" && path === "/api/admin/media") ||
    (method === "PUT" && /^\/api\/admin\/media\/[^/]+\/file$/.test(path))
  );
}
const uploadLimit = bodyLimit({
  maxSize: mediaLimits.uploadBytes,
  onError: (c) =>
    c.json(
      {
        error: {
          code: mediaErrorCodes.tooLarge,
          message: `Files can be up to ${formatBytes(mediaLimits.uploadBytes)} (images ${formatBytes(mediaLimits.bytes.image)}).`,
          requestId: c.get("requestId"),
        },
      },
      413,
    ),
});
const readBody = async (c: Context<AppEnv>) =>
  new Uint8Array(await c.req.arrayBuffer());
const missing = (message = "File not found") =>
  new HTTPException(404, { message, cause: { code: "NOT_FOUND" } });

/** Public library files, which other sites may embed (see app.ts). */
export const isMediaFile = (path: string) => path.startsWith("/media/");

/** One `bytes=start-end` range within a file, or "invalid", or null for none. */
export function parseRange(
  header: string | undefined,
  size: number,
): { start: number; end: number } | "invalid" | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return "invalid";
  let start: number;
  let end: number;
  if (!match[1]) {
    // The last N bytes.
    start = Math.max(0, size - Number(match[2]));
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  }
  if (start > end || start >= size) return "invalid";
  return { start, end };
}

const year = "public, max-age=31536000, immutable";

/** Admin → Media (PRD 75), and the public files at /media/<id>/<file>. */
export function mediaRoutes(auth: Auth, media: Media) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/api/admin/media", requireAdmin(auth));
  app.use("/api/admin/media/*", requireAdmin(auth));
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/api/admin/media",
        tags,
        security: signedIn,
        request: { query: mediaListQuerySchema },
        responses: {
          200: {
            description:
              "The library, newest first, with where each file is used, the folders and how many of each kind",
            content: json(mediaListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await media.list(c.req.valid("query")), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/api/admin/media",
        tags,
        security: signedIn,
        middleware: [uploadLimit] as const,
        request: {
          query: mediaUploadQuerySchema,
          body: { required: true, content: binary },
        },
        responses: {
          201: {
            description:
              "Uploads a file sent as the body. Images get WebP sizes, a placeholder and their dominant colour",
            content: json(mediaAssetSchema),
          },
          ...fileErrors,
          ...adminErrors,
        },
      }),
      async (c) => {
        const query = c.req.valid("query");
        const asset = await media.upload(
          c.get("session").user.id,
          query,
          await readBody(c),
        );
        return c.json(asset, 201);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/api/admin/media/manifest",
        tags,
        security: signedIn,
        request: { query: mediaManifestQuerySchema },
        responses: {
          200: {
            description:
              "Sizes, alt text and placeholders for the assets the editor's page points at, as the public page response carries them",
            content: json(mediaManifestSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await media.manifestOf(c.req.valid("query").ids), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/api/admin/media/{id}",
        tags,
        security: signedIn,
        request: { params: idParams },
        responses: {
          200: {
            description: "One file, with everywhere it's used",
            content: json(mediaAssetSchema),
          },
          404: errorResponse("Not in the library"),
          ...adminErrors,
        },
      }),
      async (c) => c.json(await media.get(c.req.valid("param").id), 200),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/api/admin/media/{id}",
        tags,
        security: signedIn,
        request: {
          params: idParams,
          body: { required: true, content: json(mediaUpdateSchema) },
        },
        responses: {
          200: {
            description:
              "Changes the alt text, focal point, folder or name. Pages pick up the alt text at once",
            content: json(mediaAssetSchema),
          },
          404: errorResponse("Not in the library"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await media.update(c.req.valid("param").id, c.req.valid("json")),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/api/admin/media/{id}/file",
        tags,
        security: signedIn,
        middleware: [uploadLimit] as const,
        request: {
          params: idParams,
          query: mediaReplaceQuerySchema,
          body: { required: true, content: binary },
        },
        responses: {
          200: {
            description:
              "Replaces the file with one of the same kind. Its address, alt text and the pages using it stay; caches get the new file",
            content: json(mediaAssetSchema),
          },
          404: errorResponse("Not in the library"),
          409: errorResponse("A different kind of file, or replaced meanwhile"),
          ...fileErrors,
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await media.replace(
            c.req.valid("param").id,
            c.req.valid("query").filename,
            await readBody(c),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/api/admin/media/{id}",
        tags,
        security: signedIn,
        request: { params: idParams },
        responses: {
          204: { description: "Deletes the file and its sizes" },
          404: errorResponse("Not in the library"),
          409: errorResponse(
            "A page, answer or the site settings use it (MEDIA_IN_USE); the message names them",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        await media.remove(c.req.valid("param").id);
        return c.body(null, 204);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/api/admin/media/{id}/original",
        tags,
        security: signedIn,
        request: { params: idParams },
        responses: {
          200: {
            description:
              "The file exactly as uploaded, metadata and all, as a download",
            content: binary,
          },
          404: errorResponse("Not in the library"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const found = await media.original(c.req.valid("param").id);
        const body = await media.read(found.key);
        if (!body) throw missing("The stored file is missing");
        return c.body(body, 200, {
          "Content-Type": found.mime,
          "Content-Length": String(found.size),
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(found.row.filename)}`,
          "Cache-Control": "private, no-store",
        });
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/media/{id}/{file}",
        tags: ["Site"],
        request: {
          params: z.object({
            id: z.string().max(64),
            file: z.string().max(40),
          }),
          query: z.object({
            v: z.string().max(16).optional(),
            exp: z.string().max(16).optional(),
            sig: z.string().max(64).optional(),
          }),
        },
        responses: {
          200: {
            description:
              "A library file: `<width>.webp` gives the largest WebP size no wider (images), `original.<ext>` the file as uploaded (SVG, GIF animations, video, PDF). With `?v=<revision>` it's cached for a year",
            content: {
              "*/*": { schema: { type: "string" as const, format: "binary" } },
            },
          },
          206: { description: "Part of a video, for a Range request" },
          304: { description: "Not changed since the copy the browser has" },
          404: errorResponse("No such file"),
        },
      }),
      async (c) => {
        const { id, file } = c.req.valid("param");
        const query = c.req.valid("query");
        const found = await media.open(id, file, query);
        if (!found) throw missing();
        const { row } = found;
        const etag = `"${row.revision}-${found.file}"`;
        const headers: Record<string, string> = {
          "Content-Type": found.mime,
          ETag: etag,
          "Accept-Ranges": "bytes",
          "Cache-Control":
            row.visibility === "private"
              ? "private, max-age=300"
              : query.v === row.revision
                ? year
                : "public, max-age=300",
        };
        // An SVG opened on its own can't run anything or load anything.
        if (found.mime === "image/svg+xml")
          headers["Content-Security-Policy"] =
            "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox";
        if (found.mime === "application/pdf")
          headers["Content-Disposition"] =
            `inline; filename*=UTF-8''${encodeURIComponent(row.filename)}`;
        if (c.req.header("if-none-match") === etag)
          return c.body(null, 304, headers);
        const range = parseRange(c.req.header("range"), found.size);
        if (range === "invalid")
          return c.body(null, 416, {
            ...headers,
            "Content-Range": `bytes */${found.size}`,
          });
        const body = await media.read(found.key, range ?? undefined);
        if (!body) throw missing();
        if (range)
          return c.body(body, 206, {
            ...headers,
            "Content-Range": `bytes ${range.start}-${range.end}/${found.size}`,
            "Content-Length": String(range.end - range.start + 1),
          });
        return c.body(body, 200, {
          ...headers,
          "Content-Length": String(found.size),
        });
      },
    );
}
