/*
 * What proves a course works (PRD 99, part B2): a certificate for each
 * student who finishes it, and the completion funnel with the revenue the
 * course brought, on its Analytics tab and for the agent.
 *
 * A certificate's id is its public link (`/certificates/<id>`): 128 random
 * bits, so one can't be guessed or walked to another. The public view says
 * only what the certificate says, never an email or an account's id.
 *
 * Kept free of courses.ts, which imports this file.
 */
import { z } from "zod";
import { analyticsWindowSchema } from "./analytics.js";

/* Certificates ----------------------------------------------------------- */

export const certificatesPath = "/certificates";
export const certificatePath = (id: string) => `${certificatesPath}/${id}`;
/** The PDF and the image, for downloading and share cards. */
export const certificatePdfPath = (id: string) => `/api/certificates/${id}/pdf`;
export const certificateImagePath = (id: string) =>
  `/api/certificates/${id}/image`;

/** 16 random bytes in base64url: 22 characters. */
export const certificateIdPattern = /^[A-Za-z0-9_-]{22}$/;
export const certificateIdSchema = z
  .string()
  .regex(certificateIdPattern, "That isn't a certificate's link");

export const certificateLimits = { name: 120 } as const;

/**
 * Asking for the certificate of a course they've finished. The name on it
 * is their account's unless they give another (their full name, say); asking
 * again with a name changes it on the same certificate and link.
 */
export const certificateIssueInputSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, "Enter the name to put on it")
    .max(certificateLimits.name)
    .optional(),
});
export type CertificateIssueInput = z.infer<typeof certificateIssueInputSchema>;

/** A learner's own certificate, in their progress and the issue's answer. */
export const ownCertificateSchema = z.object({
  id: z.string(),
  name: z.string(),
  issuedAt: z.string(),
});
export type OwnCertificate = z.infer<typeof ownCertificateSchema>;

/**
 * A certificate as anyone with its link sees it: what it says, as it was
 * issued, and the site that issued it. Nothing else about the student.
 */
export const publicCertificateSchema = z.object({
  id: z.string(),
  name: z.string(),
  course: z.object({
    title: z.string(),
    // Its page, while the course is on the site; null once it isn't.
    path: z.string().nullable(),
  }),
  teachers: z.array(z.string()),
  lessons: z.number().int().nonnegative(),
  minutes: z.number().int().nonnegative(),
  completedAt: z.string(),
  issuedAt: z.string(),
  site: z.object({ name: z.string(), url: z.string() }),
});
export type PublicCertificate = z.infer<typeof publicCertificateSchema>;

/** "12 March 2026", the way a certificate gives a date (in UTC). */
export function certificateDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** The sentence a certificate's page and PDF describe it with. */
export function certificateSentence(certificate: PublicCertificate) {
  return `${certificate.name} completed ${certificate.course.title} on ${certificateDate(certificate.completedAt)}.`;
}

/* The completion funnel -------------------------------------------------- */

/** The funnel's window: 7, 30 or 90 days, or left out for all time. */
export const courseFunnelQuerySchema = z.object({
  days: analyticsWindowSchema.optional(),
});
export type CourseFunnelQuery = z.infer<typeof courseFunnelQuerySchema>;

export const funnelStepKinds = [
  "enrolled",
  "started",
  "lesson",
  "completed",
] as const;

/**
 * One step: how many of the people who enrolled in the window got this
 * far. A lesson counts the first time each of them completed it.
 */
export const courseFunnelStepSchema = z.object({
  kind: z.enum(funnelStepKinds),
  // The lesson's, for a lesson step.
  lessonId: z.string().nullable(),
  label: z.string(),
  people: z.number().int().nonnegative(),
  // Of everyone enrolled (0 to 1).
  share: z.number(),
  // Fewer than the step before; 0 when as many or more.
  dropped: z.number().int().nonnegative(),
});
export type CourseFunnelStep = z.infer<typeof courseFunnelStepSchema>;

/** What the course brought in, from what the product records. */
export const courseRevenueSchema = z.object({
  // Subscriptions started from the course's own offer (its page or a
  // lesson's), as the paywall's checkout records them: trials too.
  subscriptions: z.number().int().nonnegative(),
  trials: z.number().int().nonnegative(),
  // The new monthly revenue those subscriptions brought, by currency, in
  // the currency's smallest unit. A trial adds none until it's paid.
  mrr: z.array(z.object({ currency: z.string(), amount: z.number().int() })),
  // Of the people enrolled in the window, how they got in: a plan or
  // feature that includes the course, free, the email list, or an admin.
  students: z.object({
    plan: z.number().int().nonnegative(),
    free: z.number().int().nonnegative(),
    email: z.number().int().nonnegative(),
    admin: z.number().int().nonnegative(),
    // Bought (PRD 99, part C): none until a course can be sold.
    purchase: z.number().int().nonnegative(),
  }),
});
export type CourseRevenue = z.infer<typeof courseRevenueSchema>;

export const courseFunnelSchema = z.object({
  courseId: z.string(),
  // The window's days, or null for all time.
  days: z.number().int().nullable(),
  // The start of the window's first UTC day; null for all time.
  since: z.string().nullable(),
  steps: z.array(courseFunnelStepSchema),
  // The lesson most people stop at: the biggest drop from the step
  // before (the earliest on a tie). Null while no lesson loses anyone.
  dropOff: z
    .object({
      lessonId: z.string(),
      label: z.string(),
      dropped: z.number().int().nonnegative(),
      // Of the people who reached the step before it (0 to 1).
      share: z.number(),
    })
    .nullable(),
  // Of the people enrolled, the share who finished (0 to 1).
  completion: z.number(),
  // Certificates issued to the people enrolled in the window.
  certificates: z.number().int().nonnegative(),
  revenue: courseRevenueSchema,
});
export type CourseFunnel = z.infer<typeof courseFunnelSchema>;

/** The biggest lesson drop in a funnel's steps, or null. */
export function funnelDropOff(
  steps: readonly CourseFunnelStep[],
): CourseFunnel["dropOff"] {
  let worst: CourseFunnel["dropOff"] = null;
  steps.forEach((step, index) => {
    if (step.kind !== "lesson" || !step.lessonId || step.dropped === 0) return;
    if (worst && step.dropped <= worst.dropped) return;
    const before = steps[index - 1]?.people ?? 0;
    worst = {
      lessonId: step.lessonId,
      label: step.label,
      dropped: step.dropped,
      share: before ? step.dropped / before : 0,
    };
  });
  return worst;
}
