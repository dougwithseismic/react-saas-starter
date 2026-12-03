import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  type Annotation,
  type AnnotationList,
  annotationClearResultSchema,
  annotationClearSchema,
  annotationCreateSchema,
  annotationFixResultSchema,
  annotationFixSchema,
  annotationListQuerySchema,
  annotationListSchema,
  annotationSchema,
  inboxSchema,
  pageCommentInputSchema,
  pageCommentReadSchema,
} from "@repo/contracts";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { maskedJson, type Privacy } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import { commenterShown, commentShown } from "../pages/comment-routes.js";
import type { Annotations } from "./service.js";

/*
 * Annotate (PRD 111, part A): notes on components in Admin → Design, and
 * the inbox. requireAdmin checks the role on the server: admins pin,
 * reply, resolve and send notes to their agent; the read-only demo account
 * (role viewer) can look. Agents never reach these routes (an agent token
 * only opens /api/agent/tools and /api/mcp), so only a person resolves or
 * deletes a note. Every write is audited (audit/actions.ts).
 */

const tags = ["Design"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse(
    "Only admins can open the admin panel; viewers can't change anything",
  ),
};
const noteParams = z.object({ noteId: z.uuid() });
const commentParams = noteParams.extend({ commentId: z.uuid() });

/**
 * A note as the read-only demo account reads it (PRD 114), as a page's
 * comments read: who wrote, was mentioned and resolved it by their
 * initials and no avatar, and what a real person wrote hidden, with the
 * agent's word on its task, which can quote it. Where it's pinned and its
 * status read whole.
 */
function annotationShown(note: Annotation, privacy: Privacy): Annotation {
  return {
    ...note,
    resolvedBy: commenterShown(note.resolvedBy, privacy),
    comments: note.comments.map((comment) => commentShown(comment, privacy)),
    task: note.task && { ...note.task, note: privacy.text(note.task.note) },
  };
}

/** Note writes change nothing visitors see, so they keep the page cache. */
export const annotationPaths = /^\/api\/admin\/design\/annotations(\/|$)/;

export function annotationRoutes(auth: Auth, annotations: Annotations) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  // Notes and the inbox are someone's own (unread, mentions): never cached.
  const guard = [
    requireAdmin(auth),
    createMiddleware<AppEnv>(async (c, next) => {
      await next();
      c.header("Cache-Control", "private, no-store");
    }),
  ];
  app.use("/admin/design/annotations", ...guard);
  app.use("/admin/design/annotations/*", ...guard);
  app.use("/admin/design/inbox", ...guard);
  // The inbox says where, never who, and a viewer is never mentioned (it
  // can't be), so only the notes are masked.
  app.use(
    "/admin/design/annotations",
    maskedJson((list: AnnotationList, privacy) => ({
      ...list,
      annotations: list.annotations.map((note) =>
        annotationShown(note, privacy),
      ),
    })),
  );
  const actor = (c: {
    get(key: "session"): AppEnv["Variables"]["session"];
  }) => {
    const { user } = c.get("session");
    return { id: user.id, name: user.name };
  };
  const viewer = (c: {
    get(key: "session"): AppEnv["Variables"]["session"];
  }) => {
    const { user } = c.get("session");
    return { id: user.id, canWrite: user.role === "admin" };
  };
  const note = (description: string) => ({
    description,
    content: json(annotationSchema),
  });
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/design/annotations",
        tags,
        security: signedIn,
        request: { query: annotationListQuerySchema },
        responses: {
          200: {
            description:
              "Notes on one component (or every component), or only those pinned in one view: open ones, then resolved ones, newest activity first, with the open and resolved counts",
            content: json(annotationListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const { component, view } = c.req.valid("query");
        return c.json(await annotations.list(viewer(c), component, view), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/design/annotations",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(annotationCreateSchema) },
        },
        responses: {
          201: note(
            "The new note, pinned where it snapped. Admins it mentions are emailed after the response.",
          ),
          400: errorResponse("Only a reusable component has variants"),
          404: errorResponse("No such component"),
          409: errorResponse(
            "The component has as many open notes as it can hold",
          ),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await annotations.create(actor(c), c.req.valid("json")), 201),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/design/annotations/read",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(pageCommentReadSchema) },
        },
        responses: {
          204: {
            description:
              "The notes are read for the caller, each up to the newest comment they were shown",
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        await annotations.read(actor(c).id, c.req.valid("json").threads);
        return c.body(null, 204);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/design/annotations/fix",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(annotationFixSchema) },
        },
        responses: {
          200: {
            description:
              "Fix with agent: a design task for each note not already with the agent, carrying its text, component, state and width",
            content: json(annotationFixResultSchema),
          },
          404: errorResponse("No such note"),
          409: errorResponse(
            "A note is resolved, or the agent's queue hasn't room for them all",
          ),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await annotations.fix(actor(c), c.req.valid("json").ids), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/design/annotations/{noteId}/replies",
        tags,
        security: signedIn,
        request: {
          params: noteParams,
          body: { required: true, content: json(pageCommentInputSchema) },
        },
        responses: {
          201: note("The note with the reply"),
          404: errorResponse("No such note"),
          409: errorResponse("The note has as many replies as it can hold"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await annotations.reply(
            actor(c),
            c.req.valid("param").noteId,
            c.req.valid("json").body,
          ),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/design/annotations/{noteId}/comments/{commentId}",
        tags,
        security: signedIn,
        request: {
          params: commentParams,
          body: { required: true, content: json(pageCommentInputSchema) },
        },
        responses: {
          200: note("The note with the comment's new text"),
          404: errorResponse("No such note or comment"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { noteId, commentId } = c.req.valid("param");
        return c.json(
          await annotations.edit(
            actor(c),
            noteId,
            commentId,
            c.req.valid("json").body,
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/design/annotations/{noteId}/comments/{commentId}",
        tags,
        security: signedIn,
        request: { params: commentParams },
        responses: {
          200: {
            description:
              "The note without the comment, or null when it was the note itself and the note went with it. Authors delete their own, as on a page.",
            content: json(
              z.object({ annotation: annotationSchema.nullable() }),
            ),
          },
          404: errorResponse("No such note or comment"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { noteId, commentId } = c.req.valid("param");
        return c.json(
          { annotation: await annotations.remove(actor(c), noteId, commentId) },
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/design/annotations/{noteId}/resolve",
        tags,
        security: signedIn,
        request: { params: noteParams },
        responses: {
          200: note(
            "The resolved note. Its design task, if the agent still has it, is closed.",
          ),
          404: errorResponse("No such note"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await annotations.resolve(
            actor(c),
            c.req.valid("param").noteId,
            true,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/design/annotations/{noteId}/reopen",
        tags,
        security: signedIn,
        request: { params: noteParams },
        responses: {
          200: note("The reopened note"),
          404: errorResponse("No such note"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await annotations.resolve(
            actor(c),
            c.req.valid("param").noteId,
            false,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/design/annotations/clear-resolved",
        tags,
        security: signedIn,
        request: {
          body: { content: json(annotationClearSchema), required: true },
        },
        responses: {
          200: {
            description:
              "Clear resolved: one component's resolved notes (or every one) archived. They leave the lists and counts; nothing is deleted.",
            content: json(annotationClearResultSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const { component } = c.req.valid("json");
        const result = await annotations.clearResolved(actor(c), component);
        c.set("auditDetails", {
          component: component ?? null,
          cleared: result.cleared,
        });
        return c.json(result, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/design/inbox",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The inbox: design tasks waiting for an agent, notes ready to review, and unread comments that mention the caller. Items say where, never who.",
            content: json(inboxSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await annotations.inbox(viewer(c)), 200),
    );
}
