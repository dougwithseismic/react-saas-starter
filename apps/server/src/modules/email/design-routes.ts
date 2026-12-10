/*
 * Emails on the canvas (PRD 146, part C). An account email's draft, its
 * publish, discard and reset; and for any email by its key, its history
 * with Restore, its pinned comments and its share-a-draft links, as a
 * page has them. Viewers (the demo login) read; only admins write, and
 * every write is in the audit log.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  accountEmailDesignSchema,
  accountEmailPreviewSchema,
  accountEmailSavedSchema,
  accountEmailSaveSchema,
  accountEmailTestSchema,
  editableEmailSchema,
  emailKeySchema,
  emailKindSchema,
  emailPreviewOpenedSchema,
  emailRenderedSchema,
  emailTemplateTestResultSchema,
  emailVersionListSchema,
  emailVersionRestoredSchema,
  emailVersionSchema,
  type PageCommentList,
  pageCommentInputSchema,
  pageCommentListSchema,
  pageCommentReadSchema,
  pageCommentThreadInputSchema,
  pageCommentThreadSchema,
  pagePreviewLinkCreatedSchema,
  pagePreviewLinkCreateSchema,
  pagePreviewLinkListSchema,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { maskedJson } from "../../lib/demo-privacy.js";
import {
  emptyBodyAsJson,
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import {
  type EmailEnv,
  emailConfigured,
  emailSetupHint,
} from "../auth/email.js";
import { commentsShown } from "../pages/comment-routes.js";
import type { PageComments } from "../pages/comments.js";
import type { AccountDesigns } from "./account-designs.js";
import type { EmailDesigns } from "./designs.js";
import { spendEmailPreview } from "./preview-limit.js";
import type { EmailPreviewLinks } from "./preview-links.js";
import type { EmailVersions } from "./versions.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse(
    "Only admins can open the admin panel; viewers can't change anything",
  ),
};
const tags = ["Email"];
const id = z.string().min(1).max(200);
const kindParams = z.object({ kind: emailKindSchema });
const keyParams = z.object({ key: emailKeySchema });
const versionParams = keyParams.extend({ versionId: id });
const threadParams = keyParams.extend({ threadId: id });
const commentParams = threadParams.extend({ commentId: id });
const linkParams = keyParams.extend({ linkId: id });
const noEmail = errorResponse("There's no such email");

/**
 * Requests on an email's comments and links that change nothing visitors
 * see, so they don't clear the rendered-page cache.
 */
export const emailDesignPaths = /^\/api\/admin\/emails\//;

export type EmailDesignServices = {
  accounts: AccountDesigns;
  designs: EmailDesigns;
  versions: EmailVersions;
  comments: PageComments;
  links: EmailPreviewLinks;
  env: EmailEnv;
};

export function emailDesignRoutes(
  auth: Auth,
  { accounts, designs, versions, comments, links, env }: EmailDesignServices,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/email/templates/*", requireAdmin(auth));
  app.use("/admin/emails/*", requireAdmin(auth));
  // A read-only account sees the team by their initials and their comments
  // hidden (PRD 114), as on a page.
  app.use(
    "/admin/emails/:key/comments",
    maskedJson((list: PageCommentList, privacy) =>
      commentsShown(list, privacy),
    ),
  );
  // Who made each link, saved each version and published the design, as
  // on a page's history.
  for (const path of [
    "/admin/emails/:key/preview-links",
    "/admin/emails/:key/versions",
    "/admin/emails/:key/versions/:versionId",
    "/admin/email/templates/:kind/design",
  ])
    app.use(
      path,
      maskedJson((body, privacy) => privacy.who(body)),
    );
  const user = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user;
  const actor = (c: {
    get(key: "session"): AppEnv["Variables"]["session"];
  }) => {
    const { id, name, email } = user(c);
    return { id, name, email };
  };
  // An email's comments name it and link to its editor.
  const onEmails = comments.email(async (key) => {
    const email = await designs.open(key);
    return { title: email.name, link: email.link };
  });
  const thread = (description: string) => ({
    description,
    content: json(pageCommentThreadSchema),
  });
  const designed = (description: string) => ({
    description,
    content: json(accountEmailDesignSchema),
  });
  const ready = () => {
    if (!emailConfigured(env))
      throw new HTTPException(409, {
        message: `Email isn't set up: add ${emailSetupHint(env)}`,
      });
  };

  return (
    app
      /* An account email's draft ------------------------------------------ */
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/email/templates/{kind}/design",
          tags,
          security: signedIn,
          request: { params: kindParams },
          responses: {
            200: designed(
              "The account email as the canvas opens it: its draft (or what sends now, as blocks), what sends now, its variables with sample values and its footer",
            ),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await accounts.read(c.req.valid("param").kind), 200),
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/email/templates/{kind}/design",
          tags,
          security: signedIn,
          request: {
            params: kindParams,
            body: { required: true, content: json(accountEmailSaveSchema) },
          },
          responses: {
            200: {
              description:
                "The draft saved. Nothing sends from it until Publish.",
              content: json(accountEmailSavedSchema),
            },
            409: errorResponse(
              "The draft changed since `baseUpdatedAt` (another tab or an agent saved it)",
            ),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await accounts.save(
              c.req.valid("param").kind,
              c.req.valid("json"),
              user(c).id,
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/email/templates/{kind}/design/publish",
          tags,
          security: signedIn,
          request: { params: kindParams },
          responses: {
            200: designed(
              "The draft sends from now on, kept as a version of the email; the draft is gone",
            ),
            400: errorResponse(
              "There's no draft, or it's missing a part the email needs (the message says which)",
            ),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await accounts.publish(c.req.valid("param").kind, user(c).id),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/email/templates/{kind}/design/discard",
          tags,
          security: signedIn,
          request: { params: kindParams },
          responses: {
            200: designed("The draft is gone; the canvas shows what sends now"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await accounts.discard(c.req.valid("param").kind), 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/email/templates/{kind}/design/reset",
          tags,
          security: signedIn,
          request: { params: kindParams },
          responses: {
            200: designed(
              "Back to the template in code, kept as a version; the draft is gone",
            ),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await accounts.reset(c.req.valid("param").kind, user(c).id),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/email/templates/{kind}/design/preview",
          tags,
          security: signedIn,
          request: {
            params: kindParams,
            body: { required: true, content: json(accountEmailPreviewSchema) },
          },
          responses: {
            200: {
              description:
                "The canvas's draft drawn as it would arrive, with sample values. Saves nothing.",
              content: json(emailRenderedSchema),
            },
            429: errorResponse("Too many previews in a minute"),
            ...adminErrors,
          },
        }),
        async (c) => {
          spendEmailPreview(c, user(c).id);
          return c.json(
            await accounts.preview(
              c.req.valid("param").kind,
              c.req.valid("json"),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/email/templates/{kind}/design/test",
          tags,
          security: signedIn,
          middleware: [emptyBodyAsJson] as const,
          request: {
            params: kindParams,
            body: { required: false, content: json(accountEmailTestSchema) },
          },
          responses: {
            200: {
              description:
                "The draft (or what sends now) sent to your own address with sample values",
              content: json(emailTemplateTestResultSchema),
            },
            400: errorResponse(
              "It's missing a part the email needs (the message says which)",
            ),
            409: errorResponse(
              "Email isn't set up (the message names the settings to add)",
            ),
            502: errorResponse("The email provider refused the test email"),
            ...adminErrors,
          },
        }),
        async (c) => {
          ready();
          const { email } = user(c);
          const opened = await designs.open(
            `account:${c.req.valid("param").kind}`,
          );
          try {
            await opened.test?.(actor(c), c.req.valid("json")?.fields);
          } catch (error) {
            if (error instanceof HTTPException) throw error;
            throw new HTTPException(502, {
              message:
                "The email provider refused the test email. Admin → Setup shows what it needs.",
            });
          }
          return c.json({ to: email }, 200);
        },
      )

      /* Any email: as it is, and its history ------------------------------ */
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/emails/{key}",
          tags,
          security: signedIn,
          request: { params: keyParams },
          responses: {
            200: {
              description:
                "An email as it is now: its blocks, subject line, preview text, and why it can't change, if it can't",
              content: json(editableEmailSchema),
            },
            404: noEmail,
            ...adminErrors,
          },
        }),
        async (c) => {
          const {
            link: _link,
            slots: _slots,
            render: _r,
            write: _w,
            test: _t,
            ...email
          } = await designs.open(c.req.valid("param").key);
          return c.json(email, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/emails/{key}/versions",
          tags,
          security: signedIn,
          request: { params: keyParams },
          responses: {
            200: {
              description:
                "The email's versions, newest first: one per save session, publish, send or restore, with what changed",
              content: json(emailVersionListSchema),
            },
            404: noEmail,
            ...adminErrors,
          },
        }),
        async (c) => {
          const { key } = c.req.valid("param");
          await designs.open(key);
          return c.json(await versions.list(key), 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/emails/{key}/versions/{versionId}",
          tags,
          security: signedIn,
          request: { params: versionParams },
          responses: {
            200: {
              description:
                "One version with its copy of the email, drawn as it would arrive",
              content: json(emailVersionSchema),
            },
            404: errorResponse("No such email or version"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { key, versionId } = c.req.valid("param");
          const email = await designs.open(key);
          const version = await versions.get(key, versionId);
          const { html } = await email.render(version.snapshot);
          return c.json({ ...version, html }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/emails/{key}/versions/{versionId}/restore",
          tags,
          security: signedIn,
          request: { params: versionParams },
          responses: {
            200: {
              description:
                "The email is as the version had it (an account email's draft is), kept as a new version",
              content: json(emailVersionRestoredSchema),
            },
            400: errorResponse(
              "The email can't change now (scheduled, sent, or its automation is on)",
            ),
            404: errorResponse("No such email or version"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { key, versionId } = c.req.valid("param");
          const version = await versions.get(key, versionId);
          const { design, subject, preheader } = version.snapshot;
          if (!design)
            throw new HTTPException(400, {
              message:
                "That version was written in words, not built on the canvas, so it can't be restored here.",
            });
          return c.json(
            await designs.write(
              key,
              { design, subject, preheader },
              actor(c),
              undefined,
              "restored",
            ),
            200,
          );
        },
      )

      /* Comments ------------------------------------------------------------ */
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/emails/{key}/comments",
          tags,
          security: signedIn,
          request: { params: keyParams },
          responses: {
            200: {
              description:
                "The email's comment threads, as a page's: open ones, then resolved ones",
              content: json(pageCommentListSchema),
            },
            404: noEmail,
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await onEmails.list(c.req.valid("param").key, {
              id: user(c).id,
              canWrite: user(c).role === "admin",
            }),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/emails/{key}/comments",
          tags,
          security: signedIn,
          request: {
            params: keyParams,
            body: {
              required: true,
              content: json(pageCommentThreadInputSchema),
            },
          },
          responses: {
            201: thread(
              "The new thread. Admins it mentions are emailed after the response.",
            ),
            404: noEmail,
            409: errorResponse(
              "The email has as many open comments as it can hold",
            ),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await onEmails.create(
              actor(c),
              c.req.valid("param").key,
              c.req.valid("json"),
            ),
            201,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/emails/{key}/comments/read",
          tags,
          security: signedIn,
          request: {
            params: keyParams,
            body: { required: true, content: json(pageCommentReadSchema) },
          },
          responses: {
            204: { description: "The threads are read for the caller" },
            404: noEmail,
            ...adminErrors,
          },
        }),
        async (c) => {
          await onEmails.read(
            user(c).id,
            c.req.valid("param").key,
            c.req.valid("json").threads,
          );
          return c.body(null, 204);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/emails/{key}/comments/{threadId}/replies",
          tags,
          security: signedIn,
          request: {
            params: threadParams,
            body: { required: true, content: json(pageCommentInputSchema) },
          },
          responses: {
            201: thread("The thread with the reply"),
            404: errorResponse("No such email or comment"),
            409: errorResponse("The thread has as many replies as it can hold"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { key, threadId } = c.req.valid("param");
          return c.json(
            await onEmails.reply(actor(c), key, threadId, c.req.valid("json")),
            201,
          );
        },
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/admin/emails/{key}/comments/{threadId}/comments/{commentId}",
          tags,
          security: signedIn,
          request: {
            params: commentParams,
            body: { required: true, content: json(pageCommentInputSchema) },
          },
          responses: {
            200: thread("The thread with the comment's new text"),
            404: errorResponse("No such email or comment"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { key, threadId, commentId } = c.req.valid("param");
          return c.json(
            await onEmails.edit(
              actor(c),
              key,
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
          path: "/admin/emails/{key}/comments/{threadId}/comments/{commentId}",
          tags,
          security: signedIn,
          request: { params: commentParams },
          responses: {
            200: {
              description:
                "The thread without the comment, or null when it was the first and the thread went with it",
              content: json(
                z.object({ thread: pageCommentThreadSchema.nullable() }),
              ),
            },
            404: errorResponse("No such email or comment"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { key, threadId, commentId } = c.req.valid("param");
          return c.json(
            {
              thread: await onEmails.remove(actor(c), key, threadId, commentId),
            },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/emails/{key}/comments/{threadId}/resolve",
          tags,
          security: signedIn,
          request: { params: threadParams },
          responses: {
            200: thread("The resolved thread"),
            404: errorResponse("No such email or comment"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { key, threadId } = c.req.valid("param");
          return c.json(
            await onEmails.resolve(actor(c), key, threadId, true),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/emails/{key}/comments/{threadId}/reopen",
          tags,
          security: signedIn,
          request: { params: threadParams },
          responses: {
            200: thread("The reopened thread"),
            404: errorResponse("No such email or comment"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { key, threadId } = c.req.valid("param");
          return c.json(
            await onEmails.resolve(actor(c), key, threadId, false),
            200,
          );
        },
      )

      /* Share a draft ------------------------------------------------------- */
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/emails/{key}/preview-links",
          tags,
          security: signedIn,
          request: { params: keyParams },
          responses: {
            200: {
              description: "The email's live share links, newest first",
              content: json(pagePreviewLinkListSchema),
            },
            404: noEmail,
            ...adminErrors,
          },
        }),
        async (c) => c.json(await links.list(c.req.valid("param").key), 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/emails/{key}/preview-links",
          tags,
          security: signedIn,
          middleware: [emptyBodyAsJson] as const,
          request: {
            params: keyParams,
            body: { content: json(pagePreviewLinkCreateSchema) },
          },
          responses: {
            201: {
              description:
                "A new link to the email as it is when opened; its token is sent only now",
              content: json(pagePreviewLinkCreatedSchema),
            },
            404: noEmail,
            409: errorResponse("The email has as many live links as it can"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await links.create(
              user(c).id,
              c.req.valid("param").key,
              c.req.valid("json"),
            ),
            201,
          ),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/emails/{key}/preview-links/{linkId}",
          tags,
          security: signedIn,
          request: { params: linkParams },
          responses: {
            204: { description: "The link no longer opens" },
            404: errorResponse("No such link"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { key, linkId } = c.req.valid("param");
          await links.revoke(key, linkId);
          return c.body(null, 204);
        },
      )
      // Mounted after the page's preview routes, whose `/preview/*`
      // middleware gives this answer its no-store, noindex headers and the
      // public rate limit.
      .openapi(
        createRoute({
          method: "get",
          path: "/preview/email/{token}",
          tags,
          request: { params: z.object({ token: z.string().max(200) }) },
          responses: {
            200: {
              description:
                "An email as it is now, drawn as it would arrive, for a share link. Public; never cached or indexed.",
              content: json(emailPreviewOpenedSchema),
            },
            404: errorResponse("No such link (PREVIEW_NOT_FOUND)"),
            410: errorResponse(
              "The link was revoked (PREVIEW_REVOKED) or has expired (PREVIEW_EXPIRED)",
            ),
            429: errorResponse("Too many requests from this address"),
          },
        }),
        async (c) => c.json(await links.open(c.req.valid("param").token), 200),
      )
  );
}
