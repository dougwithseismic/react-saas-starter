/*
 * Comments on lessons and posts for agents (PRD 101, part B): read them,
 * read Admin → Comments' queue and act on it, and sum up what members said
 * about one lesson or post so an agent can draft its update. Agents never
 * comment as anyone. Acting on the queue is a write tool, off until an
 * admin turns it on in Admin → Agent tools.
 */
import {
  type AuditAction,
  adminCommentsQuerySchema,
  type CommentAction,
  commentActions,
  commentFeedbackInputSchema,
} from "@repo/contracts";
import { z } from "zod";
import { privacyFor } from "../../lib/demo-privacy.js";
import { commentsView } from "../comments/privacy.js";
import type { CommentsService } from "../comments/service.js";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
/** Each action's entry, as Admin → Comments records it (audit/actions.ts). */
const actionAudit: Record<CommentAction, AuditAction> = {
  approve: "comment.approved",
  hide: "comment.hidden",
  unhide: "comment.unhidden",
  delete: "comment.deleted",
  dismiss: "comment.reports_dismissed",
  pin: "comment.pinned",
  unpin: "comment.unpinned",
};
const moderates = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
} as const;

const listInputSchema = adminCommentsQuerySchema
  .omit({ view: true })
  .extend({
    state: adminCommentsQuerySchema.shape.state.describe(
      "held, published, hidden, deleted, or reported (open reports)",
    ),
    kind: adminCommentsQuerySchema.shape.kind.describe("lesson or post"),
    target: adminCommentsQuerySchema.shape.target.describe(
      "One lesson's or post's id, with kind",
    ),
    q: adminCommentsQuerySchema.shape.q.describe(
      "Words in the comment, or its author's name or email",
    ),
    cursor: adminCommentsQuerySchema.shape.cursor.describe(
      "The `next` of the page before",
    ),
  })
  .strict()
  .describe("Which comments, newest first");

const queueInputSchema = z
  .strictObject({
    cursor: adminCommentsQuerySchema.shape.cursor.describe(
      "The `next` of the page before",
    ),
  })
  .describe("The queue, longest waiting first");

const moderateInputSchema = z
  .strictObject({
    comment: z
      .string()
      .min(1)
      .max(100)
      .describe("The comment's id, from comment_moderation_queue (`id`)"),
    action: z
      .enum(commentActions)
      .describe(
        "approve a held comment; hide or unhide; delete; dismiss its open reports (leaves it up); pin or unpin (one pinned per lesson or post, top-level comments only)",
      ),
  })
  .describe("One comment and what to do to it");

export function commentTools({
  comments,
}: {
  comments?: Pick<
    CommentsService,
    "adminList" | "adminOne" | "moderate" | "feedback"
  >;
}): AgentTool[] {
  const service = () => {
    if (!comments)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "Comments aren't available here",
        503,
      );
    return comments;
  };
  return [
    defineTool({
      name: "list_comments",
      title: "List comments on lessons and posts",
      description:
        "Comments members left on course lessons and newsletter posts, newest first, 50 at a time: who wrote each (name and email), where (the lesson or post with its address), its words, its state (held, published, hidden or deleted), why it's held, and any open reports with their reasons and notes (never who reported).",
      audience: "admin",
      input: listInputSchema,
      annotations: readOnly,
      async handler(input, { session }) {
        const list = await service().adminList({ ...input, view: "all" });
        return commentsView(privacyFor(session.user)).adminList(list);
      },
    }),
    defineTool({
      name: "comment_moderation_queue",
      title: "Read the comments waiting in Admin → Comments",
      description:
        "Comments held for approval (a member's first comment, a blocked word, or a link from a new account) and comments with open reports, longest waiting first, with how many of each wait. Act on one with moderate_comment.",
      audience: "admin",
      input: queueInputSchema,
      annotations: readOnly,
      async handler(input, { session }) {
        const list = await service().adminList({ ...input, view: "queue" });
        return commentsView(privacyFor(session.user)).adminList(list);
      },
    }),
    defineTool({
      name: "moderate_comment",
      title: "Moderate a comment",
      description:
        "Approve a held comment, hide or unhide one, delete one (its replies stay, under Deleted), dismiss its open reports, or pin or unpin it. Hiding or deleting settles its reports.",
      audience: "admin",
      input: moderateInputSchema,
      annotations: moderates,
      async handler(input, { session, auditAlso }) {
        const comments = service();
        // A refusal reaches the caller as its own code (agent-tools service).
        await comments.moderate(input.comment, input.action, session.user.id);
        auditAlso({
          action: actionAudit[input.action],
          targetType: "comment",
          targetId: input.comment,
        });
        const after = await comments.adminOne(input.comment);
        return {
          ok: true,
          comment: input.comment,
          action: input.action,
          state: after.state,
          pinned: after.pinned,
          queue: "/admin/comments",
        };
      },
    }),
    defineTool({
      name: "summarise_feedback",
      title: "Read what members said about a lesson or post",
      description:
        "One lesson's or post's published comments as plain text, most hearted first, marked when they ask something or come from its teacher or author: the material for drafting its update or an FAQ. Ids come from list_comments (`target.id`).",
      audience: "admin",
      input: commentFeedbackInputSchema,
      annotations: readOnly,
      async handler(input, { session }) {
        const found = await service().feedback(
          input.kind,
          input.id,
          input.days,
        );
        const privacy = privacyFor(session.user);
        return {
          ...found,
          comments: found.comments.map((comment) => ({
            ...comment,
            text: privacy.text(comment.text, comment.id, comment.authorId),
          })),
        };
      },
    }),
  ];
}
