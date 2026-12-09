/*
 * Support chat (PRD 140): a bubble on the site's pages and in the app, and
 * Admin → Support, where the team answers. Not direct messages: the whole
 * team reads support conversations (admins only; content editors don't see
 * Support, the read-only demo sees customers masked and words hidden).
 *
 * Who's asking is a contact: a signed-in person's account, or a visitor
 * held by the signed `support_vid` cookie, set when they send their first
 * message (the service they asked for, so not gated by the cookie banner).
 * When that visitor signs in, their conversations move to the account.
 *
 * Live updates ride the real-time channel (realtime.ts) as
 * `support.changed`, ids only: the customer's stream hears
 * `support:<conversationId>`, the team's `staff:support`, and each refetches
 * what it may see, so notes never reach a customer's stream.
 *
 * Routes:
 * - Customer: `GET /api/support/me`, `POST /api/support/messages`,
 *   `POST /api/support/read`, `PUT /api/support/contact`,
 *   `GET /api/support/link/:token` (from a reply email). Part B1 adds
 *   `GET /api/support/conversations` and `GET /api/support/conversations/:id`
 *   (the app's Support page) and `POST /api/support/typing`.
 * - Team (admins; the demo reads): `GET /api/admin/support/conversations`,
 *   `GET|PATCH /api/admin/support/conversations/:id`,
 *   `POST /api/admin/support/conversations/:id/messages`,
 *   `POST /api/admin/support/conversations/:id/read`,
 *   `PUT|DELETE /api/admin/support/contacts/:id/block`,
 *   `GET|PUT /api/admin/support/settings`, and in part B1
 *   `POST /api/admin/support/conversations/:id/typing`.
 *
 * Typing rides the same channel as `support.typing`: the team's on the
 * customer's topic, the customer's on the team's, never a note's.
 */
import { z } from "zod";
import { timeZoneSchema } from "./overlay-rules.js";
import {
  supportAttachmentIdsSchema,
  supportAttachmentSchema,
} from "./support-files.js";

/**
 * A customer has one conversation open at a time (PRD 140 C): a new one, or
 * a reply into an older one, waits until the open one is resolved (409).
 */
export const supportOneOpenMessage =
  "You have a chat open already. Write there, or start a new one once it's resolved.";

export const supportLimits = {
  /** A message's characters. */
  body: 4000,
  /** A conversation's subject: the first message, cut to this. */
  subject: 140,
  /** Messages a conversation loads (the newest). */
  page: 200,
  /** Conversations the inbox lists at a time. */
  inbox: 50,
  /** Messages one contact may send in a minute. */
  perMinute: 20,
  /** New conversations one address (IP) may start in an hour. */
  startsPerHour: 5,
  /** A team reply unread this long is emailed (minutes). */
  emailAfterMinutes: 5,
  /** Further replies within this long of an email wait for the next (minutes). */
  emailGapMinutes: 30,
  /** A reply email's link works this long (days). */
  linkDays: 14,
  /**
   * And this long after it's first followed (hours): mail scanners open
   * links before the person does, so one use can't be the only one.
   */
  linkReuseHours: 24,
  /** How often the bubble asks again when the live stream can't open (ms). */
  pollMs: 15_000,
  /**
   * A message after a conversation was resolved this long ago (hours)
   * reopens it; later, it starts a new one.
   */
  reopenHours: 24,
  /** A visitor's cookie lasts this long (days). */
  visitorDays: 180,
  /** A name's characters. */
  name: 80,
  /** The greeting's characters. */
  greeting: 280,
  /** Paths in Which pages. */
  pagePaths: 50,
  /** Teammates' faces the panel shows. */
  faces: 3,
  /** "Is typing…" goes this long after the last keystroke's signal (ms). */
  typingMs: 6000,
  /** A typist signals at most this often (ms); the server drops the rest. */
  typingEveryMs: 2500,
  /** Characters typed before help suggestions show. */
  suggestFrom: 3,
  /** Help suggestions shown at a time. */
  suggestions: 3,
} as const;

/** The visitor's cookie: their contact's id, signed. */
export const supportVisitorCookie = "support_vid";
/** A link with `?support=open` in its query opens the bubble on arrival. */
export const supportOpenParam = "support";
export const supportOpenValue = "open";
/**
 * Beside it, a reply email's link names the conversation it's about
 * (`?chat=<id>`), and the bubble opens that one: as a past chat if it's
 * resolved and not their latest, which reads it and never reopens it.
 */
export const supportChatParam = "chat";

/**
 * `snoozed` (PRD 143) is the team's alone: it comes back as open at its
 * time, and the customer sees it as open all along.
 */
export const supportStatuses = [
  "open",
  "waiting",
  "snoozed",
  "resolved",
] as const;
export const supportStatusSchema = z.enum(supportStatuses);
export type SupportStatus = z.infer<typeof supportStatusSchema>;
export const supportStatusLabels: Record<SupportStatus, string> = {
  open: "Open",
  waiting: "Waiting on customer",
  snoozed: "Snoozed",
  resolved: "Resolved",
};
/** What the customer sees: a snooze is open to them. */
export const supportCustomerStatusSchema = supportStatusSchema.exclude([
  "snoozed",
]);
export type SupportCustomerStatus = z.infer<typeof supportCustomerStatusSchema>;
export const supportCustomerStatus = (status: string) =>
  (status === "snoozed" ? "open" : status) as SupportCustomerStatus;

/** Where a conversation started: a site page or the app. */
export const supportSurfaces = ["site", "app"] as const;
export const supportSurfaceSchema = z.enum(supportSurfaces);
export type SupportSurface = z.infer<typeof supportSurfaceSchema>;

/** A message's kind. A note is the team's alone. */
export const supportMessageKinds = [
  "customer",
  "team",
  "note",
  "event",
] as const;
export const supportMessageKindSchema = z.enum(supportMessageKinds);
export type SupportMessageKind = z.infer<typeof supportMessageKindSchema>;

/** What an event message records. */
export const supportEvents = [
  "assigned",
  "unassigned",
  "resolved",
  "reopened",
  // The customer asked for a person instead of the agent (PRD 142).
  "handed_over",
  "snoozed",
  "unsnoozed",
] as const;
export const supportEventSchema = z.enum(supportEvents);
export type SupportEvent = z.infer<typeof supportEventSchema>;

/** A person on the team, as a customer or teammate sees them. */
export const supportTeammateSchema = z.object({
  id: z.string(),
  /** First name only to customers; the full name in the admin. */
  name: z.string(),
  image: z.string().nullable(),
});
export type SupportTeammate = z.infer<typeof supportTeammateSchema>;

export const supportMessageSchema = z.object({
  id: z.string(),
  kind: supportMessageKindSchema,
  body: z.string(),
  /** For an event message: what happened (the body says it in words). */
  event: supportEventSchema.nullable(),
  /** The teammate who wrote it, or null for the customer's and events. */
  author: supportTeammateSchema.nullable(),
  /** Its files (part B2); the body may be empty when it has some. */
  attachments: z.array(supportAttachmentSchema).default([]),
  createdAt: z.string(),
  /** Written by the owner's agent, under its name (PRD 142). */
  byAgent: z.boolean().optional(),
});
export type SupportMessage = z.infer<typeof supportMessageSchema>;

/** "How did we do?" (PRD 143), asked once a conversation is resolved. */
export const supportRatingScores = ["good", "okay", "bad"] as const;
export const supportRatingScoreSchema = z.enum(supportRatingScores);
export type SupportRatingScore = z.infer<typeof supportRatingScoreSchema>;
export const supportRatingLabels: Record<SupportRatingScore, string> = {
  good: "Good",
  okay: "Okay",
  bad: "Bad",
};
/** The customer's rating of a conversation, as they gave it. */
export const supportRatingSchema = z.object({
  score: supportRatingScoreSchema,
  comment: z.string().nullable(),
  createdAt: z.string(),
});
export type SupportRating = z.infer<typeof supportRatingSchema>;

/** A conversation as its customer sees it: no notes. */
export const supportThreadSchema = z.object({
  id: z.string(),
  status: supportCustomerStatusSchema,
  messages: z.array(supportMessageSchema),
  /** The team's messages after the customer last read. */
  unread: z.number().int(),
  /** When the team last read it, to show "Seen" under the customer's. */
  teamReadAt: z.string().nullable(),
  createdAt: z.string(),
  /** The agent is answering, so the chat offers a person (PRD 142). */
  agentAnswering: z.boolean().optional(),
  /** Theirs, once given: a resolved conversation without one asks. */
  rating: supportRatingSchema.nullable(),
});
export type SupportThread = z.infer<typeof supportThreadSchema>;

/** "Usually replies …", as the panel says it. */
export const supportReplyTimes = ["minutes", "hour", "hours", "day"] as const;
export const supportReplyTimeSchema = z.enum(supportReplyTimes);
export type SupportReplyTime = z.infer<typeof supportReplyTimeSchema>;
export const supportReplyTimeLabels: Record<SupportReplyTime, string> = {
  minutes: "Usually replies in a few minutes",
  hour: "Usually replies in under an hour",
  hours: "Usually replies in a few hours",
  day: "Usually replies within a day",
};

/** What the panel says first when the admin hasn't written a greeting. */
/** The app's Support page, where the bubble doesn't show (PRD 140 B1). */
export const supportPagePath = "/account/support";

export const supportDefaultGreeting =
  "Hi! Ask us anything and we'll answer right here.";

export const supportWeekdays = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
] as const;
export type SupportWeekday = (typeof supportWeekdays)[number];

const clock = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 09:00");

/** When the team answers, in one time zone. Null in settings: always. */
export const supportHoursSchema = z.object({
  timezone: timeZoneSchema,
  /** Each a day's window; a day may have two, none means closed that day. */
  days: z
    .array(
      z
        .object({
          day: z.enum(supportWeekdays),
          open: clock,
          close: clock,
        })
        .refine((window) => window.close > window.open, {
          message: "Close after it opens",
        }),
    )
    .max(14),
});
export type SupportHours = z.infer<typeof supportHoursSchema>;

/** Which site pages show the bubble. A path ending in `*` is a prefix. */
export const supportPagesSchema = z.object({
  mode: z.enum(["all", "only", "except"]),
  paths: z
    .array(
      z.string().trim().min(1).max(200).regex(/^\//, "Start a path with /"),
    )
    .max(supportLimits.pagePaths),
});
export type SupportPages = z.infer<typeof supportPagesSchema>;

/** Admin → Support → Settings. */
export const supportSettingsSchema = z.object({
  siteChat: z.boolean(),
  appChat: z.boolean(),
  /** Empty for `supportDefaultGreeting`. */
  greeting: z.string().trim().max(supportLimits.greeting),
  replyTime: supportReplyTimeSchema,
  hours: supportHoursSchema.nullable(),
  pages: supportPagesSchema,
  /** Show up to three admins' faces in the panel. */
  teamFaces: z.boolean(),
  /** Suggest /docs pages and answers as a visitor types. */
  suggestions: z.boolean(),
});
export type SupportSettings = z.infer<typeof supportSettingsSchema>;
/** A save changes only what it sends. */
export const supportSettingsInputSchema = supportSettingsSchema
  .partial()
  .strict();
export type SupportSettingsInput = z.infer<typeof supportSettingsInputSchema>;

/** The settings as the bubble reads them, with the greeting filled in. */
export const supportWidgetSchema = supportSettingsSchema.extend({
  /** The faces, when Team faces is on: first names only. */
  team: z.array(supportTeammateSchema).max(supportLimits.faces),
  /**
   * An admin has had the admin open in the last two minutes (PRD 141 B):
   * the bubble says "We're here" instead of the office hours.
   */
  here: z.boolean().optional(),
});
export type SupportWidget = z.infer<typeof supportWidgetSchema>;

/** What a public page needs to decide whether to load the bubble. */
export const supportPlacementSchema = supportSettingsSchema.pick({
  siteChat: true,
  appChat: true,
  pages: true,
});
export type SupportPlacement = z.infer<typeof supportPlacementSchema>;

/** Whether the bubble shows on this site path. */
export function supportPathShows(pages: SupportPages, path: string) {
  if (pages.mode === "all") return true;
  const bare = path.length > 1 ? path.replace(/\/+$/, "") : path;
  const hit = pages.paths.some((rule) =>
    rule.endsWith("*")
      ? bare.startsWith(rule.slice(0, -1)) || `${bare}/` === rule.slice(0, -1)
      : bare === (rule.length > 1 ? rule.replace(/\/+$/, "") : rule),
  );
  return pages.mode === "only" ? hit : !hit;
}

/** `GET /api/support/me`: the bubble's state for this browser. */
export const supportMeSchema = z.object({
  widget: supportWidgetSchema,
  /** Null until they've sent something (or are signed in with history). */
  contact: z
    .object({
      email: z.string().nullable(),
      name: z.string().nullable(),
      signedIn: z.boolean(),
    })
    .nullable(),
  /** Their latest conversation, or null. */
  thread: supportThreadSchema.nullable(),
});
export type SupportMe = z.infer<typeof supportMeSchema>;

/** Words, files or both: a message is never empty. */
const hasWordsOrFiles = (value: { body: string; attachments?: string[] }) =>
  value.body.length > 0 || !!value.attachments?.length;
const emptyMessage = {
  message: "Write a message or attach a file",
  path: ["body"],
};

export const supportSendSchema = z
  .object({
    body: z.string().trim().max(supportLimits.body),
    /** Files uploaded for it (part B2). */
    attachments: supportAttachmentIdsSchema.optional(),
    surface: supportSurfaceSchema,
    /** The page they're on, path only. */
    path: z.string().max(500).optional(),
    /** A field people never see: filled in, it's a bot. */
    website: z.string().max(200).optional(),
    /** Into this conversation of theirs (the app's Support page). */
    conversationId: z.string().max(100).optional(),
    /** A new conversation, though their last one could be reopened (409 while one is open). */
    fresh: z.boolean().optional(),
  })
  .strict()
  .refine(hasWordsOrFiles, emptyMessage)
  .refine((value) => !(value.fresh && value.conversationId), {
    message: "Start a new conversation or reply to one, not both",
  });
export type SupportSend = z.infer<typeof supportSendSchema>;

/** Where the team can reply if a visitor leaves. */
export const supportContactInputSchema = z
  .object({
    email: z.string().trim().email().max(254),
    name: z.string().trim().max(supportLimits.name).optional(),
  })
  .strict();
export type SupportContactInput = z.infer<typeof supportContactInputSchema>;

// ---- The team's side ----

/** The customer, as the team sees them (masked for the read-only demo). */
export const supportCustomerSchema = z.object({
  contactId: z.string(),
  name: z.string().nullable(),
  email: z.string().nullable(),
  /** Their account, when they're signed in. */
  userId: z.string().nullable(),
  blocked: z.boolean(),
  /** Their account was deleted: support kept the times, not them. */
  deleted: z.boolean().optional(),
});
export type SupportCustomer = z.infer<typeof supportCustomerSchema>;

export const supportListItemSchema = z.object({
  id: z.string(),
  status: supportStatusSchema,
  subject: z.string(),
  customer: supportCustomerSchema,
  assignee: supportTeammateSchema.nullable(),
  surface: supportSurfaceSchema,
  startedPath: z.string().nullable(),
  /** The newest message or note (not an event), cut short. */
  preview: z.string(),
  previewKind: supportMessageKindSchema,
  /** The customer wrote since the team last read it. */
  unread: z.boolean(),
  /** When a snoozed conversation comes back as open. */
  snoozedUntil: z.string().nullable(),
  lastMessageAt: z.string(),
  createdAt: z.string(),
});
export type SupportListItem = z.infer<typeof supportListItemSchema>;

export const supportInboxFilters = [
  "open",
  "waiting",
  "snoozed",
  "resolved",
  "all",
] as const;
export const supportInboxQuerySchema = z.object({
  status: z.enum(supportInboxFilters).default("open"),
  /** "me", "none", or a teammate's id. */
  assignee: z.string().max(100).optional(),
  q: z.string().trim().max(200).optional(),
  /** The `lastMessageAt` of the last row seen, for the next page. */
  before: z.string().datetime().optional(),
});
export type SupportInboxQuery = z.infer<typeof supportInboxQuerySchema>;

export const supportInboxSchema = z.object({
  conversations: z.array(supportListItemSchema),
  /** Open and waiting both count towards `mine` and `unassigned`. */
  counts: z.object({
    open: z.number().int(),
    waiting: z.number().int(),
    snoozed: z.number().int(),
    mine: z.number().int(),
    unassigned: z.number().int(),
  }),
  /** Admins who can be assigned. */
  team: z.array(supportTeammateSchema),
  hasMore: z.boolean(),
});
export type SupportInbox = z.infer<typeof supportInboxSchema>;

/** What the team sees beside a conversation. Null parts don't apply. */
export const supportCustomerPanelSchema = z.object({
  customer: supportCustomerSchema,
  account: z
    .object({
      userId: z.string(),
      createdAt: z.string(),
      workspaces: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          plan: z.string().nullable(),
        }),
      ),
      orders: z.object({
        count: z.number().int(),
        /** Their spend in minor units, per currency. */
        totals: z.array(
          z.object({ currency: z.string(), amount: z.number().int() }),
        ),
      }),
      /** `progress` is a share, 0 to 1. */
      courses: z.array(z.object({ title: z.string(), progress: z.number() })),
      /** Their community profile's page, if they have one. */
      profilePath: z.string().nullable(),
    })
    .nullable(),
  /** Their other conversations, newest first. */
  others: z.array(
    z.object({
      id: z.string(),
      subject: z.string(),
      status: supportStatusSchema,
      lastMessageAt: z.string(),
    }),
  ),
});
export type SupportCustomerPanel = z.infer<typeof supportCustomerPanelSchema>;

export const supportConversationSchema = z.object({
  conversation: supportListItemSchema,
  /** Every message, notes and events included. */
  messages: z.array(supportMessageSchema),
  /** When the customer last read, to show "Seen". */
  customerReadAt: z.string().nullable(),
  panel: supportCustomerPanelSchema,
  /** The customer's rating, with who had the conversation then. */
  rating: supportRatingSchema
    .extend({ assignee: supportTeammateSchema.nullable() })
    .nullable(),
});
export type SupportConversation = z.infer<typeof supportConversationSchema>;

export const supportReplySchema = z
  .object({
    body: z.string().trim().max(supportLimits.body),
    attachments: supportAttachmentIdsSchema.optional(),
    /** A reply goes to the customer; a note stays with the team. */
    kind: z.enum(["team", "note"]),
    /** Resolve it as this reply goes. */
    resolve: z.boolean().optional(),
  })
  .strict()
  .refine(hasWordsOrFiles, emptyMessage);
export type SupportReply = z.infer<typeof supportReplySchema>;

export const supportUpdateSchema = z
  .object({
    status: supportStatusSchema.optional(),
    /** A teammate's id, or null for nobody. */
    assigneeId: z.string().max(100).nullable().optional(),
    /** With status `snoozed`: when it comes back as open. */
    snoozeUntil: z.iso.datetime({ offset: true }).optional(),
  })
  .strict()
  .refine(
    (value) => value.status !== undefined || value.assigneeId !== undefined,
    {
      message: "Change the status or who it's assigned to",
    },
  )
  .refine(
    (value) =>
      (value.status === "snoozed") === (value.snoozeUntil !== undefined),
    {
      message: "Snooze it until a time",
      path: ["snoozeUntil"],
    },
  );
export type SupportUpdate = z.infer<typeof supportUpdateSchema>;

/** A conversation on the app's Support page. */
export const supportMyConversationSchema = z.object({
  id: z.string(),
  status: supportCustomerStatusSchema,
  subject: z.string(),
  /** The latest message the customer may see, cut short. */
  preview: z.string(),
  unread: z.number().int(),
  lastMessageAt: z.string(),
});
export type SupportMyConversation = z.infer<typeof supportMyConversationSchema>;

/** `GET /api/support/conversations`: theirs, the open one first, then newest first. */
export const supportMyConversationsSchema = z.object({
  conversations: z.array(supportMyConversationSchema),
});
export type SupportMyConversations = z.infer<
  typeof supportMyConversationsSchema
>;

/** `POST /api/support/read`: this conversation, or their latest. */
export const supportReadSchema = z
  .object({ conversationId: z.string().min(1).max(100).optional() })
  .strict();
export type SupportRead = z.infer<typeof supportReadSchema>;

/** `POST /api/support/typing`: the customer is typing in this one. */
export const supportTypingSchema = z
  .object({ conversationId: z.string().min(1).max(100) })
  .strict();
export type SupportTyping = z.infer<typeof supportTypingSchema>;

/** What the read-only demo sees in place of a message's words. */
export const supportHiddenText = "Hidden in the demo";

/**
 * A deleted account's conversations (PRD 143, part B2): their contact's
 * name, and what's kept of every message's words (an event keeps its
 * wording without anyone's name).
 */
export const supportErasedName = "Deleted account";
export const supportErasedText = "Deleted with the account";
