/*
 * The community for agents (PRD 102, part A2): what happened this week,
 * a post drafted for an admin to publish, and the moderation queue and its
 * actions for moderators. Agents never post as members: a draft waits in
 * Admin → Community until an admin publishes it as their own. Moderating
 * goes through the community's own rules. Moderators read their queue
 * here; acting on it is an admin's tool, as every write tool is, so a
 * moderator who isn't an admin acts in the community itself. Like every
 * write tool they're off until an admin turns them on in Admin → Agent
 * tools.
 */
import { communityDraftInputSchema, communityHref } from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { privacyFor } from "../../lib/demo-privacy.js";
import { communityView, isSamplePost } from "../community/privacy.js";
import {
  type Community,
  type CommunityModerationAction,
  CommunityRefusal,
} from "../community/service.js";
import {
  type AgentTool,
  AgentToolFailure,
  defineTool,
  noInput,
} from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
const drafts = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
} as const;
const moderates = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
} as const;

const moderateActions = [
  "hide",
  "unhide",
  "delete",
  "restore",
  "approve",
  "decline",
  "dismiss",
] as const;

const moderateInputSchema = z
  .object({
    post: z
      .string()
      .min(1)
      .max(100)
      .describe(
        "The post's or reply's id, from community_moderation_queue (`post.id`)",
      ),
    action: z
      .enum(moderateActions)
      .describe(
        "hide or unhide; delete or restore (within 30 days); approve or decline a held first post; dismiss a post's open reports",
      ),
  })
  .strict();

/** Turns the community's refusals into the tool's. */
async function asTool<T>(run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof CommunityRefusal)
      throw new AgentToolFailure(
        error.status === 404 ? "NOT_FOUND" : "FORBIDDEN",
        error.message,
        error.status,
      );
    if (error instanceof HTTPException)
      throw new AgentToolFailure(
        error.status === 404
          ? "NOT_FOUND"
          : error.status === 403
            ? "FORBIDDEN"
            : "INVALID_INPUT",
        error.message,
        error.status === 404 || error.status === 403 || error.status === 409
          ? error.status
          : 400,
      );
    throw error;
  }
}

export function communityTools({
  community,
}: {
  community?: Pick<
    Community,
    | "scopeFor"
    | "week"
    | "createDraft"
    | "queue"
    | "moderate"
    | "approve"
    | "decline"
    | "dismissReports"
    | "settings"
  >;
}): AgentTool[] {
  const service = () => {
    if (!community)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "The community isn't available here",
        503,
      );
    return community;
  };
  const scopeOf = (user: {
    id: string;
    name: string;
    email: string;
    role?: string | null;
  }) =>
    service().scopeFor({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role ?? "user",
    });
  return [
    defineTool({
      name: "community_digest",
      title: "What happened in the community this week",
      description:
        "The last seven days across every space: posts, replies, active members, new voices (people whose first post was this week), the most active posts (by replies, reactions and newness, with their addresses) and how many reports and held posts wait for a moderator. Real counts only; nothing is estimated.",
      audience: "admin",
      input: noInput,
      annotations: readOnly,
      async handler(_input, { session }) {
        const week = await service().week();
        const privacy = privacyFor(session.user);
        return {
          ...week,
          top: week.top.map((post) =>
            isSamplePost(post.id)
              ? post
              : {
                  ...post,
                  author: privacy.name(post.author),
                  title: privacy.text(post.title),
                  excerpt: privacy.text(post.excerpt),
                },
          ),
        };
      },
    }),
    defineTool({
      name: "draft_community_post",
      title: "Draft a community post",
      description:
        "Drafts a post in a space (by its address, e.g. general) for an admin to publish as their own from Admin → Community. Nothing goes up until they do, and agents never post as members. Markdown body; a title is needed outside discussion spaces. At most 50 drafts wait at once.",
      audience: "admin",
      input: communityDraftInputSchema,
      annotations: drafts,
      async handler(input, { session }) {
        const made = await asTool(() =>
          service().createDraft(session.user.id, input),
        );
        return {
          ...made,
          status: "draft",
          review: "/admin/community#drafts",
        };
      },
    }),
    defineTool({
      name: "community_moderation_queue",
      title: "Read the community's moderation queue",
      description:
        "For a moderator or admin: the reported posts and replies in the spaces they moderate, grouped per post with how many reports, the reasons, reporters' notes (never who reported) and whether it went to admins (it waited past the community's limit, or its space has no moderator); posts held for approval (a new member's first post, when that's on); and who's muted. Act on one with community_moderate.",
      audience: "user",
      input: noInput,
      annotations: readOnly,
      async handler(_input, { session }) {
        const scope = await scopeOf(session.user);
        const queue = await asTool(() => service().queue(scope));
        return communityView(privacyFor(session.user)).queue(queue);
      },
    }),
    defineTool({
      name: "community_moderate",
      title: "Moderate a community post",
      description:
        "For an admin: hide or unhide a community post or reply, delete or restore it (within 30 days), approve or decline one held for approval, or dismiss its open reports. Reporters and the author are told the outcome in the bell, never by whom.",
      audience: "admin",
      input: moderateInputSchema,
      annotations: moderates,
      async handler(input, { session }) {
        const scope = await scopeOf(session.user);
        const community = service();
        await asTool(() =>
          input.action === "approve"
            ? community.approve(scope, input.post)
            : input.action === "decline"
              ? community.decline(scope, input.post)
              : input.action === "dismiss"
                ? community.dismissReports(scope, input.post)
                : community.moderate(
                    scope,
                    input.post,
                    input.action as CommunityModerationAction,
                  ),
        );
        const { path } = await community.settings();
        return {
          ok: true,
          post: input.post,
          action: input.action,
          queue: communityHref.moderation(path),
        };
      },
    }),
  ];
}
