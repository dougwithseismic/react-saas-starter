/*
 * Timed release (PRD 99, part B1). A module or lesson can open some days
 * after someone enrols, on a date, or some days after their cohort starts.
 * A lesson's own rule wins over its module's; free previews ignore both.
 * The server decides: an unopened lesson is sealed like a locked one, so
 * its content is in none of the HTML, the API or the server render.
 *
 * Kept free of courses.ts and paywalls.ts, which import this file.
 */
import { z } from "zod";

export const releaseLimits = { days: 365, cohortName: 80 } as const;

const days = z
  .number()
  .int("Use whole days")
  .min(0, `Use 0 to ${releaseLimits.days} days`)
  .max(releaseLimits.days, `Use 0 to ${releaseLimits.days} days`);

export const releaseRuleSchema = z.discriminatedUnion("after", [
  // N days after the person enrolled, to the minute.
  z.strictObject({ after: z.literal("enrolment"), days }),
  // N days after their cohort's start date. Without a cohort, it waits.
  z.strictObject({ after: z.literal("cohort"), days }),
  // On a date, for everyone.
  z.strictObject({
    after: z.literal("date"),
    at: z.string().datetime({ offset: true }),
  }),
]);
export type ReleaseRule = z.infer<typeof releaseRuleSchema>;
export const releaseKinds = ["enrolment", "cohort", "date"] as const;

/** A stored rule, checked; a bad or missing one is none (open). */
export function readReleaseRule(value: unknown): ReleaseRule | null {
  const parsed = releaseRuleSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * When a person's clock started in one course: when they enrolled (null
 * before they have; a release then counts from now), and their cohort's
 * start (null without one).
 */
export type CourseClock = {
  enrolledAt: string | null;
  cohortStartsAt: string | null;
};

const dayMs = 86_400_000;

/** The rule that times a lesson: its own, else its module's. */
export function lessonRelease(
  lesson: ReleaseRule | null | undefined,
  module: ReleaseRule | null | undefined,
) {
  return lesson ?? module ?? null;
}

/**
 * When a rule opens a lesson for someone, in milliseconds: 0 with no rule,
 * null while it waits for a cohort they don't have.
 */
export function releaseAt(
  rule: ReleaseRule | null | undefined,
  clock: CourseClock,
  now: number,
): number | null {
  if (!rule) return 0;
  if (rule.after === "date") return Date.parse(rule.at);
  if (rule.after === "enrolment")
    return (
      (clock.enrolledAt ? Date.parse(clock.enrolledAt) : now) +
      rule.days * dayMs
    );
  return clock.cohortStartsAt
    ? Date.parse(clock.cohortStartsAt) + rule.days * dayMs
    : null;
}

/** Whether a lesson's rule has opened it for someone yet. */
export function isReleased(
  rule: ReleaseRule | null | undefined,
  clock: CourseClock,
  now: number,
) {
  const at = releaseAt(rule, clock, now);
  return at !== null && at <= now;
}

/** When it opens, as an ISO date, or null while it waits for a cohort. */
export function opensOn(
  rule: ReleaseRule | null | undefined,
  clock: CourseClock,
  now: number,
): string | null {
  const at = releaseAt(rule, clock, now);
  return at === null ? null : new Date(at).toISOString();
}

const dayCount = (count: number) => `${count} ${count === 1 ? "day" : "days"}`;

/** "On 4 Dec 2026", in UTC, for the admin and emails. */
export function releaseDateWords(iso: string, timeZone = "UTC") {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone,
  }).format(new Date(iso));
}

/** How a rule reads in the outline: "3 days after enrolment". */
export function releaseWords(rule: ReleaseRule | null | undefined) {
  if (!rule) return "When they enrol";
  if (rule.after === "date") return `On ${releaseDateWords(rule.at)}`;
  if (rule.after === "enrolment")
    return rule.days === 0
      ? "When they enrol"
      : `${dayCount(rule.days)} after enrolment`;
  return rule.days === 0
    ? "When the cohort starts"
    : `${dayCount(rule.days)} after the cohort starts`;
}

/* Cohorts ------------------------------------------------------------------ */

/**
 * A cohort: a class that starts together on its own date. New enrolments
 * join the course's enrolling cohort, if it has one; an admin can move
 * anyone between them.
 */
export const cohortSchema = z.object({
  id: z.string(),
  name: z.string(),
  startsAt: z.string(),
  enrolling: z.boolean(),
  students: z.number().int().nonnegative(),
});
export type Cohort = z.infer<typeof cohortSchema>;

export const cohortInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name the cohort")
    .max(releaseLimits.cohortName),
  startsAt: z.string().datetime({ offset: true, message: "Pick a start date" }),
  // New enrolments join it; one cohort per course at a time.
  enrolling: z.boolean().default(false),
});
export type CohortInput = z.input<typeof cohortInputSchema>;
export const cohortUpdateSchema = z
  .object({
    name: cohortInputSchema.shape.name,
    startsAt: cohortInputSchema.shape.startsAt,
    enrolling: z.boolean(),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Nothing to change");
export type CohortUpdate = z.infer<typeof cohortUpdateSchema>;
