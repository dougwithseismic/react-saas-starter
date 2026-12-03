import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminCommentSchema,
  adminCommentsQuerySchema,
  adminCommentsSchema,
  type CommentAction,
  commentEditSchema,
  commentEmailSettingsInputSchema,
  commentEmailSettingsSchema,
  commentHeartSchema,
  commentInputSchema,
  commentMadeSchema,
  commentMuteInputSchema,
  commentReportInputSchema,
  commentSettingsInputSchema,
  commentSettingsSchema,
  commentsSchema,
  commentTargetKinds,
} from "@repo/contracts";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { privacyFor, privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requestSession } from "../../lib/request-session.js";
import { requireAdmin } from "../../middleware/admin.js";
import { fixedWindow } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import { commentsView } from "./privacy.js";
import type { CommentPerson, CommentsService } from "./service.js";

const tags = ["Comments"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const memberErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse(
    "This account can't comment here: a read-only account, an unconfirmed email, no access, a mute, or comments are off",
  ),
  404: errorResponse("Not here, or somewhere this account can't read"),
};
const targetParams = z.object({
  kind: z.enum(commentTargetKinds),
  id: z.string().min(1).max(100),
});
const commentParams = z.object({ commentId: z.string().min(1).max(100) });
const userParams = z.object({ userId: z.string().min(1).max(100) });
const ok = z.object({ ok: z.literal(true) });

export function commentsRoutes(auth: Auth, comments: CommentsService) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/comments", requireAdmin(auth));
  app.use("/admin/comments/*", requireAdmin(auth));
  // Comments differ by who's reading, so nothing keeps them.
  app.use("/comments/*", async (c, next) => {
    await next();
    c.header("Cache-Control", "private, no-store");
    c.header("X-Robots-Tag", "noindex");
  });

  // Each member's writes, in memory per server, on top of the site's own
  // limit on comments (Admin → Comments → Settings).
  const budgets = {
    write: fixedWindow({ limit: 30, windowMs: 10 * 60_000 }),
    heart: fixedWindow({ limit: 300, windowMs: 10 * 60_000 }),
    report: fixedWindow({ limit: 20, windowMs: 10 * 60_000 }),
  };
  function spend(
    c: Context<AppEnv>,
    budget: keyof typeof budgets,
    userId: string,
  ) {
    const taken = budgets[budget].take(userId);
    if (taken.ok) return;
    c.header("Retry-After", String(taken.retryAfter));
    throw new HTTPException(429, {
      message: "That's a lot at once. Wait a few minutes and try again.",
    });
  }

  async function personOf(c: Context<AppEnv>): Promise<CommentPerson> {
    const session = await requestSession(c, auth);
    return session
      ? {
          id: session.user.id,
          name: session.user.name,
          email: session.user.email,
          role: session.user.role ?? "user",
        }
      : null;
  }
  async function member(c: Context<AppEnv>) {
    const person = await personOf(c);
    if (!person)
      throw new HTTPException(401, { message: "Sign in to continue" });
    return person;
  }

  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;

  const adminAction = (
    method: "post" | "delete",
    path: string,
    action: CommentAction,
    description: string,
  ) =>
    [
      createRoute({
        method,
        path: `/admin/comments/{commentId}${path}`,
        tags,
        security: signedIn,
        request: { params: commentParams },
        responses: {
          200: { description, content: json(adminCommentSchema) },
          ...adminErrors,
          400: errorResponse("A reply can't be pinned"),
          404: errorResponse("No such comment"),
          409: errorResponse("Not in a state this action applies to"),
        },
      }),
      async (c: Context<AppEnv>) => {
        const commentId = c.req.param("commentId") ?? "";
        await comments.moderate(commentId, action, actor(c));
        return c.json(
          commentsView(privacyOf(c)).admin(await comments.adminOne(commentId)),
          200,
        );
      },
    ] as const;

  const routes = app
    /* Reading and writing ------------------------------------------------ */
    .openapi(
      createRoute({
        method: "get",
        path: "/comments/email-settings",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "This member's comment emails: replies to their comments, and comments on the lessons and posts they teach or wrote.",
            content: json(commentEmailSettingsSchema),
          },
          401: errorResponse("Sign in to continue"),
        },
      }),
      async (c) => c.json(await comments.emailSettings(await member(c)), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/comments/email-settings",
        tags,
        security: signedIn,
        request: {
          body: {
            required: true,
            content: json(commentEmailSettingsInputSchema),
          },
        },
        responses: {
          200: {
            description: "Saves the settings given.",
            content: json(commentEmailSettingsSchema),
          },
          401: errorResponse("Sign in to continue"),
          403: errorResponse("A read-only account"),
        },
      }),
      async (c) => {
        const person = await member(c);
        await comments.saveEmailSettings(person, c.req.valid("json"));
        return c.json(await comments.emailSettings(person), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/comments/on/{kind}/{id}",
        tags,
        request: { params: targetParams },
        responses: {
          200: {
            description:
              "A lesson's or post's comments as this visitor may read them, pinned first then oldest first, with replies under each, and whether they can write (and why not).",
            content: json(commentsSchema),
          },
          403: errorResponse("A lesson this visitor can't open"),
          404: errorResponse("No such lesson or post, or not published"),
        },
      }),
      async (c) => {
        const { kind, id } = c.req.valid("param");
        const person = await personOf(c);
        return c.json(
          commentsView(privacyFor(person)).list(
            await comments.list(kind, id, person),
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/comments/on/{kind}/{id}",
        tags,
        security: signedIn,
        request: {
          params: targetParams,
          body: { required: true, content: json(commentInputSchema) },
        },
        responses: {
          201: {
            description:
              "Adds a comment, or a reply (one level deep: a reply to a reply joins its thread). It may wait for approval (`held`): a member's first comment, a blocked word, or a link from a new account.",
            content: json(commentMadeSchema),
          },
          ...memberErrors,
          429: errorResponse("Too many comments in a short time"),
        },
      }),
      async (c) => {
        const person = await member(c);
        spend(c, "write", person.id);
        const { kind, id } = c.req.valid("param");
        return c.json(
          await comments.create(kind, id, person, c.req.valid("json")),
          201,
        );
      },
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/comments/{commentId}",
        tags,
        security: signedIn,
        request: {
          params: commentParams,
          body: { required: true, content: json(commentEditSchema) },
        },
        responses: {
          200: {
            description:
              "Its author changes it, within 15 minutes of posting. A blocked word or a new account's link added now sends it back for approval.",
            content: json(commentMadeSchema),
          },
          ...memberErrors,
          409: errorResponse("Past the 15 minutes"),
        },
      }),
      async (c) => {
        const person = await member(c);
        spend(c, "write", person.id);
        return c.json(
          await comments.edit(
            c.req.valid("param").commentId,
            person,
            c.req.valid("json").body,
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/comments/{commentId}",
        tags,
        security: signedIn,
        request: { params: commentParams },
        responses: {
          200: {
            description:
              'Its author deletes it. Replies to it stay, under "Deleted".',
            content: json(ok),
          },
          ...memberErrors,
        },
      }),
      async (c) => {
        const person = await member(c);
        spend(c, "write", person.id);
        return c.json(
          await comments.remove(c.req.valid("param").commentId, person),
          200,
        );
      },
    );

  for (const [method, on] of [
    ["post", true],
    ["delete", false],
  ] as const)
    routes.openapi(
      createRoute({
        method,
        path: "/comments/{commentId}/heart",
        tags,
        security: signedIn,
        request: { params: commentParams },
        responses: {
          200: {
            description: on
              ? "Marks someone else's comment as helpful, once per member."
              : "Takes this member's heart back.",
            content: json(commentHeartSchema),
          },
          ...memberErrors,
          400: errorResponse("Your own comment"),
        },
      }),
      async (c) => {
        const person = await member(c);
        spend(c, "heart", person.id);
        return c.json(
          await comments.heart(c.req.valid("param").commentId, person, on),
          200,
        );
      },
    );

  routes
    .openapi(
      createRoute({
        method: "post",
        path: "/comments/{commentId}/report",
        tags,
        security: signedIn,
        request: {
          params: commentParams,
          body: { required: true, content: json(commentReportInputSchema) },
        },
        responses: {
          201: {
            description:
              "Reports someone else's comment to Admin → Comments, once while it's open (again says `already`).",
            content: json(z.object({ already: z.boolean() })),
          },
          ...memberErrors,
          400: errorResponse("Your own comment"),
          429: errorResponse("Too many reports at once"),
        },
      }),
      async (c) => {
        const person = await member(c);
        spend(c, "report", person.id);
        return c.json(
          await comments.report(
            c.req.valid("param").commentId,
            person,
            c.req.valid("json"),
          ),
          201,
        );
      },
    )

    /* Admin → Comments ---------------------------------------------------- */
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/comments",
        tags,
        security: signedIn,
        request: { query: adminCommentsQuerySchema },
        responses: {
          200: {
            description:
              "The queue (held comments and reported ones, longest waiting first) or every comment (newest first), with how many wait.",
            content: json(adminCommentsSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          commentsView(privacyOf(c)).adminList(
            await comments.adminList(c.req.valid("query")),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/comments/settings",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Comments on or off, who comments on posts, what waits for approval and each member's limit.",
            content: json(commentSettingsSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await comments.settings(), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/comments/settings",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(commentSettingsInputSchema) },
        },
        responses: {
          200: {
            description: "Saves the settings given.",
            content: json(commentSettingsSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await comments.saveSettings(c.req.valid("json")), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/comments/mutes/{userId}",
        tags,
        security: signedIn,
        request: {
          params: userParams,
          body: { required: true, content: json(commentMuteInputSchema) },
        },
        responses: {
          200: {
            description:
              "Mutes a member everywhere for a day, a week or until unmuted (the community's mute): no comments, posts, replies or reactions.",
            content: json(
              z.object({ userId: z.string(), until: z.string().nullable() }),
            ),
          },
          ...adminErrors,
          400: errorResponse("Yourself"),
          404: errorResponse("No such account"),
          409: errorResponse("An admin"),
        },
      }),
      async (c) => {
        const input = c.req.valid("json");
        const made = await comments.mute(
          c.req.valid("param").userId,
          input,
          actor(c),
        );
        c.set("auditDetails", { days: input.days, reason: input.reason });
        return c.json(made, 200);
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/comments/mutes/{userId}",
        tags,
        security: signedIn,
        request: { params: userParams },
        responses: {
          200: {
            description: "Lifts a member's mute everywhere.",
            content: json(z.object({ userId: z.string() })),
          },
          ...adminErrors,
          404: errorResponse("Not muted"),
        },
      }),
      async (c) =>
        c.json(await comments.unmute(c.req.valid("param").userId), 200),
    );

  for (const [method, path, action, description] of [
    ["post", "/approve", "approve", "Publishes a held comment."],
    [
      "post",
      "/hide",
      "hide",
      "Hides a comment from everyone but its author and admins, and settles its reports.",
    ],
    ["delete", "/hide", "unhide", "Shows a hidden comment again."],
    [
      "delete",
      "",
      "delete",
      'Deletes a comment; replies to it stay, under "Deleted". Settles its reports.',
    ],
    [
      "post",
      "/dismiss",
      "dismiss",
      "Leaves a reported comment up and closes its reports.",
    ],
    [
      "post",
      "/pin",
      "pin",
      "Pins a comment to the top of its lesson or post, in place of any other.",
    ],
    ["delete", "/pin", "unpin", "Unpins a comment."],
  ] as const)
    routes.openapi(...adminAction(method, path, action, description));

  return routes;
}
