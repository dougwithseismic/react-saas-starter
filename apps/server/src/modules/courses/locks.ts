/*
 * Lessons' locks (PRD 99, part A). A lesson that isn't a free preview is
 * sealed like a page behind a paywall (PRD 94): the pages service reads
 * these in place of the page's own setting, so the page, its translations,
 * a test's variant, a preview link, search and the llms files all get only
 * what this visitor may see. A draft course's lessons open for staff alone.
 *
 * A timed lesson (part B1) stays sealed, even to someone with the course,
 * until its rule opens it for them: from their own enrolment and cohort
 * (the viewer's `courseClocks`), or, before they've enrolled, from now and
 * the cohort they'd join. Days are calendar days in the site's time zone,
 * and a lesson they've completed never locks again.
 */
import {
  type AccessViewer,
  type CourseClock,
  courseLockRule,
  isTimeZone,
  lessonAddress,
  lessonRelease,
  lessonReleasedFor,
  opensCourse,
  type PageLock,
  type ReleaseRule,
  readCourseAccess,
  readReleaseRule,
} from "@repo/contracts";
import { and, type Database, eq, schema } from "@repo/db";

/**
 * The site's time zone (Site settings), which timed lessons' days count
 * in; UTC until one is set.
 */
export async function siteTimeZone(db: Pick<Database, "select">) {
  const [row] = await db
    .select({ timeZone: schema.siteSettings.timeZone })
    .from(schema.siteSettings)
    .limit(1);
  return row && isTimeZone(row.timeZone) ? row.timeZone : "UTC";
}

/** How long a server keeps the lessons' locks before reading them again. */
const lessonLocksTtl = 10_000;

export type LessonLock = PageLock & {
  course: string;
  /** Its course is a draft: kept out of the site's search too. */
  hidden: boolean;
};
export type LessonLockMap = ReadonlyMap<string, LessonLock> & {
  /** Open free previews' pages: lessons with no lock. */
  readonly previews: ReadonlySet<string>;
  /** Every course's address, for pages in its folder that no lesson owns. */
  readonly courses: ReadonlySet<string>;
};

/**
 * A viewer's clock in a course: their own once enrolled, else now and the
 * cohort they'd join.
 */
export function clockFor(
  viewer: AccessViewer,
  courseId: string,
  joins: string | null,
): CourseClock {
  return (
    viewer.courseClocks?.[courseId] ?? {
      enrolledAt: null,
      cohortStartsAt: joins,
    }
  );
}

/**
 * Whether a timed lesson has opened for this viewer: staff never wait, and
 * a lesson they've completed stays open.
 */
export function releasedFor(
  viewer: AccessViewer,
  lesson: { id: string; courseId: string; release: ReleaseRule | null },
  joins: string | null,
  zone: string,
  now = Date.now(),
) {
  if (viewer.staff || !lesson.release) return true;
  return lessonReleasedFor(
    lesson.id,
    lesson.release,
    clockFor(viewer, lesson.courseId, joins),
    now,
    zone,
  );
}

/** The locks, by the lesson page's id: none for an open preview. */
export async function readLessonLocks(
  db: Pick<Database, "select">,
): Promise<LessonLockMap> {
  const [rows, slugs, enrolling, zone] = await Promise.all([
    db
      .select({
        id: schema.courseLessons.id,
        pageId: schema.courseLessons.pageId,
        preview: schema.courseLessons.preview,
        release: schema.courseLessons.release,
        moduleRelease: schema.courseModules.release,
        courseId: schema.courses.id,
        status: schema.courses.status,
        access: schema.courses.access,
      })
      .from(schema.courseLessons)
      .innerJoin(
        schema.courses,
        eq(schema.courses.id, schema.courseLessons.courseId),
      )
      .innerJoin(
        schema.courseModules,
        and(
          eq(schema.courseModules.id, schema.courseLessons.moduleId),
          eq(schema.courseModules.courseId, schema.courseLessons.courseId),
        ),
      ),
    db.select({ slug: schema.courses.slug }).from(schema.courses),
    db
      .select({
        courseId: schema.courseCohorts.courseId,
        startsAt: schema.courseCohorts.startsAt,
      })
      .from(schema.courseCohorts)
      .where(eq(schema.courseCohorts.enrolling, true)),
    siteTimeZone(db),
  ]);
  const joining = new Map(
    enrolling.map((row) => [row.courseId, row.startsAt.toISOString()]),
  );
  const map = new Map<string, LessonLock>();
  const previews = new Set<string>();
  for (const row of rows) {
    const live = row.status === "published";
    if (live && row.preview) {
      previews.add(row.pageId);
      continue;
    }
    const course = { id: row.courseId, access: readCourseAccess(row.access) };
    const release = lessonRelease(
      readReleaseRule(row.release),
      readReleaseRule(row.moduleRelease),
    );
    const joins = joining.get(row.courseId) ?? null;
    const lesson = { id: row.id, courseId: row.courseId, release };
    map.set(row.pageId, {
      rule: courseLockRule(course.access),
      paywall: null,
      visible: 0,
      course: row.courseId,
      hidden: !live,
      opens: live
        ? (viewer) =>
            opensCourse(course, viewer) &&
            releasedFor(viewer, lesson, joins, zone)
        : (viewer) => viewer.staff,
    });
  }
  return Object.assign(map, {
    previews,
    courses: new Set(slugs.map((row) => row.slug)),
  });
}

/**
 * Whether this copy of the locks doesn't know a page at a lesson's address:
 * a lesson another process added (the site patch), or a page no lesson
 * owns. The pages service then reads them again, fresh, before deciding.
 */
export function unknownToLocks(
  row: { id: string; slug: string },
  locks: LessonLockMap,
) {
  return (
    lessonAddress(row.slug) !== null &&
    !locks.has(row.id) &&
    !locks.previews.has(row.id)
  );
}

/**
 * A page's lesson lock: its lesson's, or none for an open free preview and
 * a page outside every course's folder (one made there before courses).
 * Failing closed, a page in a course's folder that no lesson owns opens to
 * staff alone, never to everyone.
 */
export function lessonLockOf(
  row: { id: string; slug: string },
  locks: LessonLockMap,
): LessonLock | undefined {
  const lock = locks.get(row.id);
  if (lock || locks.previews.has(row.id)) return lock;
  const address = lessonAddress(row.slug);
  if (!address || !locks.courses.has(address.course)) return undefined;
  return {
    rule: { signedIn: true },
    paywall: null,
    visible: 0,
    // The course's address stands in for its id: there's no course to name.
    course: `courses/${address.course}`,
    hidden: true,
    opens: (viewer) => viewer.staff,
  };
}

/**
 * The lessons' locks, read at most every ten seconds as folders' access
 * is: every lesson's render asks. This server's own changes forget them at
 * once.
 */
export function createLessonLocks(db: Database) {
  let cache: { at: number; read: Promise<LessonLockMap> } | null = null;
  function read({ fresh = false } = {}) {
    if (!fresh && cache && Date.now() - cache.at < lessonLocksTtl)
      return cache.read;
    const entry = { at: Date.now(), read: readLessonLocks(db) };
    cache = entry;
    entry.read.catch(() => {
      if (cache === entry) cache = null;
    });
    return entry.read;
  }
  return {
    read,
    /**
     * These pages' locks: this copy, or read again, fresh, when one of them
     * is at a lesson's address the copy doesn't know, so a lesson another
     * process added is never served open from an old copy.
     */
    async of(
      rows: readonly { id: string; slug: string }[],
      cached?: LessonLockMap,
    ) {
      const copy = cached ?? (await read());
      return rows.some((row) => unknownToLocks(row, copy))
        ? read({ fresh: true })
        : copy;
    },
    forget() {
      cache = null;
    },
  };
}
export type LessonLocks = ReturnType<typeof createLessonLocks>;
