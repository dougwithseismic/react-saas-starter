/*
 * Direct messages (PRD 118, part A): one conversation per pair of community
 * members, an inbox, who can message whom, blocks and reports. Shapes are
 * in packages/contracts/src/messages.ts; live updates go out on the
 * real-time channel (../realtime).
 *
 * - Who. Both people must be in the community: signed in, not banned and
 *   able to read a space. A read-only account can't be messaged, and reads
 *   counts, never what anyone wrote. A member muted everywhere can't send.
 * - Who can message me: everyone in the community, only people I've
 *   messaged, or nobody; a conversation that's already there stays to read.
 *   Nobody works both ways: a member who takes messages from nobody can't
 *   write either, so nobody is left writing into a conversation the other
 *   can't answer.
 * - Blocks. A member who blocks someone stops hearing from them, and the
 *   blocked person isn't told: what they send is kept as `withheld`, shown
 *   only to them, with no unread count, push, email or live event for the
 *   member who blocked them.
 * - The new-message picker (`recipients`) finds, by name, members who've
 *   shown themselves to the community (a profile that isn't hidden, or
 *   something members can read: a post, a reply, a chat message or a
 *   message in an event's room) and whom the viewer may message now. Only
 *   opening the community isn't enough, and it never searches or returns an
 *   email. Someone who blocked the viewer is still offered, as starting a
 *   conversation with them still works (withheld), so the picker tells
 *   nobody about a block.
 * - Admins don't read messages. A reported message goes to the moderation
 *   queue with the few around it, as they were then, and that excerpt is
 *   all a moderator sees. Reports go to admins and moderators of every
 *   space, who can remove the message, mute its sender everywhere or ban.
 */
import { randomUUID } from "node:crypto";
import {
  type CommunityReportReason,
  communityMuteNote,
  type DirectConversation,
  type DirectConversationSummary,
  type DirectInbox,
  type DirectMessage,
  type DirectMessageExcerpt,
  type DirectMessageReportItem,
  type DirectPerson,
  type DirectRecipients,
  type DirectReportInput,
  type DirectSettings,
  directMessageExcerptSchema,
  directMessageLimits,
  isReadOnly,
  nobodyText,
  realtimeTopic,
  userRoles,
  type WhoCanMessage,
  whoCanMessageSchema,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNotNull,
  isNull,
  ne,
  notInArray,
  or,
  type SQL,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { hiddenInDemo, type Privacy } from "../../lib/demo-privacy.js";
import {
  bannedText,
  type Community,
  type CommunityScope,
  letIn,
} from "../community/service.js";
import type { Profiles } from "../members/profiles.js";
import type { Realtime } from "../realtime/hub.js";
import { unreadMessages, unreadOf } from "./counts.js";

const {
  communityBans,
  communityEventMessages,
  communityJoinRequests,
  communityMemberSettings,
  communityModerators,
  communityMutes,
  communityPosts,
  directConversations,
  directMessageReports,
  directMessages,
  directParticipants,
  memberBlocks,
  memberProfiles,
  realtimeEvents,
  user: users,
} = schema;

/** Roles that read and never write, so are never offered to message. */
const readOnlyRoles = userRoles.filter((role) => isReadOnly(role));
/**
 * The picker reads name matches a page at a time, and looks through this
 * many at most for people it can offer: most are, as the query leaves out
 * all it can, so a search rarely reads a second page.
 */
const pickerPage = 40;
const pickerScan = 400;

const fail = (status: 400 | 401 | 403 | 404 | 409, message: string) =>
  new HTTPException(status, { message });
const notHere = () => fail(404, "That conversation isn't here");
const nobodyThere = () => fail(404, "There's no one to message there");

type MessageRow = typeof directMessages.$inferSelect;
/** A message row as row_to_json gives it. */
type MessageJson = Omit<MessageRow, "createdAt" | "removedAt"> & {
  createdAt: string;
  removedAt: string | null;
};
type Person = { id: string; name: string; email: string; role: string };

/** Two people's conversation key: their ids, lower first. */
export const pairKeyOf = (a: string, b: string) =>
  a < b ? `${a}:${b}` : `${b}:${a}`;

/**
 * The latest message a member sees in a conversation, as JSON. Kept as its
 * own SQL, like `unreadOf`: Drizzle drops the table from columns written
 * straight into a single-table select's field, which would turn the outer
 * `conversation_id` into the inner one.
 */
const lastSeenOf = (p: typeof directParticipants, me: string): SQL => sql`(
  select row_to_json(m) from (
    select id, conversation_id as "conversationId", sender_id as "senderId",
      body, withheld, created_at as "createdAt", removed_at as "removedAt",
      removed_by as "removedBy"
    from ${directMessages} d
    where d.conversation_id = ${p.conversationId}
      and (not d.withheld or d.sender_id = ${me})
    order by d.created_at desc, d.id desc limit 1
  ) m
)`;

function messageOf(row: MessageRow): DirectMessage {
  const removed = !!row.removedAt;
  return {
    id: row.id,
    conversationId: row.conversationId,
    senderId: row.senderId,
    body: removed ? "" : row.body,
    removed,
    createdAt: row.createdAt.toISOString(),
  };
}

export function createMessages(
  db: Database,
  {
    community,
    profiles,
    realtime,
    now = () => new Date(),
  }: {
    community: Pick<Community, "scopeFor" | "moderatesAll" | "settings">;
    profiles?: Pick<Profiles, "cards">;
    realtime: Pick<Realtime, "publish" | "mask">;
    now?: () => Date;
  },
) {
  // What a read-only account hears of a message as it arrives.
  realtime.mask("message.created", (data) => ({
    ...data,
    message: {
      ...data.message,
      body: data.message.removed ? "" : hiddenInDemo,
    },
  }));

  /** The signed-in member, if they're in the community. */
  function member(scope: CommunityScope) {
    if (!scope.person) throw fail(401, "Sign in to continue");
    if (scope.banned) throw fail(403, bannedText);
    if (!scope.openIds.length)
      throw fail(403, "Messages are for members of the community");
    return scope.person;
  }

  /** How these people show to the viewer: their profile's name and photo. */
  async function peopleOf(
    scope: CommunityScope,
    ids: string[],
    privacy: Privacy,
  ): Promise<Map<string, DirectPerson>> {
    const wanted = [...new Set(ids)];
    if (!wanted.length) return new Map();
    const viewer = scope.person
      ? { id: scope.person.id, role: scope.person.role, member: letIn(scope) }
      : null;
    const [rows, cards] = await Promise.all([
      db
        .select({ id: users.id, name: users.name, image: users.image })
        .from(users)
        .where(inArray(users.id, wanted)),
      profiles?.cards(wanted, viewer),
    ]);
    return new Map(
      rows.map((row) => {
        const card = cards?.get(row.id);
        return [
          row.id,
          {
            id: row.id,
            name: privacy.name(card?.name ?? row.name, row.id),
            image: privacy.drop(card ? card.avatar : row.image, row.id),
            path: privacy.drop(card?.path ?? null, row.id),
          },
        ];
      }),
    );
  }
  const someone = (id: string): DirectPerson => ({
    id,
    name: "Someone",
    image: null,
    path: null,
  });
  async function shownOf(
    scope: CommunityScope,
    id: string,
    privacy: Privacy,
  ): Promise<DirectPerson> {
    return (await peopleOf(scope, [id], privacy)).get(id) ?? someone(id);
  }

  async function personOf(userId: string) {
    const [row] = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        banned: users.banned,
      })
      .from(users)
      .where(eq(users.id, userId));
    return row ?? null;
  }

  /** Whether someone else is in the community and can be messaged at all. */
  async function reachable(
    row: NonNullable<Awaited<ReturnType<typeof personOf>>>,
  ) {
    const person: Person = { ...row, role: row.role ?? "user" };
    if (row.banned || isReadOnly(person.role)) return false;
    const scope = await community.scopeFor(person);
    return !scope.banned && scope.openIds.length > 0;
  }

  async function whoCanMessageOf(userId: string): Promise<WhoCanMessage> {
    const [row] = await db
      .select({ who: communityMemberSettings.whoCanMessage })
      .from(communityMemberSettings)
      .where(eq(communityMemberSettings.userId, userId));
    return whoCanMessageSchema.catch("everyone").parse(row?.who);
  }

  /** Whether each of two people blocked the other. */
  async function blocksBetween(me: string, other: string) {
    const rows = await db
      .select({ blockerId: memberBlocks.blockerId })
      .from(memberBlocks)
      .where(
        or(
          and(
            eq(memberBlocks.blockerId, me),
            eq(memberBlocks.blockedId, other),
          ),
          and(
            eq(memberBlocks.blockerId, other),
            eq(memberBlocks.blockedId, me),
          ),
        ),
      );
    return {
      iBlocked: rows.some((row) => row.blockerId === me),
      theyBlocked: rows.some((row) => row.blockerId === other),
    };
  }

  /** A mute in every space, which stops messages too. */
  async function mutedEverywhere(userId: string) {
    const [row] = await db
      .select({ until: communityMutes.until })
      .from(communityMutes)
      .where(
        and(
          eq(communityMutes.userId, userId),
          isNull(communityMutes.spaceId),
          or(isNull(communityMutes.until), gt(communityMutes.until, now())),
        ),
      )
      .limit(1);
    return row
      ? communityMuteNote(null, row.until?.toISOString() ?? null)
      : null;
  }

  /** Whether `other` has ever written to `me`. */
  async function heardFrom(other: string, me: string) {
    const [row] = await db
      .select({ id: directMessages.id })
      .from(directMessages)
      .innerJoin(
        directConversations,
        eq(directConversations.id, directMessages.conversationId),
      )
      .where(
        and(
          eq(directConversations.pairKey, pairKeyOf(me, other)),
          eq(directMessages.senderId, other),
        ),
      )
      .limit(1);
    return !!row;
  }

  /**
   * Staff and moderators of every space can't be muted, as in spaces: a
   * row left from before counts for nothing.
   */
  const unmutable = (scope: CommunityScope, me: string) =>
    scope.viewer.staff ||
    scope.moderators.some((row) => row.userId === me && row.spaceId === null);

  /**
   * Why the viewer can't write to anyone now, or null: the demo, a mute in
   * every space, or taking messages from nobody. `sendable` checks each of
   * these too, for one person.
   */
  async function cannotWrite(scope: CommunityScope, me: string) {
    if (scope.readOnly) return "The demo can't send messages.";
    const [mine, muted] = await Promise.all([
      whoCanMessageOf(me),
      unmutable(scope, me) ? null : mutedEverywhere(me),
    ]);
    if (muted) return muted;
    if (mine === "nobody") return nobodyText;
    return null;
  }

  /**
   * Whether `me` can write to `otherId` now, why not, and whether what
   * they write is withheld (the other blocked them, which nothing says).
   */
  async function sendable(
    scope: CommunityScope,
    me: string,
    otherId: string,
    name: string,
  ): Promise<
    | { canSend: true; withheld: boolean }
    | { canSend: false; reason: string; iBlocked: boolean }
  > {
    const [other, who, mine, blocks, muted] = await Promise.all([
      personOf(otherId),
      whoCanMessageOf(otherId),
      whoCanMessageOf(me),
      blocksBetween(me, otherId),
      unmutable(scope, me) ? null : mutedEverywhere(me),
    ]);
    const refuse = (reason: string) => ({
      canSend: false as const,
      reason,
      iBlocked: blocks.iBlocked,
    });
    if (scope.readOnly) return refuse("The demo can't send messages.");
    if (muted) return refuse(muted);
    if (blocks.iBlocked)
      return refuse(`You blocked ${name}. Unblock them to send a message.`);
    if (mine === "nobody") return refuse(nobodyText);
    if (!other || !(await reachable(other)))
      return refuse(`${name} isn't in the community any more.`);
    if (who === "nobody") return refuse(`${name} isn't taking messages.`);
    if (who === "messaged" && !(await heardFrom(otherId, me)))
      return refuse(
        `${name} only takes messages from people they've messaged.`,
      );
    return { canSend: true, withheld: blocks.theyBlocked };
  }

  /** The viewer's side of a conversation, or not found. */
  async function sideOf(me: string, conversationId: string) {
    const [side] = await db
      .select()
      .from(directParticipants)
      .where(
        and(
          eq(directParticipants.conversationId, conversationId),
          eq(directParticipants.userId, me),
        ),
      );
    if (!side) throw notHere();
    return side;
  }

  /** Who hears a message: its sender, and the other unless it's withheld. */
  const listenersOf = (
    row: Pick<MessageRow, "senderId" | "withheld">,
    otherId: string,
  ) =>
    row.withheld
      ? [realtimeTopic.user(row.senderId)]
      : [realtimeTopic.user(row.senderId), realtimeTopic.user(otherId)];

  /** Takes a message down: its text goes, and both sides hear it. */
  async function takeDown(
    tx: Database | Transaction,
    row: MessageRow,
    by: string,
  ) {
    if (row.removedAt) return;
    await tx
      .update(directMessages)
      .set({ removedAt: now(), removedBy: by, body: "" })
      .where(eq(directMessages.id, row.id));
    // The text goes from the stream's replay too, where it would otherwise
    // wait out the hour. Its event was written with the message.
    await tx
      .update(realtimeEvents)
      .set({
        data: sql`jsonb_set(jsonb_set(${realtimeEvents.data}, '{message,body}', '""'), '{message,removed}', 'true')`,
      })
      .where(
        and(
          eq(realtimeEvents.type, "message.created"),
          sql`${realtimeEvents.data} -> 'message' ->> 'id' = ${row.id}`,
          sql`${realtimeEvents.createdAt} >= ${row.createdAt.toISOString()}::timestamptz - interval '1 minute'`,
        ),
      );
    const [other] = await tx
      .select({ otherId: directParticipants.otherId })
      .from(directParticipants)
      .where(
        and(
          eq(directParticipants.conversationId, row.conversationId),
          eq(directParticipants.userId, row.senderId),
        ),
      );
    await realtime.publish(
      listenersOf(row, other?.otherId ?? row.senderId),
      "message.removed",
      { conversationId: row.conversationId, messageId: row.id },
      tx,
    );
  }

  /** Only admins and moderators of every space see reported messages. */
  function moderator(scope: CommunityScope) {
    const me = member(scope);
    if (!community.moderatesAll(scope))
      throw fail(
        403,
        "Only admins and moderators of every space see reported messages",
      );
    return me;
  }

  return {
    /** The viewer's conversations, latest first, with what's unread. */
    async inbox(scope: CommunityScope, privacy: Privacy): Promise<DirectInbox> {
      const me = member(scope);
      const p = directParticipants;
      const rows = await db
        .select({
          conversationId: p.conversationId,
          otherId: p.otherId,
          lastMessageAt: p.lastMessageAt,
          unread: sql<number>`${unreadOf(p)}::int`,
          last: sql<MessageJson | null>`${lastSeenOf(p, me.id)}`,
        })
        .from(p)
        .where(and(eq(p.userId, me.id), sql`${p.lastMessageAt} is not null`))
        .orderBy(desc(p.lastMessageAt))
        .limit(directMessageLimits.inbox);
      const [people, unread] = await Promise.all([
        peopleOf(
          scope,
          rows.map((row) => row.otherId),
          privacy,
        ),
        unreadMessages(db, me.id),
      ]);
      const conversations = rows.map((row): DirectConversationSummary => {
        const last = row.last
          ? messageOf({
              ...row.last,
              createdAt: new Date(row.last.createdAt),
              removedAt: row.last.removedAt
                ? new Date(row.last.removedAt)
                : null,
            })
          : null;
        return {
          id: row.conversationId,
          other: people.get(row.otherId) ?? someone(row.otherId),
          last:
            last && scope.readOnly && !last.removed
              ? { ...last, body: hiddenInDemo }
              : last,
          unread: Number(row.unread),
          lastMessageAt: row.lastMessageAt?.toISOString() ?? null,
        };
      });
      return { conversations, unread, readOnly: scope.readOnly };
    },

    /** A page of one conversation, oldest first, and whether they can write. */
    async conversation(
      scope: CommunityScope,
      conversationId: string,
      { before }: { before?: string },
      privacy: Privacy,
    ): Promise<DirectConversation> {
      const me = member(scope);
      const side = await sideOf(me.id, conversationId);
      const m = directMessages;
      const older = before
        ? sql`(${m.createdAt}, ${m.id}) < (select created_at, id from ${m} where id = ${before} and conversation_id = ${conversationId})`
        : undefined;
      const rows = await db
        .select()
        .from(m)
        .where(
          and(
            eq(m.conversationId, conversationId),
            or(eq(m.withheld, false), eq(m.senderId, me.id)),
            older,
          ),
        )
        .orderBy(desc(m.createdAt), desc(m.id))
        .limit(directMessageLimits.page + 1);
      const more = rows.length > directMessageLimits.page;
      const page = rows.slice(0, directMessageLimits.page).reverse();
      const other = await shownOf(scope, side.otherId, privacy);
      const can = await sendable(scope, me.id, side.otherId, other.name);
      return {
        id: conversationId,
        other,
        messages: page.map((row) => {
          const message = messageOf(row);
          return scope.readOnly && !message.removed
            ? { ...message, body: hiddenInDemo }
            : message;
        }),
        more,
        canSend: can.canSend,
        cannotSend: can.canSend ? null : can.reason,
        blocked: !can.canSend && can.iBlocked,
        readOnly: scope.readOnly,
      };
    },

    /**
     * The conversation with someone, made if it isn't there yet and they
     * can be messaged. Someone who blocked the viewer can (nothing says
     * so); what's sent is withheld. `beforeNew` runs only before one is
     * made (the route spends the daily budget there, not on opening one
     * that's there).
     */
    async start(
      scope: CommunityScope,
      userId: string,
      privacy: Privacy,
      beforeNew?: () => void,
    ) {
      const me = member(scope);
      if (userId === me.id) throw fail(400, "You can't message yourself");
      const other = await personOf(userId);
      if (!other) throw nobodyThere();
      const pairKey = pairKeyOf(me.id, userId);
      const [existing] = await db
        .select({ id: directConversations.id })
        .from(directConversations)
        .where(eq(directConversations.pairKey, pairKey));
      if (existing) return { id: existing.id };
      if (!(await reachable(other))) throw nobodyThere();
      const shown = await shownOf(scope, userId, privacy);
      const can = await sendable(scope, me.id, userId, shown.name);
      if (!can.canSend) throw fail(403, can.reason);
      beforeNew?.();
      const id = randomUUID();
      return db.transaction(async (tx) => {
        const [made] = await tx
          .insert(directConversations)
          .values({ id, pairKey, createdAt: now() })
          .onConflictDoNothing()
          .returning({ id: directConversations.id });
        if (!made) {
          // Both started it at once: theirs is the one.
          const [theirs] = await tx
            .select({ id: directConversations.id })
            .from(directConversations)
            .where(eq(directConversations.pairKey, pairKey));
          if (!theirs) throw nobodyThere();
          return { id: theirs.id };
        }
        await tx.insert(directParticipants).values([
          { conversationId: id, userId: me.id, otherId: userId },
          { conversationId: id, userId, otherId: me.id },
        ]);
        return { id };
      });
    },

    /**
     * The new-message picker: members whose name, as it shows beside their
     * posts, starts with what was typed (or has a word that does), whom the
     * viewer may message now, by name, at most `searchResults`.
     *
     * Only people who've shown themselves to the community: a saved profile
     * that isn't hidden, or something other members can read (a post,
     * reply or chat message, or a message in an event's room, that isn't
     * hidden, deleted or held). Someone who only opened it stays out, and a
     * hidden profile always does. Then only those in it now: not banned
     * (a community ban counts for nothing on staff, as in `scopeFor`), not
     * read-only, let in where the community asks first; and never someone
     * the viewer blocked, someone taking messages from nobody, or from
     * people they've messaged when they haven't written to the viewer. All
     * of that is in the query; `reachable` then checks each match's scope
     * (a space they can open, a space's own questions), a page at a time,
     * until there are enough or the matches run out (`pickerScan` at most).
     *
     * Someone who blocked the viewer is offered like anyone, as `start`
     * lets them write (withheld). The email is read for the scope alone:
     * never searched or returned. Starting the conversation checks it all
     * again.
     */
    async recipients(
      scope: CommunityScope,
      q: string,
      privacy: Privacy,
    ): Promise<DirectRecipients> {
      const me = member(scope);
      const refusal = await cannotWrite(scope, me.id);
      if (refusal) return { people: [], cannotSend: refusal };
      const { join } = await community.settings();
      const term = `${q.trim().replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
      const shown = sql<string>`coalesce(nullif(${memberProfiles.displayName}, ''), ${users.name})`;
      const who = sql`coalesce((select s.who_can_message from ${communityMemberSettings} s where s.user_id = ${users.id}), 'everyone')`;
      const role = sql`coalesce(${users.role}, 'user')`;
      // Staff, as `viewerOf` tells them: a ban row and approval don't apply.
      const staff = sql`${role} = 'admin'`;
      const matches = and(
        ne(users.id, me.id),
        or(ilike(shown, term), ilike(shown, `% ${term}`)),
        sql`coalesce(${users.banned}, false) = false`,
        notInArray(role, readOnlyRoles),
        or(
          isNull(memberProfiles.visibility),
          ne(memberProfiles.visibility, "hidden"),
        ),
        // Shown themselves: a profile, or something members can read.
        or(
          isNotNull(memberProfiles.userId),
          sql`exists (
            select 1 from ${communityPosts} cp
            where cp.author_id = ${users.id} and cp.hidden_at is null
              and cp.deleted_at is null and cp.held_at is null
          )`,
          sql`exists (
            select 1 from ${communityEventMessages} em
            where em.author_id = ${users.id} and em.hidden_at is null
          )`,
        ),
        sql`(${staff} or not exists (
          select 1 from ${communityBans} ban where ban.user_id = ${users.id}
        ))`,
        // Where the community asks first: let in, a moderator or staff
        // (`joinGate`). A space's own questions are left to `reachable`.
        join.on
          ? sql`(${staff}
              or exists (select 1 from ${communityModerators} cm where cm.user_id = ${users.id})
              or exists (
                select 1 from ${communityJoinRequests} j
                where j.user_id = ${users.id} and j.space_id is null
                  and j.status = 'approved'
              ))`
          : undefined,
        sql`not exists (select 1 from ${memberBlocks} b where b.blocker_id = ${me.id} and b.blocked_id = ${users.id})`,
        sql`${who} <> 'nobody'`,
        sql`(${who} <> 'messaged' or exists (
          select 1 from ${directParticipants} p
          join ${directMessages} m on m.conversation_id = p.conversation_id
          where p.user_id = ${me.id} and p.other_id = ${users.id}
            and m.sender_id = ${users.id}
        ))`,
      );
      const want = directMessageLimits.searchResults;
      const ids: string[] = [];
      for (let from = 0; ids.length < want && from < pickerScan; ) {
        const rows = await db
          .select({
            id: users.id,
            name: users.name,
            email: users.email,
            role: users.role,
            banned: users.banned,
          })
          .from(users)
          .leftJoin(memberProfiles, eq(memberProfiles.userId, users.id))
          .where(matches)
          .orderBy(asc(shown), asc(users.id))
          .limit(pickerPage)
          .offset(from);
        from += rows.length;
        // Each person's scope, a few at once, kept in name order.
        for (let at = 0; at < rows.length && ids.length < want; at += 20) {
          const chunk = rows.slice(at, at + 20);
          const inside = await Promise.all(chunk.map(reachable));
          for (const [index, row] of chunk.entries())
            if (inside[index] && ids.length < want) ids.push(row.id);
        }
        if (rows.length < pickerPage) break;
      }
      const people = await peopleOf(scope, ids, privacy);
      return {
        people: ids.map((id) => people.get(id) ?? someone(id)),
        cannotSend: null,
      };
    },

    /** Sends a message, if the viewer can write here now. */
    async send(
      scope: CommunityScope,
      conversationId: string,
      body: string,
      privacy: Privacy,
    ): Promise<DirectMessage> {
      const me = member(scope);
      const side = await sideOf(me.id, conversationId);
      const other = await shownOf(scope, side.otherId, privacy);
      const can = await sendable(scope, me.id, side.otherId, other.name);
      if (!can.canSend) throw fail(403, can.reason);
      const at = now();
      const row: MessageRow = {
        id: randomUUID(),
        conversationId,
        senderId: me.id,
        body,
        withheld: can.withheld,
        createdAt: at,
        removedAt: null,
        removedBy: null,
      };
      const message = messageOf(row);
      await db.transaction(async (tx) => {
        await tx.insert(directMessages).values(row);
        // Their own message is read; the other's inbox moves unless withheld.
        await tx
          .update(directParticipants)
          .set({ lastMessageAt: at, lastReadAt: at })
          .where(
            and(
              eq(directParticipants.conversationId, conversationId),
              eq(directParticipants.userId, me.id),
            ),
          );
        if (!row.withheld)
          await tx
            .update(directParticipants)
            .set({ lastMessageAt: at })
            .where(
              and(
                eq(directParticipants.conversationId, conversationId),
                eq(directParticipants.userId, side.otherId),
              ),
            );
        await realtime.publish(
          listenersOf(row, side.otherId),
          "message.created",
          { conversationId, message },
          tx,
        );
      });
      return message;
    },

    /** The viewer has read the conversation up to now. */
    async read(scope: CommunityScope, conversationId: string) {
      const me = member(scope);
      await sideOf(me.id, conversationId);
      await db.transaction(async (tx) => {
        await tx
          .update(directParticipants)
          .set({ lastReadAt: now() })
          .where(
            and(
              eq(directParticipants.conversationId, conversationId),
              eq(directParticipants.userId, me.id),
            ),
          );
        await realtime.publish(
          [realtimeTopic.user(me.id)],
          "conversation.read",
          { conversationId },
          tx,
        );
      });
    },

    /** Takes down one of the viewer's own messages. */
    async remove(
      scope: CommunityScope,
      conversationId: string,
      messageId: string,
    ) {
      const me = member(scope);
      const [row] = await db
        .select()
        .from(directMessages)
        .where(
          and(
            eq(directMessages.id, messageId),
            eq(directMessages.conversationId, conversationId),
            eq(directMessages.senderId, me.id),
          ),
        );
      if (!row) throw fail(404, "That message isn't here");
      await db.transaction((tx) => takeDown(tx, row, me.id));
    },

    /**
     * Reports a message the other person sent: it goes to the moderation
     * queue with the messages around it, as the reporter sees them now.
     */
    async report(
      scope: CommunityScope,
      conversationId: string,
      messageId: string,
      input: DirectReportInput,
    ) {
      const me = member(scope);
      const [row] = await db
        .select()
        .from(directMessages)
        .where(
          and(
            eq(directMessages.id, messageId),
            eq(directMessages.conversationId, conversationId),
          ),
        );
      if (!row || row.withheld || row.removedAt || row.senderId === me.id)
        throw fail(404, "That message isn't here");
      await sideOf(me.id, row.conversationId);
      const m = directMessages;
      const seen = and(
        eq(m.conversationId, row.conversationId),
        or(eq(m.withheld, false), eq(m.senderId, me.id)),
        isNull(m.removedAt),
      );
      const [before, after] = await Promise.all([
        db
          .select()
          .from(m)
          .where(
            and(
              seen,
              sql`(${m.createdAt}, ${m.id}) < (${row.createdAt}, ${row.id})`,
            ),
          )
          .orderBy(desc(m.createdAt), desc(m.id))
          .limit(directMessageLimits.before),
        db
          .select()
          .from(m)
          .where(
            and(
              seen,
              sql`(${m.createdAt}, ${m.id}) > (${row.createdAt}, ${row.id})`,
            ),
          )
          .orderBy(asc(m.createdAt), asc(m.id))
          .limit(directMessageLimits.after),
      ]);
      const excerpt: DirectMessageExcerpt = [
        ...before.reverse(),
        row,
        ...after,
      ].map((each) => ({
        id: each.id,
        senderId: each.senderId,
        body: each.body,
        createdAt: each.createdAt.toISOString(),
      }));
      const made = await db
        .insert(directMessageReports)
        .values({
          id: randomUUID(),
          messageId,
          reporterId: me.id,
          senderId: row.senderId,
          reason: input.reason,
          note: input.note || null,
          excerpt,
          createdAt: now(),
        })
        .onConflictDoNothing()
        .returning({ id: directMessageReports.id });
      return { already: made.length === 0 };
    },

    /** Who can message the viewer, and whom they've blocked. */
    async settings(
      scope: CommunityScope,
      privacy: Privacy,
    ): Promise<DirectSettings> {
      const me = member(scope);
      const [who, blocked] = await Promise.all([
        whoCanMessageOf(me.id),
        db
          .select({ id: memberBlocks.blockedId })
          .from(memberBlocks)
          .where(eq(memberBlocks.blockerId, me.id))
          .orderBy(desc(memberBlocks.createdAt))
          .limit(200),
      ]);
      const people = await peopleOf(
        scope,
        blocked.map((row) => row.id),
        privacy,
      );
      return {
        whoCanMessage: who,
        blocked: blocked.map((row) => people.get(row.id) ?? someone(row.id)),
        readOnly: scope.readOnly,
      };
    },

    async saveSettings(scope: CommunityScope, whoCanMessage: WhoCanMessage) {
      const me = member(scope);
      const at = now();
      await db
        .insert(communityMemberSettings)
        .values({ userId: me.id, whoCanMessage, updatedAt: at })
        .onConflictDoUpdate({
          target: communityMemberSettings.userId,
          set: { whoCanMessage, updatedAt: at },
        });
    },

    /** Blocks someone: nothing they send reaches the viewer from now on. */
    async block(scope: CommunityScope, userId: string) {
      const me = member(scope);
      if (userId === me.id) throw fail(400, "You can't block yourself");
      if (!(await personOf(userId))) throw nobodyThere();
      await db
        .insert(memberBlocks)
        .values({ blockerId: me.id, blockedId: userId, createdAt: now() })
        .onConflictDoNothing();
    },

    async unblock(scope: CommunityScope, userId: string) {
      const me = member(scope);
      await db
        .delete(memberBlocks)
        .where(
          and(
            eq(memberBlocks.blockerId, me.id),
            eq(memberBlocks.blockedId, userId),
          ),
        );
    },

    /** Reported messages waiting, oldest first, for the moderation queue. */
    async reports(
      scope: CommunityScope,
      privacy: Privacy,
    ): Promise<DirectMessageReportItem[]> {
      moderator(scope);
      const rows = await db
        .select()
        .from(directMessageReports)
        .where(eq(directMessageReports.status, "open"))
        .orderBy(asc(directMessageReports.createdAt))
        .limit(100);
      const people = await peopleOf(
        scope,
        rows.flatMap((row) => [row.senderId, row.reporterId]),
        privacy,
      );
      return rows.map((row) => {
        const sender = people.get(row.senderId) ?? someone(row.senderId);
        const reporter = people.get(row.reporterId) ?? someone(row.reporterId);
        const excerpt = directMessageExcerptSchema.catch([]).parse(row.excerpt);
        return {
          id: row.id,
          messageId: row.messageId,
          reason: row.reason as CommunityReportReason,
          note: privacy.text(row.note, row.reporterId),
          sender,
          reporter,
          excerpt: excerpt.map((each) => ({
            id: each.id,
            name: each.senderId === row.senderId ? sender.name : reporter.name,
            body: privacy.text(each.body, each.senderId) ?? "",
            createdAt: each.createdAt,
            reported: each.id === row.messageId,
          })),
          createdAt: row.createdAt.toISOString(),
        };
      });
    },

    /**
     * A moderator's decision on a reported message: leave it (this report
     * is dismissed), or take it down (every open report on it is resolved).
     */
    async resolve(
      scope: CommunityScope,
      reportId: string,
      action: "dismiss" | "remove",
    ) {
      const me = moderator(scope);
      const [report] = await db
        .select()
        .from(directMessageReports)
        .where(
          and(
            eq(directMessageReports.id, reportId),
            eq(directMessageReports.status, "open"),
          ),
        );
      if (!report) throw fail(404, "That report has been dealt with");
      const at = now();
      await db.transaction(async (tx) => {
        if (action === "dismiss") {
          await tx
            .update(directMessageReports)
            .set({ status: "dismissed", resolvedBy: me.id, resolvedAt: at })
            .where(eq(directMessageReports.id, reportId));
          return;
        }
        const [row] = await tx
          .select()
          .from(directMessages)
          .where(eq(directMessages.id, report.messageId));
        if (row) await takeDown(tx, row, me.id);
        await tx
          .update(directMessageReports)
          .set({
            status: "resolved",
            outcome: "removed",
            resolvedBy: me.id,
            resolvedAt: at,
          })
          .where(
            and(
              eq(directMessageReports.messageId, report.messageId),
              eq(directMessageReports.status, "open"),
            ),
          );
      });
      return { senderId: report.senderId };
    },
  };
}

export type Messages = ReturnType<typeof createMessages>;
