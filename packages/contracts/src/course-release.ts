/*
 * Timed release (PRD 99, part B1). A module or lesson can open some days
 * after someone enrols, on a date, or some days after their cohort starts.
 * A lesson's own rule wins over its module's; free previews ignore both,
 * and a lesson someone has completed never locks again. The server
 * decides: an unopened lesson is sealed like a locked one, so its content
 * is in none of the HTML, the API or the server render.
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
  // N days after the person enrolled: 0 is straight away, otherwise the
  // start of that calendar day in the site's time zone.
  z.strictObject({ after: z.literal("enrolment"), days }),
  // N days after their cohort's start date (0 is its start). Without a
  // cohort, it counts from when they enrolled, so nobody is locked out.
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
 * before they have; a release then counts from now), their cohort's start
 * (null without one), and the lessons they've completed, which never lock
 * again whatever a timer does next.
 */
export type CourseClock = {
  enrolledAt: string | null;
  cohortStartsAt: string | null;
  done?: readonly string[];
};

/* Calendar days in a time zone -------------------------------------------- */

const zoneFormats = new Map<string, Intl.DateTimeFormat | null>();
function zoneFormat(zone: string) {
  if (!zoneFormats.has(zone)) {
    let format: Intl.DateTimeFormat | null = null;
    try {
      format = new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        hourCycle: "h23",
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
        second: "numeric",
      });
    } catch {
      // A zone the runtime doesn't know: UTC.
    }
    zoneFormats.set(zone, format);
  }
  return zoneFormats.get(zone) ?? null;
}

/** How far a zone's wall clock is ahead of UTC at a moment, in ms. */
function zoneOffset(at: number, zone: string) {
  const format = zoneFormat(zone);
  if (!format) return 0;
  const parts: Record<string, number> = {};
  for (const part of format.formatToParts(new Date(at)))
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  const wall = Date.UTC(
    parts.year ?? 1970,
    (parts.month ?? 1) - 1,
    parts.day ?? 1,
    (parts.hour ?? 0) % 24,
    parts.minute ?? 0,
    parts.second ?? 0,
  );
  return wall - Math.floor(at / 1000) * 1000;
}

/**
 * The start of the calendar day `days` after the one `at` falls on, in a
 * time zone: 3 days after 15:00 on Monday is midnight on Thursday there.
 */
export function dayStartAfter(at: number, days: number, zone = "UTC") {
  const wall = new Date(at + zoneOffset(at, zone));
  const midnight = Date.UTC(
    wall.getUTCFullYear(),
    wall.getUTCMonth(),
    wall.getUTCDate() + days,
  );
  // The moment that wall-clock midnight is, checked once more across a
  // daylight-saving change.
  const guess = midnight - zoneOffset(midnight, zone);
  return midnight - zoneOffset(guess, zone);
}

/* Release ------------------------------------------------------------------ */

/** The rule that times a lesson: its own, else its module's. */
export function lessonRelease(
  lesson: ReleaseRule | null | undefined,
  module: ReleaseRule | null | undefined,
) {
  return lesson ?? module ?? null;
}

/**
 * When a rule opens a lesson for someone, in milliseconds (0 with no rule).
 * Days are calendar days in `zone`, the site's time zone: a lesson 3 days
 * after enrolment opens at the start of the third day after the one they
 * enrolled on. 0 days is the moment itself.
 */
export function releaseAt(
  rule: ReleaseRule | null | undefined,
  clock: CourseClock,
  now: number,
  zone = "UTC",
): number {
  if (!rule) return 0;
  if (rule.after === "date") return Date.parse(rule.at);
  const enrolled = clock.enrolledAt ? Date.parse(clock.enrolledAt) : now;
  const from =
    rule.after === "cohort" && clock.cohortStartsAt
      ? Date.parse(clock.cohortStartsAt)
      : enrolled;
  return rule.days === 0 ? from : dayStartAfter(from, rule.days, zone);
}

/** Whether a lesson's rule has opened it for someone yet. */
export function isReleased(
  rule: ReleaseRule | null | undefined,
  clock: CourseClock,
  now: number,
  zone = "UTC",
) {
  return releaseAt(rule, clock, now, zone) <= now;
}

/** Whether a timed lesson is open to someone: released, or done already. */
export function lessonReleasedFor(
  lessonId: string,
  rule: ReleaseRule | null | undefined,
  clock: CourseClock,
  now: number,
  zone = "UTC",
) {
  return (
    !rule ||
    !!clock.done?.includes(lessonId) ||
    isReleased(rule, clock, now, zone)
  );
}

/** When it opens, as an ISO time. */
export function opensOn(
  rule: ReleaseRule | null | undefined,
  clock: CourseClock,
  now: number,
  zone = "UTC",
): string {
  return new Date(releaseAt(rule, clock, now, zone)).toISOString();
}

const dayCount = (count: number) => `${count} ${count === 1 ? "day" : "days"}`;

/**
 * "4 Dec 2026" in a time zone. Left out, it's the reader's own (the
 * browser's), so an admin sees the day they picked.
 */
export function releaseDateWords(iso: string, timeZone?: string) {
  const options: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "short",
    year: "numeric",
  };
  try {
    return new Intl.DateTimeFormat("en-GB", { ...options, timeZone }).format(
      new Date(iso),
    );
  } catch {
    return new Intl.DateTimeFormat("en-GB", {
      ...options,
      timeZone: "UTC",
    }).format(new Date(iso));
  }
}

/**
 * How a rule reads in the outline: "3 days after enrolment". A date is in
 * the reader's time zone, or `timeZone`'s; agents get the ISO time
 * (`isoDates`), which leaves no zone to guess.
 */
export function releaseWords(
  rule: ReleaseRule | null | undefined,
  {
    timeZone,
    isoDates = false,
  }: { timeZone?: string; isoDates?: boolean } = {},
) {
  if (!rule) return "When they enrol";
  if (rule.after === "date")
    return `On ${isoDates ? new Date(rule.at).toISOString() : releaseDateWords(rule.at, timeZone)}`;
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
 * anyone between them, or everyone in none to one at once.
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

/** Everyone in no cohort, moved into one (Admin → Courses). */
export const cohortlessMovedSchema = z.object({
  moved: z.number().int().nonnegative(),
  cohorts: z.array(cohortSchema),
});
export type CohortlessMoved = z.infer<typeof cohortlessMovedSchema>;
