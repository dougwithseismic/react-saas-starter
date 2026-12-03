/*
 * Comments on course lessons and newsletter posts (PRD 101, part B): one
 * level of replies, a "helpful" heart, pins, held comments, reports and
 * Admin → Comments. Bodies are Markdown in the comment dialect (bold,
 * italic, links, code and lists; no headings or images), checked by the
 * community's rules. Reports use the community's reasons, and a mute is
 * the community's own (everywhere), so one place says who can't write.
 */
import { z } from "zod";
import {
  communityBodyProblem,
  communityReportInputSchema,
  communityReportReasons,
} from "./community.js";

export const memberCommentLimits = {
  /** The most Markdown a comment holds. */
  body: 4000,
  /** Minutes its author can edit it for; any edit marks it edited. */
  editMinutes: 15,
  /** Comments one page of a lesson or post shows, oldest first. */
  page: 200,
  /** Rows Admin → Comments reads at once. */
  admin: 50,
  blockedWords: 200,
  blockedWord: 60,
  linkHoldDays: 365,
  rateCount: 100,
  rateMinutes: 24 * 60,
  muteReason: 300,
} as const;

/** Where a comment is: a course lesson or a newsletter post, by id. */
export const commentTargetKinds = ["lesson", "post"] as const;
export type CommentTargetKind = (typeof commentTargetKinds)[number];

/**
 * Why a comment waits for approval: the member's first comment, a blocked
 * word in it, or a link from an account younger than the setting.
 */
export const commentHoldReasons = ["first", "words", "link"] as const;
export type CommentHoldReason = (typeof commentHoldReasons)[number];
export const commentHoldLabels: Record<CommentHoldReason, string> = {
  first: "Their first comment",
  words: "A blocked word",
  link: "A link from a new account",
};

/** Why a body can't be posted as a comment, or null. */
export function commentBodyProblem(markdown: string): string | null {
  if (!markdown.trim()) return "Write something first.";
  if (markdown.length > memberCommentLimits.body)
    return `Keep it under ${memberCommentLimits.body.toLocaleString("en")} characters.`;
  return communityBodyProblem(markdown, { comment: true });
}

const bodySchema = z
  .string()
  .max(memberCommentLimits.body)
  .superRefine((body, ctx) => {
    const problem = commentBodyProblem(body);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

export const commentInputSchema = z.strictObject({
  body: bodySchema,
  /** A top-level comment's id, for a reply; replies are one level deep. */
  parentId: z.string().min(1).max(100).nullable().default(null),
  /**
   * Left empty by people: a field hidden from them that form-filling bots
   * fill in. A comment with it set is dropped without saying so.
   */
  website: z.string().max(500).optional(),
});
export type CommentInput = z.input<typeof commentInputSchema>;

export const commentEditSchema = z.strictObject({ body: bodySchema });

export const commentReportInputSchema = communityReportInputSchema;

/** The mark on a comment by the lesson's teacher or the post's author. */
export const commentMarks = ["teacher", "author"] as const;
export type CommentMark = (typeof commentMarks)[number];

export const commentAuthorSchema = z.object({
  id: z.string(),
  /** Their profile's display name (PRD 101, part A2), or the account's. */
  name: z.string(),
  image: z.string().nullable(),
  /** Their profile's page when it's public, else null. */
  path: z.string().nullable(),
  mark: z.enum(commentMarks).nullable(),
});

export const commentSchema = z.object({
  id: z.string(),
  parentId: z.string().nullable(),
  author: commentAuthorSchema,
  /** Empty once deleted: a deleted comment with replies keeps its place. */
  body: z.string(),
  createdAt: z.string(),
  /** Its author changed it after posting (only possible in the edit window). */
  edited: z.boolean(),
  /** Until when its author can still edit it, for its author only. */
  editableUntil: z.string().nullable(),
  pinned: z.boolean(),
  /** Waiting for approval: shown to its author (and admins) only. */
  held: z.boolean(),
  /** Hidden by an admin: shown to admins only. */
  hidden: z.boolean(),
  deleted: z.boolean(),
  hearts: z.number().int().nonnegative(),
  hearted: z.boolean(),
  mine: z.boolean(),
});
export type Comment = z.infer<typeof commentSchema>;

export const commentThreadItemSchema = commentSchema.extend({
  replies: z.array(commentSchema),
});
export type CommentThreadItem = z.infer<typeof commentThreadItemSchema>;

/** A lesson's or post's comments, as this person may read and write them. */
export const commentsSchema = z.object({
  kind: z.enum(commentTargetKinds),
  id: z.string(),
  /** Comments are on here (the site's switch and this course's or post's). */
  open: z.boolean(),
  /** Published comments and replies others can read. */
  count: z.number().int().nonnegative(),
  comments: z.array(commentThreadItemSchema),
  /** More top-level comments than one page holds. */
  more: z.boolean(),
  viewer: z.object({
    signedIn: z.boolean(),
    /** They can write here now. */
    canWrite: z.boolean(),
    /** Why not, in words for them; null when they can. */
    why: z.string().nullable(),
    /** An admin: hidden and held comments show, with their actions. */
    admin: z.boolean(),
  }),
});
export type Comments = z.infer<typeof commentsSchema>;

export const commentMadeSchema = z.object({
  id: z.string(),
  /** It waits for approval, and why in words for its author. */
  held: z.boolean(),
});
export type CommentMade = z.infer<typeof commentMadeSchema>;

export const commentHeartSchema = z.object({
  hearts: z.number().int().nonnegative(),
  hearted: z.boolean(),
});

/* Admin → Comments ------------------------------------------------------- */

export const commentStates = [
  "held",
  "published",
  "hidden",
  "deleted",
] as const;

export const adminCommentsViews = ["queue", "all"] as const;
/** The states Admin → Comments filters by: reported is an open report. */
export const adminCommentStates = [...commentStates, "reported"] as const;

export const adminCommentsQuerySchema = z.object({
  /** The queue (held and reported) or every comment. */
  view: z.enum(adminCommentsViews).default("queue"),
  state: z.enum(adminCommentStates).optional(),
  kind: z.enum(commentTargetKinds).optional(),
  /** One lesson's or post's (with `kind`). */
  target: z.string().min(1).max(100).optional(),
  /** Words in the comment or its author's name or email. */
  q: z.string().trim().max(100).optional(),
  /** The `next` of the page before. */
  cursor: z.string().max(200).optional(),
});
export type AdminCommentsQuery = z.input<typeof adminCommentsQuerySchema>;

export const adminCommentSchema = z.object({
  id: z.string(),
  parentId: z.string().nullable(),
  target: z.object({
    kind: z.enum(commentTargetKinds),
    id: z.string(),
    title: z.string(),
    /** The lesson's or post's address, where the comment shows. */
    href: z.string(),
  }),
  author: z.object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    /** Muted until (null for good), when they're muted now. */
    muted: z.object({ until: z.string().nullable() }).nullable(),
  }),
  body: z.string(),
  state: z.enum(commentStates),
  heldWhy: z.enum(commentHoldReasons).nullable(),
  pinned: z.boolean(),
  /** Open reports: how many, their reasons and notes (never who reported). */
  reports: z
    .object({
      count: z.number().int().positive(),
      reasons: z.array(z.enum(communityReportReasons)),
      notes: z.array(z.string()),
    })
    .nullable(),
  createdAt: z.string(),
});
export type AdminComment = z.infer<typeof adminCommentSchema>;

export const adminCommentsSchema = z.object({
  items: z.array(adminCommentSchema),
  next: z.string().nullable(),
  /** What waits: held comments, and comments with open reports. */
  waiting: z.object({
    held: z.number().int().nonnegative(),
    reported: z.number().int().nonnegative(),
  }),
});
export type AdminComments = z.infer<typeof adminCommentsSchema>;

/**
 * What an admin does to a comment: approve a held one, hide it from
 * everyone else or show it again, delete it, leave it up and close its
 * reports (dismiss), or pin it to the top.
 */
export const commentActions = [
  "approve",
  "hide",
  "unhide",
  "delete",
  "dismiss",
  "pin",
  "unpin",
] as const;
export type CommentAction = (typeof commentActions)[number];

/** A mute from Admin → Comments: a day, a week, or for good (null). */
export const commentMuteDays = [1, 7] as const;
export const commentMuteInputSchema = z.strictObject({
  days: z
    .number()
    .int()
    .refine(
      (value) => (commentMuteDays as readonly number[]).includes(value),
      "A day or a week",
    )
    .nullable(),
  reason: z.string().trim().max(memberCommentLimits.muteReason).default(""),
});

/* Settings --------------------------------------------------------------- */

/** Who comments on newsletter posts: anyone signed in, or a paid plan. */
export const commentPostAudiences = ["members", "paid"] as const;

export const commentSettingsSchema = z.object({
  /** Comments anywhere; each course and post has its own switch too. */
  enabled: z.boolean(),
  posts: z.enum(commentPostAudiences),
  holdFirst: z.boolean(),
  blockedWords: z
    .array(z.string().trim().min(1).max(memberCommentLimits.blockedWord))
    .max(memberCommentLimits.blockedWords),
  /** A link from an account younger than this many days waits; 0: never. */
  linkHoldDays: z.number().int().min(0).max(memberCommentLimits.linkHoldDays),
  rateCount: z.number().int().min(1).max(memberCommentLimits.rateCount),
  rateMinutes: z.number().int().min(1).max(memberCommentLimits.rateMinutes),
});
export type CommentSettings = z.infer<typeof commentSettingsSchema>;
export const defaultCommentSettings: CommentSettings = {
  enabled: true,
  posts: "members",
  holdFirst: true,
  blockedWords: [],
  linkHoldDays: 7,
  rateCount: 5,
  rateMinutes: 10,
};
export const commentSettingsInputSchema = commentSettingsSchema
  .partial()
  .strict();

/* Email ------------------------------------------------------------------ */

/**
 * A member's comment emails, in members' home: replies to their comments
 * (the community's reply setting, shared), and comments on the lessons and
 * posts they teach or wrote.
 */
export const commentEmailSettingsSchema = z.object({
  replyEmails: z.boolean(),
  commentEmails: z.boolean(),
  /** They teach a course or wrote a post: the second setting applies. */
  writes: z.boolean(),
  /** The site sends email at all (a provider is set up). */
  sending: z.boolean(),
  readOnly: z.boolean(),
});
export type CommentEmailSettings = z.infer<typeof commentEmailSettingsSchema>;
export const commentEmailSettingsInputSchema = z.strictObject({
  replyEmails: z.boolean().optional(),
  commentEmails: z.boolean().optional(),
});

/* Agents ----------------------------------------------------------------- */

export const commentFeedbackInputSchema = z
  .strictObject({
    kind: z.enum(commentTargetKinds).describe("lesson or post"),
    id: z
      .string()
      .min(1)
      .max(100)
      .describe("The lesson's or post's id, from list_comments (target.id)"),
    days: z
      .number()
      .int()
      .min(1)
      .max(365)
      .default(90)
      .describe("How far back to read, in days"),
  })
  .describe("One lesson's or post's comments");
