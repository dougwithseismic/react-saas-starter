/*
 * Course emails (PRD 99, part B1): a welcome, a lesson opening on its
 * timer, a nudge after a quiet week, and completion. The server ticks this
 * every few minutes. Each email is written, then claimed in course_emails
 * with its words before it's sent, on a unique (enrolment, kind, key), so
 * a second run, or a second server ticking at the same moment, finds the
 * claim and sends nothing. A send the provider was too busy for (429, 5xx, no
 * answer), or one a crash cut off, is tried again with the same words and
 * idempotency key, three tries at most; a refusal fails at once.
 *
 * Nobody suppressed from the newsletter (a bounce or complaint) or who
 * unsubscribed from it gets any of them. The nudge and lesson openings are
 * reminders, with a one-click link to turn them off for the course; the
 * welcome and completion are transactional. Without
 * email set up nothing is claimed or sent.
 *
 * Each kind reads only its own window of enrolments, newest first, by an
 * index: welcomes by when people enrolled, nudges by when the unfinished
 * were last here, completions by when they finished, and openings by the
 * enrolment or cohort dates that put a timed lesson's opening in the last
 * two days.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import {
  type CourseClock,
  coursePath,
  lessonRelease,
  lessonReleasedFor,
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
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import type { Logger } from "../../lib/logger.js";
import {
  emailFailureRetryable,
  type TransactionalEmail,
} from "../auth/email.js";
import { siteTimeZone } from "./locks.js";
import { viewerOf } from "./service.js";

const {
  courses,
  courseModules,
  courseLessons,
  courseEnrolments,
  courseCohorts,
  courseEmails,
  courseProgress,
  newsletterSuppressions,
  pages,
  subscribers,
  user: users,
} = schema;

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

/**
 * How far back each email looks. A welcome, a completion or an opening
 * older than `recent` (a server down for days) is let go rather than sent
 * late. A nudge goes once someone has been away `quiet`, and only within
 * a day of that, so switching the emails on doesn't nudge everyone who
 * ever went quiet.
 */
export const courseMailTimes = {
  recent: 2 * day,
  quiet: 7 * day,
  nudgeWindow: day,
  // At most this many of each kind per run; the next run takes the rest.
  batch: 100,
  // Openings' candidates read per course per run, newest first.
  candidates: 2_000,
  // Tries per email, the waits after the first and second, and when a
  // claim no run finished (a crash) is picked up again.
  tries: 3,
  backoff: [5 * minute, 20 * minute],
  stale: 15 * minute,
  // Claims are kept this long, then pruned.
  keep: 180 * day,
} as const;

export type CourseMailKind = "welcome" | "lesson" | "nudge" | "completed";
export type CourseMailRun = { sent: number; failed: number; skipped: number };
type Written = NonNullable<(typeof courseEmails.$inferSelect)["message"]>;
type Send = (
  message: TransactionalEmail,
  options?: { idempotencyKey?: string },
) => Promise<unknown>;

/** The reminders a link turns off: these two kinds only. */
const reminders: readonly CourseMailKind[] = ["nudge", "lesson"];

/* The reminders' one-click link ---------------------------------------------- */

function reminderMac(secret: string, enrolmentId: string) {
  return createHmac("sha256", secret)
    .update(`course-reminders:${enrolmentId}`)
    .digest("base64url");
}

/** The token in an enrolment's "turn off these reminders" link. */
export function courseReminderToken(secret: string, enrolmentId: string) {
  return `${enrolmentId}.${reminderMac(secret, enrolmentId)}`;
}

/** The enrolment a reminders link was made for; null if it's not one. */
export function readReminderToken(secret: string, token: string) {
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const enrolmentId = token.slice(0, dot);
  const given = Buffer.from(token.slice(dot + 1));
  const expected = Buffer.from(reminderMac(secret, enrolmentId));
  return given.length === expected.length && timingSafeEqual(given, expected)
    ? enrolmentId
    : null;
}

/** Deletes claims older than 180 days (the daily prune). Returns how many. */
export async function pruneCourseEmails(db: Database, now = new Date()) {
  const gone = await db
    .delete(courseEmails)
    .where(
      lt(
        courseEmails.createdAt,
        new Date(now.getTime() - courseMailTimes.keep),
      ),
    )
    .returning({ id: courseEmails.id });
  return gone.length;
}

/* The emails ------------------------------------------------------------------- */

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

/** The address isn't suppressed from, or unsubscribed from, the newsletter. */
const mailable = sql`not exists (select 1 from ${newsletterSuppressions} where ${newsletterSuppressions.email} = lower(${users.email}))
  and not exists (select 1 from ${subscribers} where ${subscribers.email} = lower(${users.email}) and ${subscribers.status} = 'unsubscribed')`;

export function createCourseMail(
  db: Database,
  {
    send,
    ready,
    appOrigin,
    secret,
    logger,
    now = () => new Date(),
  }: {
    send?: Send;
    ready: boolean;
    appOrigin: string;
    /** Signs the reminders' one-click links (BETTER_AUTH_SECRET). */
    secret: string;
    logger?: Pick<Logger, "info" | "warn">;
    now?: () => Date;
  },
) {
  const origin = appOrigin.replace(/\/+$/, "");
  const firstName = (name: string) => name.trim().split(/\s+/)[0] || "there";
  const offLink = (enrolmentId: string) =>
    `${origin}/email/course-reminders?token=${encodeURIComponent(courseReminderToken(secret, enrolmentId))}`;

  /**
   * Enrolments to write to, newest first by `order`: published courses,
   * never an admin's own, never a suppressed or unsubscribed address, and
   * for reminders never one that turned them off.
   */
  function recipients(
    kind: CourseMailKind,
    where: SQL | undefined,
    order: Parameters<typeof desc>[0],
    limit: number,
  ) {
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
        lastLessonId: courseEnrolments.lastLessonId,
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
          // Someone imported (part C2) hears nothing of their own accord
          // until they've opened a lesson here: never a welcome, and no
          // reminder or opening before then. An invitation is the owner's.
          kind === "welcome"
            ? ne(courseEnrolments.source, "import")
            : or(
                ne(courseEnrolments.source, "import"),
                isNotNull(courseEnrolments.lastLessonId),
              ),
          mailable,
          reminders.includes(kind)
            ? isNull(courseEnrolments.remindersOffAt)
            : undefined,
          where,
        ),
      )
      .orderBy(desc(order), asc(courseEnrolments.id))
      .limit(limit);
  }

  /** No email of this kind claimed for the enrolment yet (after `since`). */
  function unclaimed(kind: CourseMailKind, since?: SQL, key?: string) {
    return sql`not exists (select 1 from ${courseEmails} where ${courseEmails.enrolmentId} = ${courseEnrolments.id} and ${courseEmails.kind} = ${kind}${since ? sql` and ${courseEmails.createdAt} > ${since}` : sql``}${key !== undefined ? sql` and ${courseEmails.key} = ${key}` : sql``})`;
  }

  /**
   * The claim, with the words it sends (or `skipped` with none): its id
   * for the one run that made it, null if another run holds it.
   */
  async function claim(
    enrolmentId: string,
    kind: CourseMailKind,
    key: string,
    message: Written | null,
  ) {
    const at = now();
    const [made] = await db
      .insert(courseEmails)
      .values({
        id: crypto.randomUUID(),
        enrolmentId,
        kind,
        key,
        message,
        status: message ? "claimed" : "skipped",
        tries: message ? 1 : 0,
        triedAt: message ? at : null,
        createdAt: at,
      })
      .onConflictDoNothing()
      .returning({ id: courseEmails.id });
    return made?.id ?? null;
  }

  /**
   * Sends a claimed email (its try already counted) and records how it
   * went: sent; tried again later if the provider was busy and tries are left;
   * failed otherwise.
   */
  async function transmit(
    run: CourseMailRun,
    id: string,
    to: { email: string; name: string; courseId: string },
    kind: string,
    message: Written,
    tries: number,
  ) {
    try {
      await send?.(
        {
          kind: "course",
          email: to.email,
          name: firstName(to.name),
          ...message,
        },
        // The provider sends one email per key, however often a retry posts it.
        { idempotencyKey: `course-email-${id}` },
      );
      await db
        .update(courseEmails)
        .set({ status: "sent", sentAt: now(), nextAt: null })
        .where(eq(courseEmails.id, id));
      run.sent++;
    } catch (error) {
      const again =
        emailFailureRetryable(error) && tries < courseMailTimes.tries;
      // 5 minutes after the first try, 20 after the second.
      const wait =
        courseMailTimes.backoff[tries - 1] ?? courseMailTimes.backoff[1];
      await db
        .update(courseEmails)
        .set(
          again
            ? { status: "retry", nextAt: new Date(now().getTime() + wait) }
            : { status: "failed", nextAt: null },
        )
        .where(eq(courseEmails.id, id));
      if (!again) run.failed++;
      logger?.warn(
        {
          errorName: error instanceof Error ? error.name : "Error",
          kind,
          courseId: to.courseId,
          tries,
        },
        again
          ? "A course email failed; it's tried again shortly"
          : "A course email failed; it isn't tried again",
      );
    }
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
   * Writes, claims and sends one email. A claim another run holds sends
   * nothing; one with nothing to say (they lost the course, or have
   * nothing to pick up) is claimed as skipped.
   */
  async function deliver(
    run: CourseMailRun,
    to: Recipient,
    kind: CourseMailKind,
    key: string,
    write: () => Omit<Written, "unsubscribeUrl"> | null,
    checkAccess = true,
  ) {
    const words = checkAccess && !(await stillOpen(to)) ? null : write();
    const message: Written | null = words
      ? {
          ...words,
          ...(reminders.includes(kind)
            ? { unsubscribeUrl: offLink(to.enrolmentId) }
            : {}),
        }
      : null;
    const id = await claim(to.enrolmentId, kind, key, message);
    if (!id) return;
    if (!message) {
      run.skipped++;
      return;
    }
    await transmit(run, id, to, kind, message, 1);
  }

  /**
   * Emails tried before and due again, and claims a crash left unsent,
   * each taken by one run (the update that claims it), with the words it
   * was written with. One that's since been suppressed, unsubscribed or
   * had its reminders turned off is skipped.
   */
  async function retries(run: CourseMailRun) {
    const at = now();
    const staleBefore = new Date(at.getTime() - courseMailTimes.stale);
    const due = or(
      and(eq(courseEmails.status, "retry"), lte(courseEmails.nextAt, at)),
      and(
        eq(courseEmails.status, "claimed"),
        lt(
          sql`coalesce(${courseEmails.triedAt}, ${courseEmails.createdAt})`,
          staleBefore,
        ),
      ),
    );
    const rows = await db
      .select({
        id: courseEmails.id,
        kind: courseEmails.kind,
        message: courseEmails.message,
        tries: courseEmails.tries,
        email: users.email,
        name: users.name,
        courseId: courseEnrolments.courseId,
        blocked: sql<boolean>`not (${mailable}) or (${courseEmails.kind} in ('nudge', 'lesson') and ${courseEnrolments.remindersOffAt} is not null)`,
      })
      .from(courseEmails)
      .innerJoin(
        courseEnrolments,
        eq(courseEnrolments.id, courseEmails.enrolmentId),
      )
      .innerJoin(users, eq(users.id, courseEnrolments.userId))
      .where(due)
      .orderBy(asc(courseEmails.createdAt))
      .limit(courseMailTimes.batch);
    for (const row of rows) {
      const stop =
        row.blocked || !row.message || row.tries >= courseMailTimes.tries;
      const [taken] = await db
        .update(courseEmails)
        .set(
          stop
            ? {
                status: row.blocked ? "skipped" : "failed",
                nextAt: null,
              }
            : {
                status: "claimed",
                tries: sql`${courseEmails.tries} + 1`,
                triedAt: at,
                nextAt: null,
              },
        )
        .where(and(eq(courseEmails.id, row.id), due))
        .returning({ tries: courseEmails.tries });
      if (!taken) continue;
      if (stop) {
        if (row.blocked) run.skipped++;
        else run.failed++;
        continue;
      }
      await transmit(
        run,
        row.id,
        row,
        row.kind,
        row.message as Written,
        taken.tries,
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

  /**
   * The lessons these people have touched in these courses: completed
   * ones, and every one they've started (a saved place or a tick).
   */
  async function touched(
    userIds: readonly string[],
    courseIds: readonly string[],
  ) {
    const done = new Set<string>();
    const started = new Set<string>();
    if (userIds.length === 0) return { done, started };
    const rows = await db
      .select({
        userId: courseProgress.userId,
        lessonId: courseProgress.lessonId,
        completedAt: courseProgress.completedAt,
      })
      .from(courseProgress)
      .where(
        and(
          inArray(courseProgress.userId, [...new Set(userIds)]),
          inArray(courseProgress.courseId, [...new Set(courseIds)]),
        ),
      );
    for (const row of rows) {
      const key = `${row.userId}:${row.lessonId}`;
      started.add(key);
      if (row.completedAt) done.add(key);
    }
    return { done, started };
  }

  const clockOf = (
    row: { enrolledAt: Date; cohortStartsAt: Date | null; userId: string },
    lessons: readonly TimedLesson[],
    done: ReadonlySet<string>,
  ): CourseClock => ({
    enrolledAt: row.enrolledAt.toISOString(),
    cohortStartsAt: row.cohortStartsAt?.toISOString() ?? null,
    done: lessons
      .filter((lesson) => done.has(`${row.userId}:${lesson.id}`))
      .map((lesson) => lesson.id),
  });

  async function welcomes(run: CourseMailRun, at: number) {
    const rows = await recipients(
      "welcome",
      and(
        gt(courseEnrolments.createdAt, new Date(at - courseMailTimes.recent)),
        unclaimed("welcome"),
      ),
      courseEnrolments.createdAt,
      courseMailTimes.batch,
    );
    const lessons = await lessonsOf([...new Set(rows.map((r) => r.courseId))]);
    for (const row of rows) {
      const timed = (lessons.get(row.courseId) ?? []).some(
        (lesson) => lesson.release,
      );
      await deliver(run, row, "welcome", "", () => ({
        subject: `Welcome to ${row.title}`,
        body: `You're enrolled in ${row.title}. Start whenever you're ready: your place is kept as you go.${timed ? " Some lessons open on a timetable, and we'll email you as each one opens." : ""}`,
        url: `${origin}${coursePath(row.slug)}`,
      }));
    }
  }

  async function completions(run: CourseMailRun, at: number) {
    const rows = await recipients(
      "completed",
      and(
        gt(courseEnrolments.completedAt, new Date(at - courseMailTimes.recent)),
        unclaimed("completed"),
      ),
      courseEnrolments.completedAt,
      courseMailTimes.batch,
    );
    for (const row of rows)
      await deliver(
        run,
        row,
        "completed",
        "",
        () => ({
          subject: `You finished ${row.title}`,
          body: `You've completed every lesson in ${row.title}. Well done.`,
          url: `${origin}${coursePath(row.slug)}`,
        }),
        // Finished is finished, whatever their plan does next.
        false,
      );
  }

  async function nudges(run: CourseMailRun, at: number, zone: string) {
    const quietSince = at - courseMailTimes.quiet;
    const rows = await recipients(
      "nudge",
      and(
        isNull(courseEnrolments.completedAt),
        lte(courseEnrolments.lastActiveAt, new Date(quietSince)),
        gt(
          courseEnrolments.lastActiveAt,
          new Date(quietSince - courseMailTimes.nudgeWindow),
        ),
        // Once per quiet spell: none claimed since they were last here.
        unclaimed("nudge", sql`${courseEnrolments.lastActiveAt}`),
      ),
      courseEnrolments.lastActiveAt,
      courseMailTimes.batch,
    );
    if (rows.length === 0) return;
    const ids = [...new Set(rows.map((r) => r.courseId))];
    const lessons = await lessonsOf(ids);
    const { done } = await touched(
      rows.map((r) => r.userId),
      ids,
    );
    for (const row of rows) {
      const outline = lessons.get(row.courseId) ?? [];
      const clock = clockOf(row, outline, done);
      // The first lesson open to them that they haven't done; with none
      // (they're waiting on a timer) there's nothing to nudge them to.
      const next = outline.find(
        (lesson) =>
          !done.has(`${row.userId}:${lesson.id}`) &&
          lessonReleasedFor(lesson.id, lesson.release, clock, at, zone),
      );
      // Enrolled (an admin's, say) and never begun: no "last lesson".
      const begun = !!row.lastLessonId || (clock.done?.length ?? 0) > 0;
      await deliver(run, row, "nudge", row.lastActiveAt.toISOString(), () =>
        next
          ? begun
            ? {
                subject: `Pick up ${row.title} where you left off`,
                body: `It's been a week since your last lesson in ${row.title}. Next up: ${next.title}.`,
                url: `${origin}${next.path}`,
              }
            : {
                subject: `Your first lesson in ${row.title} is waiting`,
                body: `You haven't started ${row.title} yet. Your first lesson is ready whenever you are: ${next.title}.`,
                url: `${origin}${next.path}`,
              }
          : null,
      );
    }
  }

  /**
   * The enrolments a rule could have opened a lesson for in (since, at]:
   * N calendar days after a moment opens within a day either side of N
   * days later (time zones and daylight saving), so the moment is read in
   * that band. Exact openings are worked out afterwards.
   */
  function openedBy(rule: ReleaseRule, since: number, at: number): SQL | null {
    if (rule.after === "date") {
      const opens = Date.parse(rule.at);
      if (!(opens > since && opens <= at)) return null;
      // Everyone who enrolled before the date and hasn't had it yet.
      return and(
        lt(courseEnrolments.createdAt, new Date(opens)),
        unclaimed("lesson", undefined, new Date(opens).toISOString()),
      ) as SQL;
    }
    const band = (column: Parameters<typeof gt>[0]) =>
      rule.days === 0
        ? and(gt(column, new Date(since)), lte(column, new Date(at)))
        : and(
            gt(column, new Date(since - rule.days * day - 2 * hour)),
            lte(column, new Date(at - (rule.days - 1) * day + 2 * hour)),
          );
    if (rule.after === "enrolment")
      // On the day they enrol is the welcome's, not an opening.
      return rule.days === 0 ? null : (band(courseEnrolments.createdAt) as SQL);
    // A cohort's start, or, without a cohort, when they enrolled.
    return or(
      band(courseCohorts.startsAt),
      rule.days === 0
        ? undefined
        : and(
            isNull(courseEnrolments.cohortId),
            band(courseEnrolments.createdAt),
          ),
    ) as SQL;
  }

  async function openings(run: CourseMailRun, at: number, zone: string) {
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
    const lessons = await lessonsOf(timedCourses.map((course) => course.id));
    let claims = 0;
    for (const [courseId, outline] of lessons) {
      // Each distinct rule's band of enrolments, read together.
      const rules = new Map<string, ReleaseRule>();
      for (const lesson of outline)
        if (lesson.release)
          rules.set(JSON.stringify(lesson.release), lesson.release);
      const bands = [...rules.values()]
        .map((rule) => openedBy(rule, since, at))
        .filter((band): band is SQL => band !== null);
      if (bands.length === 0) continue;
      const rows = await recipients(
        "lesson",
        and(
          eq(courseEnrolments.courseId, courseId),
          isNull(courseEnrolments.completedAt),
          lte(courseEnrolments.createdAt, new Date(at)),
          or(...bands),
        ),
        courseEnrolments.createdAt,
        courseMailTimes.candidates,
      );
      if (rows.length === 0) continue;
      const enrolmentIds = rows.map((row) => row.enrolmentId);
      // Openings already claimed in the window, so they aren't tried again.
      const [claimed, { done, started }] = await Promise.all([
        db
          .select({
            enrolmentId: courseEmails.enrolmentId,
            key: courseEmails.key,
          })
          .from(courseEmails)
          .where(
            and(
              inArray(courseEmails.enrolmentId, enrolmentIds),
              eq(courseEmails.kind, "lesson"),
              gt(courseEmails.createdAt, new Date(since - day)),
            ),
          ),
        touched(
          rows.map((row) => row.userId),
          [courseId],
        ),
      ]);
      const taken = new Set(claimed.map((c) => `${c.enrolmentId}:${c.key}`));
      for (const row of rows) {
        const clock = clockOf(row, outline, done);
        const enrolled = row.enrolledAt.getTime();
        // Lessons that opened in the window, after they enrolled (one open
        // when they joined is the welcome's), that they haven't started
        // or finished, by when they opened.
        const opened = new Map<number, TimedLesson[]>();
        for (const lesson of outline) {
          if (!lesson.release) continue;
          if (started.has(`${row.userId}:${lesson.id}`)) continue;
          if (row.lastLessonId === lesson.id) continue;
          const opens = releaseAt(lesson.release, clock, at, zone);
          if (opens > at || opens <= since || opens <= enrolled) continue;
          opened.set(opens, [...(opened.get(opens) ?? []), lesson]);
        }
        for (const [opens, group] of opened) {
          const key = new Date(opens).toISOString();
          if (taken.has(`${row.enrolmentId}:${key}`)) continue;
          if (claims >= courseMailTimes.batch) return;
          claims++;
          const [first] = group;
          if (!first) continue;
          await deliver(run, row, "lesson", key, () =>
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
  }

  return {
    ready,

    /**
     * One run: retries that are due, then welcomes, openings, nudges and
     * completions. Without the course template, nothing.
     */
    async tick(): Promise<CourseMailRun> {
      const run: CourseMailRun = { sent: 0, failed: 0, skipped: 0 };
      if (!ready || !send) return run;
      const at = now().getTime();
      const zone = await siteTimeZone(db);
      await retries(run);
      await welcomes(run, at);
      await openings(run, at, zone);
      await nudges(run, at, zone);
      await completions(run, at);
      return run;
    },
  };
}

export type CourseMail = ReturnType<typeof createCourseMail>;
