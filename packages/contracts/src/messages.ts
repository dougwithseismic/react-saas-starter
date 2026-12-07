/*
 * Direct messages (PRD 118, part A): one conversation per pair of community
 * members, an inbox, who can message whom, blocks and reports. Live updates
 * come over the real-time channel (realtime.ts).
 *
 * Admins don't read members' messages. A reported message and the few
 * around it go to the community's moderation queue, and that excerpt is all
 * staff ever see.
 */
import { z } from "zod";
import { communityReportReasons } from "./community.js";

export const directMessageLimits = {
  /** A message's characters. */
  body: 4000,
  /** Messages a conversation loads at a time. */
  page: 50,
  /** Conversations the inbox lists. */
  inbox: 100,
  /** Messages before and after a reported one that go with the report. */
  before: 5,
  after: 2,
  /** Messages one person may send in a minute. */
  perMinute: 20,
  /**
   * Messages one person may send another in an hour, so nobody floods one
   * person (and their phone) until they block.
   */
  perPersonPerHour: 100,
  /** Conversations one person may start in a day. */
  startsPerDay: 50,
  /** Letters of a name the new-message picker needs before it searches. */
  searchMin: 2,
  searchMax: 60,
  /** People the picker offers at once. */
  searchResults: 8,
  /** Picker searches one person may make in a minute. */
  searchesPerMinute: 60,
};

/** Who may message a member: anyone in the community, only people they've messaged, or nobody. */
export const whoCanMessageChoices = ["everyone", "messaged", "nobody"] as const;
export const whoCanMessageSchema = z.enum(whoCanMessageChoices);
export type WhoCanMessage = z.infer<typeof whoCanMessageSchema>;
export const whoCanMessageLabels: Record<WhoCanMessage, string> = {
  everyone: "Everyone in the community",
  messaged: "People I've messaged",
  nobody: "Nobody",
};
/** Why a member who takes messages from nobody can't write either. */
export const nobodyText =
  "You take messages from nobody, so you can't send any. Change who can message you on the Notifications page.";

/** Someone in a conversation, as the viewer may see them. */
export const directPersonSchema = z.object({
  id: z.string(),
  name: z.string(),
  image: z.string().nullable(),
  /** Their profile's page, when the viewer may open it. */
  path: z.string().nullable(),
});
export type DirectPerson = z.infer<typeof directPersonSchema>;

export const directMessageSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  senderId: z.string(),
  /** Empty once removed. */
  body: z.string(),
  removed: z.boolean(),
  createdAt: z.string(),
});
export type DirectMessage = z.infer<typeof directMessageSchema>;

export const directConversationSummarySchema = z.object({
  id: z.string(),
  other: directPersonSchema,
  last: directMessageSchema.nullable(),
  /** Messages from the other person since the viewer last read. */
  unread: z.number().int(),
  lastMessageAt: z.string().nullable(),
});
export type DirectConversationSummary = z.infer<
  typeof directConversationSummarySchema
>;

export const directInboxSchema = z.object({
  conversations: z.array(directConversationSummarySchema),
  /** Unread messages in every conversation. */
  unread: z.number().int(),
  /** A read-only account sees counts, never what anyone wrote. */
  readOnly: z.boolean(),
});
export type DirectInbox = z.infer<typeof directInboxSchema>;

export const directConversationSchema = z.object({
  id: z.string(),
  other: directPersonSchema,
  /** Oldest first: the latest page, or the page before `before`. */
  messages: z.array(directMessageSchema),
  /** Older messages to load. */
  more: z.boolean(),
  /** Whether the viewer can write here, and if not, why (shown by the box). */
  canSend: z.boolean(),
  cannotSend: z.string().nullable(),
  /** The viewer blocked the other person. */
  blocked: z.boolean(),
  readOnly: z.boolean(),
});
export type DirectConversation = z.infer<typeof directConversationSchema>;

export const directStartInputSchema = z.strictObject({
  userId: z.string().min(1).max(100),
});
export const directStartSchema = z.object({ id: z.string() });

/** The new-message picker's search: part of a name. */
export const directRecipientsQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .min(directMessageLimits.searchMin)
    .max(directMessageLimits.searchMax),
});
/**
 * Members the viewer may message now whose name matches: their name and
 * photo as the directory shows them, never an email. Empty with
 * `cannotSend` when the viewer can't write to anyone (the demo, muted
 * everywhere, taking messages from nobody).
 */
export const directRecipientsSchema = z.object({
  people: z.array(directPersonSchema),
  cannotSend: z.string().nullable(),
});
export type DirectRecipients = z.infer<typeof directRecipientsSchema>;

export const directSendInputSchema = z.strictObject({
  body: z
    .string()
    .trim()
    .min(1, "Write a message")
    .max(directMessageLimits.body, "That message is too long"),
});
export type DirectSendInput = z.input<typeof directSendInputSchema>;

export const directReportInputSchema = z.strictObject({
  reason: z.enum(communityReportReasons),
  note: z.string().trim().max(500).optional(),
});
export type DirectReportInput = z.input<typeof directReportInputSchema>;
/** Whether this member had reported it already (it's still waiting). */
export const directReportSchema = z.object({ already: z.boolean() });

export const directSettingsSchema = z.object({
  whoCanMessage: whoCanMessageSchema,
  /** People they blocked, newest first. */
  blocked: z.array(directPersonSchema),
  readOnly: z.boolean(),
});
export type DirectSettings = z.infer<typeof directSettingsSchema>;
export const directSettingsInputSchema = z.strictObject({
  whoCanMessage: whoCanMessageSchema,
});
export const directBlockInputSchema = z.strictObject({
  userId: z.string().min(1).max(100),
});

/** A message in a report's excerpt, as it was when reported. */
export const directMessageExcerptSchema = z.array(
  z.object({
    id: z.string(),
    senderId: z.string(),
    body: z.string(),
    createdAt: z.string(),
  }),
);
export type DirectMessageExcerpt = z.infer<typeof directMessageExcerptSchema>;

/** A reported message in the moderation queue, with the messages around it. */
export const directMessageReportItemSchema = z.object({
  id: z.string(),
  messageId: z.string(),
  reason: z.enum(communityReportReasons),
  note: z.string().nullable(),
  /** Who sent the reported message: whom a moderator mutes or bans. */
  sender: directPersonSchema,
  reporter: directPersonSchema,
  excerpt: z.array(
    z.object({
      id: z.string(),
      /** The sender's or the reporter's name. */
      name: z.string(),
      body: z.string(),
      createdAt: z.string(),
      reported: z.boolean(),
    }),
  ),
  createdAt: z.string(),
});
export type DirectMessageReportItem = z.infer<
  typeof directMessageReportItemSchema
>;

/** What a moderator does about a reported message: leave it, or take it down. */
export const directReportResolutions = ["dismiss", "remove"] as const;
export const directResolveInputSchema = z.strictObject({
  action: z.enum(directReportResolutions),
});
