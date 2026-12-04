/*
 * Counts other modules show (PRD 118, part A): a member's unread messages
 * (the bell and the phone tab bar) and the reported messages waiting in the
 * moderation queue. Only the database here, so the community can read them
 * without the messages service.
 */
import { type Database, type SQL, schema, sql } from "@repo/db";

const {
  communityBans,
  communityMutes,
  directMessageReports,
  directMessages,
  directParticipants,
  memberBlocks,
} = schema;

/**
 * Whether the other person's messages still reach the member: the member
 * hasn't blocked them, and they aren't banned from the community or muted
 * in every space. A block, ban or mute stops new messages (withheld or
 * refused); this stops the ones already delivered counting, being pushed
 * and being emailed.
 */
export const stillReaches = (p: typeof directParticipants): SQL => sql`(
  not exists (
    select 1 from ${memberBlocks} b
    where b.blocker_id = ${p.userId} and b.blocked_id = ${p.otherId}
  )
  and not exists (
    select 1 from ${communityBans} ban where ban.user_id = ${p.otherId}
  )
  and not exists (
    select 1 from ${communityMutes} mute
    where mute.user_id = ${p.otherId} and mute.space_id is null
      and (mute.until is null or mute.until > now())
  )
)`;

/**
 * Messages a member hasn't read yet: the other person's, not withheld (the
 * member blocked them) or removed, since they last read the conversation,
 * while the other person still reaches them (`stillReaches`).
 * Nest it in a select's field (sql`${unreadOf(p)}`): written straight into
 * a single-table select, Drizzle would drop the table from `p`'s columns.
 */
export const unreadOf = (p: typeof directParticipants): SQL => sql`(
  select count(*) from ${directMessages} m
  where m.conversation_id = ${p.conversationId}
    and m.sender_id = ${p.otherId}
    and not m.withheld
    and m.removed_at is null
    and m.created_at > coalesce(${p.lastReadAt}, '-infinity'::timestamptz)
    and ${stillReaches(p)}
)`;

/** A member's unread messages in every conversation. */
export async function unreadMessages(db: Database, userId: string) {
  const p = directParticipants;
  const [row] = await db
    .select({ unread: sql<number>`coalesce(sum(${unreadOf(p)}), 0)::int` })
    .from(p)
    .where(sql`${p.userId} = ${userId} and ${p.lastMessageAt} is not null`);
  return Number(row?.unread ?? 0);
}

/** Reported messages waiting for a moderator of every space. */
export async function openMessageReports(db: Database) {
  const [row] = await db
    .select({
      count: sql<number>`count(distinct ${directMessageReports.messageId})::int`,
    })
    .from(directMessageReports)
    .where(sql`${directMessageReports.status} = 'open'`);
  return Number(row?.count ?? 0);
}
