import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  commentPeopleSchema,
  type PageComment,
  type PageCommentList,
  pageCommentInputSchema,
  pageCommentListSchema,
  pageCommentReadSchema,
  pageCommentThreadInputSchema,
  pageCommentThreadSchema,
  pagePresenceSchema,
  pagesPresenceSchema,
  presenceBeatSchema,
  presenceTabSchema,
} from "@repo/contracts";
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
import type { PageComments } from "./comments.js";
import type { PagePresenceStore } from "./presence.js";

const id = z.string().min(1).max(200);

/**
 * Someone in a comment as a read-only account sees them: their initials and
 * no avatar, unless they're the demo's own (a sample id, or the viewer).
 */
export function commenterShown<
  P extends { id: string; name: string; image?: string | null } | null,
>(who: P, privacy: Privacy): P {
  return (
    who && {
      ...who,
      name: privacy.name(who.name, who.id),
      ...("image" in who && !privacy.shows(who.id) ? { image: null } : {}),
    }
  );
}

/**
 * A comment as a read-only account reads it, on a page or a component's
 * note (PRD 111): the team by their initials, and what they wrote hidden,
 * unless the demo's own people (sample ids, or the viewer) wrote it.
 */
export function commentShown(
  comment: PageComment,
  privacy: Privacy,
): PageComment {
  return {
    ...comment,
    author: commenterShown(comment.author, privacy),
    body: privacy.text(comment.body, comment.id, comment.author?.id),
    mentions: comment.mentions.map((who) => commenterShown(who, privacy)),
  };
}

/** The page's threads as a read-only account reads them. */
export function commentsShown(
  list: PageCommentList,
  privacy: Privacy,
): PageCommentList {
  return {
    threads: list.threads.map((thread) => ({
      ...thread,
      resolvedBy: commenterShown(thread.resolvedBy, privacy),
      comments: thread.comments.map((comment) =>
        commentShown(comment, privacy),
      ),
    })),
  };
}
const pageParams = z.object({ pageId: id });
const threadParams = pageParams.extend({ threadId: id });
const commentParams = threadParams.extend({ commentId: id });
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse(
    "Only admins can open the admin panel; viewers can't change anything",
  ),
};
const tags = ["Page comments"];

/**
 * Comment and presence requests that change nothing visitors see, so they
 * don't clear the rendered-page cache.
 */
export const commentPaths =
  /^\/api\/admin\/(pages\/[^/]+\/(comments|presence)(\/|$)|page-presence$|page-comment-people$)/;

/**
 * Comments, mentions and presence in the page editor (PRD 83, part A).
 * Viewers read both; every write, heartbeats included, is an admin's.
 */
export function pageCommentRoutes(
  auth: Auth,
  comments: PageComments,
  presence: PagePresenceStore,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/pages/*", requireAdmin(auth));
  app.use("/admin/page-presence", requireAdmin(auth));
  app.use("/admin/page-comment-people", requireAdmin(auth));
  // A read-only account sees the team by their initials and their comments
  // hidden (PRD 114).
  app.use(
    "/admin/pages/:pageId/comments",
    maskedJson((list: PageCommentList, privacy) =>
      commentsShown(list, privacy),
    ),
  );
  for (const path of [
    "/admin/page-comment-people",
    "/admin/page-presence",
    "/admin/pages/:pageId/presence",
  ])
    app.use(
      path,
      maskedJson((body, privacy) => privacy.who(body)),
    );
  const actor = (c: {
    get(key: "session"): AppEnv["Variables"]["session"];
  }) => {
    const { user } = c.get("session");
    return { id: user.id, name: user.name };
  };
  const thread = (description: string) => ({
    description,
    content: json(pageCommentThreadSchema),
  });
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/pages/{pageId}/comments",
        tags,
        security: signedIn,
        request: { params: pageParams },
        responses: {
          200: {
            description:
              "The page's comment threads: open ones, then resolved ones, newest activity first, each with whether the caller has unread replies (never for viewers, who can't mark threads read)",
            content: json(pageCommentListSchema),
          },
          404: errorResponse("No such page"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await comments.list(c.req.valid("param").pageId, {
            id: actor(c).id,
            canWrite: c.get("session").user.role === "admin",
          }),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/pages/{pageId}/comments",
        tags,
        security: signedIn,
        request: {
          params: pageParams,
          body: { required: true, content: json(pageCommentThreadInputSchema) },
        },
        responses: {
          201: thread(
            "The new thread. Admins it mentions are emailed after the response.",
          ),
          404: errorResponse("No such page"),
          409: errorResponse(
            "The page has as many open comments as it can hold",
          ),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await comments.create(
            actor(c),
            c.req.valid("param").pageId,
            c.req.valid("json"),
          ),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/pages/{pageId}/comments/read",
        tags,
        security: signedIn,
        request: {
          params: pageParams,
          body: { required: true, content: json(pageCommentReadSchema) },
        },
        responses: {
          204: {
            description:
              "The threads are read for the caller, each up to the newest comment they were shown",
          },
          404: errorResponse("No such page"),
          ...adminErrors,
        },
      }),
      async (c) => {
        await comments.read(
          actor(c).id,
          c.req.valid("param").pageId,
          c.req.valid("json").threads,
        );
        return c.body(null, 204);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/pages/{pageId}/comments/{threadId}/replies",
        tags,
        security: signedIn,
        request: {
          params: threadParams,
          body: { required: true, content: json(pageCommentInputSchema) },
        },
        responses: {
          201: thread("The thread with the reply"),
          404: errorResponse("No such page or comment"),
          409: errorResponse("The thread has as many replies as it can hold"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId, threadId } = c.req.valid("param");
        return c.json(
          await comments.reply(actor(c), pageId, threadId, c.req.valid("json")),
          201,
        );
      },
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/pages/{pageId}/comments/{threadId}/comments/{commentId}",
        tags,
        security: signedIn,
        request: {
          params: commentParams,
          body: { required: true, content: json(pageCommentInputSchema) },
        },
        responses: {
          200: thread(
            "The thread with the comment's new text. Admins the edit newly mentions are emailed.",
          ),
          404: errorResponse("No such page or comment"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId, threadId, commentId } = c.req.valid("param");
        return c.json(
          await comments.edit(
            actor(c),
            pageId,
            threadId,
            commentId,
            c.req.valid("json"),
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/pages/{pageId}/comments/{threadId}/comments/{commentId}",
        tags,
        security: signedIn,
        request: { params: commentParams },
        responses: {
          200: {
            description:
              "The thread without the comment, or null when it was the first comment and the thread went with it. Authors delete their own; any admin may delete a whole thread once it's resolved or its author is gone, no longer an admin, or banned.",
            content: json(
              z.object({ thread: pageCommentThreadSchema.nullable() }),
            ),
          },
          404: errorResponse("No such page or comment"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId, threadId, commentId } = c.req.valid("param");
        return c.json(
          {
            thread: await comments.remove(
              actor(c),
              pageId,
              threadId,
              commentId,
            ),
          },
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/pages/{pageId}/comments/{threadId}/resolve",
        tags,
        security: signedIn,
        request: { params: threadParams },
        responses: {
          200: thread("The resolved thread"),
          404: errorResponse("No such page or comment"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId, threadId } = c.req.valid("param");
        return c.json(
          await comments.resolve(actor(c), pageId, threadId, true),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/pages/{pageId}/comments/{threadId}/reopen",
        tags,
        security: signedIn,
        request: { params: threadParams },
        responses: {
          200: thread("The reopened thread"),
          404: errorResponse("No such page or comment"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId, threadId } = c.req.valid("param");
        return c.json(
          await comments.resolve(actor(c), pageId, threadId, false),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/page-comment-people",
        tags,
        security: signedIn,
        responses: {
          200: {
            description: "The admins a comment can mention",
            content: json(commentPeopleSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await comments.people(), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/pages/{pageId}/presence",
        tags,
        security: signedIn,
        request: { params: pageParams },
        responses: {
          200: {
            description:
              "Who else has the page open in the editor, and its draft's updatedAt",
            content: json(pagePresenceSchema),
          },
          404: errorResponse("No such page"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await presence.get(c.req.valid("param").pageId, actor(c).id),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/pages/{pageId}/presence",
        tags,
        security: signedIn,
        request: {
          params: pageParams,
          body: { required: true, content: json(presenceBeatSchema) },
        },
        responses: {
          200: {
            description:
              "The tab's heartbeat, sent every 20 seconds while it's visible. Answers who else has the page open.",
            content: json(pagePresenceSchema),
          },
          404: errorResponse("No such page"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { tab, editing } = c.req.valid("json");
        return c.json(
          await presence.beat(
            actor(c).id,
            c.req.valid("param").pageId,
            tab,
            editing,
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/pages/{pageId}/presence/{tab}",
        tags,
        security: signedIn,
        request: { params: pageParams.extend({ tab: presenceTabSchema }) },
        responses: {
          204: { description: "The tab left the page" },
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId, tab } = c.req.valid("param");
        await presence.leave(actor(c).id, pageId, tab);
        return c.body(null, 204);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/page-presence",
        tags,
        security: signedIn,
        responses: {
          200: {
            description: "Every page someone else has open in the editor",
            content: json(pagesPresenceSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await presence.all(actor(c).id), 200),
    );
}
