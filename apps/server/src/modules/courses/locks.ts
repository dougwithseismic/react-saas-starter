/*
 * Lessons' locks (PRD 99, part A). A lesson that isn't a free preview is
 * sealed like a page behind a paywall (PRD 94): the pages service reads
 * these in place of the page's own setting, so the page, its translations,
 * a test's variant, a preview link, search and the llms files all get only
 * what this visitor may see. A draft course's lessons open for staff alone.
 */
import {
  courseLockRule,
  opensCourse,
  type PageLock,
  readCourseAccess,
} from "@repo/contracts";
import { type Database, eq, schema } from "@repo/db";

/** How long a server keeps the lessons' locks before reading them again. */
const lessonLocksTtl = 10_000;

export type LessonLock = PageLock & {
  course: string;
  /** Its course is a draft: kept out of the site's search too. */
  hidden: boolean;
};
export type LessonLockMap = ReadonlyMap<string, LessonLock>;

/** The locks, by the lesson page's id: none for an open preview. */
export async function readLessonLocks(
  db: Pick<Database, "select">,
): Promise<Map<string, LessonLock>> {
  const rows = await db
    .select({
      pageId: schema.courseLessons.pageId,
      preview: schema.courseLessons.preview,
      courseId: schema.courses.id,
      status: schema.courses.status,
      access: schema.courses.access,
    })
    .from(schema.courseLessons)
    .innerJoin(
      schema.courses,
      eq(schema.courses.id, schema.courseLessons.courseId),
    );
  const map = new Map<string, LessonLock>();
  for (const row of rows) {
    const live = row.status === "published";
    if (live && row.preview) continue;
    const course = { id: row.courseId, access: readCourseAccess(row.access) };
    map.set(row.pageId, {
      rule: courseLockRule(course.access),
      paywall: null,
      visible: 0,
      course: row.courseId,
      hidden: !live,
      opens: live
        ? (viewer) => opensCourse(course, viewer)
        : (viewer) => viewer.staff,
    });
  }
  return map;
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
    forget() {
      cache = null;
    },
  };
}
export type LessonLocks = ReturnType<typeof createLessonLocks>;
