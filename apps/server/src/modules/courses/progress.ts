/*
 * Learner progress computation, lesson access/timing checks, progress
 * persistence, offline plans, and completion certificates (PRD 99, parts A,
 * B1 & B2; PRD 137).
 */
import {
  type AccessViewer,
  type CertificateIssueInput,
  type CourseClock,
  type CourseOfferState,
  type CourseProgress,
  coursePath,
  coursePlans,
  type EnrolmentSource,
  type Learner,
  type LessonProgressInput,
  lessonRelease,
  lessonReleasedFor,
  nextLesson,
  type OfflinePlan,
  type OwnCertificate,
  offlineLessonsOf,
  opensCourse,
  opensOn,
  outlineVersion,
  type PublicCourse,
  pagePath,
  readCourseAccess,
  readReleaseRule,
  rulesOpen,
} from "@repo/contracts";
import { and, eq, inArray, sql } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import {
  newCertificateId,
  publicCertificate as readPublicCertificate,
  savedSiteName,
} from "./certificates.js";
import { siteTimeZone } from "./locks.js";
import type { CoursePublic } from "./public.js";
import {
  type CourseRow,
  type CoursesRuntime,
  courseCertificates,
  courseCohorts,
  courseEnrolments,
  courseLessons,
  courseModules,
  courseProgress,
  courses,
  finishedEvery,
  iso,
  liveQuizzes,
  notFound,
  pages,
  publishedLessonIds,
  quizOf,
  subscribers,
  users,
} from "./shared.js";

export function createCourseProgress(
  runtime: CoursesRuntime,
  coursePublic: CoursePublic,
) {
  const {
    db,
    now,
    enrolmentOf,
    enqueue,
    enrol,
    clockOf,
    timingOpens,
    certificateOf,
  } = runtime;

  /** How a person's access to a course comes about, for their enrolment. */
  function sourceOf(
    course: { id: string; access: ReturnType<typeof readCourseAccess> },
    viewer: AccessViewer,
  ): EnrolmentSource {
    const asVisitor = { ...viewer, staff: false };
    if (course.access.free && viewer.signedIn) return "free";
    if (rulesOpen(course.access, asVisitor)) return "plan";
    // Granted with no enrolment yet: a confirmed email, or a bundle's
    // order (whose enrolment grants nothing once the order is refunded).
    if (viewer.courses?.includes(course.id))
      return course.access.email ? "email" : "bundle";
    return "staff";
  }

  /** Whether the address has a confirmation on its way, for "check your email". */
  async function pendingEmail(email: string) {
    const [row] = await db
      .select({ status: subscribers.status, consentAt: subscribers.consentAt })
      .from(subscribers)
      .where(eq(subscribers.email, email.toLowerCase()));
    return row?.status === "pending" && row.consentAt !== null;
  }

  async function progressOf(
    row: CourseRow,
    course: PublicCourse,
    viewer: AccessViewer,
    user: Learner | null,
  ): Promise<CourseProgress> {
    const access = readCourseAccess(row.access);
    const open = opensCourse({ id: row.id, access }, viewer);
    let state: CourseOfferState = open
      ? "open"
      : !user
        ? "sign-in"
        : access.email
          ? !user.emailVerified
            ? "verify"
            : (await pendingEmail(user.email))
              ? "email-sent"
              : "email"
          : coursePlans(access).length
            ? "plan"
            : "closed";
    // Imported from another platform (part C2), on an address the account
    // hasn't verified: the course opens once it is.
    if (
      !open &&
      user &&
      !user.emailVerified &&
      state !== "verify" &&
      (await enrolmentOf(row.id, user.id))?.source === "import"
    )
      state = "verify";
    const empty: CourseProgress = {
      signedIn: !!user,
      state,
      plans: state === "plan" || state === "sign-in" ? coursePlans(access) : [],
      enrolled: false,
      enrolledAt: null,
      completed: [],
      positions: {},
      resume: null,
      completedAt: null,
      opensAt: {},
      cohort: null,
      quizzes: {},
      everyLessonDone: false,
    };
    if (!user) return empty;
    const [enrolment, rows, quizRows] = await Promise.all([
      enrolmentOf(row.id, user.id),
      db
        .select()
        .from(courseProgress)
        .where(
          and(
            eq(courseProgress.courseId, row.id),
            eq(courseProgress.userId, user.id),
          ),
        ),
      coursePublic.quizLessonRows([row.id]),
    ]);
    const [[cohort], ownCertificate] = await Promise.all([
      enrolment?.cohortId
        ? db
            .select()
            .from(courseCohorts)
            .where(eq(courseCohorts.id, enrolment.cohortId))
        : [],
      enrolment ? certificateOf(enrolment.id) : null,
    ]);
    const lessonIds = publishedLessonIds(course);
    const shown = new Set(lessonIds);
    const completed = rows
      .filter((one) => one.completedAt && shown.has(one.lessonId))
      .map((one) => one.lessonId);
    // Timed lessons not open to them yet (part B1): staff see them all,
    // someone without the course sees its offer instead, and a lesson
    // they've completed stays open.
    const opensAt: Record<string, string | null> = {};
    const timed = course.modules
      .flatMap((module) => module.lessons)
      .filter((lesson) => lesson.release);
    if (open && !viewer.staff && timed.length) {
      const clock: CourseClock = enrolment
        ? {
            enrolledAt: enrolment.createdAt.toISOString(),
            cohortStartsAt: iso(cohort?.startsAt ?? null),
            done: completed,
          }
        : await clockOf(row.id, null);
      const [at, zone] = [now().getTime(), await siteTimeZone(db)];
      for (const lesson of timed)
        if (!lessonReleasedFor(lesson.id, lesson.release, clock, at, zone))
          opensAt[lesson.id] = opensOn(lesson.release, clock, at, zone);
    }
    // The quiz of each lesson open to them (part B1): a lesson they can't
    // open names no form, so its questions can't be read or taken early.
    const previews = new Set(
      course.modules
        .flatMap((module) => module.lessons)
        .filter((lesson) => lesson.preview)
        .map((lesson) => lesson.id),
    );
    const live = await liveQuizzes(
      db,
      quizRows.map((one) => one.formId),
    );
    const quizzes: Record<string, string> = {};
    for (const one of quizRows)
      if (
        one.formId &&
        live.has(one.formId) &&
        shown.has(one.id) &&
        (viewer.staff || previews.has(one.id) || (open && !(one.id in opensAt)))
      )
        quizzes[one.id] = one.formId;
    const positions = Object.fromEntries(
      rows
        .filter((one) => shown.has(one.lessonId) && one.positionSeconds > 0)
        .map((one) => [one.lessonId, one.positionSeconds]),
    );
    const next =
      enrolment || completed.length
        ? nextLesson(course, completed, enrolment?.lastLessonId ?? null)
        : null;
    return {
      ...empty,
      enrolled: !!enrolment,
      enrolledAt: iso(enrolment?.createdAt ?? null),
      completed,
      positions,
      resume: next
        ? {
            lessonId: next.id,
            path: next.path,
            title: next.title,
            seconds: positions[next.id] ?? 0,
          }
        : null,
      completedAt: iso(enrolment?.completedAt ?? null),
      opensAt,
      cohort: cohort
        ? {
            id: cohort.id,
            name: cohort.name,
            startsAt: cohort.startsAt.toISOString(),
          }
        : null,
      quizzes,
      certificate: ownCertificate,
      everyLessonDone: !!finishedEvery(lessonIds, rows),
    };
  }

  /**
   * The lesson by id, with its course, for a learner's write, and whether
   * its timing has opened it for them yet (part B1).
   */
  async function lessonForLearner(
    lessonId: string,
    viewer: AccessViewer,
    userId: string | null,
  ) {
    const [found] = await db
      .select({
        lesson: courseLessons,
        course: courses,
        page: pages,
        moduleRelease: courseModules.release,
      })
      .from(courseLessons)
      .innerJoin(courses, eq(courses.id, courseLessons.courseId))
      .innerJoin(pages, eq(pages.id, courseLessons.pageId))
      .innerJoin(
        courseModules,
        and(
          eq(courseModules.id, courseLessons.moduleId),
          eq(courseModules.courseId, courseLessons.courseId),
        ),
      )
      .where(eq(courseLessons.id, lessonId));
    if (
      !found?.page.publishedAt ||
      (found.course.status !== "published" && !viewer.staff)
    )
      throw notFound("That lesson doesn't exist");
    const access = readCourseAccess(found.course.access);
    const open =
      opensCourse({ id: found.course.id, access }, viewer) ||
      (found.lesson.preview && found.course.status === "published");
    if (!open)
      throw new HTTPException(403, {
        message: "Enrol in the course to keep going.",
      });
    // How it completes: by its quiz only while that's a live quiz.
    const quiz = quizOf(
      found.lesson,
      await liveQuizzes(db, [found.lesson.quizFormId]),
    );
    // Free previews and staff never wait.
    const preview = found.lesson.preview && found.course.status === "published";
    const release =
      preview || viewer.staff
        ? null
        : lessonRelease(
            readReleaseRule(found.lesson.release),
            readReleaseRule(found.moduleRelease),
          );
    const released = await timingOpens(
      found.lesson.id,
      found.course.id,
      release,
      userId,
    );
    return { ...found, access, quiz, released };
  }

  type LearnerLesson = Awaited<ReturnType<typeof lessonForLearner>>;

  /**
   * Saves where a lesson's video is, or whether it's done, and finishes
   * the course when it's the last: a learner's tick, or a quiz passed.
   */
  async function writeProgress(
    found: LearnerLesson,
    viewer: AccessViewer,
    user: Learner,
    input: LessonProgressInput,
  ): Promise<CourseProgress> {
    const lessonId = found.lesson.id;
    const at = now();
    const [before] = await db
      .select()
      .from(courseProgress)
      .where(
        and(
          eq(courseProgress.userId, user.id),
          eq(courseProgress.lessonId, lessonId),
        ),
      );
    const completedAt =
      input.complete === undefined
        ? (before?.completedAt ?? null)
        : input.complete
          ? (before?.completedAt ?? at)
          : null;
    await db
      .insert(courseProgress)
      .values({
        userId: user.id,
        lessonId,
        courseId: found.course.id,
        positionSeconds: input.seconds ?? 0,
        completedAt,
        updatedAt: at,
      })
      .onConflictDoUpdate({
        target: [courseProgress.userId, courseProgress.lessonId],
        set: {
          ...(input.seconds !== undefined
            ? { positionSeconds: input.seconds }
            : {}),
          completedAt,
          updatedAt: at,
        },
      });
    const path = pagePath(found.page.slug);
    // Counted the first time it's done, never again when it's unticked
    // and ticked: the first completion is kept, and claimed once.
    if (completedAt && !before?.firstCompletedAt) {
      const [first] = await db
        .update(courseProgress)
        .set({ firstCompletedAt: completedAt })
        .where(
          and(
            eq(courseProgress.userId, user.id),
            eq(courseProgress.lessonId, lessonId),
            sql`${courseProgress.firstCompletedAt} is null`,
          ),
        )
        .returning({ lessonId: courseProgress.lessonId });
      if (first)
        enqueue(
          "course.lesson_completed",
          user.id,
          { course: found.course.id, lesson: lessonId },
          path,
        );
    }
    const course = { id: found.course.id, access: found.access };
    if (opensCourse(course, viewer))
      await enrol(found.course, user.id, sourceOf(course, viewer), lessonId);
    const [shown] = await coursePublic.publicCourses([found.course]);
    const progress = await progressOf(
      found.course,
      shown as PublicCourse,
      viewer,
      user,
    );
    // The last lesson done: the course is. Its completion is counted the
    // first time only, however often a lesson is unticked and ticked.
    const total = (shown as PublicCourse).totals.lessons;
    if (progress.enrolled && total > 0 && progress.completed.length >= total) {
      const [finished] = await db
        .update(courseEnrolments)
        .set({ completedAt: at })
        .where(
          and(
            eq(courseEnrolments.courseId, found.course.id),
            eq(courseEnrolments.userId, user.id),
            sql`${courseEnrolments.completedAt} is null`,
          ),
        )
        .returning({ id: courseEnrolments.id });
      if (finished) {
        const [first] = await db
          .update(courseEnrolments)
          .set({ firstCompletedAt: at })
          .where(
            and(
              eq(courseEnrolments.id, finished.id),
              sql`${courseEnrolments.firstCompletedAt} is null`,
            ),
          )
          .returning({ id: courseEnrolments.id });
        if (first)
          enqueue(
            "course.completed",
            user.id,
            { course: found.course.id },
            path,
          );
        return { ...progress, completedAt: at.toISOString() };
      }
    }
    // A lesson unticked after the end: the course isn't finished again
    // until it's done once more.
    if (progress.completedAt && progress.completed.length < total) {
      await db
        .update(courseEnrolments)
        .set({ completedAt: null })
        .where(
          and(
            eq(courseEnrolments.courseId, found.course.id),
            eq(courseEnrolments.userId, user.id),
          ),
        );
      return { ...progress, completedAt: null };
    }
    return progress;
  }

  /**
   * Whether a lesson's timing has opened it for this person (part B1):
   * free previews never wait. Comments (PRD 101, part B) read it so a
   * lesson that hasn't opened keeps its thread sealed too.
   */
  async function lessonReleased(lessonId: string, userId: string | null) {
    const [found] = await db
      .select({
        courseId: courseLessons.courseId,
        preview: courseLessons.preview,
        release: courseLessons.release,
        moduleRelease: courseModules.release,
      })
      .from(courseLessons)
      .innerJoin(
        courseModules,
        and(
          eq(courseModules.id, courseLessons.moduleId),
          eq(courseModules.courseId, courseLessons.courseId),
        ),
      )
      .where(eq(courseLessons.id, lessonId));
    if (!found || found.preview) return true;
    return timingOpens(
      lessonId,
      found.courseId,
      lessonRelease(
        readReleaseRule(found.release),
        readReleaseRule(found.moduleRelease),
      ),
      userId,
    );
  }

  /** A learner's place in a course: theirs alone. */
  async function progress(
    slug: string,
    viewer: AccessViewer,
    user: Learner | null,
  ) {
    const { row, course } = await coursePublic.shownCourse(slug, viewer.staff);
    return progressOf(row, course, viewer, user);
  }

  /**
   * What a member may save of a published course, or one module of it,
   * for offline (PRD 137): the published lessons whose timer has opened
   * for them, each with when its page was last published and its quiz;
   * timed lessons apart, never saved. Refused (403) unless the course is
   * open to them, and 404 for a course that isn't published or a module
   * it doesn't have. Each lesson is then fetched through the pages API,
   * which seals what they can't open as it always does.
   */
  async function offlinePlan(
    slug: string,
    viewer: AccessViewer,
    user: Learner,
    moduleId?: string,
  ): Promise<OfflinePlan> {
    const { row, course } = await coursePublic.shownCourse(slug, false);
    const current = await progressOf(row, course, viewer, user);
    if (current.state !== "open")
      throw new HTTPException(403, {
        message: "The course isn't open to this account",
      });
    const picked = offlineLessonsOf(course, current, moduleId);
    if (!picked)
      throw new HTTPException(404, {
        message: "The course has no module with that id",
      });
    const ids = picked.lessons.map((lesson) => lesson.id);
    const published = ids.length
      ? await db
          .select({ id: courseLessons.id, at: pages.publishedAt })
          .from(courseLessons)
          .innerJoin(pages, eq(pages.id, courseLessons.pageId))
          .where(inArray(courseLessons.id, ids))
      : [];
    const versionOf = new Map(
      published.map((one) => [one.id, iso(one.at) ?? ""]),
    );
    return {
      course: {
        id: row.id,
        slug: row.slug,
        title: course.title,
        path: coursePath(row.slug),
      },
      module: picked.module,
      outline: outlineVersion(course),
      lessons: picked.lessons.map((lesson) => ({
        ...lesson,
        version: versionOf.get(lesson.id) ?? "",
      })),
      timed: picked.timed,
    };
  }

  /**
   * The learner's certificate of a course they've finished (part B2):
   * issued the first time, once per enrolment, with the course's title,
   * teachers and length as they are now and the date they finished it
   * (their last first completion of a lesson published now). The name is
   * their account's, or one they give; asking again with a name changes
   * it on the same certificate. Refused while the course gives no
   * certificates or they haven't completed every lesson published now
   * (each counted the first time, so unticking one doesn't matter).
   */
  async function certificate(
    slug: string,
    viewer: AccessViewer,
    user: Learner,
    input: CertificateIssueInput,
  ): Promise<OwnCertificate> {
    const { row, course } = await coursePublic.shownCourse(slug, viewer.staff);
    if (!row.certificates)
      throw new HTTPException(403, {
        message: "This course doesn't give certificates",
      });
    const unfinished = () =>
      new HTTPException(409, {
        message: "Finish every lesson to get the certificate",
      });
    const enrolment = await enrolmentOf(row.id, user.id);
    if (!enrolment) throw unfinished();
    const existing = await certificateOf(enrolment.id);
    if (existing) {
      if (!input.name || input.name === existing.name) return existing;
      await db
        .update(courseCertificates)
        .set({ name: input.name })
        .where(eq(courseCertificates.id, existing.id));
      return { ...existing, name: input.name };
    }
    // Every lesson published now, each completed at least once: the
    // course finishing once isn't enough when lessons were added since.
    const firsts = await db
      .select({
        lessonId: courseProgress.lessonId,
        firstCompletedAt: courseProgress.firstCompletedAt,
      })
      .from(courseProgress)
      .where(
        and(
          eq(courseProgress.courseId, row.id),
          eq(courseProgress.userId, user.id),
        ),
      );
    const completedAt = finishedEvery(publishedLessonIds(course), firsts);
    if (!completedAt) throw unfinished();
    const [account] = await db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, user.id));
    const name = input.name ?? account?.name?.trim();
    if (!name)
      throw new HTTPException(400, {
        message: "Enter the name to put on it",
      });
    const issue = db.insert(courseCertificates).values({
      id: newCertificateId(),
      enrolmentId: enrolment.id,
      courseId: row.id,
      name: name.slice(0, 120),
      courseTitle: course.title,
      teachers: course.teachers.map((teacher) => teacher.name),
      lessons: course.totals.lessons,
      minutes: course.totals.minutes,
      completedAt,
      issuedAt: now(),
    });
    // Asked twice at once: the first one issues it, and a name given in
    // the second renames it, as asking again with a name always does
    // (without one, the name already on it stays).
    await (input.name
      ? issue.onConflictDoUpdate({
          target: courseCertificates.enrolmentId,
          set: { name: input.name },
        })
      : issue.onConflictDoNothing({
          target: courseCertificates.enrolmentId,
        }));
    return (await certificateOf(enrolment.id)) as OwnCertificate;
  }

  /**
   * A certificate as anyone with its link sees it (part B2), issued by
   * the site at `origin` under its name (the saved one when `name` isn't
   * given), or null.
   */
  function publicCertificate(
    id: string,
    site: { origin: string; name?: () => Promise<string> },
  ) {
    return readPublicCertificate(db, id, async () => ({
      name: await (site.name ?? (() => savedSiteName(db)))(),
      url: site.origin.replace(/\/+$/, ""),
    }));
  }

  return {
    sourceOf,
    progressOf,
    lessonForLearner,
    writeProgress,
    lessonReleased,
    progress,
    offlinePlan,
    certificate,
    publicCertificate,
  };
}

export type CourseProgressService = ReturnType<typeof createCourseProgress>;
