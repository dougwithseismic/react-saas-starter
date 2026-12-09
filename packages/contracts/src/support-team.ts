/*
 * Running support well (PRD 143, part A): what the team shares to answer
 * fast and the same way twice. Saved replies, who gets new conversations,
 * and the customer's "How did we do?". Snooze and the rating's shapes on a
 * conversation are in support.ts beside the rest of it.
 *
 * Routes:
 * - Team (admins; the demo reads): `GET|POST /api/admin/support/replies`,
 *   `PATCH|DELETE /api/admin/support/replies/:id`,
 *   `GET|PUT /api/admin/support/team`.
 * - Customer: `POST /api/support/rating`.
 */
import { z } from "zod";
import {
  supportLimits,
  supportRatingScoreSchema,
  supportTeammateSchema,
} from "./support.js";

export const supportTeamLimits = {
  /** A saved reply's title's characters. */
  savedTitle: 80,
  /** Saved replies the team may keep. */
  savedReplies: 300,
  /** A customer waiting this long in office hours emails the team (minutes). */
  unansweredMinutes: 10,
  /** The furthest a snooze may go (days). */
  snoozeDays: 90,
  /** A rating's comment's characters. */
  ratingComment: 1000,
  /**
   * "Email me this chat" a customer may ask for in an hour (part B1), and
   * one address may be sent.
   */
  transcriptsPerHour: 3,
  /** And one IP address may ask for, whoever's signed in. */
  transcriptsPerIpPerHour: 10,
  /** The messages a transcript holds: the newest, when there are more. */
  transcriptMessages: 500,
  /** Reports and their CSV, together, for one person on one IP address. */
  reportsPerMinute: 20,
} as const;

// ---- Saved replies ----

/** Filled with the customer's first name when a saved reply goes in. */
export const supportFirstNameToken = "{first_name}";

/** A saved reply's words for one customer: "there" when we don't know them. */
export function fillSavedReply(body: string, name: string | null | undefined) {
  const first = supportFirstName(name);
  // A function, so a `$` in their name is kept as it is.
  return body.replaceAll(supportFirstNameToken, () => first ?? "there");
}

/** The first word of someone's name, or null when there's none. */
export const supportFirstName = (name: string | null | undefined) =>
  name?.trim().split(/\s+/)[0] || null;

export const supportSavedReplySchema = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  /** Who last changed it (the demo: masked). */
  updatedBy: supportTeammateSchema.nullable(),
  updatedAt: z.string(),
});
export type SupportSavedReply = z.infer<typeof supportSavedReplySchema>;

export const supportSavedRepliesSchema = z.object({
  replies: z.array(supportSavedReplySchema),
});
export type SupportSavedReplies = z.infer<typeof supportSavedRepliesSchema>;

export const supportSavedReplyInputSchema = z
  .object({
    title: z.string().trim().min(1).max(supportTeamLimits.savedTitle),
    body: z.string().trim().min(1).max(supportLimits.body),
  })
  .strict();
export type SupportSavedReplyInput = z.infer<
  typeof supportSavedReplyInputSchema
>;
export const supportSavedReplyPatchSchema = supportSavedReplyInputSchema
  .partial()
  .strict()
  .refine((value) => value.title !== undefined || value.body !== undefined, {
    message: "Change the title or the words",
  });
export type SupportSavedReplyPatch = z.infer<
  typeof supportSavedReplyPatchSchema
>;

/**
 * Saved replies whose title holds what's typed after `/`, best first:
 * titles that start with it, then the rest, each by title.
 */
export function matchSavedReplies<T extends { title: string }>(
  replies: readonly T[],
  typed: string,
): T[] {
  const query = typed.trim().toLowerCase();
  const byTitle = (a: T, b: T) => a.title.localeCompare(b.title);
  if (!query) return [...replies].sort(byTitle);
  const starts: T[] = [];
  const holds: T[] = [];
  for (const reply of replies) {
    const title = reply.title.toLowerCase();
    if (title.startsWith(query)) starts.push(reply);
    else if (title.includes(query)) holds.push(reply);
  }
  return [...starts.sort(byTitle), ...holds.sort(byTitle)];
}

// ---- Who gets new conversations ----

export const supportAssignments = ["none", "round_robin"] as const;
export const supportAssignmentSchema = z.enum(supportAssignments);
export type SupportAssignment = z.infer<typeof supportAssignmentSchema>;
export const supportAssignmentLabels: Record<SupportAssignment, string> = {
  none: "Nobody",
  round_robin: "Round robin",
};

export const supportTeamMemberSchema = supportTeammateSchema.extend({
  /** Round robin gives them new conversations. */
  available: z.boolean(),
  /** When round robin last gave them one. */
  lastAssignedAt: z.string().nullable(),
});
export type SupportTeamMember = z.infer<typeof supportTeamMemberSchema>;

/** `GET /api/admin/support/team`: how new conversations are shared out. */
export const supportTeamSchema = z.object({
  assignment: supportAssignmentSchema,
  /** Every admin, by name. */
  members: z.array(supportTeamMemberSchema),
});
export type SupportTeam = z.infer<typeof supportTeamSchema>;

/** A save changes only what it sends. */
export const supportTeamInputSchema = z
  .object({
    assignment: supportAssignmentSchema.optional(),
    members: z
      .array(
        z.object({ id: z.string().min(1).max(100), available: z.boolean() }),
      )
      .max(200)
      .optional(),
  })
  .strict()
  .refine(
    (value) => value.assignment !== undefined || value.members !== undefined,
    { message: "Change how they're shared or who's available" },
  );
export type SupportTeamInput = z.infer<typeof supportTeamInputSchema>;

// ---- "How did we do?" ----

/**
 * A reply email's rating link carries `?rate=<score>`, picked in the panel,
 * and `?rateFor=<conversation id>`, so the pick is dropped when the panel
 * opens on another conversation.
 */
export const supportRateParam = "rate";
export const supportRateForParam = "rateFor";

export const supportRatingInputSchema = z
  .object({
    conversationId: z.uuid(),
    score: supportRatingScoreSchema,
    comment: z.string().trim().max(supportTeamLimits.ratingComment).optional(),
  })
  .strict();
export type SupportRatingInput = z.infer<typeof supportRatingInputSchema>;

// ---- The transcript (part B1) ----

/**
 * "Email me this chat": a conversation of theirs, to their account's
 * address, once it's confirmed. Never a visitor's: what they typed isn't
 * checked.
 */
export const supportTranscriptInputSchema = z
  .object({ conversationId: z.uuid() })
  .strict();
export type SupportTranscriptInput = z.infer<
  typeof supportTranscriptInputSchema
>;
/** Where it went. */
export const supportTranscriptSchema = z.object({ email: z.string() });
export type SupportTranscript = z.infer<typeof supportTranscriptSchema>;
export const supportTranscriptLimitMessage =
  "You've had this chat by email 3 times in the last hour. Try again later.";
/** Said to a visitor: only a signed-in customer's chats are emailed. */
export const supportTranscriptSignIn = "Sign in to have a chat emailed to you.";
/** Said when their account's address isn't confirmed yet. */
export const supportTranscriptConfirm =
  "Confirm your email address first: use the link we sent when you signed up.";
