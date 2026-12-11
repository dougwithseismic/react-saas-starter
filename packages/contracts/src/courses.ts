/*
 * Courses (PRD 99, part A). A course is a row with an ordered outline of
 * modules and lessons; each lesson is a page made in the page editor, kept
 * in the course's own folder (`/courses/<course>/<lesson>`). The course page
 * (`/courses/<course>`) and the list (`/courses`) are system pages designed
 * in the editor, like the store's.
 *
 * Who may open a course's lessons is decided on the server: a lesson that
 * isn't a free preview is sealed like a page behind a paywall (PRD 94), so
 * nothing locked reaches the HTML, the API, search or the llms files.
 *
 * Kept free of pages.ts, which imports this file.
 */
import { z } from "zod";
import {
  entitlementsFor,
  type Feature,
  featureIds,
  hasFeature,
  type PaidPlanId,
  paidPlanIdSchema,
  paidPlanIds,
  plans,
} from "./billing.js";
import { cohortSchema, releaseRuleSchema } from "./course-release.js";
import { ownCertificateSchema } from "./course-results.js";
import {
  type AccessRule,
  type AccessViewer,
  featureLabels,
  unlockLevelSchema,
} from "./paywalls.js";
import { playerTime } from "./podcast.js";
import { pageReviewsSchema, reviewStructuredData } from "./reviews.js";
import { absoluteUrl, breadcrumbs, imageAddressSchema } from "./seo.js";
import { publicCourseSaleSchema } from "./store.js";

export const courseLimits = {
  title: 120,
  slug: 80,
  summary: 300,
  about: 4000,
  outcomes: 8,
  outcome: 140,
  faq: 12,
  question: 200,
  answer: 1000,
  teachers: 3,
  modules: 30,
  moduleTitle: 120,
  lessons: 200,
  lessonTitle: 200,
  minutes: 600,
  seoTitle: 70,
  seoDescription: 300,
  followLabel: 60,
  followText: 300,
  // A lesson's chapters (PRD 128): how many, a title's length, and the
  // latest a chapter can start (a second short of a day).
  chapters: 50,
  chapterTitle: 80,
  chapterAt: 86_399,
} as const;

/* Addresses ------------------------------------------------------------ */

/** The courses' public folder: the list, each course and its lessons. */
export const coursesPath = "/courses";
export const coursesFolder = "courses";
export const coursePath = (slug: string) => `${coursesPath}/${slug}`;
/** A lesson page's slug: in its course's folder. */
export const lessonSlug = (course: string, lesson: string) =>
  `${coursesFolder}/${course}/${lesson}`;

/**
 * The two system pages: how every course's page looks, and the list at
 * /courses. Neither has an address of its own; their names can't be a
 * course's address.
 */
export const coursePageSlugs = {
  course: "courses/course",
  list: "courses/list",
} as const;
export type CoursePageKind = keyof typeof coursePageSlugs;
/**
 * The Course and Course list pages, and the course designs under the
 * Course page (`courses/course/<name>`, PRD 156 part C2), which have no
 * address either.
 */
export function isCoursePageSlug(slug: string) {
  return (
    slug === coursePageSlugs.course ||
    slug === coursePageSlugs.list ||
    slug.startsWith(`${coursePageSlugs.course}/`)
  );
}
/** Where a system page shows, for the pages list. */
export function coursePageAddress(slug: string) {
  return slug === coursePageSlugs.list
    ? "The course list, at /courses"
    : "Every course, at /courses/…";
}
/** Addresses no course takes: the Course and Course list pages' own. */
export const reservedCourseSlugs = ["course", "list"];

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const courseSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Enter an address")
  .max(courseLimits.slug)
  .regex(slugPattern, "Use lowercase letters, numbers and single hyphens")
  .refine(
    (value) => !reservedCourseSlugs.includes(value),
    "The course pages use that address",
  );
/** A lesson's address inside its course. */
export const lessonNameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Enter an address")
  .max(courseLimits.slug)
  .regex(slugPattern, "Use lowercase letters, numbers and single hyphens");

/** Lowercase words joined by single hyphens: "Price for value" → "price-for-value". */
export function slugify(text: string, max: number = courseLimits.slug) {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/g, "");
}

/**
 * What a course address shows: the list (`/courses`), a course, or null
 * when it isn't one of those. Lessons are pages, found as pages are.
 */
export function courseAddress(
  path: string,
): { kind: "list" } | { kind: "course"; slug: string } | null {
  const clean = path
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "")
    .toLowerCase();
  if (clean === coursesPath) return { kind: "list" };
  const match = /^\/courses\/([^/]+)$/.exec(clean);
  if (!match?.[1] || !slugPattern.test(match[1])) return null;
  if (reservedCourseSlugs.includes(match[1])) return null;
  return { kind: "course", slug: match[1] };
}
/** The course and lesson parts of a lesson page's slug, or null. */
export function lessonAddress(
  slug: string,
): { course: string; lesson: string } | null {
  const match = /^courses\/([^/]+)\/([^/]+)$/.exec(slug);
  // No course has a reserved address, so `courses/course/<name>` is a
  // course design (PRD 156, part C2), not a lesson.
  return match?.[1] && match[2] && !reservedCourseSlugs.includes(match[1])
    ? { course: match[1], lesson: match[2] }
    : null;
}

/* Who gets in ---------------------------------------------------------- */

/**
 * A course's access: one or more ways in. Free needs an account; free with
 * email needs an account whose address is confirmed on the email list
 * (the audience's double opt-in); plans and a feature work as a paywall's
 * rules do (PRD 94), so a membership includes the course. With none, only
 * people an admin enrols get in (and buying it, in part C).
 */
export const courseAccessSchema = z.strictObject({
  free: z.boolean().default(false),
  email: z.boolean().default(false),
  plans: z
    .array(paidPlanIdSchema)
    .max(paidPlanIds.length)
    .default([])
    .transform((list) => [...new Set(list)]),
  feature: z.enum(featureIds).nullable().default(null),
  /** Members at this community level and above (PRD 102, part C). */
  level: unlockLevelSchema.nullable().default(null),
});
export type CourseAccess = z.infer<typeof courseAccessSchema>;
export const closedCourseAccess: CourseAccess = {
  free: false,
  email: false,
  plans: [],
  feature: null,
  level: null,
};
/** A stored access, or closed when it's missing or this build can't read it. */
export function readCourseAccess(value: unknown): CourseAccess {
  const parsed = courseAccessSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : closedCourseAccess;
}

/** The paid plans that open a course: its plans and those with its feature. */
export function coursePlans(access: CourseAccess): PaidPlanId[] {
  return paidPlanIds.filter(
    (plan) =>
      access.plans.includes(plan) ||
      (access.feature !== null &&
        hasFeature(entitlementsFor(plan), access.feature)),
  );
}

/**
 * Whether the rules alone (no one's own grant) open a course for this
 * viewer. Staff always pass, as with every lock.
 */
export function rulesOpen(access: CourseAccess, viewer: AccessViewer) {
  if (viewer.staff) return true;
  if (!viewer.signedIn) return false;
  if (access.free) return true;
  if (access.level !== null && (viewer.level ?? 1) >= access.level) return true;
  const opens = coursePlans(access);
  return viewer.plans.some((plan) => (opens as string[]).includes(plan));
}

/**
 * Whether a viewer may open a course's lessons: staff, the rules, or a
 * grant of their own (`viewer.courses`: an admin enrolled them, or they
 * confirmed their email for a free-with-email course).
 */
export function opensCourse(
  course: { id: string; access: CourseAccess },
  viewer: AccessViewer,
) {
  return (
    rulesOpen(course.access, viewer) ||
    (viewer.signedIn && !!viewer.courses?.includes(course.id))
  );
}

/**
 * The paywall rule a sealed lesson is labelled with, for the paywalled
 * markup and "what's still locked": the plans when plans open it, else an
 * account.
 */
export function courseLockRule(access: CourseAccess): AccessRule {
  // A level (PRD 102, part C) needs an account first, then the points.
  if (access.free || access.email) return { signedIn: true };
  if (access.level !== null && !access.plans.length && !access.feature)
    return { signedIn: true };
  if (access.plans.length) return { plans: access.plans };
  if (access.feature) return { feature: access.feature };
  return { paid: true };
}

const planNames = (ids: readonly PaidPlanId[]) => {
  const list = ids.map((id) => plans[id].name);
  return list.length <= 1
    ? (list[0] ?? "")
    : `${list.slice(0, -1).join(", ")} or ${list.at(-1)}`;
};

/** How a course opens, in words, for the admin and the course page. */
export function courseAccessSentence(access: CourseAccess): string {
  if (access.free) return "Free with an account.";
  const ways: string[] = [];
  if (access.email) ways.push("free when you join the email list");
  const opens = coursePlans(access);
  if (opens.length) ways.push(`included with ${planNames(opens)}`);
  if (access.level !== null)
    ways.push(`open to community members at level ${access.level} and above`);
  if (ways.length === 0) return "Only people you enrol can take it.";
  const sentence = ways.join(", or ");
  return `${sentence[0]?.toUpperCase()}${sentence.slice(1)}.`;
}

/** Whether anyone could open the course today, rules alone. */
export function courseIsOpen(access: CourseAccess) {
  return (
    access.free ||
    access.email ||
    access.level !== null ||
    coursePlans(access).length > 0
  );
}

/* The course ------------------------------------------------------------ */

export const courseStatuses = ["draft", "published"] as const;
export const courseStatusSchema = z.enum(courseStatuses);
export type CourseStatus = z.infer<typeof courseStatusSchema>;

export const courseImageSchema = z.object({
  src: imageAddressSchema,
  alt: z.string().trim().max(300).default(""),
});
export type CourseImage = z.infer<typeof courseImageSchema>;

export const courseFaqSchema = z.object({
  question: z
    .string()
    .trim()
    .min(1, "Enter a question")
    .max(courseLimits.question),
  answer: z.string().trim().min(1, "Enter an answer").max(courseLimits.answer),
});
export type CourseFaq = z.infer<typeof courseFaqSchema>;

/**
 * What the completion screen offers next: another course, a product (Fit
 * for Business) or any page of the site.
 */
export const courseFollowUpSchema = z.object({
  heading: z
    .string()
    .trim()
    .min(1, "Enter a heading")
    .max(courseLimits.followLabel),
  text: z.string().trim().max(courseLimits.followText).default(""),
  label: z
    .string()
    .trim()
    .min(1, "Enter the button's words")
    .max(courseLimits.followLabel),
  href: z
    .string()
    .trim()
    .max(300)
    .regex(/^\/(?![/\\])[^\s]*$/, "Choose a page of this site, like /shop"),
});
export type CourseFollowUp = z.infer<typeof courseFollowUpSchema>;

/**
 * What an admin sets in Details. No field has a default: a save names the
 * fields it changes (see courseInputSchema), and one left out stays as it
 * is rather than being blanked.
 */
export const courseDetailsSchema = z.object({
  title: z.string().trim().min(1, "Enter a title").max(courseLimits.title),
  slug: courseSlugSchema,
  summary: z.string().trim().max(courseLimits.summary),
  about: z.string().trim().max(courseLimits.about),
  cover: courseImageSchema.nullable(),
  // Author profiles' ids (`/authors/<slug>`), in order.
  teachers: z.array(z.string().min(1).max(200)).max(courseLimits.teachers),
  outcomes: z
    .array(z.string().trim().min(1).max(courseLimits.outcome))
    .max(courseLimits.outcomes),
  faq: z.array(courseFaqSchema).max(courseLimits.faq),
  followUp: courseFollowUpSchema.nullable(),
  // Whoever finishes it can get a certificate of completion (part B2).
  certificates: z.boolean(),
  // Members comment on its lessons (PRD 101, part B), while comments are
  // on for the site. Optional so the template's course reads as before.
  comments: z.boolean().optional(),
  seoTitle: z.string().trim().max(courseLimits.seoTitle),
  seoDescription: z.string().trim().max(courseLimits.seoDescription),
});
export type CourseDetails = z.infer<typeof courseDetailsSchema>;

export const courseCreateSchema = z.object({
  title: courseDetailsSchema.shape.title,
  slug: courseSlugSchema.optional(),
});
export type CourseCreate = z.infer<typeof courseCreateSchema>;

/**
 * A save from Admin → Courses: any of the details, the access or the
 * status. Only the fields sent change.
 */
export const courseInputSchema = courseDetailsSchema.partial().extend({
  access: courseAccessSchema.optional(),
  status: courseStatusSchema.optional(),
  // The updatedAt the editor loaded: refused with CONFLICT when the
  // course was saved since.
  baseUpdatedAt: z.string().datetime({ offset: true }).optional(),
});
export type CourseInput = z.infer<typeof courseInputSchema>;

/* The outline ------------------------------------------------------------ */

export const lessonMinutesSchema = z
  .number()
  .int("Use whole minutes")
  .min(1, "Use 1 to 600 minutes")
  .max(courseLimits.minutes, "Use 1 to 600 minutes");

/**
 * How a lesson is completed (PRD 99, part B1): ticked (or 90% of its
 * video watched), or by passing its quiz, a form in quiz mode the player
 * shows under the lesson.
 */
export const lessonCompletions = ["marked", "quiz"] as const;
export const lessonCompletionSchema = z.enum(lessonCompletions);
export type LessonCompletion = z.infer<typeof lessonCompletionSchema>;

/* Chapters (PRD 128) ---------------------------------------------------- */

/**
 * A chapter of a lesson's video: where it starts, in seconds, and its
 * title. An admin sets them in the lesson's settings, or an agent with
 * `set_lesson_chapters`; the player lists them under the video and the
 * lesson's structured data carries them as the video's parts.
 */
export const lessonChapterSchema = z.object({
  at: z.number().int().min(0).max(courseLimits.chapterAt),
  title: z
    .string()
    .trim()
    .min(1, "Name the chapter")
    .max(
      courseLimits.chapterTitle,
      `Keep a chapter's title to ${courseLimits.chapterTitle} characters`,
    ),
});
export type LessonChapter = z.infer<typeof lessonChapterSchema>;

/** A lesson's chapters, put in order; no two start at the same second. */
export const lessonChaptersSchema = z
  .array(lessonChapterSchema)
  .max(courseLimits.chapters, `Up to ${courseLimits.chapters} chapters`)
  .overwrite((list) => [...list].sort((a, b) => a.at - b.at))
  .refine(
    (list) => list.every((one, index) => one.at !== list[index - 1]?.at),
    "Two chapters start at the same time",
  );

// "2:15 Pricing", "1:02:03 - Wrap up": a time, then the title, as video
// descriptions write them.
const chapterLine =
  /^\s*(?:(\d{1,2}):)?(\d{1,3}):(\d{2})\s*(?:[-–—:|.)]\s*)?(.*?)\s*$/;

/**
 * Chapters from text, one a line ("2:15 Pricing"), as the lesson's
 * settings take them. Blank lines are skipped.
 */
export function parseChapterLines(
  text: string,
): { chapters: LessonChapter[] } | { error: string } {
  const chapters: LessonChapter[] = [];
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const match = chapterLine.exec(line);
    const where = `Line ${index + 1}`;
    if (!match)
      return { error: `${where}: start with a time, like 2:15 Pricing` };
    const [, hours, minutes = "0", seconds = "0", title = ""] = match;
    if (Number(seconds) > 59 || (hours !== undefined && Number(minutes) > 59))
      return { error: `${where}: that time doesn't exist` };
    if (!title) return { error: `${where}: name the chapter after its time` };
    chapters.push({
      at: Number(hours ?? 0) * 3600 + Number(minutes) * 60 + Number(seconds),
      title,
    });
  }
  const parsed = lessonChaptersSchema.safeParse(chapters);
  if (!parsed.success)
    return { error: parsed.error.issues[0]?.message ?? "Check the chapters" };
  return { chapters: parsed.data };
}

/** Chapters as the lesson's settings show them, one a line. */
export function chapterLines(chapters: readonly LessonChapter[]) {
  return chapters
    .map((chapter) => `${playerTime(chapter.at)} ${chapter.title}`)
    .join("\n");
}

/** The chapter playing at a time: the last that started; -1 before the first. */
export function chapterAt(chapters: readonly LessonChapter[], seconds: number) {
  let at = -1;
  for (const [index, chapter] of chapters.entries())
    if (chapter.at <= seconds) at = index;
  return at;
}

/** The speeds a lesson plays at (PRD 128). */
export const lessonSpeeds = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;

/** The start a lesson's link asks for (`?t=135`, `?t=2m15s`), in seconds. */
export function linkStart(search: string): number | null {
  const value = new URLSearchParams(search).get("t")?.trim() ?? "";
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(value);
  if (!value || !match) return null;
  const [, hours = "0", minutes = "0", seconds = "0"] = match;
  const at = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
  return at <= courseLimits.chapterAt ? at : null;
}

export const adminLessonSchema = z.object({
  id: z.string(),
  moduleId: z.string(),
  pageId: z.string(),
  title: z.string(),
  // The lesson's address inside the course, and its page's whole slug.
  name: z.string(),
  slug: z.string(),
  preview: z.boolean(),
  // The admin's estimate; null when it isn't set.
  minutes: z.number().int().nullable(),
  // Its page: draft, published, or published with unpublished changes.
  status: z.enum(["draft", "published"]),
  hasUnpublishedChanges: z.boolean(),
  // When it opens (PRD 99, part B1): its own rule; null (or left out)
  // follows its module's. Optional so older answers still read.
  release: releaseRuleSchema.nullable().optional(),
  completeWhen: lessonCompletionSchema.optional(),
  // The form in quiz mode that completes it.
  quizFormId: z.string().nullable().optional(),
  // Why that quiz can't be taken right now (the form is closed, out of
  // quiz mode or has no question with an answer set), while the lesson is
  // ticked as usual; null when it's fine.
  quizProblem: z.string().nullable().optional(),
  // Its video's chapters (PRD 128), in order. Optional so older answers
  // still read.
  chapters: z.array(lessonChapterSchema).optional(),
});
export type AdminLesson = z.infer<typeof adminLessonSchema>;
export const adminModuleSchema = z.object({
  id: z.string(),
  title: z.string(),
  // When its lessons open; null (or left out) is when someone enrols.
  release: releaseRuleSchema.nullable().optional(),
  lessons: z.array(adminLessonSchema),
});
export type AdminModule = z.infer<typeof adminModuleSchema>;

export const adminCourseSchema = courseDetailsSchema.extend({
  id: z.string(),
  status: courseStatusSchema,
  access: courseAccessSchema,
  modules: z.array(adminModuleSchema),
  // Its cohorts (PRD 99, part B1), by start date.
  cohorts: z.array(cohortSchema).optional(),
  // Students in no cohort, whose cohort timers count from when they
  // enrolled.
  withoutCohort: z.number().int().nonnegative().optional(),
  // Sample content the template installed (`sample_`), until edited.
  sample: z.boolean(),
  enrolments: z.number().int().nonnegative(),
  /**
   * The design its page is drawn with (PRD 156, part C2), or null (or
   * none) for the default. Chosen on its own, not saved with the details.
   */
  designId: z.string().nullable().optional(),
  /**
   * A split test of the page it's drawn with is running or paused: another
   * design, or another default, takes it out of the test.
   */
  inPageTest: z.boolean().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  publishedAt: z.string().nullable(),
});
export type AdminCourse = z.infer<typeof adminCourseSchema>;

export const adminCourseSummarySchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  status: courseStatusSchema,
  cover: courseImageSchema.nullable(),
  access: courseAccessSchema,
  modules: z.number().int(),
  lessons: z.number().int(),
  published: z.number().int(),
  enrolments: z.number().int(),
  // Of the people enrolled, the share who finished every lesson (0 to 1).
  completion: z.number(),
  sample: z.boolean(),
  // Its page's design (PRD 156, part C2); null is the default.
  designId: z.string().nullable().optional(),
  updatedAt: z.string(),
});
export type AdminCourseSummary = z.infer<typeof adminCourseSummarySchema>;
export const adminCourseListSchema = z.object({
  courses: z.array(adminCourseSummarySchema),
  // Whether the site has the Course and Course list pages.
  pages: z.object({ course: z.boolean(), list: z.boolean() }),
  // The authors a course can name as its teacher.
  authors: z.array(
    z.object({ id: z.string(), slug: z.string(), name: z.string() }),
  ),
});
export type AdminCourseList = z.infer<typeof adminCourseListSchema>;

/**
 * The whole outline, in order: every module (an existing one by id, a new
 * one without), and every lesson of the course exactly once. A module left
 * out is deleted, and must have no lessons left.
 */
export const courseOutlineSchema = z.object({
  modules: z
    .array(
      z.object({
        id: z.string().min(1).max(200).optional(),
        title: z
          .string()
          .trim()
          .min(1, "Name the module")
          .max(courseLimits.moduleTitle),
        // When its lessons open; left out keeps what it has.
        release: releaseRuleSchema.nullable().optional(),
        lessons: z.array(z.string().min(1).max(200)).max(courseLimits.lessons),
      }),
    )
    .max(courseLimits.modules),
  baseUpdatedAt: z.string().datetime({ offset: true }).optional(),
});
export type CourseOutline = z.infer<typeof courseOutlineSchema>;

/** Adds a lesson: a new draft page in the course's folder, opened in the editor. */
export const lessonCreateSchema = z.object({
  moduleId: z.string().min(1).max(200),
  title: z
    .string()
    .trim()
    .min(1, "Enter a title")
    .max(courseLimits.lessonTitle),
  name: lessonNameSchema.optional(),
  preview: z.boolean().default(false),
  minutes: lessonMinutesSchema.nullable().default(null),
  release: releaseRuleSchema.nullable().default(null),
  completeWhen: lessonCompletionSchema.default("marked"),
  quizFormId: z.string().min(1).max(200).nullable().default(null),
});
export type LessonCreate = z.input<typeof lessonCreateSchema>;
/**
 * Renames a lesson, sets it as a free preview, times it, sets how it's
 * completed or its video's chapters, inline or in its page's settings.
 */
export const lessonUpdateSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Enter a title")
      .max(courseLimits.lessonTitle),
    preview: z.boolean(),
    minutes: lessonMinutesSchema.nullable(),
    release: releaseRuleSchema.nullable(),
    completeWhen: lessonCompletionSchema,
    quizFormId: z.string().min(1).max(200).nullable(),
    // Its video's chapters (PRD 128): the whole list, replacing the last.
    chapters: lessonChaptersSchema,
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Nothing to change");
export type LessonUpdate = z.infer<typeof lessonUpdateSchema>;

/** A lesson just added, and the course it's in. */
export const addedLessonSchema = z.object({
  lesson: adminLessonSchema,
  course: adminCourseSchema,
});
/** A deleted course: its title, and how many lesson pages went with it. */
export const courseRemovedSchema = z.object({
  title: z.string(),
  lessons: z.number().int(),
});

/** What the page editor shows when the page is a lesson. */
export const pageLessonSchema = z.object({
  course: z.object({
    id: z.string(),
    title: z.string(),
    slug: z.string(),
    status: courseStatusSchema,
  }),
  module: z.object({ id: z.string(), title: z.string() }),
  lesson: adminLessonSchema,
});
export type PageLesson = z.infer<typeof pageLessonSchema>;

/* What visitors see ---------------------------------------------------- */

export const courseTeacherSchema = z.object({
  slug: z.string(),
  name: z.string(),
  role: z.string(),
  bio: z.string(),
  photoUrl: z.string(),
  // Their other published courses.
  courses: z.array(z.object({ slug: z.string(), title: z.string() })),
});
export type CourseTeacher = z.infer<typeof courseTeacherSchema>;

export const publicLessonSchema = z.object({
  id: z.string(),
  title: z.string(),
  path: z.string(),
  minutes: z.number().int().nullable(),
  preview: z.boolean(),
  // The rule that times it (its own, else its module's); each learner's
  // date is in their progress. Left out, it's open (and marked done).
  release: releaseRuleSchema.nullable().optional(),
  // "quiz" while its quiz can be taken; the quiz's form is named only in
  // the progress of someone it's open to (`quizzes`), never here.
  completeWhen: lessonCompletionSchema.optional(),
});
export type PublicLesson = z.infer<typeof publicLessonSchema>;
export const publicModuleSchema = z.object({
  id: z.string(),
  title: z.string(),
  lessons: z.array(publicLessonSchema),
});
export type PublicModule = z.infer<typeof publicModuleSchema>;

/** Every count a course page shows, from its published lessons. */
export const courseTotalsSchema = z.object({
  modules: z.number().int(),
  lessons: z.number().int(),
  minutes: z.number().int(),
  previews: z.number().int(),
});
export type CourseTotals = z.infer<typeof courseTotalsSchema>;

export const publicCourseSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  summary: z.string(),
  about: z.string(),
  cover: courseImageSchema.nullable(),
  teachers: z.array(courseTeacherSchema),
  outcomes: z.array(z.string()),
  faq: z.array(courseFaqSchema),
  followUp: courseFollowUpSchema.nullable(),
  // Whether finishing it earns a certificate (part B2). Optional so older
  // answers still read.
  certificates: z.boolean().optional(),
  access: courseAccessSchema,
  seoTitle: z.string(),
  seoDescription: z.string(),
  // Published lessons only, in order; empty modules are left out.
  modules: z.array(publicModuleSchema),
  totals: courseTotalsSchema,
  updatedAt: z.string(),
});
export type PublicCourse = z.infer<typeof publicCourseSchema>;

export const courseCardSchema = publicCourseSchema
  .pick({
    id: true,
    slug: true,
    title: true,
    summary: true,
    cover: true,
    access: true,
    totals: true,
  })
  .extend({
    // Its page in the list's language, when it's translated (part C2).
    path: z.string().optional(),
  });
export type CourseCard = z.infer<typeof courseCardSchema>;

/**
 * What a course address, or a lesson page, carries in the pages API: the
 * course (a draft one only for an admin, as a preview), the lesson the page
 * is, or the list at /courses.
 */
export const siteCourseSchema = z.object({
  kind: z.enum(["course", "lesson", "list"]),
  course: publicCourseSchema.optional(),
  lesson: z
    .object({
      id: z.string(),
      moduleId: z.string(),
      // Its video's chapters (PRD 128), when it has some.
      chapters: z.array(lessonChapterSchema).optional(),
    })
    .optional(),
  courses: z.array(courseCardSchema).optional(),
  preview: z.boolean().optional(),
  // In one of the site's other languages (part C2): the player's and
  // course pages' fixed words in it, where the site has them.
  words: z.record(z.string(), z.string()).optional(),
  // On a course's page (PRD 129): its rating and newest reviews, counting
  // only verified reviews that aren't hidden. Left out with none.
  reviews: pageReviewsSchema.optional(),
  // On a course's page (PRD 156, part C1): how the store sells it alone,
  // for its price fields; null when it isn't on sale.
  sale: publicCourseSaleSchema.nullable().optional(),
});
export type SiteCourse = z.infer<typeof siteCourseSchema>;

/**
 * What the page editor previews the Course page with (PRD 156, part C1):
 * every course, drafts too, newest change first, and the one asked for as
 * its page shows it. With none asked for, the newest published one; null
 * with no course to show.
 */
export const coursePagePreviewSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      slug: z.string(),
      title: z.string(),
      status: courseStatusSchema,
      cover: z.string().nullable(),
    }),
  ),
  shown: siteCourseSchema.nullable(),
});
export type CoursePagePreview = z.infer<typeof coursePagePreviewSchema>;

/* The learner's own -------------------------------------------------------- */

/** Why a signed-in or signed-out visitor can't open the lessons yet. */
export const courseOfferStates = [
  "open",
  "sign-in",
  "email",
  "email-sent",
  // Free with email, and the account's address isn't confirmed yet: it's
  // confirmed first, so nobody joins with an address that isn't theirs.
  "verify",
  "plan",
  "closed",
] as const;
export type CourseOfferState = (typeof courseOfferStates)[number];

export const enrolmentSources = [
  "free",
  "email",
  "plan",
  "admin",
  "purchase",
  "bundle",
  // An admin taking the course themselves: tracked, never a grant.
  "staff",
  // Brought over from Kajabi or Teachable (part C2): a grant once the
  // account's address is verified, as an email grant is.
  "import",
] as const;
/**
 * Enrolments that open a course whatever its rules say. A store order's
 * aren't (`bundle`, PRD 93 part D1, and `purchase`, a course sold alone,
 * PRD 99 part C1): its line opens the course while the order stands, so a
 * refund closes it without touching any other grant.
 */
export const grantingSources: readonly EnrolmentSource[] = [
  "email",
  "admin",
  "import",
];
/**
 * Grants that wait for the account's address to be verified: anyone can
 * sign up with someone else's address, so it proves nothing until then.
 */
export const verifiedSources: readonly EnrolmentSource[] = ["email", "import"];
export type EnrolmentSource = (typeof enrolmentSources)[number];

/** A signed-in learner, as the course service sees them. */
export type Learner = { id: string; email: string; emailVerified: boolean };

/** A learner's place in a course, for them alone (`private, no-store`). */
export const courseProgressSchema = z.object({
  signedIn: z.boolean(),
  state: z.enum(courseOfferStates),
  // The plans that open it, for a "plan" state.
  plans: z.array(paidPlanIdSchema),
  enrolled: z.boolean(),
  enrolledAt: z.string().nullable(),
  completed: z.array(z.string()),
  // Where each lesson's video was left, in whole seconds.
  positions: z.record(z.string(), z.number().int().nonnegative()),
  // The lesson to continue with, and where in its video.
  resume: z
    .object({
      lessonId: z.string(),
      path: z.string(),
      title: z.string(),
      seconds: z.number().int().nonnegative(),
    })
    .nullable(),
  completedAt: z.string().nullable(),
  // Lessons not open to them yet (PRD 99, part B1), by id: when each
  // opens (null was a cohort they didn't have; no longer sent).
  opensAt: z.record(z.string(), z.string().nullable()).optional(),
  cohort: z
    .object({ id: z.string(), name: z.string(), startsAt: z.string() })
    .nullable()
    .optional(),
  // The quiz form of each lesson open to them that completes by its quiz,
  // by lesson id. A lesson not open to them names none.
  quizzes: z.record(z.string(), z.string()).optional(),
  // Their certificate of completion (part B2), once they've asked for it.
  certificate: ownCertificateSchema.nullable().optional(),
  // Whether they've completed every lesson published now, each counted
  // the first time (unticking one since doesn't undo it): what a
  // certificate asks for, so a lesson added later must be done too.
  everyLessonDone: z.boolean().optional(),
});
export type CourseProgress = z.infer<typeof courseProgressSchema>;

/**
 * A lesson's progress: opened (which enrols someone with access, once),
 * where its video is, or done. Sent optimistically and retried.
 */
export const lessonProgressInputSchema = z.strictObject({
  seconds: z.number().int().nonnegative().max(86_400).optional(),
  complete: z.boolean().optional(),
});
export type LessonProgressInput = z.infer<typeof lessonProgressInputSchema>;

/** Free with email: the consent line they saw, and the form's bot checks. */
export const courseJoinInputSchema = z.object({
  consent: z.string().trim().min(1, "Agree to receive email to join").max(500),
  nickname: z.string().max(200).optional(),
  elapsedMs: z.number().int().min(0).max(86_400_000).optional(),
});
export type CourseJoinInput = z.infer<typeof courseJoinInputSchema>;
export const courseJoinSchema = z.object({
  state: z.enum(courseOfferStates),
});

/**
 * A course's reminders (the nudge and lesson openings) turned off, or back
 * on, from the link in one of them (PRD 99, part B1). The token is the
 * link's; the welcome and completion emails aren't reminders.
 */
export const courseRemindersInputSchema = z.object({
  token: z.string().trim().min(16).max(200),
  on: z.boolean().default(false),
});
export type CourseRemindersInput = z.input<typeof courseRemindersInputSchema>;
export const courseRemindersSchema = z.object({
  course: z.string(),
  on: z.boolean(),
});
export type CourseReminders = z.infer<typeof courseRemindersSchema>;
/** The published courses, for the agent and the list block. */
export const courseCatalogueSchema = z.object({
  courses: z.array(courseCardSchema),
});

/* Students (PRD 99, part B1) ---------------------------------------------- */

export const courseStudentLimit = 200;

/** One person enrolled, as Admin → Courses → Students lists them. */
export const courseStudentSchema = z.object({
  enrolmentId: z.string(),
  userId: z.string(),
  name: z.string(),
  email: z.string(),
  source: z.enum(enrolmentSources),
  cohortId: z.string().nullable(),
  enrolledAt: z.string(),
  lastActiveAt: z.string(),
  completedAt: z.string().nullable(),
  // Published lessons they've done.
  done: z.number().int().nonnegative(),
  // Whether they've a certificate of completion (PRD 99, part B2), which
  // taking them off the course withdraws.
  certificate: z.boolean().optional(),
  // Each quiz lesson they've tried: their best score and whether they
  // passed.
  quizzes: z.array(
    z.object({
      lessonId: z.string(),
      best: z.number().int(),
      passed: z.boolean(),
      attempts: z.number().int(),
    }),
  ),
});
export type CourseStudent = z.infer<typeof courseStudentSchema>;

export const courseStudentsSchema = z.object({
  students: z.array(courseStudentSchema),
  // Everyone who matches, of whom the first 200 are listed.
  total: z.number().int().nonnegative(),
  // The published lessons progress counts.
  lessons: z.number().int().nonnegative(),
  cohorts: z.array(cohortSchema),
  // The lessons completed by a quiz, for the results column.
  quizLessons: z.array(z.object({ id: z.string(), title: z.string() })),
});
export type CourseStudents = z.infer<typeof courseStudentsSchema>;

export const courseStudentsQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  // A cohort's id, or "none" for people in none.
  cohort: z.string().max(200).optional(),
});
export type CourseStudentsQuery = z.infer<typeof courseStudentsQuerySchema>;

/** An admin enrolling someone by their account's email. */
export const studentEnrolInputSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter their account's email"),
  cohortId: z.string().max(200).nullable().optional(),
});
export type StudentEnrolInput = z.infer<typeof studentEnrolInputSchema>;
/** Moves someone to a cohort, or out of every one. */
export const studentUpdateInputSchema = z.object({
  cohortId: z.string().max(200).nullable(),
});
export type StudentUpdateInput = z.infer<typeof studentUpdateInputSchema>;

/* Totals, resume and words ------------------------------------------------ */

/** The course's counts, from what's published. */
export function courseTotals(modules: readonly PublicModule[]): CourseTotals {
  const lessons = modules.flatMap((module) => module.lessons);
  return {
    modules: modules.length,
    lessons: lessons.length,
    minutes: lessons.reduce((sum, lesson) => sum + (lesson.minutes ?? 0), 0),
    previews: lessons.filter((lesson) => lesson.preview).length,
  };
}

/** The lessons in order, flat. */
export function courseLessons(course: Pick<PublicCourse, "modules">) {
  return course.modules.flatMap((module) =>
    module.lessons.map((lesson) => ({ ...lesson, moduleId: module.id })),
  );
}

/**
 * The lesson to continue with: the one after the last finished, else the
 * first not finished, else the first. Null for a course without lessons.
 */
export function nextLesson(
  course: Pick<PublicCourse, "modules">,
  completed: readonly string[],
  last: string | null = null,
) {
  const lessons = courseLessons(course);
  if (lessons.length === 0) return null;
  const done = new Set(completed);
  if (last) {
    const at = lessons.findIndex((lesson) => lesson.id === last);
    if (at >= 0 && !done.has(last)) return lessons[at] ?? null;
    const after = lessons.slice(at + 1).find((lesson) => !done.has(lesson.id));
    if (at >= 0 && after) return after;
  }
  return lessons.find((lesson) => !done.has(lesson.id)) ?? lessons[0] ?? null;
}

/** "1 h 25 min", "45 min" or "" for none. */
export function formatMinutes(total: number) {
  if (!total) return "";
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (!hours) return `${minutes} min`;
  return minutes ? `${hours} h ${minutes} min` : `${hours} h`;
}

/** "6 of 18 lessons". */
export function progressWords(done: number, total: number) {
  return `${done} of ${total} lesson${total === 1 ? "" : "s"}`;
}

/** "3 lessons", "1 lesson". */
export function lessonCount(count: number) {
  return `${count} lesson${count === 1 ? "" : "s"}`;
}

/** The share of a video watched that marks a lesson complete. */
export const watchedShare = 0.9;
/** How often a playing video's place is saved, in seconds. */
export const positionEverySeconds = 10;

/**
 * Course structured data (Google's course info): the course, its provider
 * (the site) and its teachers, with an offer and the free or paid state.
 */
export function courseStructuredData(input: {
  origin: string;
  siteName: string;
  course: PublicCourse;
  /** Its verified reviews (PRD 129): no rating is written with none. */
  reviews?: z.infer<typeof pageReviewsSchema>;
}): Record<string, unknown> {
  const { origin, siteName, course } = input;
  const url = absoluteUrl(origin, coursePath(course.slug));
  const free = course.access.free || course.access.email;
  const data: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Course",
    name: course.title,
    description: course.seoDescription || course.summary || course.title,
    url,
    provider: {
      "@type": "Organization",
      name: siteName,
      sameAs: absoluteUrl(origin, "/"),
    },
    isAccessibleForFree: free,
    inLanguage: "en-GB",
    hasCourseInstance: {
      "@type": "CourseInstance",
      courseMode: "online",
      courseWorkload: course.totals.minutes
        ? `PT${course.totals.minutes}M`
        : undefined,
      ...(course.teachers.length
        ? {
            instructor: course.teachers.map((teacher) => ({
              "@type": "Person",
              name: teacher.name,
              url: absoluteUrl(origin, `/authors/${teacher.slug}`),
            })),
          }
        : {}),
    },
    syllabusSections: course.modules.map((module) => ({
      "@type": "Syllabus",
      name: module.title,
    })),
    ...(course.cover?.src
      ? { image: absoluteUrl(origin, course.cover.src) }
      : {}),
    ...(free
      ? {
          offers: {
            "@type": "Offer",
            category: "Free",
            price: "0",
            priceCurrency: "GBP",
            url,
          },
        }
      : {}),
  };
  if (course.outcomes.length) data.teaches = course.outcomes;
  return { ...data, ...reviewStructuredData(input.reviews) };
}

/** A course page's head: its title, description and share image. */
export function courseHead(site: SiteCourse): {
  title: string;
  description: string;
  image?: string;
} {
  const course = site.course;
  if (site.kind === "list" || !course)
    return {
      title: "Courses",
      description: "Every course, with what you'll learn and how to start.",
    };
  return {
    title: course.seoTitle || course.title,
    description: course.seoDescription || course.summary || course.title,
    image: course.cover?.src || undefined,
  };
}

/**
 * A course address's structured data: the course and its breadcrumbs, or
 * the list's. A lesson is a page, with its page's own.
 */
export function courseSiteStructuredData(input: {
  origin: string;
  siteName: string;
  site: SiteCourse;
}): Record<string, unknown>[] {
  const { origin, siteName, site } = input;
  const trail = [
    { name: "Home", path: "/" },
    { name: "Courses", path: coursesPath },
  ];
  const course = site.course;
  if (site.kind !== "course" || !course) return [breadcrumbs(origin, trail)];
  return [
    courseStructuredData({ origin, siteName, course, reviews: site.reviews }),
    breadcrumbs(origin, [
      ...trail,
      { name: course.title, path: coursePath(course.slug) },
    ]),
  ];
}

/** What a feature's name reads as, for the access editor. */
export function featureName(feature: Feature) {
  return featureLabels[feature];
}

/* Sample content ---------------------------------------------------------- */

/** The sample course's id: `sample_`, like the other sample content. */
export const sampleCourseId = "sample_course_zero_to_one";
