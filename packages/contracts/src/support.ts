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
 *   `GET /api/support/link/:token` (from a reply email).
 * - Team (admins; the demo reads): `GET /api/admin/support/conversations`,
 *   `GET|PATCH /api/admin/support/conversations/:id`,
 *   `POST /api/admin/support/conversations/:id/messages`,
 *   `POST /api/admin/support/conversations/:id/read`,
 *   `PUT|DELETE /api/admin/support/contacts/:id/block`,
 *   `GET|PUT /api/admin/support/settings`.
 */
import { z } from "zod";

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
} as const;

/** The visitor's cookie: their contact's id, signed. */
export const supportVisitorCookie = "support_vid";
/** A link with `?support=open` in its query opens the bubble on arrival. */
export const supportOpenParam = "support";
export const supportOpenValue = "open";

export const supportStatuses = ["open", "waiting", "resolved"] as const;
export const supportStatusSchema = z.enum(supportStatuses);
export type SupportStatus = z.infer<typeof supportStatusSchema>;
export const supportStatusLabels: Record<SupportStatus, string> = {
  open: "Open",
  waiting: "Waiting on customer",
  resolved: "Resolved",
};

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
  createdAt: z.string(),
  /** Written by the owner's agent, under its name (PRD 142). */
  byAgent: z.boolean().optional(),
});
export type SupportMessage = z.infer<typeof supportMessageSchema>;

/** A conversation as its customer sees it: no notes. */
export const supportThreadSchema = z.object({
  id: z.string(),
  status: supportStatusSchema,
  messages: z.array(supportMessageSchema),
  /** The team's messages after the customer last read. */
  unread: z.number().int(),
  createdAt: z.string(),
  /** The agent is answering, so the chat offers a person (PRD 142). */
  agentAnswering: z.boolean().optional(),
});
export type SupportThread = z.infer<typeof supportThreadSchema>;

/** Where the bubble shows. Part B adds the greeting and office hours. */
export const supportWidgetSchema = z.object({
  siteChat: z.boolean(),
  appChat: z.boolean(),
});
export type SupportWidget = z.infer<typeof supportWidgetSchema>;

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

export const supportSendSchema = z
  .object({
    body: z.string().trim().min(1).max(supportLimits.body),
    surface: supportSurfaceSchema,
    /** The page they're on, path only. */
    path: z.string().max(500).optional(),
    /** A field people never see: filled in, it's a bot. */
    website: z.string().max(200).optional(),
  })
  .strict();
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
  lastMessageAt: z.string(),
  createdAt: z.string(),
});
export type SupportListItem = z.infer<typeof supportListItemSchema>;

export const supportInboxFilters = [
  "open",
  "waiting",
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
});
export type SupportConversation = z.infer<typeof supportConversationSchema>;

export const supportReplySchema = z
  .object({
    body: z.string().trim().min(1).max(supportLimits.body),
    /** A reply goes to the customer; a note stays with the team. */
    kind: z.enum(["team", "note"]),
    /** Resolve it as this reply goes. */
    resolve: z.boolean().optional(),
  })
  .strict();
export type SupportReply = z.infer<typeof supportReplySchema>;

export const supportUpdateSchema = z
  .object({
    status: supportStatusSchema.optional(),
    /** A teammate's id, or null for nobody. */
    assigneeId: z.string().max(100).nullable().optional(),
  })
  .strict()
  .refine(
    (value) => value.status !== undefined || value.assigneeId !== undefined,
    {
      message: "Change the status or who it's assigned to",
    },
  );
export type SupportUpdate = z.infer<typeof supportUpdateSchema>;

export const supportSettingsSchema = supportWidgetSchema;
export type SupportSettings = z.infer<typeof supportSettingsSchema>;
export const supportSettingsInputSchema = supportWidgetSchema.strict();

/** What the read-only demo sees in place of a message's words. */
export const supportHiddenText = "Hidden in the demo";
