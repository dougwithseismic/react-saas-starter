import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  formatBytes,
  isContentEditor,
  mediaAssetSchema,
  mediaBinEmptyBatch,
  mediaBinEmptyResultSchema,
  mediaBulkDeleteCheckSchema,
  mediaBulkDeleteResultSchema,
  mediaBulkDeleteSchema,
  mediaBulkMoveResultSchema,
  mediaBulkMoveSchema,
  mediaBulkRestoreResultSchema,
  mediaBulkRestoreSchema,
  mediaErrorCodes,
  mediaLimits,
  mediaListQuerySchema,
  mediaListSchema,
  mediaManifestQuerySchema,
  mediaManifestSchema,
  mediaReplacePlanSchema,
  mediaReplaceQuerySchema,
  mediaReplaceUsesQuerySchema,
  mediaReplaceUsesResultSchema,
  mediaReplaceUsesSchema,
  mediaSelectionQuerySchema,
  mediaSelectionSchema,
  mediaSizeProblem,
  mediaTypes,
  mediaUpdateSchema,
  mediaUploadQuerySchema,
} from "@repo/contracts";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { maskedJson, privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import type { Media } from "./service.js";
import { sniff } from "./sniff.js";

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
    "Not a type the library takes, judged by the file's bytes, an SVG with scripts or outside links, or captions that aren't valid WebVTT",
  ),
  422: errorResponse("An image that couldn't be read"),
  503: errorResponse(
    "Media storage isn't set up (MEDIA_STORAGE_NOT_SET_UP): in production, set a bucket or MEDIA_DIR",
  ),
};

/**
 * Uploads send the file itself as the body (so the browser can report
 * progress), which is why app.ts skips its 1 MB limit for exactly these;
 * readUpload enforces the library's own.
 */
export function isUpload(method: string, path: string) {
  return (
    (method === "POST" && path === "/api/admin/media") ||
    (method === "PUT" && /^\/api\/admin\/media\/[^/]+\/file$/.test(path))
  );
}
/**
 * Whether the caller sees only the public library outside the bin: a
 * content editor (PRD 83, part B) chooses pictures for pages from it, and
 * gets no members' private photos, no signed links to them, and no bin.
 */
const publicOnly = (c: Context<AppEnv>) =>
  isContentEditor(c.get("session")?.user.role);
const missing = (message = "File not found") =>
  new HTTPException(404, { message, cause: { code: "NOT_FOUND" } });
const tooLarge = (message: string) =>
  new HTTPException(413, {
    message,
    cause: { code: mediaErrorCodes.tooLarge },
  });
const anySize = `Files can be up to ${formatBytes(mediaLimits.uploadBytes)} (images ${formatBytes(mediaLimits.bytes.image)}).`;

// Enough of the start of a file to tell what it is (see sniff).
const sniffBytes = 4096;

/**
 * Reads an upload's body, refusing it as early as its bytes allow. A
 * Content-Length over the largest upload is refused before anything is
 * read; once the first few kilobytes tell the file's type, one over that
 * type's limit is refused before the rest is read, and a body sent without
 * one stops at the limit. With a Content-Length, the bytes go straight into
 * one buffer of that size rather than a copy per chunk.
 */
export async function readUpload(request: Request): Promise<Uint8Array> {
  const length = request.headers.has("transfer-encoding")
    ? null
    : request.headers.get("content-length");
  const declared = length === null ? Number.NaN : Number(length);
  const known = Number.isSafeInteger(declared) && declared >= 0;
  if (known && declared > mediaLimits.uploadBytes) throw tooLarge(anySize);
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let into: Uint8Array | null = null;
  let total = 0;
  let limit = mediaLimits.uploadBytes;
  let overLimit = anySize;
  let sniffed = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (into) {
        if (total + value.length > into.length)
          throw new HTTPException(400, {
            message: "The body is longer than its Content-Length",
          });
        into.set(value, total);
      } else chunks.push(value);
      total += value.length;
      if (!sniffed && total >= sniffBytes) {
        sniffed = true;
        const head = concat(chunks, total);
        const type = sniff(head);
        // Files the library doesn't take are refused, with the reason,
        // once read (the service sniffs again).
        if (type.ok) {
          limit = mediaLimits.bytes[type.kind];
          overLimit = `${mediaTypes[type.mime].label} files can be up to ${formatBytes(limit)}; this one is larger.`;
          const problem = known ? mediaSizeProblem(type.mime, declared) : null;
          if (problem) throw tooLarge(problem);
        }
        if (known && declared >= total) {
          into = new Uint8Array(declared);
          into.set(head);
          chunks.length = 0;
        }
      }
      if (total > limit) throw tooLarge(overLimit);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
  if (into) return total === into.length ? into : into.subarray(0, total);
  return concat(chunks, total);
}

function concat(chunks: Uint8Array[], total: number) {
  if (chunks.length === 1 && chunks[0]) return chunks[0];
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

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

/**
 * A stored file, as a browser or podcast app asks for it: 304 when its
 * copy is current, 416 for a range outside the file, else the file or the
 * part asked for (206). `headers` are the route's own (type, caching).
 * Null when the stored file is gone.
 */
export async function sendStored(
  c: Context<AppEnv>,
  media: Pick<Media, "read">,
  { key, size, etag }: { key: string; size: number; etag: string },
  base: Record<string, string>,
): Promise<Response | null> {
  const headers: Record<string, string> = {
    ...base,
    ETag: etag,
    "Accept-Ranges": "bytes",
  };
  if (c.req.header("if-none-match") === etag) return c.body(null, 304, headers);
  const range = parseRange(c.req.header("range"), size);
  if (range === "invalid")
    return c.body(null, 416, {
      ...headers,
      "Content-Range": `bytes */${size}`,
    });
  if (range) {
    headers["Content-Range"] = `bytes ${range.start}-${range.end}/${size}`;
    headers["Content-Length"] = String(range.end - range.start + 1);
  } else headers["Content-Length"] = String(size);
  const status = range ? 206 : 200;
  // Hono answers HEAD with this handler and drops the body without
  // closing it, so a HEAD never opens the file or the bucket stream.
  if (c.req.method === "HEAD") return c.body(null, status, headers);
  const body = await media.read(key, range ?? undefined);
  return body ? c.body(body, status, headers) : null;
}

const year = "public, max-age=31536000, immutable";

/** Admin → Media (PRD 75), and the public files at /media/<id>/<file>. */
export function mediaRoutes(auth: Auth, media: Media) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/api/admin/media", requireAdmin(auth));
  app.use("/api/admin/media/*", requireAdmin(auth));
  // Who uploaded what, masked for a read-only account (PRD 114).
  for (const path of ["/api/admin/media", "/api/admin/media/:id"])
    app.use(
      path,
      maskedJson((body, privacy) => privacy.who(body)),
    );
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
              "The library, newest first, with where each file is used, the folders and how many of each kind. With `binned`, the bin instead: the files a bulk delete put there",
            content: json(mediaListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await media.list(c.req.valid("query"), {
            privacy: privacyOf(c),
            publicOnly: publicOnly(c),
          }),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/api/admin/media",
        tags,
        security: signedIn,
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
        // Before reading a byte, so nothing is buffered just to be refused.
        media.assertWritable();
        const asset = await media.upload(
          c.get("session").user.id,
          query,
          await readUpload(c.req.raw),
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
        c.json(
          await media.manifestOf(c.req.valid("query").ids, {
            publicOnly: publicOnly(c),
          }),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/api/admin/media/ids",
        tags,
        security: signedIn,
        request: { query: mediaSelectionQuerySchema },
        responses: {
          200: {
            description:
              "Every file the filters show, across pages, for Select all: its id and whether something uses it, newest first (up to 2,000), and how many there are",
            content: json(mediaSelectionSchema),
          },
          503: errorResponse(
            "With the Used filter: what the docs use couldn't be read (MEDIA_USAGE_UNKNOWN)",
          ),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await media.selection(c.req.valid("query"), {
            privacy: privacyOf(c),
            publicOnly: publicOnly(c),
          }),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/api/admin/media/bulk/delete",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(mediaBulkDeleteSchema) },
        },
        responses: {
          200: {
            description:
              "Moves the files among these that nothing uses to the bin and keeps the rest: each file in use with the places it's used, and each file uploaded in the last day. Nothing is removed: a binned file is still served at its addresses, and is removed 30 days later unless it's restored or found in use. Usage is checked here, at the time, and again once the files are in the bin. A file in use is never binned by this route",
            content: json(mediaBulkDeleteResultSchema),
          },
          503: errorResponse(
            "What the docs use couldn't be read (MEDIA_USAGE_UNKNOWN); nothing was changed",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { names, ...result } = await media.removeMany(
          c.req.valid("json").ids,
        );
        // Nothing went to the bin: nothing to record.
        if (!result.deleted.length) c.set("auditSkip", true);
        c.set("auditDetails", {
          deleted: result.deleted.map((id) => ({
            id,
            filename: names.get(id) ?? "",
          })),
          kept: result.kept.map(({ id, filename }) => ({ id, filename })),
        });
        return c.json(result, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/api/admin/media/bulk/delete/check",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(mediaBulkDeleteSchema) },
        },
        responses: {
          200: {
            description:
              "What a bulk delete of these files would do, for the question before it: how many would go to the bin, and how many are kept because they're in use or were uploaded in the last day. Changes nothing",
            content: json(mediaBulkDeleteCheckSchema),
          },
          503: errorResponse(
            "What the docs use couldn't be read (MEDIA_USAGE_UNKNOWN)",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        // A question, not a change.
        c.set("auditSkip", true);
        return c.json(await media.checkMany(c.req.valid("json").ids), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/api/admin/media/bulk/restore",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(mediaBulkRestoreSchema) },
        },
        responses: {
          200: {
            description:
              "Takes files out of the bin, each with the companions binned with it (a video's poster, captions and other format)",
            content: json(mediaBulkRestoreResultSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const result = await media.restoreMany(c.req.valid("json").ids);
        if (!result.restored.length) c.set("auditSkip", true);
        c.set("auditDetails", { files: result.restored });
        return c.json(result, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/api/admin/media/bin/empty",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Empty the bin now: removes up to 100 binned files for good in about 20 seconds, each through the single delete's usage check. A file something uses isn't removed: it goes back to the library and is listed with where. One it couldn't handle is listed in `failed` and stays in the bin. `left` is how many are still in the bin; ask again while a request still removes or restores something",
            content: json(mediaBinEmptyResultSchema),
          },
          503: errorResponse(
            "What the docs use couldn't be read (MEDIA_USAGE_UNKNOWN); nothing was removed",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { purged, restored, failed, left } =
          await media.emptyBin(mediaBinEmptyBatch);
        if (!purged.length && !restored.length) c.set("auditSkip", true);
        c.set("auditDetails", {
          purged,
          restored: restored.map(({ id, filename }) => ({ id, filename })),
          failed: failed.map(({ id, filename }) => ({ id, filename })),
        });
        return c.json({ purged: purged.length, restored, failed, left }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/api/admin/media/{id}/uses/replace",
        tags,
        security: signedIn,
        request: { params: idParams, query: mediaReplaceUsesQuerySchema },
        responses: {
          200: {
            description:
              "What Replace everywhere would do, found by doing it and undoing it: the places that would stop using this file, the places that would still use it (to change by hand), and the agents' changes waiting for review that refuse it. Admins only",
            content: json(mediaReplacePlanSchema),
          },
          404: errorResponse("Not in the library"),
          409: errorResponse(
            "A different kind of file (MEDIA_KIND_MISMATCH), or one that's private or in the bin; or the check couldn't finish (CONFLICT): a place that uses the file was being saved, or the check ran out of time. The message says which, and nothing was changed",
          ),
          503: errorResponse(
            "What the docs use couldn't be read (MEDIA_USAGE_UNKNOWN)",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        // The plan names places a read-only account doesn't see (a member's
        // draft, a handle), and tries the whole write to find them: the
        // admin's, like the replace itself.
        if (c.get("session").user.role !== "admin")
          throw new HTTPException(403, {
            message: "Only admins can replace a file everywhere",
          });
        return c.json(
          await media.replacePlan(
            c.req.valid("param").id,
            c.req.valid("query").with,
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/api/admin/media/{id}/uses/replace",
        tags,
        security: signedIn,
        request: {
          params: idParams,
          body: { required: true, content: json(mediaReplaceUsesSchema) },
        },
        responses: {
          200: {
            description:
              "Replace everywhere: every place that uses this file by its address shows the other file instead, drafts and published copies alike, in one step. Each place counts as saved (an editor opened before it is refused its save, and reloads), and the replacement is kept, so an older version of a page or component restored later shows the other file too. Answers the places changed and the places still using it (ones to change by hand)",
            content: json(mediaReplaceUsesResultSchema),
          },
          404: errorResponse("Not in the library"),
          409: errorResponse(
            "A different kind of file (MEDIA_KIND_MISMATCH), one that's private or in the bin, or an agent's edit, call or revision is waiting on a place it's used (MEDIA_REPLACE_BLOCKED)",
          ),
          503: errorResponse(
            "What the docs use couldn't be read (MEDIA_USAGE_UNKNOWN); nothing was changed",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const to = c.req.valid("json").with;
        const result = await media.replaceUses(
          c.req.valid("param").id,
          to,
          c.get("session").user.id,
        );
        c.set("auditDetails", {
          with: to,
          places: result.changed.map((usage) => usage.title).slice(0, 100),
          changed: result.changed.length,
          left: result.left.length,
        });
        return c.json(result, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/api/admin/media/bulk/move",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(mediaBulkMoveSchema) },
        },
        responses: {
          200: {
            description:
              'Puts several files in one folder; "" takes them out of theirs',
            content: json(mediaBulkMoveResultSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const { ids, folder } = c.req.valid("json");
        const result = await media.moveMany(ids, folder);
        c.set("auditDetails", { folder, files: result.moved });
        return c.json(result, 200);
      },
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
      async (c) =>
        c.json(
          await media.get(c.req.valid("param").id, privacyOf(c), {
            publicOnly: publicOnly(c),
          }),
          200,
        ),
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
              "Changes the alt text, focal point, folder or name, or a video's poster, captions or other format (by file id; null takes it off). Pages pick it up at once",
            content: json(mediaAssetSchema),
          },
          400: errorResponse(
            "A poster, captions or other format that isn't the right kind of file, or set on a file that isn't a video",
          ),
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
      async (c) => {
        media.assertWritable();
        return c.json(
          await media.replace(
            c.req.valid("param").id,
            c.req.valid("query").filename,
            await readUpload(c.req.raw),
          ),
          200,
        );
      },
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
            "Something uses it (MEDIA_IN_USE; the message names the places, or the binned video it goes with), or it's in the bin (CONFLICT): a binned file leaves by Restore, the purge or Empty the bin",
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
              "The file exactly as uploaded, metadata (a photo's location, say) and all, as a download. Admins only: viewers get 403",
            content: binary,
          },
          404: errorResponse("Not in the library"),
          ...adminErrors,
        },
      }),
      async (c) => {
        if (c.get("session").user.role !== "admin")
          throw new HTTPException(403, {
            message:
              "Only admins can download originals: they keep the file's metadata, such as where a photo was taken",
          });
        const found = await media.original(c.req.valid("param").id);
        const headers = {
          "Content-Type": found.mime,
          "Content-Length": String(found.size),
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(found.row.filename)}`,
          "Cache-Control": "private, no-store",
        };
        // Hono answers HEAD with this handler and drops the body without
        // closing it, so a HEAD never opens the file.
        if (c.req.method === "HEAD") return c.body(null, 200, headers);
        const body = await media.read(found.key);
        if (!body) throw missing("The stored file is missing");
        return c.body(body, 200, headers);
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
              "A library file. `original.<ext>`, the address pages store, gives an image's largest WebP size (so replacing it never shrinks an embed) and other files as uploaded (SVG, video, PDF); `<width>.webp` the largest WebP size no wider. With `?v=<revision>` it's cached for a year. HEAD answers with the headers alone",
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
        // A signed link to a private file is cached while it works (a day at
        // most), so a profile photo's day-long link isn't asked for again.
        const left = Number(query.exp) - Math.floor(Date.now() / 1000);
        const privateAge =
          Number.isInteger(left) && left > 0 ? Math.min(left, 86_400) : 300;
        const headers: Record<string, string> = {
          // Captions are UTF-8 text, checked at upload (PRD 89).
          "Content-Type":
            found.mime === "text/vtt" ? "text/vtt; charset=utf-8" : found.mime,
          "Cache-Control":
            row.visibility === "private"
              ? `private, max-age=${privateAge}`
              : query.v === row.revision
                ? year
                : "public, max-age=300",
        };
        // An SVG, or captions, opened on their own can't run anything or
        // load anything.
        if (found.mime === "text/vtt")
          headers["Content-Security-Policy"] = "default-src 'none'; sandbox";
        if (found.mime === "image/svg+xml")
          headers["Content-Security-Policy"] =
            "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox";
        if (found.mime === "application/pdf")
          headers["Content-Disposition"] =
            `inline; filename*=UTF-8''${encodeURIComponent(row.filename)}`;
        const sent = await sendStored(
          c,
          media,
          { key: found.key, size: found.size, etag },
          headers,
        );
        if (!sent) throw missing();
        return sent;
      },
    );
}
