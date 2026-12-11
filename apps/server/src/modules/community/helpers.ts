/**
 * Shared database lookup helpers for posts, authors, reactions, reads, visits,
 * mention names, slow mode checks, and first-post holds.
 */
import {
  type CommunityAuthor,
  type CommunityPost,
  reactionKeys,
  slowModeLabel,
} from "@repo/contracts";
import {
  and,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  schema,
  sql,
} from "@repo/db";
import { standingsOf } from "./points.js";
import type { CommunityScopeHelpers } from "./scope.js";
import {
  type CommunityPerson,
  CommunityRefusal,
  type CommunityRuntime,
  type CommunityScope,
  fail,
  goneForGood,
  heldFrom,
  letIn,
  moderatesIn,
  notFound,
  type Person,
  removedNow,
  type SpaceState,
  signedIn,
  unseen,
} from "./shared.js";

const {
  communityPosts,
  communityReactions,
  communityMentions: mentionsTable,
  communityReads,
  communityVisits,
  user: users,
} = schema;

export function createCommunityHelpers(
  runtime: CommunityRuntime,
  scopeHelpers: CommunityScopeHelpers,
) {
  const { db, now, profiles } = runtime;
  const { settings } = scopeHelpers;

  async function findPost(id: string) {
    const [row] = await db
      .select()
      .from(communityPosts)
      .where(eq(communityPosts.id, id));
    return row ?? null;
  }

  /**
   * A post or reply, its thread and the thread's space: a reply is always
   * judged by its thread's space, whatever its own row says.
   */
  async function located(id: string) {
    const post = await findPost(id);
    if (!post) return null;
    const thread = post.parentId ? await findPost(post.parentId) : post;
    return thread ? { post, thread } : null;
  }

  /**
   * A post or reply this person can see, with its space and thread: one in
   * a space they can't read, removed (unless they moderate there) or
   * deleted more than 30 days ago is not found.
   */
  async function seenPost(scope: CommunityScope, id: string) {
    const found = await located(id);
    if (!found) throw notFound();
    const { post, thread } = found;
    const space = scope.byId.get(thread.spaceId);
    const at = now();
    if (!space?.open || goneForGood(post, at) || goneForGood(thread, at))
      throw notFound();
    const me = scope.person?.id;
    if (
      (removedNow(post) ||
        removedNow(thread) ||
        heldFrom(post, me) ||
        heldFrom(thread, me)) &&
      !space.moderator
    )
      throw notFound();
    return { post, thread, space };
  }

  /**
   * A post a moderator of its space is about to act on from the queue:
   * unseen unless they can read the space, refused unless they moderate it.
   */
  async function moderatedPost(
    scope: CommunityScope,
    postId: string,
    action: string,
    refusal: string,
  ) {
    const me = signedIn(scope);
    const found = await located(postId);
    if (!found) throw notFound();
    const { post, thread } = found;
    const details = { postId, spaceId: thread.spaceId, action };
    const space = scope.byId.get(thread.spaceId);
    if (!space?.open) throw unseen(scope, details);
    if (!space.moderator) throw new CommunityRefusal(refusal, details);
    return { me, post, thread, space };
  }

  /**
   * The accounts behind these ids. Shown to `scope`'s viewer, a member with
   * a profile shows by its name and photo, with a link to its page, as
   * the profile allows them (PRD 101, part A2), and with their level
   * (PRD 102, part C) unless only their names are wanted.
   */
  async function peopleById(
    ids: readonly (string | null)[],
    scope?: CommunityScope,
    { levels = true }: { levels?: boolean } = {},
  ) {
    const wanted = [...new Set(ids.filter((id): id is string => !!id))];
    if (!wanted.length) return new Map<string, Person>();
    const [rows, cards, standings] = await Promise.all([
      db.select().from(users).where(inArray(users.id, wanted)),
      scope && profiles
        ? profiles.cards(
            wanted,
            scope.person
              ? {
                  id: scope.person.id,
                  role: scope.person.role,
                  member: letIn(scope),
                }
              : null,
          )
        : undefined,
      scope && levels ? standingsOf(db, wanted, { now: now() }) : undefined,
    ]);
    return new Map(
      rows.map((row): [string, Person] => {
        const card = cards?.get(row.id);
        const level = standings?.get(row.id)?.level;
        return [
          row.id,
          {
            ...row,
            ...(card
              ? { name: card.name, image: card.avatar, path: card.path }
              : {}),
            ...(level ? { level } : {}),
          },
        ];
      }),
    );
  }

  function authorOf(
    scope: CommunityScope,
    person: Person | undefined,
    spaceId: string,
  ): CommunityAuthor {
    if (!person)
      return {
        id: null,
        name: "Former member",
        image: null,
        role: "member",
        path: null,
      };
    return {
      id: person.id,
      name: person.name,
      image: person.image,
      path: person.path ?? null,
      ...(person.level ? { level: person.level } : {}),
      role:
        person.role === "admin"
          ? "admin"
          : moderatesIn(scope.moderators, person.id, spaceId)
            ? "moderator"
            : "member",
    };
  }

  /** People as authors in a space: badges, levels and profiles as shown. */
  async function authors(
    scope: CommunityScope,
    ids: readonly (string | null)[],
    spaceId: string,
  ) {
    const people = await peopleById(ids, scope);
    return (id: string | null) =>
      authorOf(scope, id ? people.get(id) : undefined, spaceId);
  }

  async function reactionsOf(scope: CommunityScope, ids: string[]) {
    const out = new Map<string, CommunityPost["reactions"]>();
    if (!ids.length) return out;
    const me = scope.person?.id ?? "";
    const rows = await db
      .select({
        postId: communityReactions.postId,
        reaction: communityReactions.reaction,
        count: count(),
        mine: sql<boolean>`coalesce(bool_or(${communityReactions.userId} = ${me}), false)`,
      })
      .from(communityReactions)
      .where(inArray(communityReactions.postId, ids))
      .groupBy(communityReactions.postId, communityReactions.reaction);
    for (const id of ids) {
      const mine = rows.filter((row) => row.postId === id);
      out.set(
        id,
        reactionKeys.flatMap((key) => {
          const row = mine.find((each) => each.reaction === key);
          return row
            ? [{ key, count: Number(row.count), mine: Boolean(row.mine) }]
            : [];
        }),
      );
    }
    return out;
  }

  async function visitOf(userId: string | undefined) {
    if (!userId) return null;
    const [row] = await db
      .select()
      .from(communityVisits)
      .where(eq(communityVisits.userId, userId));
    return row ?? null;
  }

  async function readsOf(userId: string | undefined, ids: string[]) {
    if (!userId || !ids.length) return new Map<string, Date>();
    const rows = await db
      .select({ postId: communityReads.postId, readAt: communityReads.readAt })
      .from(communityReads)
      .where(
        and(
          eq(communityReads.userId, userId),
          inArray(communityReads.postId, ids),
        ),
      );
    return new Map(rows.map((row) => [row.postId, row.readAt]));
  }

  async function markRead(userId: string, postId: string) {
    const at = now();
    await db
      .insert(communityReads)
      .values({ userId, postId, readAt: at })
      .onConflictDoUpdate({
        target: [communityReads.userId, communityReads.postId],
        set: { readAt: at },
      });
  }

  /**
   * The current names of the people these posts mention: only those kept
   * as mentions (who could read the space when mentioned), so typing an
   * account's id into a link never reveals whose it is.
   */
  async function namesIn(postIds: string[]) {
    if (!postIds.length) return {};
    const rows = await db
      .selectDistinct({ id: users.id, name: users.name })
      .from(mentionsTable)
      .innerJoin(users, eq(users.id, mentionsTable.userId))
      .where(inArray(mentionsTable.postId, postIds));
    return Object.fromEntries(rows.map((row) => [row.id, row.name]));
  }

  /**
   * Slow mode: a member (not a moderator) waits the space's seconds after
   * their last post or reply in it. Replies count where their thread is.
   */
  async function assertNotSlowed(me: CommunityPerson, space: SpaceState) {
    const seconds = space.row.slowModeSeconds;
    if (!seconds || space.moderator) return;
    const since = new Date(now().getTime() - seconds * 1000);
    const [last] = await db
      .select({ createdAt: communityPosts.createdAt })
      .from(communityPosts)
      .where(
        and(
          eq(communityPosts.authorId, me.id),
          eq(communityPosts.spaceId, space.row.id),
          gt(communityPosts.createdAt, since),
        ),
      )
      .orderBy(desc(communityPosts.createdAt))
      .limit(1);
    if (!last) return;
    const wait = Math.max(
      1,
      Math.ceil(
        (last.createdAt.getTime() + seconds * 1000 - now().getTime()) / 1000,
      ),
    );
    throw fail(
      429,
      `Slow mode is on here: one post or reply every ${slowModeLabel(seconds)}. Try again in ${wait} ${wait === 1 ? "second" : "seconds"}.`,
    );
  }

  /**
   * Whether this post or reply waits for a moderator: "new members' first
   * post held" is on, and they've never had one go live. Moderators and
   * admins never wait.
   */
  async function holds(me: CommunityPerson, space: SpaceState) {
    if (space.moderator) return false;
    const { holdFirstPosts } = await settings();
    if (!holdFirstPosts) return false;
    const [live] = await db
      .select({ id: communityPosts.id })
      .from(communityPosts)
      .where(
        and(eq(communityPosts.authorId, me.id), isNull(communityPosts.heldAt)),
      )
      .limit(1);
    return !live;
  }

  return {
    findPost,
    located,
    seenPost,
    moderatedPost,
    peopleById,
    authorOf,
    authors,
    reactionsOf,
    visitOf,
    readsOf,
    markRead,
    namesIn,
    assertNotSlowed,
    holds,
  };
}

export type CommunityHelpers = ReturnType<typeof createCommunityHelpers>;
