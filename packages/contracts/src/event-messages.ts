/*
 * Running an event, part C2 (PRD 147): messages to its attendees, and the
 * feedback the after-event email asks for.
 *
 * A message is an email designed on the email canvas, like a campaign,
 * that goes to the event's attendees (everyone with a valid ticket or a
 * place, or only some tiers, or only who was or wasn't let in) through the
 * newsletter's sending: its provider, its pause and its suppressions. Each
 * address gets it once, with a link that stops messages about that event.
 *
 * The after-event email asks "How was it?" from 1 to 5. Each score is a
 * link to `/feedback/<token>`, signed for that event and address, where
 * the score is kept and a comment can be added.
 */
import { z } from "zod";
import { emailTreeSchema } from "./email-builder.js";
import { newsletterLimits } from "./newsletter.js";

export const eventMessageLimits = {
  subject: newsletterLimits.subject,
  preheader: newsletterLimits.preheader,
  /** Messages an event can have, sent or not. */
  perEvent: 50,
  comment: 2000,
} as const;

/** A message's editor, full window. */
export const eventMessagePath = (eventId: string, messageId: string) =>
  `/admin/events/${encodeURIComponent(eventId)}/messages/${encodeURIComponent(messageId)}`;

/** The page a feedback link opens. */
export const eventFeedbackPath = (token: string, score?: number) =>
  `/feedback/${encodeURIComponent(token)}${score ? `?score=${score}` : ""}`;

/**
 * Who a message goes to: every attendee, or those with a ticket of these
 * tiers; and everyone, or only who was (or wasn't) let in.
 */
export const eventMessageAudienceSchema = z.object({
  /** Tier ids; none for everyone, registrations too. */
  tierIds: z.array(z.string().min(1).max(100)).max(50).default([]),
  /** Let in at the door, or not; null for both. */
  in: z.enum(["yes", "no"]).nullable().default(null),
});
export type EventMessageAudience = z.infer<typeof eventMessageAudienceSchema>;

export const eventMessageStatuses = ["draft", "sending", "sent"] as const;
export type EventMessageStatus = (typeof eventMessageStatuses)[number];

export const eventMessageSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  subject: z.string(),
  preheader: z.string(),
  design: emailTreeSchema,
  audience: eventMessageAudienceSchema,
  status: z.enum(eventMessageStatuses),
  /** Addresses it went (or is going) to; 0 for a draft. */
  recipients: z.number().int(),
  sent: z.number().int(),
  /** Not sent: a suppressed address, one that stopped these, or a refusal. */
  skipped: z.number().int(),
  failed: z.number().int(),
  sentAt: z.string().nullable(),
  /** Who sent it, by name. */
  sentBy: z.string().nullable(),
  updatedBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type EventMessage = z.infer<typeof eventMessageSchema>;

export const eventMessageListSchema = z.object({
  messages: z.array(eventMessageSchema.omit({ design: true })),
});
export type EventMessageList = z.infer<typeof eventMessageListSchema>;

/** A save from the canvas: what changed, on the copy it was made from. */
export const eventMessageUpdateSchema = z.object({
  subject: z.string().trim().max(eventMessageLimits.subject).optional(),
  preheader: z.string().trim().max(eventMessageLimits.preheader).optional(),
  design: emailTreeSchema.optional(),
  audience: eventMessageAudienceSchema.optional(),
  baseUpdatedAt: z.string(),
});
export type EventMessageUpdate = z.infer<typeof eventMessageUpdateSchema>;

/** Who a message would go to now. */
export const eventMessageReachSchema = z.object({
  /** Addresses it would go to. */
  people: z.number().int(),
  /** Left out: they stopped this event's messages, or their address bounced. */
  left: z.number().int(),
  /** The event's tiers, to choose from. */
  tiers: z.array(z.object({ id: z.string(), name: z.string() })),
});
export type EventMessageReach = z.infer<typeof eventMessageReachSchema>;

export const eventMessageSendSchema = z.object({ baseUpdatedAt: z.string() });

/** A message's preview, drawn as it sends. */
export const eventMessagePreviewSchema = z.object({
  subject: z.string().trim().max(eventMessageLimits.subject).default(""),
  preheader: z.string().trim().max(eventMessageLimits.preheader).default(""),
  design: emailTreeSchema,
});

/** The "stop these" link's token. */
export const eventMessageStopSchema = z.object({
  token: z.string().min(16).max(600),
});
export const eventMessageStopResultSchema = z.object({
  email: z.string(),
  event: z.string(),
});

/* Feedback --------------------------------------------------------------- */

export const eventFeedbackScores = [1, 2, 3, 4, 5] as const;
export const eventFeedbackScoreLabels: Record<number, string> = {
  1: "Poor",
  2: "Not great",
  3: "OK",
  4: "Good",
  5: "Great",
};

/** What a feedback link opens: the event, and what they said, if anything. */
export const eventFeedbackLinkSchema = z.object({
  event: z.object({
    title: z.string(),
    /** "Thursday 14 January, 8:00 to 9:30 (London time)". */
    when: z.string(),
    /** Its page; null for one without a public page. */
    href: z.string().nullable(),
  }),
  score: z.number().int().min(1).max(5).nullable(),
  comment: z.string(),
});
export type EventFeedbackLink = z.infer<typeof eventFeedbackLinkSchema>;

export const eventFeedbackInputSchema = z.object({
  score: z.number().int().min(1).max(5),
  comment: z.string().trim().max(eventMessageLimits.comment).optional(),
});
export type EventFeedbackInput = z.infer<typeof eventFeedbackInputSchema>;

/** What attendees said about an event, for the People tab. */
export const eventFeedbackSummarySchema = z.object({
  count: z.number().int(),
  /** The mean score to one decimal; null with none. */
  average: z.number().nullable(),
  /** How many gave each score, 1 to 5. */
  scores: z.array(z.number().int()).length(5),
  /** The newest first. */
  answers: z.array(
    z.object({
      name: z.string(),
      score: z.number().int(),
      comment: z.string(),
      at: z.string(),
    }),
  ),
});
export type EventFeedbackSummary = z.infer<typeof eventFeedbackSummarySchema>;
