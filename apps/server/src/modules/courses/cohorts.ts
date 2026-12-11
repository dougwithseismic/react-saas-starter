/*
 * Course cohorts and Students tab management (PRD 99, part B1).
 */
import {
  type Cohort,
  type CohortInput,
  type CohortUpdate,
  type CourseStudents,
  type CourseStudentsQuery,
  cohortInputSchema,
  courseStudentLimit,
  type EnrolmentSource,
  type StudentEnrolInput,
  type StudentUpdateInput,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  or,
  type SQL,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { fullView, type Privacy, sampleRow } from "../../lib/demo-privacy.js";
import type { CoursePublic } from "./public.js";
import {
  type CoursesRuntime,
  courseCertificates,
  courseCohorts,
  courseEnrolments,
  courseProgress,
  enrollingClash,
  enrollingCohort,
  formQuizAttempts,
  iso,
  type Published,
  users,
} from "./shared.js";

export function createCourseCohorts(
  runtime: CoursesRuntime,
  coursePublic: CoursePublic,
) {
  const { db, lessons, now, rowById } = runtime;

  /** A course's cohorts by start date, with how many are in each. */
  async function cohortsOf(courseId: string): Promise<Cohort[]> {
    const rows = await db
      .select({
        cohort: courseCohorts,
        students: sql<number>`(select count(*)::int from ${courseEnrolments} where ${courseEnrolments.cohortId} = ${courseCohorts.id})`,
      })
      .from(courseCohorts)
      .where(eq(courseCohorts.courseId, courseId))
      .orderBy(asc(courseCohorts.startsAt), asc(courseCohorts.id));
    return rows.map(({ cohort, students }) => ({
      id: cohort.id,
      name: cohort.name,
      startsAt: cohort.startsAt.toISOString(),
      enrolling: cohort.enrolling,
      students,
    }));
  }

  /** Throws unless the cohort is this course's; null is none. */
  async function checkCohort(courseId: string, cohortId: string | null) {
    if (cohortId === null) return null;
    const [found] = await db
      .select({ id: courseCohorts.id })
      .from(courseCohorts)
      .where(
        and(
          eq(courseCohorts.id, cohortId),
          eq(courseCohorts.courseId, courseId),
        ),
      );
    if (!found)
      throw new HTTPException(404, {
        message: "That cohort isn't this course's",
      });
    return found.id;
  }

  async function cohortRow(courseId: string, cohortId: string) {
    const [found] = (await cohortsOf(courseId)).filter(
      (cohort) => cohort.id === cohortId,
    );
    if (!found)
      throw new HTTPException(404, { message: "That cohort doesn't exist" });
    return found;
  }

  async function cohorts(courseId: string) {
    await rowById(courseId);
    return cohortsOf(courseId);
  }

  async function createCohort(courseId: string, raw: CohortInput) {
    const input = cohortInputSchema.parse(raw);
    await rowById(courseId);
    const id = crypto.randomUUID();
    const at = now();
    await db
      .transaction(async (tx) => {
        // One enrolling cohort per course: this one takes over.
        if (input.enrolling)
          await tx
            .update(courseCohorts)
            .set({ enrolling: false, updatedAt: at })
            .where(
              and(
                eq(courseCohorts.courseId, courseId),
                eq(courseCohorts.enrolling, true),
              ),
            );
        await tx.insert(courseCohorts).values({
          id,
          courseId,
          name: input.name,
          startsAt: new Date(input.startsAt),
          enrolling: input.enrolling,
          createdAt: at,
          updatedAt: at,
        });
      })
      .catch(enrollingClash);
    lessons.forget();
    return cohortRow(courseId, id);
  }

  async function updateCohort(
    courseId: string,
    cohortId: string,
    input: CohortUpdate,
  ) {
    await cohortRow(courseId, cohortId);
    const at = now();
    await db
      .transaction(async (tx) => {
        if (input.enrolling)
          await tx
            .update(courseCohorts)
            .set({ enrolling: false, updatedAt: at })
            .where(
              and(
                eq(courseCohorts.courseId, courseId),
                eq(courseCohorts.enrolling, true),
              ),
            );
        await tx
          .update(courseCohorts)
          .set({
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.startsAt !== undefined
              ? { startsAt: new Date(input.startsAt) }
              : {}),
            ...(input.enrolling !== undefined
              ? { enrolling: input.enrolling }
              : {}),
            updatedAt: at,
          })
          .where(
            and(
              eq(courseCohorts.id, cohortId),
              eq(courseCohorts.courseId, courseId),
            ),
          );
      })
      .catch(enrollingClash);
    lessons.forget();
    return cohortRow(courseId, cohortId);
  }

  /** Deletes a cohort; its students stay enrolled, in no cohort. */
  async function removeCohort(courseId: string, cohortId: string) {
    await cohortRow(courseId, cohortId);
    await db
      .delete(courseCohorts)
      .where(
        and(
          eq(courseCohorts.id, cohortId),
          eq(courseCohorts.courseId, courseId),
        ),
      );
    lessons.forget();
    return { cohorts: await cohortsOf(courseId) };
  }

  /**
   * Moves everyone in no cohort into one (Admin → Courses), so a cohort
   * timer counts from its start for them too. Returns how many moved.
   */
  async function moveCohortless(courseId: string, cohortId: string) {
    await cohortRow(courseId, cohortId);
    const moved = await db
      .update(courseEnrolments)
      .set({ cohortId })
      .where(
        and(
          eq(courseEnrolments.courseId, courseId),
          isNull(courseEnrolments.cohortId),
        ),
      )
      .returning({ id: courseEnrolments.id });
    lessons.forget();
    return { moved: moved.length, cohorts: await cohortsOf(courseId) };
  }

  /** The Students tab: who's enrolled, newest first, with their progress. */
  async function students(
    courseId: string,
    query: CourseStudentsQuery = {},
    privacy: Privacy = fullView,
  ): Promise<CourseStudents> {
    await rowById(courseId);
    const filters: SQL[] = [eq(courseEnrolments.courseId, courseId)];
    if (query.q) {
      const term = `%${query.q.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;
      filters.push(
        or(ilike(users.name, term), ilike(users.email, term)) as SQL,
      );
      // A read-only account's search matches only the demo's students.
      if (privacy.limitsSearch(query.q))
        filters.push(
          or(
            sampleRow(courseEnrolments.id),
            sampleRow(courseEnrolments.userId),
          ) as SQL,
        );
    }
    if (query.cohort === "none")
      filters.push(isNull(courseEnrolments.cohortId));
    else if (query.cohort)
      filters.push(eq(courseEnrolments.cohortId, query.cohort));
    const where = and(...filters);
    const [rows, [matched], courseCohortsList, outline, quizRows] =
      await Promise.all([
        db
          .select({
            enrolment: courseEnrolments,
            name: users.name,
            email: users.email,
            certificate: courseCertificates.id,
          })
          .from(courseEnrolments)
          .innerJoin(users, eq(users.id, courseEnrolments.userId))
          .leftJoin(
            courseCertificates,
            eq(courseCertificates.enrolmentId, courseEnrolments.id),
          )
          .where(where)
          .orderBy(desc(courseEnrolments.createdAt), asc(courseEnrolments.id))
          .limit(courseStudentLimit),
        db
          .select({ total: count() })
          .from(courseEnrolments)
          .innerJoin(users, eq(users.id, courseEnrolments.userId))
          .where(where),
        cohortsOf(courseId),
        coursePublic.publishedOutline([courseId]),
        coursePublic.quizLessonRows([courseId]),
      ]);
    const published = (outline.get(courseId) ?? []).flatMap(
      (module) => module.lessons,
    );
    const shown = new Set(published.map((lesson) => lesson.id));
    const quizLessons = quizRows
      .filter((lesson) => shown.has(lesson.id))
      .map((lesson) => ({
        id: lesson.id,
        title: (lesson.published as Published)?.title || lesson.title,
        quizFormId: lesson.formId,
      }));
    const people = rows.map((row) => row.enrolment.userId);
    const [done, tries] = await Promise.all([
      people.length && published.length
        ? db
            .select({
              userId: courseProgress.userId,
              done: sql<number>`count(*)::int`,
            })
            .from(courseProgress)
            .where(
              and(
                eq(courseProgress.courseId, courseId),
                inArray(courseProgress.userId, people),
                inArray(
                  courseProgress.lessonId,
                  published.map((lesson) => lesson.id),
                ),
                isNotNull(courseProgress.completedAt),
              ),
            )
            .groupBy(courseProgress.userId)
        : [],
      people.length && quizLessons.length
        ? db
            .select({
              userId: formQuizAttempts.userId,
              formId: formQuizAttempts.formId,
              best: sql<number>`max(${formQuizAttempts.score})::int`,
              passed: sql<boolean>`bool_or(${formQuizAttempts.passed})`,
              attempts: sql<number>`count(*)::int`,
            })
            .from(formQuizAttempts)
            .where(
              and(
                inArray(formQuizAttempts.userId, people),
                inArray(
                  formQuizAttempts.formId,
                  quizLessons.map((lesson) => lesson.quizFormId as string),
                ),
              ),
            )
            .groupBy(formQuizAttempts.userId, formQuizAttempts.formId)
        : [],
    ]);
    return {
      students: rows.map(({ enrolment, name, email, certificate }) => ({
        enrolmentId: enrolment.id,
        userId: enrolment.userId,
        name: privacy.name(name, enrolment.id, enrolment.userId),
        email: privacy.email(email, enrolment.id, enrolment.userId),
        source: enrolment.source as EnrolmentSource,
        cohortId: enrolment.cohortId,
        enrolledAt: enrolment.createdAt.toISOString(),
        lastActiveAt: enrolment.lastActiveAt.toISOString(),
        completedAt: iso(enrolment.completedAt),
        done: done.find((one) => one.userId === enrolment.userId)?.done ?? 0,
        certificate: !!certificate,
        quizzes: quizLessons.flatMap((lesson) => {
          const tried = tries.find(
            (one) =>
              one.userId === enrolment.userId &&
              one.formId === lesson.quizFormId,
          );
          return tried
            ? [
                {
                  lessonId: lesson.id,
                  best: tried.best,
                  passed: tried.passed,
                  attempts: tried.attempts,
                },
              ]
            : [];
        }),
      })),
      total: matched?.total ?? 0,
      lessons: published.length,
      cohorts: courseCohortsList,
      quizLessons: quizLessons.map(({ id, title }) => ({ id, title })),
    };
  }

  /**
   * An admin enrolling someone by their account's email: a grant, so
   * the course opens for them whatever its rules say. Someone already
   * enrolled keeps their progress and becomes an admin's enrolment.
   */
  async function enrolStudent(courseId: string, input: StudentEnrolInput) {
    await rowById(courseId);
    const [person] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(sql`lower(${users.email})`, input.email.toLowerCase()));
    if (!person)
      throw new HTTPException(404, {
        message: "No account uses that email. They sign up first.",
      });
    const cohortId =
      input.cohortId === undefined
        ? undefined
        : await checkCohort(courseId, input.cohortId);
    const at = now();
    const [saved] = await db
      .insert(courseEnrolments)
      .values({
        id: crypto.randomUUID(),
        courseId,
        userId: person.id,
        source: "admin",
        createdAt: at,
        lastActiveAt: at,
        cohortId: cohortId === undefined ? enrollingCohort(courseId) : cohortId,
      })
      .onConflictDoUpdate({
        target: [courseEnrolments.courseId, courseEnrolments.userId],
        set: {
          source: "admin",
          ...(cohortId !== undefined ? { cohortId } : {}),
        },
      })
      .returning({ id: courseEnrolments.id });
    return { enrolmentId: (saved as { id: string }).id };
  }

  /** Moves someone to one of the course's cohorts, or out of every one. */
  async function updateStudent(
    courseId: string,
    enrolmentId: string,
    input: StudentUpdateInput,
  ) {
    const cohortId = await checkCohort(courseId, input.cohortId);
    const [saved] = await db
      .update(courseEnrolments)
      .set({ cohortId })
      .where(
        and(
          eq(courseEnrolments.id, enrolmentId),
          eq(courseEnrolments.courseId, courseId),
        ),
      )
      .returning({ id: courseEnrolments.id });
    if (!saved)
      throw new HTTPException(404, { message: "They aren't enrolled" });
    return { enrolmentId: saved.id };
  }

  /**
   * Takes someone off the course: their enrolment (and an admin's grant)
   * goes; their lesson progress stays for if they come back.
   */
  async function removeStudent(courseId: string, enrolmentId: string) {
    const [gone] = await db
      .delete(courseEnrolments)
      .where(
        and(
          eq(courseEnrolments.id, enrolmentId),
          eq(courseEnrolments.courseId, courseId),
        ),
      )
      .returning({ id: courseEnrolments.id });
    if (!gone)
      throw new HTTPException(404, { message: "They aren't enrolled" });
    return { enrolmentId: gone.id };
  }

  return {
    cohortsOf,
    cohorts,
    createCohort,
    updateCohort,
    removeCohort,
    moveCohortless,
    students,
    enrolStudent,
    updateStudent,
    removeStudent,
  };
}

export type CourseCohorts = ReturnType<typeof createCourseCohorts>;
