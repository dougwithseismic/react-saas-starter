/*
 * The sample course's free lesson, for a site that has had the sample
 * course since before the lesson worked its exercise through: the site
 * patch gives its first lesson the template's copy (a place for its own
 * clip, the worked examples, no chapters), as a site installing the course
 * today gets it. Until then the lesson played the courses feature's tour,
 * a recording of the course page with five chapters about it (PRD 128, a
 * site patch step that's now this one), which taught nothing; the tour
 * still plays on the courses feature page.
 *
 * Once, with a `course.sample_free_lesson_updated` audit entry by the site
 * patch, and only to the lesson as the template or PRD 128's step left it:
 * still in the sample course at its address, free, with no chapters or
 * the tour's, and its page published, never saved since (its updated time
 * is still its created time, or the time PRD 128's step wrote it) with no
 * agent draft and nothing waiting on it (a test, audience rules,
 * translations or a scheduled change). The page's old copy is kept
 * as a version to restore. Anything else is the owner's, and stays as it
 * is.
 */
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  type AuditAction,
  type LessonChapter,
  sampleCourse,
  sampleCourseId,
  sampleLessonClip,
} from "@repo/contracts";
import { type Database, eq, schema, sql, type Transaction } from "@repo/db";
import {
  busyPages,
  pageFingerprint,
  sitePatchActor,
} from "../pages/template-patch.js";
import { recordVersion } from "../pages/versions.js";

const { auditLog, courseLessons, pages } = schema;

/**
 * What the free lesson had before: its minutes, and (from PRD 128) the
 * chapters of the courses feature's clip, which it played as "A quick tour
 * of the course", one at each of the clip's scenes.
 */
export const formerFreeLesson = {
  minutes: 8,
  chapters: [
    { at: 0, title: "The course page" },
    { at: 4, title: "The syllabus and its free lessons" },
    { at: 8, title: "A lesson in the player" },
    { at: 10, title: "The lessons beside it" },
    { at: 13, title: "On to the next lesson" },
  ] satisfies LessonChapter[],
};

export type SampleFreeLesson =
  | { updated: string; chapters: number; reason: null }
  | { updated: null; reason: string };

const updated = "course.sample_free_lesson_updated" satisfies AuditAction;
/** PRD 128's step, whose write counts as the lesson as it was added. */
const videoAdded = "course.sample_lesson_video_added";
const lesson = sampleCourse.modules[0]?.lessons[0];

/**
 * Gives the sample course's free lesson the template's copy, once, in a
 * savepoint inside the caller's transaction. With `apply` false, only says
 * whether it would.
 */
export async function updateSampleFreeLesson(
  db: Database | Transaction,
  { apply = true, at = new Date() }: { apply?: boolean; at?: Date } = {},
): Promise<SampleFreeLesson> {
  const refused = (reason: string): SampleFreeLesson => ({
    updated: null,
    reason,
  });
  if (!lesson) return refused("the template has no free lesson");
  const target = lesson;
  return (db as Database).transaction(async (tx) => {
    // One at a time, so two runs can't both find the lesson as it was.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('sample-free-lesson'))`,
    );
    const done = async (action: string) =>
      (
        await tx
          .select({ at: auditLog.createdAt })
          .from(auditLog)
          .where(eq(auditLog.action, action))
          .limit(1)
      )[0];
    if (await done(updated)) return refused("it was updated before");
    const [found] = await tx
      .select({ lesson: courseLessons, page: pages })
      .from(courseLessons)
      .innerJoin(pages, eq(pages.id, courseLessons.pageId))
      .where(eq(courseLessons.id, target.id))
      // Held until the write, so an admin's or an agent's save in between
      // waits for it and isn't overwritten.
      .for("update");
    if (!found || found.lesson.courseId !== sampleCourseId)
      return refused("the sample lesson isn't there");
    const page = found.page;
    if (page.slug !== target.slug)
      return refused("the sample lesson has moved");
    const copy = {
      title: target.title,
      description: target.description,
      content: target.content,
    };
    const chapters = found.lesson.chapters;
    const templateCopy = pageFingerprint(copy);
    if (
      !chapters.length &&
      pageFingerprint(page) === templateCopy &&
      page.published &&
      pageFingerprint(page.published) === templateCopy
    )
      // Installed with it (a site that got the course after this change).
      return refused("it has the worked examples already");
    if (!found.lesson.preview)
      return refused("the sample lesson isn't a free preview any more");
    if (
      chapters.length &&
      !isDeepStrictEqual(chapters, formerFreeLesson.chapters)
    )
      return refused("the sample lesson has chapters of its own");
    if (!page.published || !page.publishedAt)
      return refused("the sample lesson isn't published");
    // As the template added it, or as PRD 128's step wrote it. Its updated
    // time is the content's clock: publishing it, or locking it, names who
    // did so without moving it, and leaves its words as they were.
    const video = await done(videoAdded);
    const untouched =
      page.updatedAt.getTime() === page.createdAt.getTime() ||
      page.updatedAt.getTime() === video?.at.getTime();
    if (!untouched || page.agentDraftedAt)
      return refused("the sample lesson has been edited since it was added");
    const busy = (await busyPages(tx, [page.id])).get(page.id);
    if (busy)
      return refused(`the sample lesson's page is busy: ${busy.join(", ")}`);
    const result = {
      updated: target.title,
      chapters: chapters.length,
      reason: null,
    };
    if (!apply) return result;
    await recordVersion(tx, page, copy, { actorId: null, at });
    await tx
      .update(pages)
      .set({
        ...copy,
        published: copy,
        publishedAt: at,
        updatedBy: null,
        updatedAt: at,
      })
      .where(eq(pages.id, page.id));
    await tx
      .update(courseLessons)
      .set({
        chapters: [],
        // Its minutes, unless an admin set their own.
        ...(found.lesson.minutes === formerFreeLesson.minutes
          ? { minutes: target.minutes }
          : {}),
      })
      .where(eq(courseLessons.id, target.id));
    await tx.insert(auditLog).values({
      id: randomUUID(),
      createdAt: at,
      ...sitePatchActor,
      action: updated,
      targetType: "course",
      targetId: sampleCourseId,
      targetLabel: target.title,
      details: {
        sitePatch: true,
        lesson: target.id,
        page: page.id,
        clip: sampleLessonClip(target.name),
        chaptersCleared: chapters.length,
      },
    });
    return result;
  });
}

/** The site patch's line about the sample course's free lesson. */
export function describeSampleFreeLesson(
  sample: SampleFreeLesson,
  apply: boolean,
): string {
  if (!sample.updated)
    return `Courses: the free lesson left as it is, because ${sample.reason}.`;
  const tour = sample.chapters
    ? `, in place of the course tour and its ${sample.chapters} chapters`
    : "";
  return `Courses: ${apply ? "gave" : "gives"} the free lesson "${sample.updated}" its worked examples and a place for its own clip${tour} (its old copy kept as a version).`;
}
