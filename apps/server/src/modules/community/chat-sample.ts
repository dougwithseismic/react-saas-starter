/*
 * The site template's sample chat space, from `templateChat` in the
 * contracts: a Lounge beside the sample spaces, with a welcome message from
 * the team, pinned, and a thread of two replies under it that shows how a
 * reply opens beside the chat. The site patch, site:reset, Install site
 * template and demo staging add it after the sample spaces, and the patch
 * adds it to a site that has had those for a while, as it added the sample
 * polls.
 *
 * Once, with a `community.chat_sample_added` audit entry, and it never
 * comes back on its own: what the owner chose stays. Only to a community
 * that has the sample spaces and no chat space, where no admin has ever
 * deleted a space in Admin → Community (the audit log says so), and while
 * its address is free. The message and its replies are by the site's first
 * admin (the oldest admin account that isn't banned) unless the caller
 * names someone, as demo staging does; a site with no admin yet gets it
 * once it has one. Nobody is made up to chat, and nobody is notified.
 */
import { randomUUID } from "node:crypto";
import { templateChat, templateCommunity } from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  inArray,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { sitePatchActor } from "../pages/template-patch.js";
import type { CommunitySampleActor } from "./samples.js";

const {
  auditLog,
  communityPosts,
  communityReads,
  communitySpaces,
  user: users,
} = schema;

/** What the sample chat's add did, or would do, or why it didn't. */
export type ChatSample =
  | {
      added: { space: string; replies: number };
      /** Who the message and its replies are by. */
      author: string;
      reason: null;
    }
  | { added: null; author: null; reason: string };

const minute = 60_000;

const refused = (reason: string): ChatSample => ({
  added: null,
  author: null,
  reason,
});

/**
 * Adds the sample chat space, its welcome message and the message's
 * thread, once, in one transaction (a savepoint inside the caller's), with
 * a `community.chat_sample_added` audit entry. With `apply` false, only
 * says whether it would. `authorId` names who writes in it; without it,
 * the first admin.
 */
export async function installCommunityChatSample(
  db: Database | Transaction,
  {
    apply = true,
    at = new Date(),
    actor = sitePatchActor,
    authorId,
    withSampleSpaces = false,
  }: {
    apply?: boolean;
    at?: Date;
    actor?: CommunitySampleActor;
    authorId?: string;
    /** A dry run's: the sample spaces count as there, being added too. */
    withSampleSpaces?: boolean;
  } = {},
): Promise<ChatSample> {
  const { space, message, thread } = templateChat;
  return (db as Database).transaction(async (tx) => {
    // One add at a time, so two can't both find the community without a chat.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('community-chat-sample'))`,
    );
    const history = await tx
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(
        inArray(auditLog.action, [
          "community.chat_sample_added",
          "community.space_deleted",
        ]),
      );
    if (history.some((entry) => entry.action === "community.chat_sample_added"))
      return refused("it was added before");
    if (history.length)
      return refused(
        "an admin has deleted a space in Admin → Community before",
      );
    const spaces = await tx
      .select({
        id: communitySpaces.id,
        slug: communitySpaces.slug,
        type: communitySpaces.type,
        position: communitySpaces.position,
      })
      .from(communitySpaces);
    if (spaces.some((row) => row.type === "chat"))
      return refused("the community already has a chat space");
    if (spaces.some((row) => row.slug === space.slug))
      return refused(`another space already has the address ${space.slug}`);
    const samples = new Set(templateCommunity.spaces.map((each) => each.id));
    if (!withSampleSpaces && !spaces.some((row) => samples.has(row.id)))
      return refused("the sample spaces it goes beside aren't there");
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
    if (!author) return refused("the site has no admin yet to post in it");
    const result: ChatSample = {
      added: { space: space.name, replies: thread.length },
      author: author.name,
      reason: null,
    };
    if (!apply) return result;
    const ago = (minutes: number) => new Date(at.getTime() - minutes * minute);
    const posted = ago(message.minutesAgo);
    const last = thread.at(-1);
    await tx.insert(communitySpaces).values({
      id: space.id,
      slug: space.slug,
      name: space.name,
      emoji: space.emoji,
      description: space.description,
      type: space.type,
      access: space.access,
      // After the spaces already there.
      position: Math.max(-1, ...spaces.map((row) => row.position)) + 1,
      createdAt: at,
      updatedAt: at,
    });
    await tx.insert(communityPosts).values({
      id: message.id,
      spaceId: space.id,
      authorId: author.id,
      body: message.body,
      pinnedAt: posted,
      // Its thread's last reply moved it on, as a reply does.
      activityAt: last ? ago(last.minutesAgo) : posted,
      createdAt: posted,
      updatedAt: posted,
    });
    if (thread.length)
      await tx.insert(communityPosts).values(
        thread.map((reply) => {
          const written = ago(reply.minutesAgo);
          return {
            id: reply.id,
            spaceId: space.id,
            parentId: message.id,
            authorId: author.id,
            body: reply.body,
            activityAt: written,
            createdAt: written,
            updatedAt: written,
          };
        }),
      );
    // Its thread read by its author, as a thread of their own is.
    await tx
      .insert(communityReads)
      .values({ userId: author.id, postId: message.id, readAt: at })
      .onConflictDoNothing();
    await tx.insert(auditLog).values({
      id: randomUUID(),
      createdAt: at,
      actorId: actor.actorId,
      actorEmail: actor.actorEmail,
      action: "community.chat_sample_added",
      targetType: null,
      details: {
        space: space.id,
        message: message.id,
        replies: thread.length,
        authorId: author.id,
      },
    });
    return result;
  });
}

/** The site patch's and site:reset's line about the sample chat. */
export function describeCommunityChatSample(
  sample: ChatSample,
  apply: boolean,
): string {
  if (!sample.added)
    return `Chat: no sample chat space added, because ${sample.reason}.`;
  return `Chat: ${apply ? "added" : "adds"} a sample chat space, ${sample.added.space}, with a welcome message and a thread of ${sample.added.replies} replies under it, posted by ${sample.author}. Admin → Community can change it.`;
}
