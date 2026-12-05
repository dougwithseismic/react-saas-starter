/*
 * The sample course's video lesson (PRD 128), for a site that has had the
 * sample course since before it had one: the site patch gives its first
 * free lesson the courses feature's clip and its chapters
 * (`sampleVideoLesson`), as a site installing the course today gets them,
 * so visitors see the lesson player. Once, with a
 * `course.sample_lesson_video_added` audit entry by the site patch, and
 * only to the lesson as it was added: still in the sample course, free,
 * with no chapters, and its page published, never saved since it was
 * added (its updated time is still its created time) and with nothing
 * waiting on it (a test, audience rules, translations, an agent's edits or
 * a scheduled change). The page's old copy is kept as a version to
 * restore. Anything else is the owner's, and stays as it is.
 */
import { randomUUID } from "node:crypto";
import {
  sampleCourse,
  sampleCourseId,
  sampleVideoLesson,
} from "@repo/contracts";
import { type Database, eq, schema, sql, type Transaction } from "@repo/db";
import { busyPages, sitePatchActor } from "../pages/template-patch.js";
import { recordVersion } from "../pages/versions.js";

const { auditLog, courseLessons, pages } = schema;

export type SampleLessonVideo =
  | { added: string; reason: null }
  | { added: null; reason: string };

const added = "course.sample_lesson_video_added";
const lesson = sampleCourse.modules
  .flatMap((module) => module.lessons)
  .find((each) => each.id === sampleVideoLesson.id);

/**
 * Gives the sample course's first lesson its video and chapters, once, in
 * a savepoint inside the caller's transaction. With `apply` false, only
 * says whether it would.
 */
export async function installSampleLessonVideo(
  db: Database | Transaction,
  { apply = true, at = new Date() }: { apply?: boolean; at?: Date } = {},
): Promise<SampleLessonVideo> {
  const refused = (reason: string): SampleLessonVideo => ({
    added: null,
    reason,
  });
  if (!lesson) return refused("the template has no video lesson");
  const target = lesson;
  return (db as Database).transaction(async (tx) => {
    // One at a time, so two runs can't both find the lesson as it was.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('sample-lesson-video'))`,
    );
    const [before] = await tx
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(eq(auditLog.action, added))
      .limit(1);
    if (before) return refused("it was added before");
    const [found] = await tx
      .select({ lesson: courseLessons, page: pages })
      .from(courseLessons)
      .innerJoin(pages, eq(pages.id, courseLessons.pageId))
      .where(eq(courseLessons.id, target.id));
    if (!found || found.lesson.courseId !== sampleCourseId)
      return refused("the sample lesson isn't there");
    const page = found.page;
    if (page.slug !== target.slug)
      return refused("the sample lesson has moved");
    if (!found.lesson.preview)
      return refused("the sample lesson isn't a free preview any more");
    if (found.lesson.chapters.length)
      return refused(
        // Installed with them (a site that got the course after PRD 128).
        JSON.stringify(found.lesson.chapters) ===
          JSON.stringify(target.chapters)
          ? "it has its video already"
          : "the sample lesson has chapters already",
      );
    if (!page.published || !page.publishedAt)
      return refused("the sample lesson isn't published");
    if (
      page.updatedAt.getTime() !== page.createdAt.getTime() ||
      page.agentDraftedAt
    )
      return refused("the sample lesson has been edited since it was added");
    const busy = (await busyPages(tx, [page.id])).get(page.id);
    if (busy)
      return refused(`the sample lesson's page is busy: ${busy.join(", ")}`);
    const result = { added: target.title, reason: null };
    if (!apply) return result;
    const copy = {
      title: target.title,
      description: target.description,
      content: target.content,
    };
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
      .set({ chapters: target.chapters })
      .where(eq(courseLessons.id, target.id));
    await tx.insert(auditLog).values({
      id: randomUUID(),
      createdAt: at,
      ...sitePatchActor,
      action: added,
      targetType: "course",
      targetId: sampleCourseId,
      targetLabel: target.title,
      details: {
        sitePatch: true,
        lesson: target.id,
        page: page.id,
        demo: sampleVideoLesson.demo,
        chapters: target.chapters.length,
      },
    });
    return result;
  });
}

/** The site patch's line about the sample lesson's video. */
export function describeSampleLessonVideo(
  sample: SampleLessonVideo,
  apply: boolean,
): string {
  if (!sample.added)
    return `Courses: the sample lesson's video left as it is, because ${sample.reason}.`;
  return `Courses: ${apply ? "gave" : "gives"} the sample lesson "${sample.added}" the courses clip and ${sampleVideoLesson.chapters.length} chapters, so visitors get the lesson player (its old copy kept as a version).`;
}
