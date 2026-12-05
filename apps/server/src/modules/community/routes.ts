import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminCommunitySchema,
  type CommunityView,
  communityAnalyticsSchema,
  communityBanInputSchema,
  communityChatQuerySchema,
  communityChatSchema,
  communityFeedQuerySchema,
  communityFeedSchema,
  communityGroupInputSchema,
  communityHistorySchema,
  communityHref,
  communityImageSchema,
  communityLayoutSchema,
  communityMentionCandidatesSchema,
  communityModeratorInputSchema,
  communityMoveSchema,
  communityMuteInputSchema,
  communityNotificationCountSchema,
  communityNotificationsReadSchema,
  communityNotificationsSchema,
  communityOverviewSchema,
  communityPageSlug,
  communityPostEditSchema,
  communityPostInputSchema,
  communityPreferencesInputSchema,
  communityPreferencesSchema,
  communityQueueSchema,
  communityReactorsSchema,
  communityReplyInputSchema,
  communityReportInputSchema,
  communityResolveInputSchema,
  communitySearchQuerySchema,
  communitySearchSchema,
  communitySettingsInputSchema,
  communitySettingsSchema,
  communityThreadSchema,
  communityUnsubscribeSchema,
  type JoinDecision,
  type JoinRequestInput,
  joinDecisionResultSchema,
  joinRequestInputSchema,
  joinStateSchema,
  mediaFilenameSchema,
  mediaLimits,
  pollTallySchema,
  pollViewSchema,
  pollVoteSchema,
  reactionCountSchema,
  reactionKeySchema,
  readPoll,
  spaceInputSchema,
  spaceSlugSchema,
} from "@repo/contracts";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv } from "../../lib/context.js";
import { privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requestSession } from "../../lib/request-session.js";
import { requireAdmin } from "../../middleware/admin.js";
import { fixedWindow } from "../../middleware/rate-limit.js";
import type { Audit } from "../audit/service.js";
import type { Auth } from "../auth/auth.js";
import { readUpload } from "../media/routes.js";
import type { Media } from "../media/service.js";
import { sniff } from "../media/sniff.js";
import type { Pages } from "../pages/service.js";
import { readCommunityMailToken } from "./mail.js";
import { communityView } from "./privacy.js";
import {
  type Community,
  type CommunityModerationAction,
  CommunityRefusal,
  type CommunityScope,
} from "./service.js";

const tags = ["Community"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const memberErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse(
    "This account can't do that here: a read-only account, a locked space, or not a moderator of it",
  ),
  404: errorResponse("Not here, or in a space this account can't read"),
};
const postParams = z.object({ postId: z.string().min(1).max(100) });
const reactionParams = postParams.extend({ reaction: reactionKeySchema });
const spaceParams = z.object({ spaceId: z.string().min(1).max(100) });
const groupParams = z.object({ groupId: z.string().min(1).max(100) });
const moderatorParams = z.object({ moderatorId: z.string().min(1).max(100) });
const slugParams = z.object({ slug: z.string().min(1).max(60) });
const muteParams = z.object({ muteId: z.string().min(1).max(100) });
const userParams = z.object({ userId: z.string().min(1).max(100) });
const draftParams = z.object({ draftId: z.string().min(1).max(100) });
const joinParams = z.object({ requestId: z.string().min(1).max(100) });
// PRD 124: asking to join, and deciding.
const askErrors = {
  ...memberErrors,
  400: errorResponse(
    "A required question unanswered, or an answer not on its list",
  ),
  409: errorResponse("In already, waiting, or declined in the last 7 days"),
  429: errorResponse("Too many at once"),
};
const decideErrors = {
  ...memberErrors,
  409: errorResponse("Decided already"),
};
const unsubscribeToken = z.string().trim().min(16).max(600);
const ok = z.object({ ok: z.literal(true) });
const created = z.object({ id: z.string() });
const binary = {
  "application/octet-stream": {
    schema: { type: "string" as const, format: "binary" },
  },
};
// The images a post can carry: no SVG, which can carry scripts.
const postImages = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
]);

/**
 * The pages API's hook: what a community address shows (its home, a space,
 * a thread), on the community's system page. Null for any other address.
 * The page itself is the same for everyone; what's in it is read by the
 * block with the visitor's own session.
 */
/** Who's asking, and what they can read. */
export async function requestScope(
  c: Context<AppEnv>,
  auth: Auth,
  community: Pick<Community, "scopeFor">,
) {
  const session = await requestSession(c, auth);
  return community.scopeFor(
    session
      ? {
          id: session.user.id,
          name: session.user.name,
          email: session.user.email,
          role: session.user.role ?? "user",
        }
      : null,
  );
}

export function communityPages(community: Pick<Community, "pageAt">) {
  return (
    path: string,
  ): Promise<{
    slug: string;
    path: string;
    community: { path: string; at: CommunityView };
  } | null> => community.pageAt(path);
}

/** Whether a request is an image for a post, which reads its own body. */
export const isCommunityUpload = (method: string, path: string) =>
  method === "POST" && path === "/api/community/images";

export function communityRoutes(
  auth: Auth,
  community: Community,
  {
    audit,
    media,
    pages,
    secret,
  }: {
    audit: Pick<Audit, "record">;
    media: Pick<Media, "upload" | "assertWritable">;
    pages: Pick<Pages, "installTemplate">;
    /** Signs community emails' one-click links (BETTER_AUTH_SECRET). */
    secret: string;
  },
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/community", requireAdmin(auth));
  app.use("/admin/community/*", requireAdmin(auth));
  // What the community says differs by member, so nothing keeps it.
  for (const path of ["/community", "/community/*"])
    app.use(path, async (c, next) => {
      await next();
      c.header("Cache-Control", "private, no-store");
      c.header("X-Robots-Tag", "noindex");
    });

  // Each member's writes, in memory per server: enough for a busy
  // conversation, not for a script.
  const budgets = {
    post: fixedWindow({ limit: 20, windowMs: 10 * 60_000 }),
    // A chat space's messages (PRD 118, part B): short and quick.
    chat: fixedWindow({ limit: 120, windowMs: 10 * 60_000 }),
    reply: fixedWindow({ limit: 60, windowMs: 10 * 60_000 }),
    react: fixedWindow({ limit: 300, windowMs: 10 * 60_000 }),
    image: fixedWindow({ limit: 30, windowMs: 10 * 60_000 }),
    moderate: fixedWindow({ limit: 200, windowMs: 10 * 60_000 }),
    // Reports are also limited per hour in the database (part A2).
    report: fixedWindow({ limit: 20, windowMs: 10 * 60_000 }),
    // The Mention box asks as someone types (after 200 ms still), and
    // each lookup checks up to 20 people's access.
    lookup: fixedWindow({ limit: 60, windowMs: 60_000 }),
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

  const scopeOf = (c: Context<AppEnv>) => requestScope(c, auth, community);
  async function member(c: Context<AppEnv>) {
    const scope = await scopeOf(c);
    if (!scope.person)
      throw new HTTPException(401, { message: "Sign in to continue" });
    return { scope, person: scope.person };
  }

  /**
   * Runs a moderation action. One refused (a member, or a moderator of
   * another space) is recorded in the audit log, then answered 403, or
   * 404 for a post in a space the moderator can't read, so it still
   * doesn't say the post exists.
   */
  async function moderated<T>(
    c: Context<AppEnv>,
    run: (scope: CommunityScope) => Promise<T>,
  ): Promise<T> {
    const { scope, person } = await member(c);
    spend(c, "moderate", person.id);
    try {
      return await run(scope);
    } catch (error) {
      if (!(error instanceof CommunityRefusal)) throw error;
      await audit.record({
        actorId: person.id,
        actorEmail: person.email,
        action: "community.moderation_refused",
        // A post's, or (a mute) the member's.
        targetType: error.details.postId ? "community_post" : "user",
        targetId: error.details.postId ?? error.details.userId,
        details: {
          ...error.details,
          moderatesElsewhere: community.moderatesAnywhere(scope),
        },
        ipAddress: c.req.header(CLIENT_IP_HEADER) ?? null,
        userAgent: c.req.header("user-agent")?.slice(0, 500) ?? null,
        requestId: c.get("requestId") ?? null,
      });
      throw new HTTPException(error.status, { message: error.message });
    }
  }

  /** PRD 124: asks to join the community (null) or a space. */
  async function askToJoin(
    c: Context<AppEnv>,
    slug: string | null,
    input: JoinRequestInput,
  ) {
    const { scope, person } = await member(c);
    spend(c, "post", person.id);
    return community.askToJoin(scope, slug, input);
  }

  /** PRD 124: a decision on a request; the audit row names its space. */
  async function decideJoin(
    c: Context<AppEnv>,
    requestId: string,
    action: JoinDecision,
  ) {
    const done = await moderated(c, (scope) =>
      community.decideJoin(scope, requestId, action),
    );
    c.set("auditDetails", { spaceId: done.spaceId });
    return { ok: true as const, userId: done.userId };
  }

  const moderation = (
    method: "post" | "delete",
    verb: string,
    action: CommunityModerationAction,
    description: string,
  ) =>
    createRoute({
      method,
      path: `/community/posts/{postId}/${verb}`,
      tags,
      security: signedIn,
      request: { params: postParams },
      responses: {
        200: { description, content: json(ok) },
        ...memberErrors,
        ...(action === "restore"
          ? { 410: errorResponse("Deleted more than 30 days ago") }
          : {}),
      },
    });
  const moderate =
    (action: CommunityModerationAction) => async (c: Context<AppEnv>) => {
      const postId = c.req.param("postId") ?? "";
      await moderated(c, (scope) => community.moderate(scope, postId, action));
      return c.json({ ok: true as const }, 200);
    };

  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;

  return (
    app
      /* Reading ------------------------------------------------------- */
      .openapi(
        createRoute({
          method: "get",
          path: "/community",
          tags,
          responses: {
            200: {
              description:
                "The community's spaces as this visitor sees them: which open, what unlocks the rest, unread counts and what's new since their last visit. Signed out, every space is locked.",
              content: json(communityOverviewSchema),
            },
          },
        }),
        async (c) => {
          const scope = await scopeOf(c);
          return c.json(await community.overview(scope), 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/visit",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                'Notes a visit. One after 30 minutes away starts a new one, which moves "new since your last visit" on.',
              content: json(ok),
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const { scope } = await member(c);
          await community.visit(scope);
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/community/feed",
          tags,
          request: { query: communityFeedQuerySchema },
          responses: {
            200: {
              description:
                "Recent posts, by latest activity: from every space this member can read, or from one (with its pinned posts first). A space they can't read is 403 with what unlocks it.",
              content: json(communityFeedSchema),
            },
            ...memberErrors,
            400: errorResponse("A page of posts that can't be found"),
          },
        }),
        async (c) => {
          const scope = await scopeOf(c);
          return c.json(
            communityView(privacyOf(c)).feed(
              await community.feed(scope, c.req.valid("query")),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/community/spaces/{slug}/chat",
          tags,
          request: { params: slugParams, query: communityChatQuerySchema },
          responses: {
            200: {
              description:
                "A chat space's messages, oldest first: the newest page, or the page before `before`, with its pinned messages on the first. Send one with POST /community/spaces/{slug}/posts (no title or link). `space:<id>` on the real-time stream says when to fetch again.",
              content: json(communityChatSchema),
            },
            ...memberErrors,
            400: errorResponse("A page of messages that can't be found"),
            404: errorResponse("No such space, or it isn't a chat"),
          },
        }),
        async (c) => {
          const scope = await scopeOf(c);
          return c.json(
            communityView(privacyOf(c)).chat(
              await community.chat(
                scope,
                c.req.valid("param").slug,
                c.req.valid("query"),
              ),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/spaces/{slug}/chat/read",
          tags,
          security: signedIn,
          request: { params: slugParams },
          responses: {
            200: {
              description:
                "Marks a chat space read up to now: its unread count starts again from here.",
              content: json(ok),
            },
            ...memberErrors,
            404: errorResponse("No such space, or it isn't a chat"),
          },
        }),
        async (c) => {
          const { scope } = await member(c);
          await community.readChat(scope, c.req.valid("param").slug);
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/community/search",
          tags,
          request: { query: communitySearchQuerySchema },
          responses: {
            200: {
              description:
                "Posts and replies matching the words, from the spaces this member can read.",
              content: json(communitySearchSchema),
            },
          },
        }),
        async (c) => {
          const scope = await scopeOf(c);
          return c.json(
            communityView(privacyOf(c)).search(
              await community.search(scope, c.req.valid("query").q),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/community/members",
          tags,
          security: signedIn,
          request: {
            query: z.object({
              space: spaceSlugSchema,
              q: z.string().trim().min(1).max(60),
            }),
          },
          responses: {
            200: {
              description:
                "Up to eight people to @mention in a space: those who can read it and have posted, moderators and admins. Names only.",
              content: json(communityMentionCandidatesSchema),
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const { scope, person } = await member(c);
          spend(c, "lookup", person.id);
          const { space, q } = c.req.valid("query");
          const privacy = privacyOf(c);
          const found = await community.mentionable(scope, space, q);
          // Looking a name up matches only the demo's own people.
          return c.json(
            communityView(privacy).people({
              people: privacy.limitsSearch(q)
                ? found.people.filter((one) => privacy.shows(one.id))
                : found.people,
            }),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/community/posts/{postId}",
          tags,
          request: { params: postParams },
          responses: {
            200: {
              description:
                "A post with its replies, what this member can do and why they can't reply. A post in a space they can't read is 404.",
              content: json(communityThreadSchema),
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const scope = await scopeOf(c);
          return c.json(
            communityView(privacyOf(c)).thread(
              await community.thread(scope, c.req.valid("param").postId),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/community/posts/{postId}/reactions",
          tags,
          security: signedIn,
          request: { params: postParams },
          responses: {
            200: {
              description: "Who reacted to a post or reply, by reaction.",
              content: json(communityReactorsSchema),
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const { scope } = await member(c);
          return c.json(
            communityView(privacyOf(c)).reactors(
              await community.reactors(scope, c.req.valid("param").postId),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/community/posts/{postId}/history",
          tags,
          security: signedIn,
          request: { params: postParams },
          responses: {
            200: {
              description:
                "What a post or reply said before each edit: for its author and moderators.",
              content: json(communityHistorySchema),
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const { scope } = await member(c);
          return c.json(
            communityView(privacyOf(c)).history(
              await community.history(scope, c.req.valid("param").postId),
              c.req.valid("param").postId,
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/posts/{postId}/read",
          tags,
          security: signedIn,
          request: { params: postParams },
          responses: {
            200: {
              description: "Marks a thread read up to now.",
              content: json(ok),
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const { scope } = await member(c);
          await community.read(scope, c.req.valid("param").postId);
          return c.json({ ok: true as const }, 200);
        },
      )

      /* Writing ------------------------------------------------------- */
      .openapi(
        createRoute({
          method: "post",
          path: "/community/spaces/{slug}/posts",
          tags,
          security: signedIn,
          request: {
            params: slugParams,
            body: { required: true, content: json(communityPostInputSchema) },
          },
          responses: {
            201: {
              description:
                "Posts in a space. Members it mentions who can read the space are told in the bell, once each.",
              content: json(
                z.object({
                  id: z.string(),
                  space: z.string(),
                  held: z.boolean(),
                }),
              ),
            },
            ...memberErrors,
            400: errorResponse(
              "A title is needed here, or the body can't be posted",
            ),
            429: errorResponse("Too many posts at once"),
          },
        }),
        async (c) => {
          const { scope, person } = await member(c);
          const { slug } = c.req.valid("param");
          spend(
            c,
            scope.bySlug.get(slug)?.row.type === "chat" ? "chat" : "post",
            person.id,
          );
          const made = await community.createPost(
            scope,
            c.req.valid("param").slug,
            c.req.valid("json"),
          );
          return c.json(made, 201);
        },
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/community/posts/{postId}",
          tags,
          security: signedIn,
          request: {
            params: postParams,
            body: { required: true, content: json(communityPostEditSchema) },
          },
          responses: {
            200: {
              description:
                "Edits your own post or reply. The version before is kept; after the first 15 minutes it shows as edited.",
              content: json(
                z.object({ id: z.string(), editedAt: z.string().nullable() }),
              ),
            },
            ...memberErrors,
            409: errorResponse("A moderator removed it"),
          },
        }),
        async (c) => {
          const { scope, person } = await member(c);
          spend(c, "reply", person.id);
          return c.json(
            await community.edit(
              scope,
              c.req.valid("param").postId,
              c.req.valid("json"),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/posts/{postId}/replies",
          tags,
          security: signedIn,
          request: {
            params: postParams,
            body: { required: true, content: json(communityReplyInputSchema) },
          },
          responses: {
            201: {
              description:
                "Replies to a post, quoting one of its replies or not. Its author, the quoted reply's author and anyone mentioned are told in the bell.",
              content: json(
                z.object({
                  id: z.string(),
                  postId: z.string(),
                  held: z.boolean(),
                }),
              ),
            },
            ...memberErrors,
            409: errorResponse("The post is closed or was removed"),
            429: errorResponse("Too many replies at once"),
          },
        }),
        async (c) => {
          const { scope, person } = await member(c);
          spend(c, "reply", person.id);
          const made = await community.reply(
            scope,
            c.req.valid("param").postId,
            c.req.valid("json"),
          );
          return c.json(made, 201);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/community/posts/{postId}/reactions/{reaction}",
          tags,
          security: signedIn,
          request: { params: reactionParams },
          responses: {
            200: {
              description:
                "Adds this member's reaction (once per kind: again changes nothing), returning the counts.",
              content: json(z.array(reactionCountSchema)),
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const { scope, person } = await member(c);
          spend(c, "react", person.id);
          const { postId, reaction } = c.req.valid("param");
          return c.json(
            await community.react(scope, postId, reaction, true),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/community/posts/{postId}/reactions/{reaction}",
          tags,
          security: signedIn,
          request: { params: reactionParams },
          responses: {
            200: {
              description: "Takes this member's reaction back.",
              content: json(z.array(reactionCountSchema)),
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const { scope, person } = await member(c);
          spend(c, "react", person.id);
          const { postId, reaction } = c.req.valid("param");
          return c.json(
            await community.react(scope, postId, reaction, false),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/community/posts/{postId}/poll",
          tags,
          security: signedIn,
          request: {
            params: postParams,
            body: { required: true, content: json(pollVoteSchema) },
          },
          responses: {
            200: {
              description:
                "Votes in the post's poll (PRD 120), in place of this member's earlier vote; no choices takes it back. Returns the poll as they now see it.",
              content: json(pollViewSchema),
            },
            ...memberErrors,
            400: errorResponse(
              "An answer that isn't the poll's, or two in a one-answer poll",
            ),
            403: errorResponse(
              "This account can't vote here: read-only, muted, or the post was removed or waits for a moderator",
            ),
            409: errorResponse("The poll has closed"),
          },
        }),
        async (c) => {
          const { scope, person } = await member(c);
          spend(c, "react", person.id);
          return c.json(
            await community.votePoll(
              scope,
              c.req.valid("param").postId,
              c.req.valid("json").choices,
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/posts/{postId}/poll/close",
          tags,
          security: signedIn,
          request: { params: postParams },
          responses: {
            200: {
              description:
                "Closes the post's poll now: its author or the space's moderators.",
              content: json(pollViewSchema),
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const { scope } = await member(c);
          return c.json(
            await community.closePoll(scope, c.req.valid("param").postId),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/community/posts/{postId}/poll/results",
          tags,
          security: signedIn,
          request: { params: postParams },
          responses: {
            200: {
              description:
                "The poll's counts per answer and, unless it's anonymous, who chose each: the space's moderators only. The read-only demo gets the counts.",
              content: json(pollTallySchema),
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const { scope } = await member(c);
          const { tally, post } = await community.pollTally(
            scope,
            c.req.valid("param").postId,
          );
          return c.json(
            communityView(privacyOf(c)).pollTally(tally, post),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/community/posts/{postId}/answer",
          tags,
          security: signedIn,
          request: {
            params: postParams,
            body: {
              required: true,
              content: json(
                z.strictObject({ replyId: z.string().min(1).max(100) }),
              ),
            },
          },
          responses: {
            200: {
              description:
                "Marks a reply as a question's answer: by whoever asked, or a moderator.",
              content: json(z.object({ answerId: z.string().nullable() })),
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const { scope } = await member(c);
          return c.json(
            await community.setAnswer(
              scope,
              c.req.valid("param").postId,
              c.req.valid("json").replyId,
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/community/posts/{postId}/answer",
          tags,
          security: signedIn,
          request: { params: postParams },
          responses: {
            200: {
              description: "Unmarks a question's answer.",
              content: json(z.object({ answerId: z.string().nullable() })),
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const { scope } = await member(c);
          return c.json(
            await community.setAnswer(scope, c.req.valid("param").postId, null),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/images",
          tags,
          security: signedIn,
          request: {
            query: z.object({ filename: mediaFilenameSchema }),
            body: { required: true, content: binary },
          },
          responses: {
            201: {
              description:
                "Uploads an image for a post (JPEG, PNG, WebP, AVIF or GIF), sent as the body, into the media library's Community folder.",
              content: json(communityImageSchema),
            },
            ...memberErrors,
            411: errorResponse("Send the image's Content-Length"),
            413: errorResponse("Larger than an image can be"),
            415: errorResponse("Not an image a post can carry"),
            429: errorResponse("Too many images at once"),
          },
        }),
        async (c) => {
          const { scope, person } = await member(c);
          if (scope.readOnly || !scope.spaces.some((space) => space.canPost))
            throw new HTTPException(403, {
              message: "This account can't post in the community",
            });
          spend(c, "image", person.id);
          // Before reading a byte, so nothing is buffered just to be refused.
          media.assertWritable();
          const length = Number(c.req.header("content-length"));
          if (!Number.isSafeInteger(length))
            throw new HTTPException(411, {
              message: "Send the image's Content-Length",
            });
          if (length > mediaLimits.bytes.image)
            throw new HTTPException(413, {
              message: "That image is too large for a post",
            });
          const bytes = await readUpload(c.req.raw);
          const type = sniff(bytes);
          if (!type.ok || !postImages.has(type.mime))
            throw new HTTPException(415, {
              message: "Add a JPEG, PNG, WebP, AVIF or GIF image",
            });
          const asset = await media.upload(
            person.id,
            { filename: c.req.valid("query").filename, folder: "Community" },
            bytes,
          );
          return c.json({ src: asset.url, alt: "" }, 201);
        },
      )

      /* Moderation ---------------------------------------------------- */
      .openapi(
        moderation(
          "post",
          "hide",
          "hide",
          "Hides a post or reply from members: a moderator of its space.",
        ),
        moderate("hide"),
      )
      .openapi(
        moderation("delete", "hide", "unhide", "Shows a hidden post again."),
        moderate("unhide"),
      )
      .openapi(
        moderation(
          "post",
          "restore",
          "restore",
          "Restores a deleted post or reply, within 30 days: a moderator.",
        ),
        moderate("restore"),
      )
      .openapi(
        moderation("post", "pin", "pin", "Pins a post to its space's top."),
        moderate("pin"),
      )
      .openapi(
        moderation("delete", "pin", "unpin", "Unpins a post."),
        moderate("unpin"),
      )
      .openapi(
        moderation("post", "close", "close", "Closes a post to new replies."),
        moderate("close"),
      )
      .openapi(
        moderation("delete", "close", "reopen", "Reopens a post to replies."),
        moderate("reopen"),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/community/posts/{postId}",
          tags,
          security: signedIn,
          request: { params: postParams },
          responses: {
            200: {
              description:
                "Deletes a post or reply: its author, or a moderator. Moderators can restore it for 30 days.",
              content: json(ok),
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const postId = c.req.valid("param").postId;
          const { asModerator } = await moderated(c, (scope) =>
            community.moderate(scope, postId, "delete"),
          );
          // An author deleting their own isn't moderation.
          if (!asModerator) c.set("auditSkip", true);
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/posts/{postId}/move",
          tags,
          security: signedIn,
          request: {
            params: postParams,
            body: { required: true, content: json(communityMoveSchema) },
          },
          responses: {
            200: {
              description:
                "Moves a post and its replies to another space: a moderator of both.",
              content: json(z.object({ space: z.string() })),
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const postId = c.req.valid("param").postId;
          const { spaceId } = c.req.valid("json");
          return c.json(
            await moderated(c, (scope) =>
              community.move(scope, postId, spaceId),
            ),
            200,
          );
        },
      )

      /* The bell ------------------------------------------------------ */
      .openapi(
        createRoute({
          method: "get",
          path: "/community/notifications",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Replies, mentions and grouped reactions for this member, newest first, from spaces they can still read.",
              content: json(communityNotificationsSchema),
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const { scope } = await member(c);
          return c.json(
            communityView(privacyOf(c)).notifications(
              await community.notifications(scope),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/community/notifications/count",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "How many of this member's notifications are unread.",
              content: json(communityNotificationCountSchema),
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const { scope } = await member(c);
          return c.json(await community.unreadCount(scope), 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/notifications/read",
          tags,
          security: signedIn,
          request: {
            body: {
              required: true,
              content: json(communityNotificationsReadSchema),
            },
          },
          responses: {
            200: {
              description: "Marks these notifications read, or all of them.",
              content: json(ok),
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const { scope } = await member(c);
          await community.readNotifications(scope, c.req.valid("json").ids);
          return c.json({ ok: true as const }, 200);
        },
      )

      /* Email and per-space settings (part A2) ------------------------ */
      .openapi(
        createRoute({
          method: "get",
          path: "/community/preferences",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "What this member hears from the community: the digest, mention and reply emails, and all, mentions or none per space they can read, in the app and by email.",
              content: json(communityPreferencesSchema),
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const { scope } = await member(c);
          return c.json(await community.preferences(scope), 200);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/community/preferences",
          tags,
          security: signedIn,
          request: {
            body: {
              required: true,
              content: json(communityPreferencesInputSchema),
            },
          },
          responses: {
            200: {
              description:
                "Changes what this member hears. Only what's given changes; a space they can't read is refused.",
              content: json(communityPreferencesSchema),
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const { scope } = await member(c);
          await community.savePreferences(scope, c.req.valid("json"));
          return c.json(await community.preferences(scope), 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/email/unsubscribe",
          tags,
          request: {
            body: {
              required: true,
              content: json(z.object({ token: unsubscribeToken })),
            },
          },
          responses: {
            200: {
              description:
                "Turns off what a community email's link was for (the digest, mention or reply emails, or a space's new posts), without signing in. Public.",
              content: json(communityUnsubscribeSchema),
            },
            404: errorResponse("That link isn't valid"),
          },
        }),
        async (c) => {
          const found = readCommunityMailToken(
            secret,
            c.req.valid("json").token,
          );
          if (!found)
            throw new HTTPException(404, { message: "That link isn't valid" });
          c.set("auditSkip", true);
          const [turnedOff, saved] = await Promise.all([
            community.turnOff(found.userId, found.topic),
            community.settings(),
          ]);
          return c.json(
            { turnedOff, settings: communityHref.settings(saved.path) },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/email/unsubscribe/one-click",
          tags,
          request: { query: z.object({ token: unsubscribeToken }) },
          responses: {
            200: {
              description:
                "RFC 8058 one-click unsubscribe, for a community email's `List-Unsubscribe-Post` header with the token in the query. The body is ignored. Public.",
              content: json(ok),
            },
            404: errorResponse("That link isn't valid"),
          },
        }),
        async (c) => {
          const found = readCommunityMailToken(
            secret,
            c.req.valid("query").token,
          );
          if (!found)
            throw new HTTPException(404, { message: "That link isn't valid" });
          c.set("auditSkip", true);
          await community.turnOff(found.userId, found.topic);
          return c.json({ ok: true as const }, 200);
        },
      )

      /* Reports and moderation (part A2) ------------------------------ */
      .openapi(
        createRoute({
          method: "post",
          path: "/community/posts/{postId}/report",
          tags,
          security: signedIn,
          request: {
            params: postParams,
            body: { required: true, content: json(communityReportInputSchema) },
          },
          responses: {
            201: {
              description:
                "Reports a post or reply to its space's moderators, once while it's open (again says `already`). A space without moderators of its own sends it to admins at once.",
              content: json(z.object({ already: z.boolean() })),
            },
            ...memberErrors,
            400: errorResponse("Your own post"),
            409: errorResponse("A moderator already took it down"),
            429: errorResponse("Too many reports at once"),
          },
        }),
        async (c) => {
          const { scope, person } = await member(c);
          spend(c, "report", person.id);
          return c.json(
            await community.report(
              scope,
              c.req.valid("param").postId,
              c.req.valid("json"),
            ),
            201,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/posts/{postId}/approve",
          tags,
          security: signedIn,
          request: { params: postParams },
          responses: {
            200: {
              description:
                "Approves a new member's first post or reply that was held: it goes up, and those it's for are told.",
              content: json(ok),
            },
            ...memberErrors,
            409: errorResponse("It isn't waiting for approval"),
          },
        }),
        async (c) => {
          const postId = c.req.valid("param").postId;
          await moderated(c, (scope) => community.approve(scope, postId));
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/posts/{postId}/decline",
          tags,
          security: signedIn,
          request: { params: postParams },
          responses: {
            200: {
              description:
                "Declines a held post or reply: it's deleted (restorable for 30 days) and its author is told.",
              content: json(ok),
            },
            ...memberErrors,
            409: errorResponse("It isn't waiting for approval"),
          },
        }),
        async (c) => {
          const postId = c.req.valid("param").postId;
          await moderated(c, (scope) => community.decline(scope, postId));
          return c.json({ ok: true as const }, 200);
        },
      )
      /* Asking to join (PRD 124, part A) -------------------------------- */
      .openapi(
        createRoute({
          method: "post",
          path: "/community/join",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(joinRequestInputSchema) },
          },
          responses: {
            201: {
              description:
                "Asks to join the community, answering its questions. Every space stays locked until an admin approves.",
              content: json(joinStateSchema),
            },
            ...askErrors,
          },
        }),
        async (c) => c.json(await askToJoin(c, null, c.req.valid("json")), 201),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/spaces/{slug}/join",
          tags,
          security: signedIn,
          request: {
            params: slugParams,
            body: { required: true, content: json(joinRequestInputSchema) },
          },
          responses: {
            201: {
              description:
                "Asks to join a space its rule lets this member into, answering its questions. It stays locked until one of its moderators approves.",
              content: json(joinStateSchema),
            },
            ...askErrors,
          },
        }),
        async (c) =>
          c.json(
            await askToJoin(c, c.req.valid("param").slug, c.req.valid("json")),
            201,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/join-requests/{requestId}/approve",
          tags,
          security: signedIn,
          request: { params: joinParams },
          responses: {
            200: {
              description:
                "Approves a request to join: the community's (admins) or a space's (its moderators). They're told in the bell, by email and by push.",
              content: json(joinDecisionResultSchema),
            },
            ...decideErrors,
          },
        }),
        async (c) =>
          c.json(
            await decideJoin(c, c.req.valid("param").requestId, "approve"),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/join-requests/{requestId}/decline",
          tags,
          security: signedIn,
          request: { params: joinParams },
          responses: {
            200: {
              description:
                "Declines a request to join. They're told, and can ask again after 7 days.",
              content: json(joinDecisionResultSchema),
            },
            ...decideErrors,
          },
        }),
        async (c) =>
          c.json(
            await decideJoin(c, c.req.valid("param").requestId, "decline"),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/community/moderation",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "The moderation queue for the spaces this member moderates: reported posts grouped with their reasons, held first posts, and who's muted.",
              content: json(communityQueueSchema),
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const { scope } = await member(c);
          return c.json(
            communityView(privacyOf(c)).queue(await community.queue(scope)),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/moderation/{postId}",
          tags,
          security: signedIn,
          request: {
            params: postParams,
            body: {
              required: true,
              content: json(communityResolveInputSchema),
            },
          },
          responses: {
            200: {
              description:
                "Settles a reported post: dismisses its reports, or hides or deletes it. Reporters and the author are told the outcome, never by whom.",
              content: json(ok),
            },
            ...memberErrors,
            409: errorResponse("It has no open reports"),
          },
        }),
        async (c) => {
          const postId = c.req.valid("param").postId;
          const { action } = c.req.valid("json");
          c.set("auditDetails", { action });
          // From a queue another moderator already cleared: nothing to act on.
          if (action !== "dismiss" && !(await community.hasOpenReports(postId)))
            throw new HTTPException(409, {
              message: "Those reports were already handled",
            });
          await moderated(c, (scope) =>
            action === "dismiss"
              ? community.dismissReports(scope, postId)
              : community.moderate(scope, postId, action),
          );
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/mutes",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(communityMuteInputSchema) },
          },
          responses: {
            201: {
              description:
                "Mutes a member in a space this moderator moderates, or in every space, for some days or until unmuted. They can read but not post, reply or react there.",
              content: json(z.object({ id: z.string(), userId: z.string() })),
            },
            ...memberErrors,
            400: errorResponse("Yourself"),
            409: errorResponse("An admin, or a moderator of that space"),
          },
        }),
        async (c) => {
          const input = c.req.valid("json");
          const made = await moderated(c, (scope) =>
            community.mute(scope, input),
          );
          c.set("auditDetails", {
            spaceId: input.spaceId,
            days: input.days,
            until: made.until,
          });
          return c.json({ id: made.id, userId: input.userId }, 201);
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/community/mutes/{muteId}",
          tags,
          security: signedIn,
          request: { params: muteParams },
          responses: {
            200: { description: "Lifts a mute.", content: json(ok) },
            ...memberErrors,
          },
        }),
        async (c) => {
          const muteId = c.req.valid("param").muteId;
          const lifted = await moderated(c, (scope) =>
            community.unmute(scope, muteId),
          );
          c.set("auditDetails", lifted);
          return c.json({ ok: true as const }, 200);
        },
      )

      /* Admin → Community --------------------------------------------- */
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/community",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "The community's address, groups, spaces (with who can read each), moderators and whether its page is on the site.",
              content: json(adminCommunitySchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => c.json(privacyOf(c).people(await community.admin()), 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/community/spaces",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(spaceInputSchema) },
          },
          responses: {
            201: { description: "Adds a space.", content: json(created) },
            ...adminErrors,
            400: errorResponse("A course or group that doesn't exist"),
            409: errorResponse("Another space has that address"),
          },
        }),
        async (c) =>
          c.json(await community.saveSpace(null, c.req.valid("json")), 201),
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/admin/community/spaces/{spaceId}",
          tags,
          security: signedIn,
          request: {
            params: spaceParams,
            body: { required: true, content: json(spaceInputSchema) },
          },
          responses: {
            200: { description: "Changes a space.", content: json(created) },
            ...adminErrors,
            404: errorResponse("No space has that id"),
            409: errorResponse("Another space has that address"),
          },
        }),
        async (c) =>
          c.json(
            await community.saveSpace(
              c.req.valid("param").spaceId,
              c.req.valid("json"),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/community/spaces/{spaceId}",
          tags,
          security: signedIn,
          request: { params: spaceParams },
          responses: {
            200: {
              description: "Deletes a space that has no posts.",
              content: json(ok),
            },
            ...adminErrors,
            404: errorResponse("No space has that id"),
            409: errorResponse("The space has posts"),
          },
        }),
        async (c) => {
          await community.deleteSpace(c.req.valid("param").spaceId);
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/community/groups",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(communityGroupInputSchema) },
          },
          responses: {
            201: {
              description: "Adds a group to list spaces under.",
              content: json(created),
            },
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await community.saveGroup(null, c.req.valid("json").name),
            201,
          ),
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/admin/community/groups/{groupId}",
          tags,
          security: signedIn,
          request: {
            params: groupParams,
            body: { required: true, content: json(communityGroupInputSchema) },
          },
          responses: {
            200: { description: "Renames a group.", content: json(created) },
            ...adminErrors,
            404: errorResponse("No group has that id"),
          },
        }),
        async (c) =>
          c.json(
            await community.saveGroup(
              c.req.valid("param").groupId,
              c.req.valid("json").name,
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/community/groups/{groupId}",
          tags,
          security: signedIn,
          request: { params: groupParams },
          responses: {
            200: {
              description:
                "Deletes a group. Its spaces stay, listed without a group.",
              content: json(ok),
            },
            ...adminErrors,
            404: errorResponse("No group has that id"),
          },
        }),
        async (c) => {
          await community.deleteGroup(c.req.valid("param").groupId);
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/community/layout",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(communityLayoutSchema) },
          },
          responses: {
            200: {
              description:
                "Orders the groups, and the spaces and the group each is in.",
              content: json(ok),
            },
            ...adminErrors,
            409: errorResponse("The spaces changed meanwhile"),
          },
        }),
        async (c) => {
          await community.saveLayout(c.req.valid("json"));
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/community/moderators",
          tags,
          security: signedIn,
          request: {
            body: {
              required: true,
              content: json(communityModeratorInputSchema),
            },
          },
          responses: {
            201: {
              description:
                "Makes an account a moderator of one space, or of every space.",
              content: json(created),
            },
            ...adminErrors,
            404: errorResponse("No account has that email"),
            409: errorResponse(
              "Already a moderator there, an admin, or a read-only account",
            ),
          },
        }),
        async (c) => {
          const { email, spaceId } = c.req.valid("json");
          return c.json(await community.addModerator(email, spaceId), 201);
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/community/moderators/{moderatorId}",
          tags,
          security: signedIn,
          request: { params: moderatorParams },
          responses: {
            200: { description: "Removes a moderator.", content: json(ok) },
            ...adminErrors,
            404: errorResponse("No moderator has that id"),
          },
        }),
        async (c) => {
          await community.removeModerator(c.req.valid("param").moderatorId);
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/community/settings",
          tags,
          security: signedIn,
          request: {
            body: {
              required: true,
              content: json(communitySettingsInputSchema),
            },
          },
          responses: {
            200: {
              description:
                "Saves the community's address, how long a report waits for a space's moderators before admins see it, and whether new members' first posts wait for approval. Only what's given changes.",
              content: json(communitySettingsSchema),
            },
            ...adminErrors,
            409: errorResponse(
              "A page has that address, or one under it, or members' home is there",
            ),
          },
        }),
        async (c) =>
          c.json(await community.saveSettings(c.req.valid("json")), 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/community/page",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Adds the community's page from the site template, published, unless the site has it.",
              content: json(z.object({ added: z.array(z.string()) })),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const { created: added } = await pages.installTemplate(actor(c), {
            only: [communityPageSlug],
          });
          c.set("auditDetails", { added });
          return c.json({ added }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/community/bans",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(communityBanInputSchema) },
          },
          responses: {
            201: {
              description:
                "Bans an account from the community: every space closes to them and they stop being a moderator. Their account and posts stay.",
              content: json(z.object({ userId: z.string() })),
            },
            ...adminErrors,
            400: errorResponse("Yourself"),
            404: errorResponse("No account has that email"),
            409: errorResponse("An admin"),
          },
        }),
        async (c) =>
          c.json(await community.ban(actor(c), c.req.valid("json")), 201),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/community/bans/{userId}",
          tags,
          security: signedIn,
          request: { params: userParams },
          responses: {
            200: { description: "Lifts a ban.", content: json(ok) },
            ...adminErrors,
            404: errorResponse("They aren't banned"),
          },
        }),
        async (c) => {
          await community.unban(c.req.valid("param").userId);
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/community/drafts/{draftId}/publish",
          tags,
          security: signedIn,
          request: { params: draftParams },
          responses: {
            201: {
              description:
                "Publishes a post an agent drafted, as this admin, in its space; the draft goes.",
              content: json(
                z.object({
                  id: z.string(),
                  space: z.string(),
                  held: z.boolean(),
                }),
              ),
            },
            ...adminErrors,
            404: errorResponse("That draft isn't here any more"),
            409: errorResponse("The draft's poll is past its closing time"),
          },
        }),
        async (c) => {
          const scope = await scopeOf(c);
          const draft = await community.takeDraft(c.req.valid("param").draftId);
          try {
            const made = await community.createPost(scope, draft.slug, {
              title: draft.title,
              body: draft.body,
              question: draft.question,
              link: null,
              poll: readPoll(draft.poll),
            });
            return c.json(made, 201);
          } catch (error) {
            await draft.putBack();
            throw error;
          }
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/community/drafts/{draftId}",
          tags,
          security: signedIn,
          request: { params: draftParams },
          responses: {
            200: {
              description: "Discards an agent's draft.",
              content: json(ok),
            },
            ...adminErrors,
            404: errorResponse("That draft isn't here any more"),
          },
        }),
        async (c) => {
          await community.discardDraft(c.req.valid("param").draftId);
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/community/analytics",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Community numbers for Analytics: 12 weeks of active members, posts and replies; new members active in their first week; and churn and revenue for paying organisations whose members took part against those whose didn't, over 90 days.",
              content: json(communityAnalyticsSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => c.json(await community.analytics(), 200),
      )
  );
}
