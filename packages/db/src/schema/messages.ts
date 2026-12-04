import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Direct messages and the real-time channel (PRD 118, part A). Shapes are
// in packages/contracts/src/messages.ts and realtime.ts.

// What the real-time channel sends, kept an hour so a browser that
// reconnects catches up from its Last-Event-ID. Each server instance hears
// a new row's id by NOTIFY on `realtime` and sends it to its connections
// on any of `topics` ("user:<id>"; part B adds "space:<id>", part C
// "event:<id>").
export const realtimeEvents = pgTable(
  "realtime_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    topics: text("topics").array().notNull(),
    type: text("type").notNull(),
    data: jsonb("data").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [index("realtime_events_created_idx").on(t.createdAt)],
);

// One conversation per pair of people: `pairKey` is their ids, lower first.
export const directConversations = pgTable("direct_conversations", {
  id: text("id").primaryKey(),
  pairKey: text("pair_key").notNull().unique(),
  createdAt: at("created_at").defaultNow().notNull(),
});

// Each side of a conversation: who the other is, how far they've read, and
// their latest message they can see (`lastMessageAt`, the inbox's order; a
// withheld one moves only the sender's). `pushedAt` and `emailedAt` say
// when unread messages were last pushed and emailed, so each is pushed and
// emailed at most once.
export const directParticipants = pgTable(
  "direct_participants",
  {
    conversationId: text("conversation_id")
      .notNull()
      .references(() => directConversations.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    otherId: text("other_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    lastMessageAt: at("last_message_at"),
    lastReadAt: at("last_read_at"),
    pushedAt: at("pushed_at"),
    emailedAt: at("emailed_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.conversationId, t.userId] }),
    index("direct_participants_inbox_idx").on(t.userId, t.lastMessageAt),
  ],
);

// A message. `withheld`: sent while the other person blocked the sender,
// so only the sender sees it and nothing tells them. `removedAt`: taken
// down by its sender or a moderator; the text goes with it.
export const directMessages = pgTable(
  "direct_messages",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => directConversations.id, { onDelete: "cascade" }),
    senderId: text("sender_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    withheld: boolean("withheld").notNull().default(false),
    createdAt: at("created_at").defaultNow().notNull(),
    removedAt: at("removed_at"),
    removedBy: text("removed_by"),
  },
  (t) => [
    index("direct_messages_conversation_idx").on(t.conversationId, t.createdAt),
  ],
);

// Someone a member blocked: they can't message the member, and see nothing
// that says so.
export const memberBlocks = pgTable(
  "member_blocks",
  {
    blockerId: text("blocker_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    blockedId: text("blocked_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.blockerId, t.blockedId] }),
    index("member_blocks_blocked_idx").on(t.blockedId),
  ],
);

// A reported message, for the community's moderation queue. `excerpt` is
// the message and the few around it as they were when reported
// (directMessageExcerptSchema): the only messages staff ever see.
export const directMessageReports = pgTable(
  "direct_message_reports",
  {
    id: text("id").primaryKey(),
    messageId: text("message_id")
      .notNull()
      .references(() => directMessages.id, { onDelete: "cascade" }),
    reporterId: text("reporter_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // Who sent it: whom a moderator mutes or bans.
    senderId: text("sender_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    note: text("note"),
    excerpt: jsonb("excerpt").notNull(),
    // open, resolved or dismissed; resolved says how in `outcome`.
    status: text("status").notNull().default("open"),
    outcome: text("outcome"),
    resolvedBy: text("resolved_by"),
    resolvedAt: at("resolved_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("direct_message_reports_open_idx")
      .on(t.messageId, t.reporterId)
      .where(sql`${t.status} = 'open'`),
    index("direct_message_reports_status_idx").on(t.status, t.createdAt),
  ],
);
