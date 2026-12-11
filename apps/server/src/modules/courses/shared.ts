/*
 * Shared types, pure helpers, and runtime helpers for the courses service
 * (PRD 99).
 */
import {
  buildContent,
  type CourseClock,
  coursePath,
  type EnrolmentSource,
  type lessonRelease,
  lessonReleasedFor,
  type OwnCertificate,
  type PageContent,
  type PublicCourse,
  readCourseAccess,
  readFormQuiz,
  reservedCourseSlugs,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  inArray,
  isNotNull,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { isUniqueViolation } from "../../lib/postgres-errors.js";
import type { EventStore } from "../analytics/store.js";
import { liveQuizOf } from "../forms/service.js";
import type { Pages } from "../pages/service.js";
import { createCourseDesigns } from "./designs.js";
import { type LessonLocks, siteTimeZone } from "./locks.js";

export const {
  courses,
  courseModules,
  courseLessons,
  courseEnrolments,
  courseProgress,
  courseCohorts,
  courseCertificates,
  formQuizAttempts,
  forms,
  user: users,
  pages,
  authors,
  subscribers,
  auditLog,
  pageRedirects,
  storeOrders,
  storeOrderItems,
  experiments,
} = schema;

export type CourseRow = typeof courses.$inferSelect;
export type PageRow = typeof pages.$inferSelect;
export type Published = { title?: string; description?: string } | null;

export type CoursesDeps = {
  pages: Pick<Pages, "create" | "remove" | "update" | "move">;
  lessons: LessonLocks;
  events?: Pick<EventStore, "enqueue">;
  /**
   * The audience's double opt-in (PRD 35), for a free-with-email course:
   * "already" when the address is confirmed.
   */
  subscribe?: (input: {
    email: string;
    source: string;
    consent: string;
    elapsedMs?: number;
    nickname?: string;
  }) => Promise<{ result: "sent" | "already" }>;
  /** The app's course events (PRD 105), as each is counted. */
  onMoment?: (
    moment: "course.enrolled" | "course.lesson_completed" | "course.completed",
    userId: string,
    properties: Record<string, string>,
  ) => unknown;
  now?: () => Date;
};

export const notFound = (what = "That course doesn't exist") =>
  new HTTPException(404, { message: what });

export const conflict = () =>
  new HTTPException(409, {
    message:
      "This course changed elsewhere since you opened it. Reload to see it.",
    cause: { code: "CONFLICT" },
  });

/**
 * Why a lesson is shut to someone with the course. No date in words: the
 * server doesn't know the reader's time zone, and the syllabus shows it
 * in theirs.
 */
export const notOpenYet =
  "This lesson isn't open to you yet. The syllabus shows when it opens.";

/** Postgres's missing reference: here, a store bundle holding the course. */
export function missingReference(error: unknown) {
  const cause = (error as { cause?: { code?: string } })?.cause;
  return (cause?.code ?? (error as { code?: string })?.code) === "23503";
}

/** Two admins making a cohort the enrolling one at once: the second waits. */
export function enrollingClash(error: unknown): never {
  if (isUniqueViolation(error))
    throw new HTTPException(409, {
      message:
        "Another cohort just started taking new enrolments. Reload to see it.",
    });
  throw error;
}

/** A lesson page's Article block: its title over its words. */
export function lessonArticle(title: string, kicker = "", markdown = "") {
  return {
    block: "Article" as const,
    name: "Lesson",
    props: {
      kicker,
      title,
      lead: "",
      markdown,
      contents: true,
      readingTime: false,
    },
  };
}

/** A new lesson's page: its title over an empty lesson, ready to write. */
export function lessonStarter(title: string, kicker = ""): PageContent {
  return buildContent([lessonArticle(title, kicker)]);
}

/** A slug not yet taken: "launch", else "launch-2", "launch-3" … */
export function freeSlug(base: string, taken: ReadonlySet<string>) {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const next = `${base.slice(0, 76)}-${n}`;
    if (!taken.has(next)) return next;
  }
}

/** A new course's address: free, and never one the course pages keep. */
export function freeCourseSlug(base: string, taken: ReadonlySet<string>) {
  return freeSlug(
    reservedCourseSlugs.includes(base) ? `${base}-1` : base,
    taken,
  );
}

export const iso = (value: Date | null) => value?.toISOString() ?? null;

/**
 * When someone finished every lesson published now (part B2): the latest
 * of their first completions of those lessons, or null while one is
 * missing (or nothing is published). A first completion stays when the
 * lesson's unticked, so unticking doesn't take a certificate away; a
 * lesson published later has none until it's done.
 */
export function finishedEvery(
  lessonIds: readonly string[],
  rows: readonly { lessonId: string; firstCompletedAt: Date | null }[],
): Date | null {
  if (!lessonIds.length) return null;
  const first = new Map<string, Date>();
  for (const row of rows)
    if (row.firstCompletedAt) first.set(row.lessonId, row.firstCompletedAt);
  let latest: Date | null = null;
  for (const id of lessonIds) {
    const at = first.get(id);
    if (!at) return null;
    if (!latest || at > latest) latest = at;
  }
  return latest;
}

export const publishedLessonIds = (course: PublicCourse) =>
  course.modules.flatMap((module) => module.lessons.map((one) => one.id));

/**
 * How a lesson completes: by its quiz only while that's a live quiz (the
 * form live, in quiz mode, with a question to score). Otherwise it's ticked
 * as usual, so the course can always be finished.
 */
export function quizOf(
  lesson: { completeWhen: string; quizFormId: string | null },
  live: ReadonlySet<string>,
) {
  return lesson.completeWhen === "quiz" &&
    lesson.quizFormId &&
    live.has(lesson.quizFormId)
    ? { completeWhen: "quiz" as const, quizFormId: lesson.quizFormId }
    : { completeWhen: "marked" as const, quizFormId: null };
}

/** Of these forms, the ones that are live quizzes now. */
export async function liveQuizzes(
  db: Pick<Database, "select">,
  formIds: readonly (string | null)[],
): Promise<ReadonlySet<string>> {
  const ids = [...new Set(formIds.filter((id): id is string => !!id))];
  if (ids.length === 0) return new Set();
  const rows = await db
    .select({
      id: forms.id,
      status: forms.status,
      published: forms.published,
      publishedQuiz: forms.publishedQuiz,
    })
    .from(forms)
    .where(inArray(forms.id, ids));
  return new Set(rows.filter((row) => liveQuizOf(row)).map((row) => row.id));
}

/** Why a lesson's quiz can't be taken now, for the admin; null if it can. */
export function quizProblem(
  lesson: { completeWhen: string; quizFormId: string | null },
  form:
    | Pick<typeof forms.$inferSelect, "status" | "published" | "publishedQuiz">
    | undefined,
) {
  if (lesson.completeWhen !== "quiz") return null;
  const fallback = "Until then, students tick this lesson as usual.";
  if (!lesson.quizFormId || !form)
    return `Its quiz's form was deleted: pick another. ${fallback}`;
  if (form.status !== "live" || !form.published)
    return `Its quiz's form is ${form.status === "closed" ? "closed" : "a draft"}: students can take it once it's live. ${fallback}`;
  if (!readFormQuiz(form.publishedQuiz)?.enabled)
    return `Its form isn't a quiz where it's live: turn on Quiz in its settings and publish it. ${fallback}`;
  if (!liveQuizOf(form))
    return `Its quiz has no question with a right answer set: mark at least one in the form's Quiz settings and publish it. ${fallback}`;
  return null;
}

export function details(row: CourseRow) {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    about: row.about,
    cover: row.cover ?? null,
    teachers: row.teachers,
    outcomes: row.outcomes,
    faq: row.faq,
    followUp: row.followUp ?? null,
    certificates: row.certificates,
    seoTitle: row.seoTitle,
    seoDescription: row.seoDescription,
    status: row.status === "published" ? "published" : "draft",
    access: readCourseAccess(row.access),
    comments: row.comments,
  } as const;
}

/** The course's enrolling cohort, as a value for an insert. */
export function enrollingCohort(courseId: string) {
  return sql`(select ${courseCohorts.id} from ${courseCohorts} where ${courseCohorts.courseId} = ${courseId} and ${courseCohorts.enrolling} limit 1)`;
}

/** The lessons a person has completed, by course. */
export async function doneLessons(
  db: Pick<Database, "select">,
  userId: string,
  courseId?: string,
) {
  const rows = await db
    .select({
      courseId: courseProgress.courseId,
      lessonId: courseProgress.lessonId,
    })
    .from(courseProgress)
    .where(
      and(
        eq(courseProgress.userId, userId),
        isNotNull(courseProgress.completedAt),
        courseId ? eq(courseProgress.courseId, courseId) : undefined,
      ),
    );
  const out = new Map<string, string[]>();
  for (const row of rows)
    out.set(row.courseId, [...(out.get(row.courseId) ?? []), row.lessonId]);
  return out;
}

export function createCoursesRuntime(db: Database, deps: CoursesDeps) {
  const { pages: pageService, lessons, events, subscribe, onMoment } = deps;
  const now = deps.now ?? (() => new Date());
  // A design per course (PRD 156, part C2).
  const designs = createCourseDesigns(db);

  async function rowById(id: string) {
    const [row] = await db.select().from(courses).where(eq(courses.id, id));
    if (!row) throw notFound();
    return row;
  }

  async function rowBySlug(slug: string) {
    const [row] = await db.select().from(courses).where(eq(courses.slug, slug));
    return row ?? null;
  }

  async function enrolmentOf(courseId: string, userId: string) {
    const [row] = await db
      .select()
      .from(courseEnrolments)
      .where(
        and(
          eq(courseEnrolments.courseId, courseId),
          eq(courseEnrolments.userId, userId),
        ),
      );
    return row ?? null;
  }

  function enqueue(
    name: "course.enrolled" | "course.lesson_completed" | "course.completed",
    userId: string,
    properties: Record<string, string>,
    path: string,
  ) {
    void events?.enqueue([
      {
        name,
        source: "server",
        visitorId: null,
        userId,
        sessionId: null,
        path,
        referrer: null,
        properties,
        occurredAt: now(),
      },
    ]);
    void onMoment?.(name, userId, properties);
  }

  /** Enrols someone once, when they first open a course they may take. */
  async function enrol(
    row: CourseRow,
    userId: string,
    source: EnrolmentSource,
    lessonId: string | null,
  ) {
    const at = now();
    const [created] = await db
      .insert(courseEnrolments)
      .values({
        id: crypto.randomUUID(),
        courseId: row.id,
        userId,
        source,
        lastLessonId: lessonId,
        createdAt: at,
        lastActiveAt: at,
        // New enrolments join the course's enrolling cohort (part B1).
        cohortId: enrollingCohort(row.id),
      })
      .onConflictDoNothing()
      .returning({ id: courseEnrolments.id });
    if (created)
      enqueue(
        "course.enrolled",
        userId,
        { course: row.id, how: source },
        coursePath(row.slug),
      );
    else if (lessonId)
      await db
        .update(courseEnrolments)
        .set({ lastLessonId: lessonId, lastActiveAt: at })
        .where(
          and(
            eq(courseEnrolments.courseId, row.id),
            eq(courseEnrolments.userId, userId),
          ),
        );
  }

  /**
   * A person's clock in a course: their enrolment, its cohort and the
   * lessons they've completed, or, before they've enrolled, now and the
   * cohort they'd join.
   */
  async function clockOf(
    courseId: string,
    userId: string | null,
  ): Promise<CourseClock> {
    if (userId) {
      const [[mine], done] = await Promise.all([
        db
          .select({
            enrolledAt: courseEnrolments.createdAt,
            cohortStartsAt: courseCohorts.startsAt,
          })
          .from(courseEnrolments)
          .leftJoin(
            courseCohorts,
            eq(courseCohorts.id, courseEnrolments.cohortId),
          )
          .where(
            and(
              eq(courseEnrolments.courseId, courseId),
              eq(courseEnrolments.userId, userId),
            ),
          ),
        doneLessons(db, userId, courseId),
      ]);
      if (mine)
        return {
          enrolledAt: mine.enrolledAt.toISOString(),
          cohortStartsAt: iso(mine.cohortStartsAt),
          done: done.get(courseId) ?? [],
        };
    }
    const [joins] = await db
      .select({ startsAt: courseCohorts.startsAt })
      .from(courseCohorts)
      .where(
        and(
          eq(courseCohorts.courseId, courseId),
          eq(courseCohorts.enrolling, true),
        ),
      );
    return { enrolledAt: null, cohortStartsAt: iso(joins?.startsAt ?? null) };
  }

  /** Whether a lesson's timing (null: none) has opened it for this person. */
  async function timingOpens(
    lessonId: string,
    courseId: string,
    release: ReturnType<typeof lessonRelease>,
    userId: string | null,
  ) {
    if (!release) return true;
    const [clock, zone] = await Promise.all([
      clockOf(courseId, userId),
      siteTimeZone(db),
    ]);
    return lessonReleasedFor(lessonId, release, clock, now().getTime(), zone);
  }

  /** The certificate issued for an enrolment (part B2), or null. */
  async function certificateOf(
    enrolmentId: string,
  ): Promise<OwnCertificate | null> {
    const [row] = await db
      .select({
        id: courseCertificates.id,
        name: courseCertificates.name,
        issuedAt: courseCertificates.issuedAt,
      })
      .from(courseCertificates)
      .where(eq(courseCertificates.enrolmentId, enrolmentId));
    return row ? { ...row, issuedAt: row.issuedAt.toISOString() } : null;
  }

  return {
    db,
    pageService,
    lessons,
    designs,
    events,
    subscribe,
    onMoment,
    now,
    rowById,
    rowBySlug,
    enrolmentOf,
    enqueue,
    enrol,
    clockOf,
    timingOpens,
    certificateOf,
  };
}

export type CoursesRuntime = ReturnType<typeof createCoursesRuntime>;
