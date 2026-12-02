/*
 * Course emails (PRD 99, part B1): a welcome, a lesson opening on its
 * timer, a nudge after a quiet week, and completion. The server ticks this
 * every few minutes. Each email is claimed in course_emails before it's
 * sent, on a unique (enrolment, kind, key), so a second run, or a second
 * server ticking at the same moment, finds the claim and sends nothing.
 * Without LOOPS_COURSE_TEMPLATE_ID nothing is claimed or sent.
 */
import {
  type CourseClock,
  coursePath,
  lessonRelease,
  opensCourse,
  pagePath,
  type ReleaseRule,
  readCourseAccess,
  readReleaseRule,
  releaseAt,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import type { Logger } from "../../lib/logger.js";
import type { TransactionalEmail } from "../auth/email.js";
import { viewerOf } from "./service.js";

const {
  courses,
  courseModules,
  courseLessons,
  courseEnrolments,
  courseCohorts,
  courseEmails,
  courseProgress,
  pages,
  user: users,
} = schema;

const hour = 3_600_000;
const day = 24 * hour;

/**
 * How far back each email looks. A welcome, a completion or an opening
 * older than `recent` (a server down for days) is let go rather than sent
 * late; a nudge goes after `quiet` without a visit, and not after `stale`.
 */
export const courseMailTimes = {
  recent: 2 * day,
  quiet: 7 * day,
  stale: 30 * day,
  // At most this many of each kind per run; the next run takes the rest.
  batch: 100,
} as const;

export type CourseMailKind = "welcome" | "lesson" | "nudge" | "completed";
export type CourseMailRun = { sent: number; failed: number; skipped: number };

type Recipient = {
  enrolmentId: string;
  userId: string;
  email: string;
  name: string;
  courseId: string;
  slug: string;
  title: string;
  access: unknown;
};

type TimedLesson = {
  id: string;
  title: string;
  path: string;
  release: ReleaseRule | null;
};

export function createCourseMail(
  db: Database,
  {
    send,
    ready,
    appOrigin,
    logger,
    now = () => new Date(),
  }: {
    send?: (message: TransactionalEmail) => Promise<unknown>;
    ready: boolean;
    appOrigin: string;
    logger?: Pick<Logger, "info" | "warn">;
    now?: () => Date;
  },
) {
  const origin = appOrigin.replace(/\/+$/, "");
  const firstName = (name: string) => name.trim().split(/\s+/)[0] || "there";

  /** Enrolments to write to: published courses, never an admin's own. */
  function recipients(where: SQL | undefined, limit: number) {
    return db
      .select({
        enrolmentId: courseEnrolments.id,
        userId: courseEnrolments.userId,
        email: users.email,
        name: users.name,
        courseId: courses.id,
        slug: courses.slug,
        title: courses.title,
        access: courses.access,
        enrolledAt: courseEnrolments.createdAt,
        lastActiveAt: courseEnrolments.lastActiveAt,
        cohortStartsAt: courseCohorts.startsAt,
      })
      .from(courseEnrolments)
      .innerJoin(courses, eq(courses.id, courseEnrolments.courseId))
      .innerJoin(users, eq(users.id, courseEnrolments.userId))
      .leftJoin(courseCohorts, eq(courseCohorts.id, courseEnrolments.cohortId))
      .where(
        and(
          eq(courses.status, "published"),
          ne(courseEnrolments.source, "staff"),
          where,
        ),
      )
      .orderBy(asc(courseEnrolments.createdAt))
      .limit(limit);
  }

  /** No email of this kind claimed for the enrolment yet (after `since`). */
  function unclaimed(kind: CourseMailKind, since?: SQL) {
    return sql`not exists (select 1 from ${courseEmails} where ${courseEmails.enrolmentId} = ${courseEnrolments.id} and ${courseEmails.kind} = ${kind}${since ? sql` and ${courseEmails.createdAt} > ${since}` : sql``})`;
  }

  /** The claim: true for the one run that made it. */
  async function claim(enrolmentId: string, kind: CourseMailKind, key = "") {
    const [made] = await db
      .insert(courseEmails)
      .values({
        id: crypto.randomUUID(),
        enrolmentId,
        kind,
        key,
        createdAt: now(),
      })
      .onConflictDoNothing()
      .returning({ id: courseEmails.id });
    return made?.id ?? null;
  }

  async function mark(id: string, status: "sent" | "failed" | "skipped") {
    await db
      .update(courseEmails)
      .set({ status, ...(status === "sent" ? { sentAt: now() } : {}) })
      .where(eq(courseEmails.id, id));
  }

  /** Whether the course still opens for them (a plan can lapse). */
  async function stillOpen(to: Recipient) {
    const who = await viewerOf(db, to.userId);
    return (
      !!who &&
      opensCourse(
        { id: to.courseId, access: readCourseAccess(to.access) },
        who.viewer,
      )
    );
  }

  /**
   * Claims, checks and sends one email. A claim another run holds sends
   * nothing; a send that fails is logged and not tried again, so nobody
   * gets one twice.
   */
  async function deliver(
    run: CourseMailRun,
    to: Recipient,
    kind: CourseMailKind,
    key: string,
    write: () => Promise<Pick<
      TransactionalEmail,
      "subject" | "body" | "url"
    > | null>,
    checkAccess = true,
  ) {
    const id = await claim(to.enrolmentId, kind, key);
    if (!id) return;
    const message =
      checkAccess && !(await stillOpen(to)) ? null : await write();
    if (!message) {
      await mark(id, "skipped");
      run.skipped++;
      return;
    }
    try {
      await send?.({
        kind: "course",
        email: to.email,
        name: firstName(to.name),
        ...message,
      });
      await mark(id, "sent");
      run.sent++;
    } catch (error) {
      await mark(id, "failed");
      run.failed++;
      logger?.warn(
        {
          errorName: error instanceof Error ? error.name : "Error",
          kind,
          courseId: to.courseId,
        },
        "A course email failed; it isn't tried again",
      );
    }
  }

  /** Each course's published lessons in outline order, with their timers. */
  async function lessonsOf(courseIds: readonly string[]) {
    const out = new Map<string, TimedLesson[]>();
    if (courseIds.length === 0) return out;
    const rows = await db
      .select({
        id: courseLessons.id,
        courseId: courseLessons.courseId,
        preview: courseLessons.preview,
        release: courseLessons.release,
        moduleRelease: courseModules.release,
        slug: pages.slug,
        title: pages.title,
        published: pages.published,
      })
      .from(courseLessons)
      .innerJoin(pages, eq(pages.id, courseLessons.pageId))
      .innerJoin(
        courseModules,
        and(
          eq(courseModules.id, courseLessons.moduleId),
          eq(courseModules.courseId, courseLessons.courseId),
        ),
      )
      .where(
        and(
          inArray(courseLessons.courseId, [...courseIds]),
          isNotNull(pages.publishedAt),
        ),
      )
      .orderBy(
        asc(courseModules.position),
        asc(courseModules.id),
        asc(courseLessons.position),
        asc(courseLessons.id),
      );
    for (const row of rows) {
      const shown = row.published as { title?: string } | null;
      out.set(row.courseId, [
        ...(out.get(row.courseId) ?? []),
        {
          id: row.id,
          title: shown?.title || row.title,
          path: pagePath(row.slug),
          release: row.preview
            ? null
            : lessonRelease(
                readReleaseRule(row.release),
                readReleaseRule(row.moduleRelease),
              ),
        },
      ]);
    }
    return out;
  }

  const clockOf = (row: {
    enrolledAt: Date;
    cohortStartsAt: Date | null;
  }): CourseClock => ({
    enrolledAt: row.enrolledAt.toISOString(),
    cohortStartsAt: row.cohortStartsAt?.toISOString() ?? null,
  });

  async function welcomes(run: CourseMailRun, at: number) {
    const rows = await recipients(
      and(
        gt(courseEnrolments.createdAt, new Date(at - courseMailTimes.recent)),
        unclaimed("welcome"),
      ),
      courseMailTimes.batch,
    );
    const lessons = await lessonsOf([...new Set(rows.map((r) => r.courseId))]);
    for (const row of rows) {
      const timed = (lessons.get(row.courseId) ?? []).some(
        (lesson) => lesson.release,
      );
      await deliver(run, row, "welcome", "", async () => ({
        subject: `Welcome to ${row.title}`,
        body: `You're enrolled in ${row.title}. Start whenever you're ready: your place is kept as you go.${timed ? " Some lessons open on a timetable, and we'll email you as each one opens." : ""}`,
        url: `${origin}${coursePath(row.slug)}`,
      }));
    }
  }

  async function completions(run: CourseMailRun, at: number) {
    const rows = await recipients(
      and(
        isNotNull(courseEnrolments.completedAt),
        sql`coalesce(${courseEnrolments.firstCompletedAt}, ${courseEnrolments.completedAt}) > ${new Date(at - courseMailTimes.recent)}`,
        unclaimed("completed"),
      ),
      courseMailTimes.batch,
    );
    for (const row of rows)
      await deliver(
        run,
        row,
        "completed",
        "",
        async () => ({
          subject: `You finished ${row.title}`,
          body: `You've completed every lesson in ${row.title}. Well done.`,
          url: `${origin}${coursePath(row.slug)}`,
        }),
        // Finished is finished, whatever their plan does next.
        false,
      );
  }

  async function nudges(run: CourseMailRun, at: number) {
    const rows = await recipients(
      and(
        isNull(courseEnrolments.completedAt),
        lte(
          courseEnrolments.lastActiveAt,
          new Date(at - courseMailTimes.quiet),
        ),
        gt(courseEnrolments.lastActiveAt, new Date(at - courseMailTimes.stale)),
        // Once per quiet spell: none claimed since they were last here.
        unclaimed("nudge", sql`${courseEnrolments.lastActiveAt}`),
      ),
      courseMailTimes.batch,
    );
    if (rows.length === 0) return;
    const lessons = await lessonsOf([...new Set(rows.map((r) => r.courseId))]);
    const done = await db
      .select({
        userId: courseProgress.userId,
        lessonId: courseProgress.lessonId,
      })
      .from(courseProgress)
      .where(
        and(
          inArray(courseProgress.userId, [
            ...new Set(rows.map((r) => r.userId)),
          ]),
          isNotNull(courseProgress.completedAt),
        ),
      );
    const finished = new Set(done.map((d) => `${d.userId}:${d.lessonId}`));
    for (const row of rows) {
      const clock = clockOf(row);
      // The first lesson open to them that they haven't done; with none
      // (they're waiting on a timer) there's nothing to nudge them to.
      const next = (lessons.get(row.courseId) ?? []).find((lesson) => {
        const opens = releaseAt(lesson.release, clock, at);
        return (
          opens !== null &&
          opens <= at &&
          !finished.has(`${row.userId}:${lesson.id}`)
        );
      });
      await deliver(
        run,
        row,
        "nudge",
        row.lastActiveAt.toISOString(),
        async () =>
          next
            ? {
                subject: `Pick up ${row.title} where you left off`,
                body: `It's been a week since your last lesson in ${row.title}. Next up: ${next.title}.`,
                url: `${origin}${next.path}`,
              }
            : null,
      );
    }
  }

  async function openings(run: CourseMailRun, at: number) {
    const since = at - courseMailTimes.recent;
    // Courses with a timer on any lesson or module.
    const timedCourses = await db
      .selectDistinct({ id: courseLessons.courseId })
      .from(courseLessons)
      .innerJoin(courses, eq(courses.id, courseLessons.courseId))
      .innerJoin(
        courseModules,
        and(
          eq(courseModules.id, courseLessons.moduleId),
          eq(courseModules.courseId, courseLessons.courseId),
        ),
      )
      .where(
        and(
          eq(courses.status, "published"),
          eq(courseLessons.preview, false),
          sql`(${courseLessons.release} is not null or ${courseModules.release} is not null)`,
        ),
      );
    if (timedCourses.length === 0) return;
    const ids = timedCourses.map((course) => course.id);
    const lessons = await lessonsOf(ids);
    const rows = await recipients(
      and(
        inArray(courseEnrolments.courseId, ids),
        isNull(courseEnrolments.completedAt),
        lte(courseEnrolments.createdAt, new Date(at)),
      ),
      // Every student of a timed course is looked at; only openings are
      // claimed, and those are few.
      100_000,
    );
    if (rows.length === 0) return;
    // Openings already claimed in the window, so they aren't tried again.
    const claimed = await db
      .select({ enrolmentId: courseEmails.enrolmentId, key: courseEmails.key })
      .from(courseEmails)
      .where(
        and(
          eq(courseEmails.kind, "lesson"),
          gt(courseEmails.createdAt, new Date(since - day)),
        ),
      );
    const taken = new Set(claimed.map((c) => `${c.enrolmentId}:${c.key}`));
    let claims = 0;
    for (const row of rows) {
      const clock = clockOf(row);
      const enrolled = row.enrolledAt.getTime();
      // Lessons that opened in the window, after they enrolled (one open
      // when they joined is the welcome's), by when they opened.
      const opened = new Map<number, TimedLesson[]>();
      for (const lesson of lessons.get(row.courseId) ?? []) {
        if (!lesson.release) continue;
        const opens = releaseAt(lesson.release, clock, at);
        if (opens === null || opens > at || opens <= since || opens <= enrolled)
          continue;
        opened.set(opens, [...(opened.get(opens) ?? []), lesson]);
      }
      for (const [opens, group] of opened) {
        const key = new Date(opens).toISOString();
        if (taken.has(`${row.enrolmentId}:${key}`)) continue;
        if (claims >= courseMailTimes.batch) return;
        claims++;
        const [first] = group;
        if (!first) continue;
        await deliver(run, row, "lesson", key, async () =>
          group.length === 1
            ? {
                subject: `New lesson open: ${first.title}`,
                body: `${first.title}, in ${row.title}, is open now.`,
                url: `${origin}${first.path}`,
              }
            : {
                subject: `${group.length} new lessons open in ${row.title}`,
                body: `These lessons in ${row.title} are open now:\n${group.map((lesson) => `- ${lesson.title}`).join("\n")}`,
                url: `${origin}${first.path}`,
              },
        );
      }
    }
  }

  return {
    ready,

    /**
     * One run: welcomes, openings, nudges and completions that are due.
     * Without the course template, nothing.
     */
    async tick(): Promise<CourseMailRun> {
      const run: CourseMailRun = { sent: 0, failed: 0, skipped: 0 };
      if (!ready || !send) return run;
      const at = now().getTime();
      await welcomes(run, at);
      await openings(run, at);
      await nudges(run, at);
      await completions(run, at);
      return run;
    },
  };
}

export type CourseMail = ReturnType<typeof createCourseMail>;
