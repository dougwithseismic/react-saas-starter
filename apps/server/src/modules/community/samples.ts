/*
 * The site template's sample community (PRD 102, part A1 follow-up): three
 * spaces (Announcements, Introductions and Questions), a pinned welcome
 * post and two starter threads, from `templateCommunity` in the contracts.
 * The site patch, site:reset and demo staging add them, as they add the
 * sample products and the sample course, so a new site's community isn't
 * empty.
 *
 * Only to a community with no spaces, and only once. Once they've been
 * added, or an admin has added or deleted a space in Admin → Community
 * (the audit log says so), they never come back on their own: what the
 * owner chose stays. The spaces carry `sample_` ids and the posts the fixed
 * UUIDs the template lists, so an unedited sample can be told from the
 * owner's own. A `community.samples_added` audit entry records the add.
 *
 * The posts are by the site's first admin (the oldest admin account that
 * isn't banned) unless the caller names someone, as demo staging does. A
 * site with no admin yet gets the spaces without the posts: nobody is made
 * up to write them.
 */
import { randomUUID } from "node:crypto";
import { templateCommunity } from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  eq,
  inArray,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { sitePatchActor } from "../pages/template-patch.js";

const {
  auditLog,
  communitySpaces,
  communityPosts,
  communityReads,
  user: users,
} = schema;

/** Who added the samples, for the audit log. */
export type CommunitySampleActor = { actorId: string; actorEmail: string };

/** What the samples' add did, or would do, or why it didn't. */
export type CommunitySamples =
  | {
      added: { spaces: number; posts: number };
      /** Who the posts are by, or null when there was no admin to post them. */
      author: string | null;
      reason: null;
    }
  | { added: null; author: null; reason: string };

const minute = 60_000;

/**
 * Why the samples wouldn't be added, or null when they would: only to a
 * community with no spaces, that never had the samples and where nobody
 * has added or deleted a space.
 */
async function blocked(tx: Database): Promise<string | null> {
  const history = await tx
    .select({ action: auditLog.action })
    .from(auditLog)
    .where(
      inArray(auditLog.action, [
        "community.samples_added",
        "community.space_created",
        "community.space_deleted",
      ]),
    );
  if (history.some((entry) => entry.action === "community.samples_added"))
    return "they were added before";
  const [spaces] = await tx.select({ value: count() }).from(communitySpaces);
  if (spaces?.value) return "the community already has spaces";
  if (history.length)
    return "an admin has added or deleted spaces in Admin → Community before";
  return null;
}

/**
 * Adds the sample spaces and posts to a community with no spaces, once, in
 * one transaction (a savepoint inside the caller's), with a
 * `community.samples_added` audit entry. With `apply` false, only says
 * whether it would. `authorId` names who the posts are by; without it,
 * the first admin, and no posts when there's none.
 */
export async function installCommunitySamples(
  db: Database | Transaction,
  {
    apply = true,
    at = new Date(),
    actor = sitePatchActor,
    authorId,
  }: {
    apply?: boolean;
    at?: Date;
    actor?: CommunitySampleActor;
    authorId?: string;
  } = {},
): Promise<CommunitySamples> {
  return (db as Database).transaction(async (tx) => {
    const within = tx as unknown as Database;
    // One add at a time, so two can't both find the community empty.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('community-samples'))`,
    );
    const reason = await blocked(within);
    if (reason) return { added: null, author: null, reason };
    const [author] = await tx
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(
        authorId
          ? eq(users.id, authorId)
          : and(eq(users.role, "admin"), eq(users.banned, false)),
      )
      .orderBy(asc(users.createdAt), asc(users.id))
      .limit(1);
    const { spaces } = templateCommunity;
    const posts = author ? templateCommunity.posts : [];
    const added = { spaces: spaces.length, posts: posts.length };
    if (!apply) return { added, author: author?.name ?? null, reason: null };
    await tx.insert(communitySpaces).values(
      spaces.map((space, position) => ({
        id: space.id,
        slug: space.slug,
        name: space.name,
        emoji: space.emoji,
        description: space.description,
        type: space.type,
        access: space.access,
        position,
        createdAt: at,
        updatedAt: at,
      })),
    );
    if (author && posts.length) {
      const rows = posts.map((post) => {
        const posted = new Date(at.getTime() - post.minutesAgo * minute);
        return {
          id: post.id,
          spaceId: post.spaceId,
          authorId: author.id,
          title: post.title,
          body: post.body,
          pinnedAt: post.pinned ? posted : null,
          activityAt: posted,
          createdAt: posted,
          updatedAt: posted,
        };
      });
      await tx.insert(communityPosts).values(rows);
      // Read by their author, as a post of their own is.
      await tx
        .insert(communityReads)
        .values(
          rows.map((row) => ({
            userId: author.id,
            postId: row.id,
            readAt: at,
          })),
        )
        .onConflictDoNothing();
    }
    await tx.insert(auditLog).values({
      id: randomUUID(),
      createdAt: at,
      actorId: actor.actorId,
      actorEmail: actor.actorEmail,
      action: "community.samples_added",
      targetType: null,
      details: { ...added, authorId: author?.id ?? null },
    });
    return { added, author: author?.name ?? null, reason: null };
  });
}

/** The site patch's and site:reset's one line about the community. */
export function describeCommunitySamples(
  result: CommunitySamples,
  apply: boolean,
): string {
  if (!result.added)
    return `Community: no sample spaces added, because ${result.reason}.`;
  const verb = apply ? "added" : "adds";
  const spaces = `${result.added.spaces} sample spaces`;
  if (!result.author)
    return `Community: ${verb} ${spaces}, without the welcome post and starter threads, because the site has no admin yet to post them. Admin → Community can change them.`;
  const threads = result.added.posts - 1;
  return `Community: ${verb} ${spaces}, a welcome post and ${threads} starter threads, posted by ${result.author}. Admin → Community can change them.`;
}
