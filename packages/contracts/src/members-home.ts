/*
 * Members' home (PRD 101, part A): what a signed-in member's own page
 * shows, read in one answer (`GET /api/members/home`). Each section is
 * empty when there's nothing in it, and the page leaves it out. The
 * system page, its address and the landing choice are in members-site.ts.
 */
import { z } from "zod";
import { subscriberStatusSchema } from "./audience.js";
import {
  paidPlanIdSchema,
  planIdSchema,
  prepaidTermSchema,
} from "./billing.js";
import { courseCardSchema, courseImageSchema } from "./courses.js";
import { membersHomeSiteSchema } from "./members-site.js";
import { accountOrderRowSchema } from "./store-orders.js";

/** A course they've started, or one their plan opens that they haven't. */
export const memberCourseSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  summary: z.string(),
  cover: courseImageSchema.nullable(),
  path: z.string(),
  lessons: z.number().int().nonnegative(),
  done: z.number().int().nonnegative(),
  completedAt: z.string().nullable(),
  // The lesson to pick up, and where in its video.
  resume: z
    .object({
      path: z.string(),
      title: z.string(),
      seconds: z.number().int().nonnegative(),
    })
    .nullable(),
});
export type MemberCourse = z.infer<typeof memberCourseSchema>;

/** The lesson they were last in, of the course they were last in. */
export const membersContinueSchema = z.object({
  course: z.object({
    id: z.string(),
    title: z.string(),
    path: z.string(),
    cover: courseImageSchema.nullable(),
  }),
  lesson: z.object({
    id: z.string(),
    title: z.string(),
    path: z.string(),
    // Its place in the course, from 1.
    number: z.number().int().positive(),
    minutes: z.number().int().nullable(),
  }),
  // Where its video was left, in whole seconds.
  seconds: z.number().int().nonnegative(),
  lessons: z.number().int().nonnegative(),
  done: z.number().int().nonnegative(),
});
export type MembersContinue = z.infer<typeof membersContinueSchema>;

/**
 * A file they can download: a digital product they bought, by a signed
 * link that expires, or a download they asked for by email, by its address.
 */
export const memberDownloadSchema = z.object({
  title: z.string(),
  url: z.string(),
  expiresAt: z.string().nullable(),
  from: z.enum(["order", "signup"]),
  orderNumber: z.number().int().nullable(),
});
export type MemberDownload = z.infer<typeof memberDownloadSchema>;

/**
 * Their plan, read from billing: Stripe's webhook is its only writer. The
 * workspace is the one their membership is billed to.
 */
export const memberMembershipSchema = z.object({
  organization: z.object({ id: z.string(), name: z.string() }),
  // An owner or admin of the workspace: only they change or cancel it.
  canManage: z.boolean(),
  plan: planIdSchema,
  status: z.string().nullable(),
  // The next renewal, while it renews.
  renewsAt: z.string().nullable(),
  // When it ends, once it's cancelled.
  endsAt: z.string().nullable(),
  trialEndsAt: z.string().nullable(),
  paymentFailed: z.boolean(),
  // The courses the plan opens, by title.
  includes: z.array(z.string()),
  // Billing's portal is open to them (Manage billing).
  manage: z.boolean(),
  // A subscription they can cancel in the portal.
  cancel: z.boolean(),
  // Plans they can buy now (no subscription open), else none.
  upgrades: z.array(paidPlanIdSchema),
  // A prepaid term from a store bundle (PRD 93, part D2): its plan and end.
  prepaid: prepaidTermSchema.nullable().optional(),
});
export type MemberMembership = z.infer<typeof memberMembershipSchema>;

/**
 * Their newsletter subscription, by their account's address. Only a
 * verified address reads or changes it.
 */
export const memberEmailSchema = z.object({
  address: z.string(),
  verified: z.boolean(),
  // Null: the address isn't on the list.
  status: subscriberStatusSchema.nullable(),
  // Null: every topic.
  topics: z.array(z.string()).nullable(),
  available: z.array(
    z.object({ id: z.string(), slug: z.string(), name: z.string() }),
  ),
});
export type MemberEmail = z.infer<typeof memberEmailSchema>;

/** A product for the empty state. Prices in the currency's smallest unit. */
export const memberOfferProductSchema = z.object({
  id: z.string(),
  title: z.string(),
  path: z.string(),
  image: z.string().nullable(),
  price: z.number().int().nullable(),
  currency: z.string(),
});

export const membersHomeSchema = z.object({
  // Members' home's address.
  path: z.string(),
  member: z.object({ name: z.string(), email: z.string() }),
  continue: membersContinueSchema.nullable(),
  // Started, most recent first.
  courses: z.array(memberCourseSchema),
  // Open to them by their plan, not started.
  included: z.array(memberCourseSchema),
  downloads: z.array(memberDownloadSchema),
  membership: memberMembershipSchema.nullable(),
  orders: z.array(accountOrderRowSchema),
  email: memberEmailSchema,
  // What the site offers, for a member with nothing yet; empty otherwise.
  offers: z.object({
    courses: z.array(courseCardSchema),
    products: z.array(memberOfferProductSchema),
    newsletter: z.boolean(),
  }),
});
export type MembersHome = z.infer<typeof membersHomeSchema>;

/** Whether a member has nothing in any section yet. */
export function membersHomeEmpty(home: MembersHome) {
  return (
    !home.continue &&
    !home.courses.length &&
    !home.included.length &&
    !home.downloads.length &&
    !home.membership &&
    !home.orders.length &&
    (home.email.status === null || home.email.status === "unsubscribed")
  );
}

/** Their newsletter topics: null is every topic. */
export const memberTopicsInputSchema = z.strictObject({
  topics: z.array(z.string().min(1).max(200)).max(50).nullable(),
});

/**
 * Signs their account's address up to the newsletter: the consent line
 * they saw next to the button, stored as proof, as any signup's is, and how
 * long the button was on screen (the signup forms' bot check).
 */
export const memberSubscribeInputSchema = z.strictObject({
  consent: z
    .string()
    .trim()
    .min(1, "Agree to receive email to subscribe")
    .max(500),
  elapsedMs: z.number().int().min(0).max(86_400_000).optional(),
});

/** Members' home's settings, as Site settings shows them. */
export const membersHomeSettingsAnswerSchema = membersHomeSiteSchema.extend({
  updatedAt: z.string().nullable(),
});
