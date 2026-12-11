/*
 * Learner actions: opening lessons, saving video/completion progress,
 * quiz pass listener & gate, email-gated join, reminder toggles, and
 * learner clocks/grants wrappers (PRD 99, parts A and B1).
 */
import {
  type AccessViewer,
  type CourseOfferState,
  type Learner,
  type LessonProgressInput,
  opensCourse,
  type PublicCourse,
  readCourseAccess,
} from "@repo/contracts";
import { and, eq, sql } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { courseClocks, courseGrants, viewerOf } from "./access.js";
import type { CourseProgressService } from "./progress.js";
import type { CoursePublic } from "./public.js";
import {
  type CoursesRuntime,
  courseEnrolments,
  courseLessons,
  courseProgress,
  formQuizAttempts,
  notFound,
  notOpenYet,
} from "./shared.js";

export function createCourseLearner(
  runtime: CoursesRuntime,
  coursePublic: CoursePublic,
  courseProgressService: CourseProgressService,
) {
  const { db, lessons, subscribe, now, rowById, rowBySlug, enrol } = runtime;

  /** Whether someone has passed a quiz. */
  async function passedQuiz(formId: string, userId: string) {
    const [passed] = await db
      .select({ id: formQuizAttempts.id })
      .from(formQuizAttempts)
      .where(
        and(
          eq(formQuizAttempts.formId, formId),
          eq(formQuizAttempts.userId, userId),
          eq(formQuizAttempts.passed, true),
        ),
      )
      .limit(1);
    return !!passed;
  }

  /**
   * A lesson opened in the player: enrols someone who may take the course
   * (once), and keeps it as where they are.
   */
  async function open(lessonId: string, viewer: AccessViewer, user: Learner) {
    const found = await courseProgressService.lessonForLearner(
      lessonId,
      viewer,
      user.id,
    );
    const course = { id: found.course.id, access: found.access };
    const takes = opensCourse(course, viewer);
    // Opening a lesson that isn't open yet still enrols them (their
    // clock starts), but Continue doesn't point at it.
    if (takes)
      await enrol(
        found.course,
        user.id,
        courseProgressService.sourceOf(course, viewer),
        found.released ? lessonId : null,
      );
    // A quiz passed elsewhere first (the form is another open lesson's
    // too) completes this one when it's opened. Its own quiz can't be
    // taken before it opens.
    const quiz = found.quiz;
    if (takes && found.released && quiz.quizFormId) {
      const [done] = await db
        .select({ at: courseProgress.completedAt })
        .from(courseProgress)
        .where(
          and(
            eq(courseProgress.userId, user.id),
            eq(courseProgress.lessonId, lessonId),
          ),
        );
      if (!done?.at && (await passedQuiz(quiz.quizFormId, user.id)))
        return courseProgressService.writeProgress(found, viewer, user, {
          complete: true,
        });
    }
    const [shown] = await coursePublic.publicCourses([found.course]);
    return courseProgressService.progressOf(
      found.course,
      shown as PublicCourse,
      viewer,
      user,
    );
  }

  /** Where a lesson's video is, or whether it's done. */
  async function saveProgress(
    lessonId: string,
    viewer: AccessViewer,
    user: Learner,
    input: LessonProgressInput,
  ) {
    const found = await courseProgressService.lessonForLearner(
      lessonId,
      viewer,
      user.id,
    );
    // A lesson not open yet takes nothing (part B1).
    if (!found.released) throw new HTTPException(403, { message: notOpenYet });
    // Passing its quiz is the only way a quiz lesson is done.
    if (input.complete !== undefined && found.quiz.completeWhen === "quiz")
      throw new HTTPException(409, {
        message: "This lesson completes when you pass its quiz.",
      });
    return courseProgressService.writeProgress(found, viewer, user, input);
  }

  /**
   * A quiz passed (the forms service's listener): the open lessons it
   * completes, for this person, are done. Returns how many.
   */
  async function quizPassed(formId: string, userId: string) {
    const rows = await db
      .select({ id: courseLessons.id })
      .from(courseLessons)
      .where(
        and(
          eq(courseLessons.quizFormId, formId),
          eq(courseLessons.completeWhen, "quiz"),
        ),
      );
    if (rows.length === 0) return 0;
    const who = await viewerOf(db, userId);
    if (!who) return 0;
    let done = 0;
    for (const row of rows) {
      let found: Awaited<ReturnType<CourseProgressService["lessonForLearner"]>>;
      try {
        found = await courseProgressService.lessonForLearner(
          row.id,
          who.viewer,
          userId,
        );
      } catch (error) {
        // A lesson they can't open, or one not published: not theirs.
        if (error instanceof HTTPException) continue;
        throw error;
      }
      // Opened later, it's completed then (open, above).
      if (!found.released || found.quiz.quizFormId !== formId) continue;
      await courseProgressService.writeProgress(
        found,
        who.viewer,
        who.learner,
        { complete: true },
      );
      done++;
    }
    return done;
  }

  /**
   * Free with email: the audience's double opt-in for the account's
   * address. Already confirmed, they're in.
   */
  async function join(
    slug: string,
    viewer: AccessViewer,
    user: Learner,
    input: { consent: string; elapsedMs?: number; nickname?: string },
  ): Promise<{ state: CourseOfferState }> {
    const row = await rowBySlug(slug);
    if (row?.status !== "published") throw notFound();
    const access = readCourseAccess(row.access);
    if (opensCourse({ id: row.id, access }, viewer)) return { state: "open" };
    if (!access.email || !subscribe)
      throw new HTTPException(400, {
        message: "This course doesn't open with an email address.",
      });
    // Their own address first: a subscriber's isn't theirs until it is.
    if (!user.emailVerified) return { state: "verify" };
    const result = await subscribe({
      email: user.email,
      source: `course:${row.slug}`,
      ...input,
    });
    if (result.result === "sent") return { state: "email-sent" };
    await enrol(row, user.id, "email", null);
    return { state: "open" };
  }

  /** When a person's clock started in each course (for the viewer). */
  function clocksOf(userId: string) {
    return courseClocks(db, userId);
  }

  /**
   * Whether someone may read and take a form as a quiz (the forms
   * service's gate): yes for a form no lesson completes by, and for
   * staff; otherwise only while a lesson it completes is open to them
   * (a free preview, or one they have whose time has come). Signed out,
   * a lesson's quiz is shut.
   */
  async function quizOpenTo(formId: string, userId: string | null) {
    const attached = await db
      .select({ pageId: courseLessons.pageId })
      .from(courseLessons)
      .where(
        and(
          eq(courseLessons.quizFormId, formId),
          eq(courseLessons.completeWhen, "quiz"),
        ),
      );
    if (attached.length === 0) return true;
    if (!userId) return false;
    const who = await viewerOf(db, userId);
    if (!who) return false;
    if (who.viewer.staff) return true;
    const locks = await lessons.read();
    return attached.some(
      ({ pageId }) =>
        locks.previews.has(pageId) || !!locks.get(pageId)?.opens?.(who.viewer),
    );
  }

  /**
   * Turns a course's reminders (the nudge and lesson openings) off or
   * back on for one enrolment, from an email's link. Null for an
   * enrolment that's gone.
   */
  async function setReminders(enrolmentId: string, on: boolean) {
    const [saved] = await db
      .update(courseEnrolments)
      .set({
        remindersOffAt: on
          ? null
          : sql`coalesce(${courseEnrolments.remindersOffAt}, ${now().toISOString()}::timestamptz)`,
      })
      .where(eq(courseEnrolments.id, enrolmentId))
      .returning({ courseId: courseEnrolments.courseId });
    if (!saved) return null;
    const row = await rowById(saved.courseId);
    return { course: row.title, on };
  }

  /**
   * The courses a person's own grants open: an enrolment that grants
   * (email, an admin's), a store order that stands, or a confirmed email
   * for a course that opens with one.
   */
  function grantsOf(user: Learner) {
    return courseGrants(db, user);
  }

  return {
    open,
    saveProgress,
    quizPassed,
    join,
    clocksOf,
    quizOpenTo,
    setReminders,
    grantsOf,
  };
}

export type CourseLearner = ReturnType<typeof createCourseLearner>;
