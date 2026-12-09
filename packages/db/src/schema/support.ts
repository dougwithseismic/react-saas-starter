import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Support chat (PRD 140): a bubble on the site and in the app, answered by
// the team from Admin → Support. Shapes are in
// packages/contracts/src/support.ts. Not direct messages: the whole team
// reads these, and members' DMs stay private.

// Who's asking. A signed-in person has one contact (`userId`); a visitor
// who isn't signed in gets one when they send their first message, held by
// the signed `support_vid` cookie. When that visitor signs in, their
// conversations move to the account's contact and this one points at it
// (`mergedIntoId`). `blockedAt`: their messages are taken and dropped, and
// nothing tells them. `deletedAt` (PRD 143): the person deleted their
// account, so the contact was anonymised and kept, for the team's counts;
// nothing looks it up as anyone's again.
export const supportContacts = pgTable(
  "support_contacts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    email: text("email"),
    name: text("name"),
    mergedIntoId: text("merged_into_id"),
    blockedAt: at("blocked_at"),
    blockedBy: text("blocked_by"),
    createdAt: at("created_at").defaultNow().notNull(),
    lastSeenAt: at("last_seen_at").defaultNow().notNull(),
    deletedAt: at("deleted_at"),
  },
  (t) => [uniqueIndex("support_contacts_user_idx").on(t.userId)],
);

// A conversation. `status`: open (the team's turn), waiting (the
// customer's), snoozed (put away until `snoozedUntil`, PRD 143) or
// resolved; a customer's message reopens it. Read markers
// for each side drive unread dots and the "unread for 5 minutes" email
// (`emailedAt` is the last time one went, so a burst of replies sends one).
export const supportConversations = pgTable(
  "support_conversations",
  {
    id: text("id").primaryKey(),
    contactId: text("contact_id")
      .notNull()
      .references(() => supportContacts.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("open"),
    assigneeId: text("assignee_id").references(() => user.id, {
      onDelete: "set null",
    }),
    surface: text("surface").notNull(),
    startedPath: text("started_path"),
    subject: text("subject").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
    lastMessageAt: at("last_message_at").defaultNow().notNull(),
    lastCustomerAt: at("last_customer_at"),
    lastTeamAt: at("last_team_at"),
    customerReadAt: at("customer_read_at"),
    teamReadAt: at("team_read_at"),
    resolvedAt: at("resolved_at"),
    emailedAt: at("emailed_at"),
    // The customer asked for a person (PRD 142): the agent stops here.
    handedOverAt: at("handed_over_at"),
    // Part B2: the last time a team reply was pushed to the customer's
    // browsers, so each reply pushes once.
    pushedAt: at("pushed_at"),
    // PRD 143: when a snoozed conversation comes back as open; since when
    // the customer has waited for the team (null when they aren't); and
    // the start of the last wait the team was emailed about.
    snoozedUntil: at("snoozed_until"),
    awaitingSince: at("awaiting_since"),
    alertedAt: at("alerted_at"),
    // PRD 143: an imported conversation's key, a hash of the file's
    // conversation value and the customer's email, so importing the same
    // file again adds nothing twice. Null for every other.
    importKey: text("import_key"),
  },
  (t) => [
    index("support_conversations_status_idx").on(t.status, t.lastMessageAt),
    index("support_conversations_contact_idx").on(t.contactId, t.lastMessageAt),
    index("support_conversations_assignee_idx").on(t.assigneeId, t.status),
    // Replies to push or email: the jobs look for recent team replies.
    index("support_conversations_last_team_idx").on(t.lastTeamAt),
    // Reports (PRD 143): the conversations started in a range.
    index("support_conversations_created_idx").on(t.createdAt),
    // The minute tick's lookups (PRD 143): waits to email about, snoozes due.
    index("support_conversations_awaiting_idx")
      .on(t.awaitingSince)
      .where(sql`${t.status} = 'open' and ${t.awaitingSince} is not null`),
    index("support_conversations_snoozed_idx")
      .on(t.snoozedUntil)
      .where(sql`${t.status} = 'snoozed'`),
    uniqueIndex("support_conversations_import_key_idx")
      .on(t.importKey)
      .where(sql`${t.importKey} is not null`),
  ],
);

// A message: the customer's, the team's, a note (the team's only, never
// shown or sent to the customer) or an event (assigned, resolved, reopened).
export const supportMessages = pgTable(
  "support_messages",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => supportConversations.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    authorId: text("author_id").references(() => user.id, {
      onDelete: "set null",
    }),
    body: text("body").notNull(),
    event: text("event"),
    createdAt: at("created_at").defaultNow().notNull(),
    // A reply the owner's agent wrote (PRD 142), under this name.
    agentName: text("agent_name"),
    // A hello said from Admin → Live (PRD 141, part B): a team message,
    // but not an answer, so Reports leave it out (PRD 143).
    hello: boolean("hello").notNull().default(false),
  },
  (t) => [
    index("support_messages_conversation_idx").on(
      t.conversationId,
      t.createdAt,
    ),
    // Reports (PRD 143): the messages sent in a range.
    index("support_messages_created_idx").on(t.createdAt),
  ],
);

// The link in a reply email: single use, for 14 days. Only its hash is
// kept. For a visitor it puts the conversation back in that browser.
export const supportEmailLinks = pgTable(
  "support_email_links",
  {
    id: text("id").primaryKey(),
    contactId: text("contact_id")
      .notNull()
      .references(() => supportContacts.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => supportConversations.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: at("expires_at").notNull(),
    usedAt: at("used_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [index("support_email_links_expires_idx").on(t.expiresAt)],
);

// One row: where the bubble shows. Part B adds the greeting, office hours
// and which pages.
export const supportSettings = pgTable("support_settings", {
  id: text("id").primaryKey().default("default"),
  siteChat: boolean("site_chat").notNull().default(true),
  appChat: boolean("app_chat").notNull().default(true),
  // Part B1. The shapes are supportHoursSchema and supportPagesSchema;
  // an empty greeting is the default one, no hours is always open.
  greeting: text("greeting").notNull().default(""),
  replyTime: text("reply_time").notNull().default("hours"),
  hours: jsonb("hours").$type<{
    timezone: string;
    days: { day: string; open: string; close: string }[];
  }>(),
  pages: jsonb("pages")
    .$type<{ mode: "all" | "only" | "except"; paths: string[] }>()
    .notNull()
    .default({ mode: "all", paths: [] }),
  teamFaces: boolean("team_faces").notNull().default(true),
  suggestions: boolean("suggestions").notNull().default(true),
  // PRD 143: who gets new conversations, `none` or `round_robin`.
  assignment: text("assignment").notNull().default("none"),
  updatedAt: at("updated_at").defaultNow().notNull(),
  updatedBy: text("updated_by"),
});

// Part B2: a file on a message, an image or a PDF, kept privately in media
// storage under support/ and opened only through the support routes. It's
// uploaded first (`messageId` null) and sent with a message by its id; one
// never sent is deleted after a day. When its message goes (the
// conversation or the account deleted), `messageId` is cleared and the
// same sweep deletes the file. An image's `key` is a WebP made from it
// without its metadata, and `thumbKey` a smaller one.
export const supportAttachments = pgTable(
  "support_attachments",
  {
    id: text("id").primaryKey(),
    messageId: text("message_id").references(() => supportMessages.id, {
      onDelete: "set null",
    }),
    // Who uploaded it, so only they can send it: `user:<id>`,
    // `visitor:<contactId>`, `visitor:` (a visitor who hasn't written yet)
    // or `team:<id>`.
    owner: text("owner").notNull(),
    kind: text("kind").notNull(),
    name: text("name").notNull(),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    width: integer("width"),
    height: integer("height"),
    key: text("key").notNull(),
    thumbKey: text("thumb_key"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("support_attachments_message_idx").on(t.messageId),
    index("support_attachments_created_idx").on(t.createdAt),
  ],
);
