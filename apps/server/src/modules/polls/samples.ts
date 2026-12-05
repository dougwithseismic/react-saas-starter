/*
 * The site template's sample polls (PRD 120, part B), from `templatePolls`
 * in the contracts: a community post in Announcements asking what the next
 * live lesson should cover, and a poll at the end of the newsletter's
 * first issue. The site patch and site:reset add them after the sample
 * spaces and the first issue, and the patch adds them to a site that has
 * had those for a while, as it added the sample events.
 *
 * Each is added once, with its own audit entry
 * (`community.poll_sample_added`, `newsletter.poll_sample_added`), and
 * never comes back on its own: what the owner chose stays.
 * - The community's goes only to a community with no polls yet, in the
 *   sample Announcements space, by the site's first admin. A site with no
 *   admin yet gets it once it has one.
 * - The newsletter's goes only on the first issue as the template added
 *   it: there, published, with no poll and never edited since (its updated
 *   time is still its created time).
 * Nobody is made up to vote: the counts start at zero.
 */
import { randomUUID } from "node:crypto";
import { templatePolls } from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  isNotNull,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { sitePatchActor } from "../pages/template-patch.js";

const {
  auditLog,
  communityPosts,
  communityReads,
  communitySpaces,
  newsletterPosts,
  user: users,
} = schema;

/** What a sample poll's add did, or would do, or why it didn't. */
export type PollSample =
  | {
      /** The poll's question. */
      added: string;
      /** Who the community post is by; null for the newsletter's. */
      by: string | null;
      reason: null;
    }
  | { added: null; by: null; reason: string };

const minute = 60_000;

const refused = (reason: string): PollSample => ({
  added: null,
  by: null,
  reason,
});

async function addedBefore(tx: Database | Transaction, action: string) {
  const [entry] = await tx
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(eq(auditLog.action, action))
    .limit(1);
  return !!entry;
}

/**
 * Adds the sample community poll, once, in one transaction (a savepoint
 * inside the caller's), with a `community.poll_sample_added` audit entry by
 * the site patch. With `apply` false, only says whether it would.
 */
export async function installCommunityPollSample(
  db: Database | Transaction,
  {
    apply = true,
    at = new Date(),
    withSampleSpaces = false,
  }: {
    apply?: boolean;
    at?: Date;
    /** A dry run's: the sample spaces count as there, being added too. */
    withSampleSpaces?: boolean;
  } = {},
): Promise<PollSample> {
  const sample = templatePolls.community;
  return (db as Database).transaction(async (tx) => {
    // One add at a time, so two can't both find the community without polls.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('community-poll-sample'))`,
    );
    if (await addedBefore(tx, "community.poll_sample_added"))
      return refused("it was added before");
    const [poll] = await tx
      .select({ id: communityPosts.id })
      .from(communityPosts)
      .where(isNotNull(communityPosts.poll))
      .limit(1);
    if (poll) return refused("the community already has polls");
    if (!withSampleSpaces) {
      const [space] = await tx
        .select({ id: communitySpaces.id })
        .from(communitySpaces)
        .where(eq(communitySpaces.id, sample.spaceId));
      if (!space)
        return refused("the sample Announcements space it goes in isn't there");
    }
    const [author] = await tx
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(and(eq(users.role, "admin"), eq(users.banned, false)))
      .orderBy(asc(users.createdAt), asc(users.id))
      .limit(1);
    if (!author) return refused("the site has no admin yet to post it");
    const result = {
      added: sample.poll.question,
      by: author.name,
      reason: null,
    };
    if (!apply) return result;
    const posted = new Date(at.getTime() - sample.minutesAgo * minute);
    await tx.insert(communityPosts).values({
      id: sample.id,
      spaceId: sample.spaceId,
      authorId: author.id,
      title: sample.title,
      body: sample.body,
      poll: sample.poll,
      activityAt: posted,
      createdAt: posted,
      updatedAt: posted,
    });
    // Read by its author, as a post of their own is.
    await tx
      .insert(communityReads)
      .values({ userId: author.id, postId: sample.id, readAt: at })
      .onConflictDoNothing();
    await tx.insert(auditLog).values({
      id: randomUUID(),
      createdAt: at,
      actorId: sitePatchActor.actorId,
      actorEmail: sitePatchActor.actorEmail,
      action: "community.poll_sample_added",
      targetType: null,
      details: { post: sample.id, poll: sample.poll.id, authorId: author.id },
    });
    return result;
  });
}

/**
 * Adds the poll to the end of the newsletter's first issue, once, in one
 * transaction (a savepoint inside the caller's), with a
 * `newsletter.poll_sample_added` audit entry by the site patch. With
 * `apply` false, only says whether it would.
 */
export async function installNewsletterPollSample(
  db: Database | Transaction,
  {
    apply = true,
    at = new Date(),
    withIssue = false,
  }: {
    apply?: boolean;
    at?: Date;
    /** A dry run's: the first issue counts as there, being added too. */
    withIssue?: boolean;
  } = {},
): Promise<PollSample> {
  const { postId, poll } = templatePolls.newsletter;
  return (db as Database).transaction(async (tx) => {
    // One add at a time, so two can't both find the issue without a poll.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('newsletter-poll-sample'))`,
    );
    if (await addedBefore(tx, "newsletter.poll_sample_added"))
      return refused("it was added before");
    const result = { added: poll.question, by: null, reason: null };
    if (withIssue) return result;
    const [issue] = await tx
      .select({
        status: newsletterPosts.status,
        poll: newsletterPosts.poll,
        createdAt: newsletterPosts.createdAt,
        updatedAt: newsletterPosts.updatedAt,
      })
      .from(newsletterPosts)
      .where(eq(newsletterPosts.id, postId));
    if (!issue) return refused("the first issue isn't there");
    if (issue.status !== "published")
      return refused("the first issue isn't published");
    if (issue.poll) return refused("the first issue already has a poll");
    if (issue.updatedAt.getTime() !== issue.createdAt.getTime())
      return refused("the first issue has been edited since it was added");
    if (!apply) return result;
    await tx
      .update(newsletterPosts)
      .set({ poll, updatedAt: at })
      .where(eq(newsletterPosts.id, postId));
    await tx.insert(auditLog).values({
      id: randomUUID(),
      createdAt: at,
      actorId: sitePatchActor.actorId,
      actorEmail: sitePatchActor.actorEmail,
      action: "newsletter.poll_sample_added",
      targetType: null,
      details: { post: postId, poll: poll.id },
    });
    return result;
  });
}

/** The site patch's and site:reset's line about the community's poll. */
export function describeCommunityPollSample(
  sample: PollSample,
  apply: boolean,
): string {
  if (!sample.added)
    return `Polls: no sample poll posted in the community, because ${sample.reason}.`;
  return `Polls: ${apply ? "posted" : "posts"} a sample poll in Announcements, "${sample.added}", by ${sample.by}. Nobody has voted yet.`;
}

/** The site patch's and site:reset's line about the first issue's poll. */
export function describeNewsletterPollSample(
  sample: PollSample,
  apply: boolean,
): string {
  if (!sample.added)
    return `Polls: no poll added to the newsletter's first issue, because ${sample.reason}.`;
  return `Polls: ${apply ? "added" : "adds"} a poll to the end of the newsletter's first issue, "${sample.added}".`;
}
