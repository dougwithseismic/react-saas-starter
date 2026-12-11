/**
 * Community writing operations: creating posts, editing posts/replies with
 * version history, posting replies with row locking, toggling reactions, and
 * marking accepted question answers.
 */
import {
  type CommunityLink,
  type CommunityPostEdit,
  type CommunityPostInput,
  type CommunityReplyInput,
  communityEditWindowMs,
  type PollSettings,
  type ReactionKey,
} from "@repo/contracts";
import { and, eq, schema, sql } from "@repo/db";
import type { CommunityChatService } from "./chat.js";
import type { CommunityHelpers } from "./helpers.js";
import type { CommunityNotificationsService } from "./notifications.js";
import { markPostsStale, markStale } from "./points.js";
import type { CommunityPollsService } from "./polls.js";
import type { CommunityPreferencesService } from "./preferences.js";
import type { CommunityScopeHelpers } from "./scope.js";
import {
  assertChatBody,
  assertUnmuted,
  type CommunityRuntime,
  type CommunityScope,
  fail,
  isChat,
  iso,
  needsTitle,
  notFound,
  openSpace,
  type PostRow,
  removedNow,
  signedIn,
} from "./shared.js";

const {
  communityPosts,
  communityPostVersions,
  communityReactions,
  communityNotifications,
} = schema;

export function createCommunityPosts(
  runtime: CommunityRuntime,
  scopeHelpers: CommunityScopeHelpers,
  helpers: CommunityHelpers,
  prefs: CommunityPreferencesService,
  notifs: CommunityNotificationsService,
  pollsService: CommunityPollsService,
  chatService: CommunityChatService,
) {
  const { db, now, preview } = runtime;
  const { readsSpace } = scopeHelpers;
  const { findPost, seenPost, reactionsOf, markRead, assertNotSlowed, holds } =
    helpers;
  const { spaceLevels } = prefs;
  const { mentionPlan, recordMentions, announce } = notifs;
  const { newPoll } = pollsService;
  const { chatChanged } = chatService;

  async function createPost(
    scope: CommunityScope,
    slug: string,
    input: Required<Omit<CommunityPostInput, "link" | "poll">> & {
      link: string | null;
      poll: PollSettings | null;
    },
  ) {
    const me = signedIn(scope);
    const space = openSpace(scope, slug);
    if (!scope.readOnly) assertUnmuted(space);
    if (!space.canPost)
      throw fail(
        403,
        space.row.type === "announcements"
          ? "Only moderators and admins post in announcements. You can reply to them."
          : "You can't post in this space.",
      );
    if (isChat(space)) {
      if (input.title || input.link)
        throw fail(
          400,
          "A chat message has no title or link preview: put it all in the message",
        );
      if (input.poll) throw fail(400, "A chat message can't have a poll");
      assertChatBody(space, input.body);
    } else if (needsTitle(space) && !input.title)
      throw fail(400, "Give the post a title");
    const poll = newPoll(input.poll ?? null);
    await assertNotSlowed(me, space);
    const held = await holds(me, space);
    const readers = await mentionPlan(scope, space, input.body, {
      budget: !held,
    });
    const link = input.link ? await preview(input.link) : null;
    const at = now();
    const [post] = await db
      .insert(communityPosts)
      .values({
        id: crypto.randomUUID(),
        spaceId: space.row.id,
        authorId: me.id,
        title: input.title,
        body: input.body,
        link,
        poll,
        question:
          space.row.type !== "announcements" &&
          !isChat(space) &&
          input.question,
        heldAt: held ? at : null,
        activityAt: at,
        createdAt: at,
        updatedAt: at,
      })
      .returning();
    if (!post) throw new Error("The new post wasn't returned");
    await markRead(me.id, post.id);
    // A held post tells no one until a moderator approves it.
    if (!held) await announce(scope, space, post, post, readers);
    // Held, it still shows to its author and the moderators.
    await chatChanged(space, post.id);
    if (!held) {
      runtime.analytics?.capture("community.post_created", me.id, {
        space: space.row.slug,
      });
    }
    return { id: post.id, space: space.row.slug, held };
  }

  async function edit(
    scope: CommunityScope,
    postId: string,
    input: CommunityPostEdit,
  ) {
    const me = signedIn(scope);
    const { post, thread, space } = await seenPost(scope, postId);
    if (post.authorId !== me.id)
      throw fail(403, "Only its author can edit a post");
    if (removedNow(post) || removedNow(thread))
      throw fail(409, "A moderator removed this, so it can't be edited");
    const top = !post.parentId;
    if (isChat(space)) {
      if (input.title || typeof input.link === "string")
        throw fail(
          400,
          "A chat message has no title or link preview: put it all in the message",
        );
      assertChatBody(space, input.body);
    } else if (top && needsTitle(space) && !(input.title ?? post.title))
      throw fail(400, "Give the post a title");
    const readers = await mentionPlan(scope, space, input.body, {
      postId: post.id,
    });
    // Read once, outside the transaction, so no lock waits on another site.
    const fetched =
      top &&
      typeof input.link === "string" &&
      input.link !== (post.link as CommunityLink | null)?.url
        ? await preview(input.link)
        : null;
    const at = now();
    const late =
      at.getTime() - post.createdAt.getTime() > communityEditWindowMs;
    const [updated] = await db.transaction(async (tx) => {
      // The row as it is now, locked: two edits at once each keep the
      // version the other replaced, never the same one twice.
      const [current] = await tx
        .select()
        .from(communityPosts)
        .where(eq(communityPosts.id, post.id))
        .for("update");
      if (!current) throw notFound();
      if (removedNow(current))
        throw fail(409, "A moderator removed this, so it can't be edited");
      const oldLink = current.link as CommunityLink | null;
      let link = oldLink;
      if (top && input.link === null) link = null;
      else if (top && typeof input.link === "string")
        if (input.link === oldLink?.url) link = oldLink;
        else if (fetched) link = fetched;
        else
          throw fail(
            409,
            "This changed while you were editing it. Reload the page and try again.",
          );
      await tx.insert(communityPostVersions).values({
        id: crypto.randomUUID(),
        postId: current.id,
        title: current.title,
        body: current.body,
        link: oldLink,
        replacedAt: at,
      });
      return tx
        .update(communityPosts)
        .set({
          title: top ? (input.title ?? current.title) : "",
          body: input.body,
          link,
          editedAt: late ? at : current.editedAt,
          updatedAt: at,
        })
        .where(eq(communityPosts.id, current.id))
        .returning();
    });
    if (!updated) throw notFound();
    // A held post's mentions are told when a moderator approves it.
    if (!updated.heldAt && !thread.heldAt)
      await recordMentions(me.id, updated, thread.id, readers);
    await chatChanged(space, thread.id);
    return { id: post.id, editedAt: iso(updated.editedAt) };
  }

  async function reply(
    scope: CommunityScope,
    postId: string,
    input: Required<CommunityReplyInput>,
  ) {
    const me = signedIn(scope);
    const { post, space } = await seenPost(scope, postId);
    if (post.parentId) throw fail(400, "Reply to the post, not to a reply");
    if (removedNow(post)) throw fail(409, "This post was removed");
    if (post.heldAt)
      throw fail(409, "This post is waiting for a moderator to approve it");
    if (!scope.readOnly) assertUnmuted(space);
    if (post.closedAt && !space.moderator)
      throw fail(409, "This post is closed to new replies");
    assertChatBody(space, input.body);
    await assertNotSlowed(me, space);
    const held = await holds(me, space);
    let quoted: PostRow | null = null;
    if (input.quoteId) {
      quoted = await findPost(input.quoteId);
      if (!quoted || quoted.parentId !== post.id || removedNow(quoted))
        throw fail(400, "The reply you quoted isn't in this thread any more");
    }
    let readers = await mentionPlan(scope, space, input.body, {
      budget: !held,
    });
    const at = now();
    const [created] = await db.transaction(async (tx) => {
      // The post as it is now, locked, so a move can't happen between
      // reading its space and writing the reply there: a move waits for
      // this reply and takes it along, or this reply waits for the move
      // and lands in the new space.
      const [parent] = await tx
        .select()
        .from(communityPosts)
        .where(eq(communityPosts.id, post.id))
        .for("update");
      const into = parent ? scope.byId.get(parent.spaceId) : undefined;
      if (!parent || !into?.open) throw notFound();
      if (removedNow(parent)) throw fail(409, "This post was removed");
      if (parent.closedAt && !into.moderator)
        throw fail(409, "This post is closed to new replies");
      const made = await tx
        .insert(communityPosts)
        .values({
          id: crypto.randomUUID(),
          spaceId: parent.spaceId,
          parentId: parent.id,
          quoteId: quoted?.id ?? null,
          authorId: me.id,
          body: input.body,
          heldAt: held ? at : null,
          activityAt: at,
          createdAt: at,
          updatedAt: at,
        })
        .returning();
      // A held reply moves the thread on when it's approved.
      if (!held)
        await tx
          .update(communityPosts)
          .set({ activityAt: at })
          .where(eq(communityPosts.id, parent.id));
      return made;
    });
    if (!created) throw new Error("The new reply wasn't returned");
    // Moved while this was written: who can read it is the new space's.
    const into = scope.byId.get(created.spaceId) ?? space;
    if (into !== space)
      readers = await mentionPlan(scope, into, input.body, { budget: false });
    await markRead(me.id, post.id);
    if (!held) await announce(scope, into, created, post, readers);
    await chatChanged(into, post.id);
    if (!held) {
      runtime.analytics?.capture("community.reply_created", me.id, {
        space: into.row.slug,
      });
    }
    return { id: created.id, postId: post.id, held };
  }

  async function react(
    scope: CommunityScope,
    postId: string,
    key: ReactionKey,
    on: boolean,
  ) {
    const me = signedIn(scope);
    const { post, thread, space } = await seenPost(scope, postId);
    if (removedNow(post) || removedNow(thread))
      throw fail(409, "This was removed");
    if (post.heldAt || thread.heldAt)
      throw fail(409, "This is waiting for a moderator to approve it");
    assertUnmuted(space);
    let changed = false;
    if (!on) {
      const removed = await db
        .delete(communityReactions)
        .where(
          and(
            eq(communityReactions.postId, post.id),
            eq(communityReactions.userId, me.id),
            eq(communityReactions.reaction, key),
          ),
        )
        .returning({ postId: communityReactions.postId });
      changed = removed.length > 0;
    } else {
      const added = await db
        .insert(communityReactions)
        .values({
          postId: post.id,
          userId: me.id,
          reaction: key,
          createdAt: now(),
        })
        .onConflictDoNothing()
        .returning({ postId: communityReactions.postId });
      changed = added.length > 0;
      // Reactions to one post group into one unread notification.
      if (
        added.length &&
        post.authorId &&
        post.authorId !== me.id &&
        (await spaceLevels(space.row.id, [post.authorId]))(post.authorId)
          .app !== "none" &&
        (await readsSpace(scope, post.authorId, space))
      ) {
        const at = now();
        const n = communityNotifications;
        await db
          .insert(n)
          .values({
            id: crypto.randomUUID(),
            userId: post.authorId,
            kind: "reaction",
            postId: post.id,
            threadId: thread.id,
            actorId: me.id,
            actors: [me.id],
            groupKey: `reaction:${post.id}`,
            createdAt: at,
            updatedAt: at,
          })
          .onConflictDoUpdate({
            target: [n.userId, n.groupKey],
            targetWhere: sql`${n.readAt} is null`,
            set: {
              actors: sql`case when ${n.actors} ? ${me.id} then ${n.actors} else jsonb_build_array(${me.id}::text) || ${n.actors} end`,
              actorId: me.id,
              updatedAt: at,
            },
          });
      }
    }
    if (changed) {
      // Part C: what the author's posts earned is counted again.
      await markStale(db, [post.authorId]);
      await chatChanged(space, thread.id);
    }
    return (await reactionsOf(scope, [post.id])).get(post.id) ?? [];
  }

  async function setAnswer(
    scope: CommunityScope,
    postId: string,
    replyId: string | null,
  ) {
    const me = signedIn(scope);
    const { post, space } = await seenPost(scope, postId);
    if (post.parentId) throw notFound();
    if (!post.question) throw fail(400, "Only a question has an answer");
    if (post.authorId !== me.id && !space.moderator)
      throw fail(
        403,
        "Only the person who asked, or a moderator, marks the answer",
      );
    if (replyId) {
      const target = await findPost(replyId);
      if (!target || target.parentId !== post.id || removedNow(target))
        throw fail(400, "That reply isn't in this thread");
    }
    // Marking the same reply again keeps when it was first marked, the
    // date its points count from (part C).
    if (replyId !== post.answerId) {
      await db
        .update(communityPosts)
        .set({ answerId: replyId, answeredAt: replyId ? now() : null })
        .where(eq(communityPosts.id, post.id));
      // The old answer's author and the new one's are counted again.
      await markPostsStale(db, [post.answerId, replyId]);
    }
    return { answerId: replyId };
  }

  return {
    createPost,
    edit,
    reply,
    react,
    setAnswer,
  };
}

export type CommunityPostsService = ReturnType<typeof createCommunityPosts>;
