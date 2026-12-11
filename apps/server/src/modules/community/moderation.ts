/**
 * Community moderation actions: hiding/deleting/restoring/pinning/closing
 * posts, moving threads across spaces, approving/declining held posts,
 * reporting/dismissing reports, and muting/banning members.
 */
import {
  type CommunityReportReason,
  communityReportLimits,
  communityRestoreDays,
} from "@repo/contracts";
import { and, count, eq, gt, isNotNull, isNull, or, schema } from "@repo/db";
import type { CommunityChatService } from "./chat.js";
import type { CommunityHelpers } from "./helpers.js";
import type { CommunityNotificationsService } from "./notifications.js";
import { markPostsStale } from "./points.js";
import {
  type CommunityModerationAction,
  CommunityRefusal,
  type CommunityRuntime,
  type CommunityScope,
  fail,
  goneForGood,
  isChat,
  iso,
  moderatesAll,
  notFound,
  type PostRow,
  removedNow,
  restoreMs,
  signedIn,
  unseen,
} from "./shared.js";

const {
  communityPosts,
  communityModerators,
  communityMutes,
  communityBans,
  communityReports,
  user: users,
} = schema;

export function createCommunityModeration(
  runtime: CommunityRuntime,
  helpers: CommunityHelpers,
  notifs: CommunityNotificationsService,
  chatService: CommunityChatService,
) {
  const { db, now } = runtime;
  const { located, seenPost, moderatedPost } = helpers;
  const { mentionPlan, announce, tellOutcome } = notifs;
  const { chatChanged } = chatService;

  /**
   * Closes a post's open reports with what was done, and tells each person
   * who reported it that a moderator acted, or left it up.
   */
  async function settleReports(
    post: PostRow,
    thread: PostRow,
    outcome: "hidden" | "deleted" | "dismissed",
    byId: string,
  ) {
    const settled = await db
      .update(communityReports)
      .set({
        status: outcome === "dismissed" ? "dismissed" : "resolved",
        outcome,
        resolvedBy: byId,
        resolvedAt: now(),
      })
      .where(
        and(
          eq(communityReports.postId, post.id),
          eq(communityReports.status, "open"),
        ),
      )
      .returning({ reporterId: communityReports.reporterId });
    await tellOutcome(
      settled.map((row) => row.reporterId),
      post,
      thread,
      outcome === "dismissed" ? "report_dismissed" : "report_acted",
      byId,
    );
    return settled.length;
  }

  /**
   * Hide, delete, restore, pin or close. Authors may delete their own;
   * the rest needs a moderator of the post's space (or every space), or
   * an admin. Returns whether a moderator did it, for the audit log.
   */
  async function moderate(
    scope: CommunityScope,
    postId: string,
    action: CommunityModerationAction,
  ): Promise<{ asModerator: boolean }> {
    const me = signedIn(scope);
    const found = await located(postId);
    if (!found) throw notFound();
    const { post, thread } = found;
    // A reply is moderated in its thread's space.
    const details = { postId, spaceId: thread.spaceId, action };
    const space = scope.byId.get(thread.spaceId);
    if (!space?.open) throw unseen(scope, details);
    if ((removedNow(post) || removedNow(thread)) && !space.moderator)
      throw unseen(scope, details);
    const at = now();
    if (
      action !== "restore" &&
      (goneForGood(post, at) || goneForGood(thread, at))
    )
      throw notFound();
    const author = post.authorId === me.id;
    const refuse = () =>
      new CommunityRefusal("Only this space's moderators can do that", details);
    const set: Partial<PostRow> = {};
    switch (action) {
      case "delete":
        if (!space.moderator && !author) throw refuse();
        if (post.deletedAt) return { asModerator: space.moderator && !author };
        set.deletedAt = at;
        set.deletedBy = me.id;
        break;
      case "restore":
        if (!space.moderator) throw refuse();
        if (!post.deletedAt) return { asModerator: true };
        if (at.getTime() - post.deletedAt.getTime() > restoreMs)
          throw fail(
            410,
            `It was deleted more than ${communityRestoreDays} days ago, so it can't be restored`,
          );
        set.deletedAt = null;
        set.deletedBy = null;
        break;
      case "hide":
      case "unhide":
        if (!space.moderator) throw refuse();
        set.hiddenAt = action === "hide" ? (post.hiddenAt ?? at) : null;
        set.hiddenBy = action === "hide" ? (post.hiddenBy ?? me.id) : null;
        break;
      case "pin":
      case "unpin":
      case "close":
      case "reopen":
        if (!space.moderator) throw refuse();
        if (post.parentId)
          throw fail(400, "Only a post can be pinned or closed, not a reply");
        if (action === "pin") set.pinnedAt = post.pinnedAt ?? at;
        if (action === "unpin") set.pinnedAt = null;
        if (action === "close") set.closedAt = post.closedAt ?? at;
        if (action === "reopen") set.closedAt = null;
        break;
    }
    await db
      .update(communityPosts)
      .set({ ...set, updatedAt: at })
      .where(eq(communityPosts.id, post.id));
    // Part C: a post taken down or brought back takes or gives back what
    // it (and, for a thread, its replies) earned.
    if ("deletedAt" in set || "hiddenAt" in set)
      await markPostsStale(db, [post.id]);
    const asModerator = space.moderator && !(action === "delete" && author);
    // A moderator taking someone's post down settles its reports, and
    // tells its author and the people who reported it.
    if (asModerator && (action === "hide" || action === "delete")) {
      const outcome = action === "hide" ? "hidden" : "deleted";
      await settleReports(post, thread, outcome, me.id);
      await tellOutcome(post.authorId, post, thread, outcome, me.id);
    }
    await chatChanged(space, thread.id);
    return { asModerator };
  }

  /**
   * Moves a post and its replies: a moderator of both spaces. The post is
   * locked first, so a reply being written lands with it: the reply waits
   * and goes to the new space, or the move waits and then takes it too.
   */
  async function move(scope: CommunityScope, postId: string, spaceId: string) {
    signedIn(scope);
    return db.transaction(async (tx) => {
      const [post] = await tx
        .select()
        .from(communityPosts)
        .where(eq(communityPosts.id, postId))
        .for("update");
      if (!post) throw notFound();
      const details = { postId, spaceId: post.spaceId, action: "move" };
      const from = scope.byId.get(post.spaceId);
      if (!from?.open) throw unseen(scope, details);
      if (post.parentId)
        throw fail(400, "Only a post can be moved, not a reply");
      if (removedNow(post) && !from.moderator) throw unseen(scope, details);
      const to = scope.byId.get(spaceId);
      if (!from.moderator || !to?.moderator)
        throw new CommunityRefusal(
          "Only a moderator of both spaces can move a post between them",
          details,
        );
      if (to.row.id === from.row.id) return { space: to.row.slug };
      // A chat message is a line in a conversation, not a post to file
      // elsewhere, and a post isn't one.
      if (isChat(from) || isChat(to))
        throw fail(
          400,
          isChat(from)
            ? "A chat message stays in its chat space"
            : "A post can't move into a chat space",
        );
      // A statement after the lock: it sees every reply committed before.
      await tx
        .update(communityPosts)
        .set({ spaceId: to.row.id, updatedAt: now() })
        .where(
          or(
            eq(communityPosts.id, post.id),
            eq(communityPosts.parentId, post.id),
          ),
        );
      return { space: to.row.slug };
    });
  }

  /**
   * Approves a held post or reply: it goes live, the thread moves on, and
   * the people it's about are told, as if it had just been written.
   */
  async function approve(scope: CommunityScope, postId: string) {
    const { me, post, thread, space } = await moderatedPost(
      scope,
      postId,
      "approve",
      "Only this space's moderators can approve posts",
    );
    if (removedNow(post)) throw fail(409, "This was removed");
    if (!post.heldAt) return { asModerator: true };
    if (post.parentId && thread.heldAt)
      throw fail(409, "Approve the post this reply is on first");
    const at = now();
    const [live] = await db
      .update(communityPosts)
      .set({ heldAt: null, activityAt: at, updatedAt: at })
      .where(
        and(eq(communityPosts.id, post.id), isNotNull(communityPosts.heldAt)),
      )
      .returning();
    if (!live) return { asModerator: true };
    await markPostsStale(db, [post.id]);
    if (post.parentId)
      await db
        .update(communityPosts)
        .set({ activityAt: at })
        .where(eq(communityPosts.id, thread.id));
    const readers = live.authorId
      ? await mentionPlan(scope, space, live.body, {
          budget: false,
          actorId: live.authorId,
        })
      : [];
    await announce(scope, space, live, post.parentId ? thread : live, readers);
    await tellOutcome(live.authorId, live, thread, "approved", me.id);
    await chatChanged(space, thread.id);
    return { asModerator: true };
  }

  /** Declines a held post or reply: deleted (restorable for 30 days), its author told. */
  async function decline(scope: CommunityScope, postId: string) {
    const { me, post, thread, space } = await moderatedPost(
      scope,
      postId,
      "decline",
      "Only this space's moderators can decline posts",
    );
    if (!post.heldAt || post.deletedAt) return { asModerator: true };
    const at = now();
    await db
      .update(communityPosts)
      .set({ deletedAt: at, deletedBy: me.id, updatedAt: at })
      .where(eq(communityPosts.id, post.id));
    await markPostsStale(db, [post.id]);
    await settleReports(post, thread, "deleted", me.id);
    await tellOutcome(post.authorId, post, thread, "declined", me.id);
    await chatChanged(space, thread.id);
    return { asModerator: true };
  }

  /**
   * Reports a post or reply to its space's moderators, once per person
   * while it's open. A space with no moderator of its own sends it
   * straight to admins.
   */
  async function report(
    scope: CommunityScope,
    postId: string,
    input: { reason: CommunityReportReason; note: string },
  ) {
    const me = signedIn(scope);
    if (scope.readOnly)
      throw fail(
        403,
        "This account can read the community but not report posts",
      );
    const { post, thread } = await seenPost(scope, postId);
    if (post.authorId === me.id)
      throw fail(
        400,
        "You can't report your own post. Edit or delete it instead.",
      );
    if (removedNow(post)) throw fail(409, "A moderator already took this down");
    const [recent] = await db
      .select({ count: count() })
      .from(communityReports)
      .where(
        and(
          eq(communityReports.reporterId, me.id),
          gt(
            communityReports.createdAt,
            new Date(now().getTime() - 60 * 60_000),
          ),
        ),
      );
    if (Number(recent?.count ?? 0) >= communityReportLimits.perHour)
      throw fail(
        429,
        "You've reported a lot in the last hour. Try again later.",
      );
    const ownModerator = scope.moderators.some(
      (row) => row.spaceId === thread.spaceId || row.spaceId === null,
    );
    const at = now();
    const made = await db
      .insert(communityReports)
      .values({
        id: crypto.randomUUID(),
        postId: post.id,
        reporterId: me.id,
        reason: input.reason,
        note: input.note,
        escalatedAt: ownModerator ? null : at,
        createdAt: at,
      })
      .onConflictDoNothing()
      .returning({ id: communityReports.id });
    return { already: !made.length };
  }

  /** Leaves a reported post up: its reports close as dismissed, reporters told. */
  async function dismissReports(scope: CommunityScope, postId: string) {
    const { me, post, thread } = await moderatedPost(
      scope,
      postId,
      "dismiss",
      "Only this space's moderators can work its reports",
    );
    const settled = await settleReports(post, thread, "dismissed", me.id);
    if (!settled) throw fail(409, "Those reports were already handled");
    return { asModerator: true };
  }

  /** Whether a post has reports still waiting for a moderator. */
  async function hasOpenReports(postId: string) {
    const [row] = await db
      .select({ id: communityReports.id })
      .from(communityReports)
      .where(
        and(
          eq(communityReports.postId, postId),
          eq(communityReports.status, "open"),
        ),
      )
      .limit(1);
    return !!row;
  }

  /**
   * Mutes a member in one space (its moderators) or every space (a
   * moderator of all, or an admin), for some days or until unmuted. They
   * still read. A new mute replaces one already there.
   */
  async function mute(
    scope: CommunityScope,
    input: {
      userId: string;
      spaceId: string | null;
      days: number | null;
      reason: string;
    },
  ) {
    const me = signedIn(scope);
    const details = {
      userId: input.userId,
      spaceId: input.spaceId,
      action: "mute",
    };
    if (input.spaceId) {
      const space = scope.byId.get(input.spaceId);
      if (!space?.moderator)
        throw new CommunityRefusal(
          "Only this space's moderators can mute people in it",
          details,
        );
    } else if (!moderatesAll(scope))
      throw new CommunityRefusal(
        "Only admins and moderators of every space can mute someone everywhere",
        details,
      );
    if (input.userId === me.id) throw fail(400, "You can't mute yourself");
    const [target] = await db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(eq(users.id, input.userId));
    if (!target) throw fail(404, "That account isn't here any more");
    if (target.role === "admin") throw fail(409, "Admins can't be muted");
    if (
      scope.moderators.some(
        (row) =>
          row.userId === target.id &&
          (row.spaceId === null || row.spaceId === input.spaceId),
      )
    )
      throw fail(
        409,
        "They moderate there. An admin can change that in Admin → Community.",
      );
    const at = now();
    const until = input.days
      ? new Date(at.getTime() + input.days * 24 * 60 * 60_000)
      : null;
    const id = crypto.randomUUID();
    await db.transaction(async (tx) => {
      await tx
        .delete(communityMutes)
        .where(
          and(
            eq(communityMutes.userId, target.id),
            input.spaceId
              ? eq(communityMutes.spaceId, input.spaceId)
              : isNull(communityMutes.spaceId),
          ),
        );
      await tx.insert(communityMutes).values({
        id,
        userId: target.id,
        spaceId: input.spaceId,
        until,
        reason: input.reason,
        byId: me.id,
        createdAt: at,
      });
    });
    return { id, until: iso(until) };
  }

  async function unmute(scope: CommunityScope, muteId: string) {
    signedIn(scope);
    const [existing] = await db
      .select()
      .from(communityMutes)
      .where(eq(communityMutes.id, muteId));
    if (!existing) throw fail(404, "That mute isn't here any more");
    const details = {
      userId: existing.userId,
      spaceId: existing.spaceId,
      action: "unmute",
    };
    const allowed = existing.spaceId
      ? !!scope.byId.get(existing.spaceId)?.moderator
      : moderatesAll(scope);
    if (!allowed)
      throw new CommunityRefusal(
        "Only the moderators who could mute them can unmute them",
        details,
      );
    await db.delete(communityMutes).where(eq(communityMutes.id, muteId));
    return { userId: existing.userId, spaceId: existing.spaceId };
  }

  /**
   * Bans an account from the community (admins only): every space closes
   * to it, and it stops moderating. Its plan, orders and courses are
   * untouched; that's the owner's call, made elsewhere.
   */
  async function ban(
    actorId: string,
    input: { userId?: string; email?: string; reason: string },
  ) {
    const [target] = await db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(
        input.userId
          ? eq(users.id, input.userId)
          : eq(users.email, input.email ?? ""),
      );
    if (!target) throw fail(404, "No account has that email");
    if (target.id === actorId) throw fail(400, "You can't ban yourself");
    if (target.role === "admin")
      throw fail(409, "Admins can't be banned. Change their role first.");
    await db.transaction(async (tx) => {
      await tx
        .insert(communityBans)
        .values({
          userId: target.id,
          reason: input.reason,
          byId: actorId,
          createdAt: now(),
        })
        .onConflictDoNothing();
      await tx
        .delete(communityModerators)
        .where(eq(communityModerators.userId, target.id));
    });
    return { userId: target.id };
  }

  async function unban(userId: string) {
    const [row] = await db
      .delete(communityBans)
      .where(eq(communityBans.userId, userId))
      .returning({ userId: communityBans.userId });
    if (!row) throw fail(404, "They aren't banned");
  }

  return {
    moderate,
    move,
    approve,
    decline,
    report,
    dismissReports,
    hasOpenReports,
    mute,
    unmute,
    ban,
    unban,
  };
}

export type CommunityModerationService = ReturnType<
  typeof createCommunityModeration
>;
